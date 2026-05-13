#!/usr/bin/env node
import { execSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { platform, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

const SERVICE_NAME = "rdp-client";
const MAC_LABEL = `com.rdpclient.${SERVICE_NAME}`;
const WIN_TASK = "RdpClient";

const DEFAULTS = { PORT: "3000", HOST: "127.0.0.1" };

function parseCliArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[a.slice(2)] = next;
          i++;
        } else {
          flags[a.slice(2)] = "true";
        }
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function readDotenv() {
  const p = path.join(PROJECT_ROOT, ".env.local");
  if (!existsSync(p)) return {};
  const out = {};
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

function validatePort(s) {
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`Invalid port: ${s}`);
  }
  return String(n);
}

const { positional: POSITIONAL, flags: CLI } = parseCliArgs(
  process.argv.slice(2),
);
const WANT_HELP =
  POSITIONAL[0] === "help" ||
  POSITIONAL[0] === "-h" ||
  POSITIONAL[0] === "--help" ||
  CLI.help !== undefined ||
  CLI.h !== undefined;
const SUBCMD = POSITIONAL[0] ?? (WANT_HELP ? "help" : "install");
const DOTENV = readDotenv();

const RAW_PORT =
  CLI.port ?? process.env.RDP_PORT ?? DOTENV.PORT ?? DEFAULTS.PORT;
const RAW_HOST =
  CLI.host ?? process.env.RDP_HOST ?? DOTENV.HOSTNAME ?? DEFAULTS.HOST;

const ENV = (() => {
  try {
    return { PORT: validatePort(RAW_PORT), HOST: String(RAW_HOST) };
  } catch (e) {
    console.error(`✖ ${e.message}`);
    process.exit(1);
  }
})();

let INSTALL_USB_HELPER = !(
  CLI["no-usb-helper"] !== undefined || CLI["skip-usb-helper"] !== undefined
);

const HELP = `Usage: node scripts/install-service.mjs <command> [--port N] [--host H] [--yes] [--no-usb-helper]
Commands:
  install     Build production bundle and install/start the system service
  uninstall   Stop and remove the system service
  start       Start the service
  stop        Stop the service
  restart     Restart the service
  status      Print service status
  logs        Tail service logs (Ctrl-C to exit)
  render      Print the service unit/plist/task that would be installed (no sudo)

Interactive mode:
  Running 'install' from a terminal prompts for port, host, and (Linux only)
  whether to also install the USB redirect helper. Skip prompts with --yes
  or by passing explicit --port / --host / --no-usb-helper.

USB helper (Linux):
  Installs /usr/local/bin/rdp-client-usb-grant + a scoped sudoers entry so
  the form's "Grant access" button works one-click. Pass --no-usb-helper
  to skip. On uninstall, the helper is removed too unless --keep-usb-helper
  is passed.

Port/host resolution (first wins):
  1. --port / --host CLI flags
  2. interactive prompt answers
  3. RDP_PORT / RDP_HOST env vars
  4. PORT / HOSTNAME from .env.local
  5. defaults (${DEFAULTS.PORT} / ${DEFAULTS.HOST})

Examples:
  node scripts/install-service.mjs install                    # prompts
  node scripts/install-service.mjs install --port 4040 --yes  # silent
  RDP_PORT=4040 node scripts/install-service.mjs install --yes

Currently resolved: PORT=${ENV.PORT} HOST=${ENV.HOST}
`;

const PLAT = platform();

function info(m) {
  console.log(`• ${m}`);
}
function ok(m) {
  console.log(`✓ ${m}`);
}
function warn(m) {
  console.log(`! ${m}`);
}
function fatal(m, code = 1) {
  console.error(`✖ ${m}`);
  process.exit(code);
}

function which(bin) {
  try {
    const cmd =
      PLAT === "win32"
        ? `where ${bin}`
        : `command -v ${bin} 2>/dev/null || true`;
    const out = execSync(cmd, {
      shell: PLAT === "win32" ? undefined : "/bin/sh",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .split(/\r?\n/)[0]
      .trim();
    return out || null;
  } catch {
    return null;
  }
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    stdio: "inherit",
    shell: false,
    ...opts,
  });
  if (r.status !== 0) {
    fatal(`${cmd} ${args.join(" ")} exited with code ${r.status}`);
  }
}

