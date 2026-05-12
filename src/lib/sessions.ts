import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Connection, FreerdpFlags } from "./store";
import { decryptPassword } from "./store";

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

export function getSession(id: string): Session | undefined {
  return registry.sessions.get(id);
}

export function listSessions(): Session[] {
  return [...registry.sessions.values()].sort(
    (a, b) => b.startedAt - a.startedAt,
  );
}

export function killSession(id: string): boolean {
  const s = registry.sessions.get(id);
  if (!s) return false;
  if (s.child && s.status === "running") {
    try {
      s.child.kill("SIGTERM");
    } catch {}
    return true;
  }
  return false;
}

export function removeSession(id: string): boolean {
  const s = registry.sessions.get(id);
  if (!s) return false;
  if (s.status === "running" && s.child) {
    try {
      s.child.kill("SIGTERM");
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
