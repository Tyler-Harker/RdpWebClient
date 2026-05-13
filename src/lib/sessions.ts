import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Connection, FreerdpFlags } from "./store";
import { decryptPassword } from "./store";
import { buildSshInnerArgv, findTerminal } from "./ssh-launch";

function detectGuiEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  const uid = typeof process.getuid === "function" ? process.getuid() : -1;
  if (uid >= 0) {
    const runtimeDir = `/run/user/${uid}`;
    if (existsSync(runtimeDir)) {
      out.XDG_RUNTIME_DIR = runtimeDir;
      try {
        const entries = readdirSync(runtimeDir);
        const wl = entries
          .filter((e) => /^wayland-\d+$/.test(e))
          .sort()[0];
        if (wl) out.WAYLAND_DISPLAY = wl;
        const bus = path.join(runtimeDir, "bus");
        if (existsSync(bus)) {
          out.DBUS_SESSION_BUS_ADDRESS = `unix:path=${bus}`;
        }
      } catch {}
    }
  }
  try {
    const xs = readdirSync("/tmp/.X11-unix")
      .filter((e) => /^X\d+$/.test(e))
      .sort();
    if (xs[0]) out.DISPLAY = `:${xs[0].slice(1)}`;
  } catch {}
  const home = process.env.HOME;
  if (home) {
    const xauth = path.join(home, ".Xauthority");
    if (existsSync(xauth)) out.XAUTHORITY = xauth;
  }
  return out;
}

export type LogStream = "stdout" | "stderr" | "system";
export type LogLine = { t: number; stream: LogStream; line: string };
export type SessionStatus = "running" | "exited";

const MAX_LOG_LINES = 2000;

type Subscriber = (line: LogLine) => void;

export type Session = {
  id: string;
  connectionId: string;
  connectionName: string;
  pid: number | null;
  startedAt: number;
  endedAt: number | null;
  status: SessionStatus;
  exitCode: number | null;
  exitSignal: string | null;
  command: string;
  args: string[];
  logs: LogLine[];
  child: ChildProcess | null;
  subscribers: Set<Subscriber>;
};

type Registry = { sessions: Map<string, Session> };

const g = globalThis as unknown as { __rdpSessions?: Registry };
if (!g.__rdpSessions) g.__rdpSessions = { sessions: new Map() };
const registry = g.__rdpSessions;

function pushLog(s: Session, stream: LogStream, line: string) {
  const entry: LogLine = { t: Date.now(), stream, line };
  s.logs.push(entry);
  if (s.logs.length > MAX_LOG_LINES) {
    s.logs.splice(0, s.logs.length - MAX_LOG_LINES);
  }
  for (const sub of s.subscribers) {
    try {
      sub(entry);
    } catch {}
  }
}

function makeLineSplitter(onLine: (line: string) => void) {
  let buf = "";
  return (chunk: Buffer | string) => {
    buf += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    let idx: number;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx).replace(/\r$/, "");
      buf = buf.slice(idx + 1);
      onLine(line);
    }
  };
}

export function flagsToArgs(f: FreerdpFlags): string[] {
  const out: string[] = [];
  if (f.dynamicResolution) out.push("/dynamic-resolution");
  if (f.clipboard) out.push("+clipboard");
  if (f.sound) out.push("/sound");
  if (f.microphone) out.push("/microphone");
  if (f.gfxAvc444) out.push("/gfx:avc444");
  return out;
}

export function buildArgs(c: Connection): string[] {
  const args: string[] = [`/v:${c.host}`, `/u:${c.username}`];
  args.push(`/d:${c.domain ?? ""}`);
  for (const flag of flagsToArgs(c.flags)) args.push(flag);
  if (Array.isArray(c.usbDevices) && c.usbDevices.length > 0) {
    const ids = c.usbDevices
      .map((d) => d.trim())
      .filter((d) => /^[0-9a-f]{4}:[0-9a-f]{4}$/i.test(d))
      .join("#");
    if (ids) args.push(`/usb:id:${ids},auto`);
  }
  if (c.cameraRedirect) args.push("/dvc:rdpecam");
  for (const extra of c.extraArgs) if (extra.trim().length > 0) args.push(extra);
  return args;
}