function tryRun(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    stdio: "inherit",
    shell: false,
    ...opts,
  });
  return r.status === 0;
}

function ensureBuilt() {
  if (!existsSync(path.join(PROJECT_ROOT, "node_modules"))) {
    info("Installing dependencies (npm ci)…");
    const npm = which("npm") ?? fatal("npm not found in PATH");
    run(npm, ["ci"], { cwd: PROJECT_ROOT });
  }
  if (CLI["skip-build"] !== undefined) {
    info("Skipping production build (--skip-build)");
    return;
  }
  info("Building production bundle (npm run build)…");
  const npm = which("npm") ?? fatal("npm not found in PATH");
  run(npm, ["run", "build"], { cwd: PROJECT_ROOT });
}

// --------------------------- Linux (systemd) ---------------------------

const LINUX_UNIT = `/etc/systemd/system/${SERVICE_NAME}.service`;

function linuxUnit() {
  const nodeBin = which("node") ?? fatal("node not in PATH");
  const npmBin = which("npm") ?? fatal("npm not in PATH");
  const user = userInfo().username;
  return `[Unit]
Description=RDP Client (Next.js production server)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${user}
WorkingDirectory=${PROJECT_ROOT}
Environment=NODE_ENV=production
Environment=PORT=${ENV.PORT}
Environment=HOSTNAME=${ENV.HOST}
Environment=PATH=${path.dirname(nodeBin)}:/usr/local/bin:/usr/bin:/bin
ExecStart=${npmBin} run start
Restart=on-failure
RestartSec=3
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
`;
}

const USB_HELPER_INSTALLER = path.join(
  PROJECT_ROOT,
  "scripts",
  "install-usb-helper.sh",
);
const USB_HELPER_BIN = "/usr/local/bin/rdp-client-usb-grant";

function installUsbHelperLinux() {
  if (!existsSync(USB_HELPER_INSTALLER)) {
    warn(`USB helper installer missing at ${USB_HELPER_INSTALLER}; skipping.`);
    return;
  }
  info("Installing USB redirect helper (sudo, reuses cached credentials)…");
  const ok2 = tryRun("sudo", ["-E", "bash", USB_HELPER_INSTALLER]);
  if (ok2) {
    ok("USB helper installed — 'Grant access' button will be enabled in the form.");
  } else {
    warn("USB helper install failed (continuing). You can re-run later with 'npm run usb-helper:install'.");
  }
}

function uninstallUsbHelperLinux() {
  if (existsSync(USB_HELPER_BIN)) {
    tryRun("sudo", [USB_HELPER_BIN, "--uninstall"]);
    tryRun("sudo", ["rm", "-f", USB_HELPER_BIN]);
    ok("USB helper removed");
  }
}

const linuxOps = {
  install() {
    ensureBuilt();
    const tmp = path.join(PROJECT_ROOT, `.${SERVICE_NAME}.service`);
    writeFileSync(tmp, linuxUnit());
    info("Asking for sudo once (will be cached for the rest of the install)…");
    run("sudo", ["-v"]);
    info(`Installing ${LINUX_UNIT}`);
    run("sudo", ["install", "-m", "0644", tmp, LINUX_UNIT]);
    try {
      unlinkSync(tmp);
    } catch {}
    run("sudo", ["systemctl", "daemon-reload"]);
    run("sudo", ["systemctl", "enable", "--now", `${SERVICE_NAME}.service`]);
    ok("Service installed and started");
    if (INSTALL_USB_HELPER) installUsbHelperLinux();
    info(`Status: sudo systemctl status ${SERVICE_NAME}`);
    info(`Logs:   sudo journalctl -u ${SERVICE_NAME} -f`);
    info(`URL:    http://${ENV.HOST}:${ENV.PORT}`);
  },
  uninstall() {
    tryRun("sudo", ["systemctl", "disable", "--now", `${SERVICE_NAME}.service`]);
    if (existsSync(LINUX_UNIT)) run("sudo", ["rm", "-f", LINUX_UNIT]);
    tryRun("sudo", ["systemctl", "daemon-reload"]);
    if (!CLI["keep-usb-helper"]) uninstallUsbHelperLinux();
    ok("Service uninstalled");
  },
  start() {
    run("sudo", ["systemctl", "start", SERVICE_NAME]);
  },
  stop() {
    run("sudo", ["systemctl", "stop", SERVICE_NAME]);
  },
  restart() {
    run("sudo", ["systemctl", "restart", SERVICE_NAME]);
  },
  status() {
    tryRun("sudo", ["systemctl", "status", SERVICE_NAME, "--no-pager"]);
  },
  logs() {
    run("sudo", ["journalctl", "-u", SERVICE_NAME, "-f"]);
  },
  render() {
    process.stdout.write(linuxUnit());
  },
};

// --------------------------- macOS (launchd) ---------------------------

const MAC_PLIST = `/Library/LaunchDaemons/${MAC_LABEL}.plist`;
const MAC_LOG_DIR = "/var/log/rdp-client";

function macPlist() {
  const nodeBin = which("node") ?? fatal("node not in PATH");
  const npmBin = which("npm") ?? fatal("npm not in PATH");
  const user = userInfo().username;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${MAC_LABEL}</string>
  <key>UserName</key><string>${user}</string>
  <key>WorkingDirectory</key><string>${PROJECT_ROOT}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${npmBin}</string>
    <string>run</string>
    <string>start</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_ENV</key><string>production</string>
    <key>PORT</key><string>${ENV.PORT}</string>
    <key>HOSTNAME</key><string>${ENV.HOST}</string>
    <key>PATH</key><string>${path.dirname(nodeBin)}:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${MAC_LOG_DIR}/out.log</string>
  <key>StandardErrorPath</key><string>${MAC_LOG_DIR}/err.log</string>
</dict>
</plist>
`;
}

const macOps = {
  install() {
    ensureBuilt();
    run("sudo", ["mkdir", "-p", MAC_LOG_DIR]);
    const tmp = path.join(PROJECT_ROOT, `.${MAC_LABEL}.plist`);
    writeFileSync(tmp, macPlist());
    run("sudo", [
      "install",
      "-m",
      "0644",
      "-o",
      "root",
      "-g",
      "wheel",
      tmp,
      MAC_PLIST,
    ]);
    try {
      unlinkSync(tmp);
    } catch {}
    tryRun("sudo", ["launchctl", "bootout", "system", MAC_PLIST]);
    run("sudo", ["launchctl", "bootstrap", "system", MAC_PLIST]);
    tryRun("sudo", ["launchctl", "enable", `system/${MAC_LABEL}`]);
    ok("LaunchDaemon installed and loaded");
    info(`Logs: sudo tail -f ${MAC_LOG_DIR}/out.log ${MAC_LOG_DIR}/err.log`);
    info(`URL:  http://${ENV.HOST}:${ENV.PORT}`);
  },
  uninstall() {
    tryRun("sudo", ["launchctl", "bootout", "system", MAC_PLIST]);
    if (existsSync(MAC_PLIST)) run("sudo", ["rm", "-f", MAC_PLIST]);
    ok("LaunchDaemon removed");
  },
  start() {
    run("sudo", ["launchctl", "kickstart", `system/${MAC_LABEL}`]);
  },
  stop() {
    run("sudo", ["launchctl", "kill", "SIGTERM", `system/${MAC_LABEL}`]);
  },
  restart() {
    run("sudo", ["launchctl", "kickstart", "-k", `system/${MAC_LABEL}`]);
  },
  status() {
    tryRun("sudo", ["launchctl", "print", `system/${MAC_LABEL}`]);
  },
  logs() {
    run("sudo", [
      "tail",
      "-f",
      `${MAC_LOG_DIR}/out.log`,
      `${MAC_LOG_DIR}/err.log`,
    ]);
  },
  render() {
    process.stdout.write(macPlist());
  },
};