export async function startSession(c: Connection): Promise<Session> {
  const password = await decryptPassword(c);
  const baseArgs = buildArgs(c);
  const args = [...baseArgs, "/from-stdin"];
  const detected = detectGuiEnv();
  const env: Record<string, string | undefined> = {
    ...detected,
    ...process.env,
    SDL_VIDEODRIVER: "wayland",
  };
  for (const [k, v] of Object.entries(detected)) {
    if (!env[k]) env[k] = v;
  }
  if (process.env.RDP_ENABLE_VAAPI !== "1") {
    env.LIBVA_DRIVER_NAME = "";
    env.LIBVA_MESSAGING_LEVEL = "0";
  }
  const id = randomUUID();
  const session: Session = {
    id,
    connectionId: c.id,
    connectionName: c.name,
    pid: null,
    startedAt: Date.now(),
    endedAt: null,
    status: "running",
    exitCode: null,
    exitSignal: null,
    command: "xfreerdp3",
    args,
    logs: [],
    child: null,
    subscribers: new Set(),
  };
  registry.sessions.set(id, session);

  const envSummary = ["WAYLAND_DISPLAY", "DISPLAY", "XDG_RUNTIME_DIR", "XAUTHORITY"]
    .filter((k) => env[k])
    .map((k) => `${k}=${env[k]}`)
    .join(" ");
  pushLog(
    session,
    "system",
    `env: ${envSummary || "(no GUI session detected — xfreerdp3 will fail)"}`,
  );
  if (env.LIBVA_DRIVER_NAME === "") {
    pushLog(
      session,
      "system",
      "VAAPI hwaccel disabled (LIBVA_DRIVER_NAME=\"\"); using software H.264 decode. Set RDP_ENABLE_VAAPI=1 on the server to re-enable.",
    );
  }
  pushLog(
    session,
    "system",
    `SDL_VIDEODRIVER=wayland xfreerdp3 ${args.map(quote).join(" ")}  # password via stdin`,
  );

  let child: ChildProcess;
  try {
    child = spawn("xfreerdp3", args, {
      env: env as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
      detached: false,
    });
  } catch (err) {
    pushLog(
      session,
      "system",
      `Failed to spawn xfreerdp3: ${(err as Error).message}`,
    );
    session.status = "exited";
    session.exitCode = -1;
    session.endedAt = Date.now();
    return session;
  }

  session.child = child;
  session.pid = child.pid ?? null;
  pushLog(session, "system", `Started PID ${session.pid}`);

  if (child.stdin) {
    child.stdin.on("error", () => {});
    child.stdin.write(`${password}\n`);
    child.stdin.end();
  }

  const verbose = process.env.RDP_VERBOSE === "1";
  const NOISE_SUBSTRINGS = [
    "Failed to initialise VAAPI connection",
    "Could not initialize hardware decoder, falling back to software",
    "[set_termianl_nonblock]",
    "log_build_warn",
    "experimental build options",
    "experimental] build options",
    "krb5glue_get_init_creds",
    "krb_log_context_encryption",
    "kerberos_AcquireCredentialsHandleA",
    "load_map_from_xkbfile",
    "[swscaler @",
    "[libx264 @",
    "[aac @",
    "[VAAPI @",
    "Input contains (near) NaN",
    "frames left in the queue on closing",
    "Qavg:",
    "using cpu capabilities",
    "profile High, level",
  ];
  const suppressedCounts = new Map<string, number>();
  function classifyNoise(line: string): string | null {
    if (verbose) return null;
    for (const pat of NOISE_SUBSTRINGS) {
      if (line.includes(pat)) return pat;
    }
    return null;
  }
  let flushTimer: NodeJS.Timeout | null = setInterval(() => {
    if (suppressedCounts.size === 0) return;
    const entries = [...suppressedCounts.entries()];
    suppressedCounts.clear();
    const summary = entries
      .map(([pat, n]) => `${n}× "${pat}"`)
      .join(", ");
    pushLog(session, "system", `suppressed noise: ${summary}`);
  }, 5000);

  const hintedUsb = new Set<string>();
  let usbHintShown = false;
  function maybeHintUsbAccess(line: string) {
    if (!line.includes("LIBUSB_ERROR_ACCESS")) return;
    if (line.includes("hub") && !usbHintShown) {
      usbHintShown = true;
      pushLog(
        session,
        "system",
        `USB hub access denied. urbdrc needs access to the parent hub too, not just the device. Update the udev rule to include:`,
      );
      pushLog(
        session,
        "system",
        `  SUBSYSTEM=="usb", DRIVER=="hub", TAG+="uaccess"`,
      );
      pushLog(
        session,
        "system",
        `Then 'sudo udevadm control --reload && sudo udevadm trigger', replug, relaunch. The "Show fix" panel in the form has the full updated snippet. Or just toggle "Camera redirection (RDPECAM)" instead — no udev needed.`,
      );
      return;
    }
    const ids = Array.isArray(c.usbDevices) ? c.usbDevices : [];
    for (const id of ids) {
      if (hintedUsb.has(id)) continue;
      hintedUsb.add(id);
      const [vid, pid] = id.split(":");
      if (!vid || !pid) continue;
      pushLog(
        session,
        "system",
        `USB device access denied for ${id}. See the "Show fix" panel in the connection form for the udev rule.`,
      );
    }
  }
  const outSplit = makeLineSplitter((line) => {
    const pat = classifyNoise(line);
    if (pat) {
      suppressedCounts.set(pat, (suppressedCounts.get(pat) ?? 0) + 1);
      return;
    }
    pushLog(session, "stdout", line);
  });
  const errSplit = makeLineSplitter((line) => {
    maybeHintUsbAccess(line);
    const pat = classifyNoise(line);
    if (pat) {
      suppressedCounts.set(pat, (suppressedCounts.get(pat) ?? 0) + 1);
      return;
    }
    pushLog(session, "stderr", line);
  });
  child.stdout?.on("data", outSplit);
  child.stderr?.on("data", errSplit);

  child.on("error", (err) => {
    pushLog(session, "system", `Process error: ${err.message}`);
  });
  child.on("exit", (code, signal) => {
    session.status = "exited";
    session.exitCode = code;
    session.exitSignal = signal;
    session.endedAt = Date.now();
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
    if (suppressedCounts.size > 0) {
      const entries = [...suppressedCounts.entries()];
      suppressedCounts.clear();
      const summary = entries
        .map(([pat, n]) => `${n}× "${pat}"`)
        .join(", ");
      pushLog(session, "system", `suppressed noise: ${summary}`);
    }
    pushLog(
      session,
      "system",
      `Process exited (code=${code ?? "null"}, signal=${signal ?? "null"})`,
    );
    session.child = null;
  });

  return session;
}