// --------------------------- Windows (Scheduled Task as SYSTEM) ---------------------------

const WIN_DATA_DIR = path.join(
  process.env.PROGRAMDATA || "C:\\ProgramData",
  "RdpClient",
);
const WIN_LOG_DIR = path.join(WIN_DATA_DIR, "logs");
const WIN_START_SCRIPT = path.join(WIN_DATA_DIR, "start.ps1");

function winStartScript() {
  const esc = (s) => s.replace(/'/g, "''");
  return `# Auto-generated by install-service.mjs — do not edit
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath '${esc(PROJECT_ROOT)}'
$env:NODE_ENV = 'production'
$env:PORT = '${esc(ENV.PORT)}'
$env:HOSTNAME = '${esc(ENV.HOST)}'
$log = Join-Path -Path '${esc(WIN_LOG_DIR)}' -ChildPath 'service.log'
New-Item -ItemType Directory -Force -Path '${esc(WIN_LOG_DIR)}' | Out-Null
& npm.cmd run start *>> $log
`;
}

function winRegistrationScript() {
  const esc = (s) => s.replace(/'/g, "''");
  return `$ErrorActionPreference = 'Stop'
$startScript = '${esc(WIN_START_SCRIPT)}'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $startScript + '"')
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Hours 0)
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName '${WIN_TASK}' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName '${WIN_TASK}'
Write-Host 'Scheduled task ${WIN_TASK} registered and started.'
`;
}

function runPs(script) {
  const tmp = path.join(PROJECT_ROOT, `.rdp-install-${Date.now()}.ps1`);
  writeFileSync(tmp, script);
  try {
    run("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      tmp,
    ]);
  } finally {
    try {
      unlinkSync(tmp);
    } catch {}
  }
}

const winOps = {
  install() {
    ensureBuilt();
    mkdirSync(WIN_DATA_DIR, { recursive: true });
    mkdirSync(WIN_LOG_DIR, { recursive: true });
    writeFileSync(WIN_START_SCRIPT, winStartScript());
    info(`Wrote ${WIN_START_SCRIPT}`);
    info("Registering scheduled task (admin required)…");
    runPs(winRegistrationScript());
    ok(`Scheduled task '${WIN_TASK}' installed and started`);
    info(`Logs: type "${path.join(WIN_LOG_DIR, "service.log")}"`);
    info(`URL:  http://${ENV.HOST}:${ENV.PORT}`);
  },
  uninstall() {
    const ps = `$ErrorActionPreference = 'SilentlyContinue'
Stop-ScheduledTask -TaskName '${WIN_TASK}'
Unregister-ScheduledTask -TaskName '${WIN_TASK}' -Confirm:$false
Write-Host 'Scheduled task removed.'`;
    runPs(ps);
    try {
      if (existsSync(WIN_START_SCRIPT)) unlinkSync(WIN_START_SCRIPT);
    } catch {}
    ok("Service uninstalled");
  },
  start() {
    runPs(`Start-ScheduledTask -TaskName '${WIN_TASK}'`);
  },
  stop() {
    runPs(`Stop-ScheduledTask -TaskName '${WIN_TASK}'`);
  },
  restart() {
    runPs(
      `Stop-ScheduledTask -TaskName '${WIN_TASK}'; Start-ScheduledTask -TaskName '${WIN_TASK}'`,
    );
  },
  status() {
    runPs(`Get-ScheduledTask -TaskName '${WIN_TASK}' | Format-List *`);
  },
  logs() {
    const log = path.join(WIN_LOG_DIR, "service.log");
    run("powershell.exe", [
      "-NoProfile",
      "-Command",
      `Get-Content -LiteralPath '${log.replace(/'/g, "''")}' -Wait -Tail 50`,
    ]);
  },
  render() {
    console.log(`# === ${WIN_START_SCRIPT} ===\n`);
    process.stdout.write(winStartScript());
    console.log(`\n# === Scheduled-task registration ===\n`);
    process.stdout.write(winRegistrationScript());
  },
};

// --------------------------- Dispatch ---------------------------

const opsByPlatform = {
  linux: linuxOps,
  darwin: macOps,
  win32: winOps,
};

async function promptInstallConfig() {
  if (SUBCMD !== "install") return;
  const skip = CLI.yes !== undefined || CLI.y !== undefined;
  if (skip) return;
  if (!process.stdin.isTTY || !process.stdout.isTTY) return;
  const askPort = CLI.port === undefined;
  const askHost = CLI.host === undefined;
  const askSave = askPort || askHost;
  if (!askPort && !askHost) return;

  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    console.log("\nConfigure the service (press Enter to accept defaults):");
    if (askPort) {
      for (;;) {
        const ans = (await rl.question(`  Port [${ENV.PORT}]: `)).trim();
        if (!ans) break;
        try {
          ENV.PORT = validatePort(ans);
          break;
        } catch (e) {
          console.log(`  ✖ ${e.message}. Try again.`);
        }
      }
    }
    if (askHost) {
      const ans = (
        await rl.question(
          `  Host [${ENV.HOST}] (127.0.0.1 = loopback only, 0.0.0.0 = LAN): `,
        )
      ).trim();
      if (ans) ENV.HOST = ans;
    }
    if (PLAT === "linux" && CLI["no-usb-helper"] === undefined) {
      const def = INSTALL_USB_HELPER ? "Y/n" : "y/N";
      const ans = (
        await rl.question(
          `  Install USB redirect helper for one-click "Grant access"? [${def}]: `,
        )
      )
        .trim()
        .toLowerCase();
      if (ans === "n" || ans === "no") INSTALL_USB_HELPER = false;
      else if (ans === "y" || ans === "yes") INSTALL_USB_HELPER = true;
    }
    console.log(`→ Resolved: PORT=${ENV.PORT} HOST=${ENV.HOST}`);
    if (PLAT === "linux") {
      console.log(
        `→ USB helper: ${INSTALL_USB_HELPER ? "install" : "skip"}`,
      );
    }

    if (askSave) {
      const envFile = path.join(PROJECT_ROOT, ".env.local");
      const present = existsSync(envFile);
      const prompt = present
        ? `  Update .env.local so 'npm run dev' uses the same port too? [Y/n]: `
        : `  Save these to .env.local so 'npm run dev' uses them too? [Y/n]: `;
      const ans = (await rl.question(prompt)).trim().toLowerCase();
      if (ans === "" || ans === "y" || ans === "yes") {
        writeDotenv({ PORT: ENV.PORT, HOSTNAME: ENV.HOST });
        ok(`Wrote PORT=${ENV.PORT} HOSTNAME=${ENV.HOST} to .env.local`);
      }
    }
    console.log("");
  } finally {
    rl.close();
  }
}

function writeDotenv(updates) {
  const envFile = path.join(PROJECT_ROOT, ".env.local");
  const lines = existsSync(envFile)
    ? readFileSync(envFile, "utf8").split(/\r?\n/)
    : [];
  const have = new Set();
  const out = lines.map((line) => {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=/);
    if (m && updates[m[1]] !== undefined) {
      have.add(m[1]);
      return `${m[1]}=${updates[m[1]]}`;
    }
    return line;
  });
  for (const [k, v] of Object.entries(updates)) {
    if (!have.has(k)) out.push(`${k}=${v}`);
  }
  let text = out.join("\n");
  if (!text.endsWith("\n")) text += "\n";
  writeFileSync(envFile, text, { mode: 0o600 });
}

if (WANT_HELP || SUBCMD === "help") {
  console.log(HELP);
  process.exit(0);
}

const ops = opsByPlatform[PLAT];
if (!ops) fatal(`Unsupported platform: ${PLAT}`);
const fn = ops[SUBCMD];
if (!fn) {
  console.error(HELP);
  fatal(`Unknown command: ${SUBCMD}`);
}

// Sanity preflight
const pkg = JSON.parse(
  readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8"),
);
if (!pkg.scripts?.start) fatal("package.json is missing a 'start' script");

await promptInstallConfig();
fn();