function quote(s: string): string {
  if (/^[A-Za-z0-9_\-:/.=]+$/.test(s)) return s;
  return `'${s.replace(/'/g, "'\\''")}'`;
}

export async function startSshSession(c: Connection): Promise<Session> {
  const terminal = findTerminal();
  const port = typeof c.port === "number" && c.port > 0 ? c.port : 22;
  const detected = detectGuiEnv();
  const env: Record<string, string | undefined> = {
    ...detected,
    ...process.env,
    SSH_HOST: c.host,
    SSH_USER: c.username,
    SSH_PORT: String(port),
  };

  const password = await decryptPassword(c);
  if (password) env.SSH_PASSWORD = password;

  const extras = Array.isArray(c.extraArgs)
    ? c.extraArgs.filter((s) => s.trim().length > 0)
    : [];
  const innerArgv = buildSshInnerArgv(extras);
  const id = randomUUID();
  const commandLabel = terminal ? terminal.name : "ssh";
  const sshDisplay = ["ssh", "-p", String(port), ...extras, "-l", c.username, c.host];
  const argsForDisplay = terminal ? terminal.argv(sshDisplay) : sshDisplay;

  const session: Session = {
    id,
    connectionId: c.id,
    connectionName: c.name,
    pid: null,
    startedAt: Date.now(),
    endedAt: null,
    status: "running",
    exitCode: null,
    exitSignal: null,
    command: commandLabel,
    args: argsForDisplay,
    logs: [],
    child: null,
    subscribers: new Set(),
  };
  registry.sessions.set(id, session);

  if (!terminal) {
    pushLog(
      session,
      "system",
      "No terminal emulator found (tried alacritty, kitty, ghostty, foot, wezterm, gnome-terminal, konsole, xfce4-terminal, xterm). Install one or set RDP_CLIENT_TERMINAL.",
    );
    session.status = "exited";
    session.exitCode = -1;
    session.endedAt = Date.now();
    return session;
  }

  pushLog(
    session,
    "system",
    `Opening ${terminal.name} → ssh ${c.username}@${c.host}:${port}`,
  );

  let child: ChildProcess;
  try {
    child = spawn(terminal.name, terminal.argv(innerArgv), {
      env: env as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "pipe"],
      detached: false,
    });
  } catch (err) {
    pushLog(
      session,
      "system",
      `Failed to spawn ${terminal.name}: ${(err as Error).message}`,
    );
    session.status = "exited";
    session.exitCode = -1;
    session.endedAt = Date.now();
    return session;
  }

  session.child = child;
  session.pid = child.pid ?? null;
  pushLog(session, "system", `Started PID ${session.pid}`);

  const outSplit = makeLineSplitter((line) => pushLog(session, "stdout", line));
  const errSplit = makeLineSplitter((line) => pushLog(session, "stderr", line));
  child.stdout?.on("data", outSplit);
  child.stderr?.on("data", errSplit);

  child.on("error", (err) => {
    pushLog(session, "system", `Process error: ${err.message}`);
  });
  child.on("exit", (code, signal) => {
    session.status = "exited";
    session.exitCode = code;
    session.exitSignal = signal;
    session.endedAt = Date.now();
    pushLog(
      session,
      "system",
      `Terminal exited (code=${code ?? "null"}, signal=${signal ?? "null"})`,
    );
    session.child = null;
  });

  return session;
}

export async function startConnectionSession(c: Connection): Promise<Session> {
  if (c.kind === "ssh") return startSshSession(c);
  return startSession(c);
}

export function getSession(id: string): Session | undefined {
  return registry.sessions.get(id);
}

export function listSessions(): Session[] {
  return [...registry.sessions.values()].sort(
    (a, b) => b.startedAt - a.startedAt,
  );
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    return e.code !== "ESRCH";
  }
}

function reapIfDead(s: Session) {
  if (s.status !== "running" || !s.pid) return;
  if (!isAlive(s.pid)) {
    s.status = "exited";
    s.endedAt = Date.now();
    if (s.exitCode === null && s.exitSignal === null) s.exitCode = -1;
    pushLog(s, "system", "Process was already gone — marked exited.");
    s.child = null;
  }
}

export function killSession(id: string, force = false): boolean {
  const s = registry.sessions.get(id);
  if (!s) return false;
  if (s.status !== "running" || !s.pid) {
    reapIfDead(s);
    return false;
  }
  const pid = s.pid;
  const signal: NodeJS.Signals = force ? "SIGKILL" : "SIGTERM";
  try {
    process.kill(pid, signal);
    pushLog(s, "system", `sent ${signal} to PID ${pid}`);
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === "ESRCH") {
      reapIfDead(s);
      return false;
    }
    pushLog(s, "system", `kill ${signal} failed: ${e.message}`);
    return false;
  }
  if (force) return true;

  setTimeout(() => {
    const cur = registry.sessions.get(id);
    if (!cur || cur.status !== "running" || !cur.pid) return;
    if (!isAlive(cur.pid)) {
      reapIfDead(cur);
      return;
    }
    pushLog(
      cur,
      "system",
      `PID ${cur.pid} ignored SIGTERM for 3s — escalating to SIGKILL.`,
    );
    try {
      process.kill(cur.pid, "SIGKILL");
    } catch (err) {
      const e = err as NodeJS.ErrnoException;
      if (e.code === "ESRCH") {
        reapIfDead(cur);
        return;
      }
      pushLog(cur, "system", `SIGKILL failed: ${e.message}`);
    }
    setTimeout(() => {
      const c2 = registry.sessions.get(id);
      if (!c2 || c2.status !== "running") return;
      if (c2.pid && !isAlive(c2.pid)) reapIfDead(c2);
    }, 500);
  }, 3000);
  return true;
}

export function removeSession(id: string): boolean {
  const s = registry.sessions.get(id);
  if (!s) return false;
  if (s.status === "running" && s.pid) {
    try {
      process.kill(s.pid, "SIGKILL");
    } catch {}
  }
  registry.sessions.delete(id);
  return true;
}

export function subscribe(id: string, fn: Subscriber): () => void {
  const s = registry.sessions.get(id);
  if (!s) return () => {};
  s.subscribers.add(fn);
  return () => {
    s.subscribers.delete(fn);
  };
}

export function publicSession(s: Session) {
  return {
    id: s.id,
    connectionId: s.connectionId,
    connectionName: s.connectionName,
    pid: s.pid,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    status: s.status,
    exitCode: s.exitCode,
    exitSignal: s.exitSignal,
    command: s.command,
    args: s.args,
  };
}
