# RDP Client

A local Next.js / PWA front-end for managing `xfreerdp3` connections. Saved
connections live in a JSON file on disk (`data/store.json`), optionally
encrypted with a master passphrase. Launching a connection spawns
`xfreerdp3` and streams its stdout/stderr back to the browser over SSE.

## How to Install as a Service

The installer runs cross-platform (Linux systemd / macOS launchd / Windows
Scheduled Task), builds the production bundle, and registers a system-wide
service that auto-starts on boot.

```bash
git clone https://github.com/Tyler-Harker/RdpWebClient RdpClient
cd RdpClient
npm ci
npm run service:install
```

You'll be prompted for the port (default `3000`) and bind address (default
`127.0.0.1`). Hit Enter to accept defaults. The installer will offer to save
your answers to `.env.local` so `npm run dev` / `npm run start` use the same
port.

After install:

```bash
npm run service:status   # is it running?
npm run service:logs     # tail journalctl / launchctl / scheduled-task log
npm run service:restart  # apply code changes after `npm run build`
npm run service:stop
npm run service:start
npm run service:uninstall
```

### Non-interactive install

```bash
# Skip prompts entirely, use the defaults / env / CLI flags
npm run service:install -- --yes
npm run service:install -- --port 5000 --host 127.0.0.1 --yes
RDP_PORT=5000 npm run service:install -- --yes
```

Port/host resolution precedence (first wins): `--port`/`--host` → interactive
answer → `RDP_PORT`/`RDP_HOST` env → `PORT`/`HOSTNAME` in `.env.local` →
defaults `3000` / `127.0.0.1`.

### Platform notes

| Platform | Unit/file installed |
|----------|--------------------|
| Linux    | `/etc/systemd/system/rdp-client.service` (system unit, runs as installing user) |
| macOS    | `/Library/LaunchDaemons/com.rdpclient.rdp-client.plist` |
| Windows  | Scheduled Task `RdpClient`, runs at startup as SYSTEM. Helper script in `C:\ProgramData\RdpClient\` |

The Linux service unit pins absolute paths to `node` and `npm` at install
time. If you swap node versions (e.g. via `mise` / `nvm`), re-run
`npm run service:install` to refresh the unit.

### Re-deploying after code changes

`service:restart` only bounces the process — it does **not** rebuild. Either:

```bash
npm run build && npm run service:restart
# or
npm run service:install -- --yes   # rebuilds, re-registers, restarts
```

### Wayland / X11 gotcha (Linux)

A system service doesn't inherit `WAYLAND_DISPLAY` / `DISPLAY` /
`XAUTHORITY` from your GUI session. The launch code detects them from
`/run/user/$UID/` and `/tmp/.X11-unix/` at spawn time, so xfreerdp3 has a
surface to draw on. Each session log starts with an `env: …` line showing
what was detected — if that line is empty, the GUI session isn't reachable
from the server's user context.

## Development

```bash
npm run dev
```

Visit `http://localhost:3000` (or whatever `PORT` resolves to). Both
`npm run dev` and `npm run start` load `.env.local` before binding, so
setting `PORT=5000` there is enough.

## Master passphrase

On first visit you'll choose between:

- **Master passphrase** (recommended) — passwords are encrypted at rest with
  AES-256-GCM, key derived via scrypt (N=2^14). You'll re-enter it when the
  server restarts.
- **No passphrase** — passwords are stored as plaintext in `data/store.json`.
  File permissions (`0600`) are the only protection. Fine on a trusted
  single-user machine; risky everywhere else.

You can switch later via the ⚙ Settings dialog: add, change, or remove the
passphrase. Removing requires typing `REMOVE` (all caps) into a confirmation
field — the modal spells out the consequences.

## Connection flags

Each connection has individual checkboxes for the FreeRDP feature flags,
all checked by default:

| Flag                  | Arg                  | Description |
|-----------------------|----------------------|-------------|
| Dynamic resolution    | `/dynamic-resolution`| Resize remote desktop when window resizes |
| Clipboard             | `+clipboard`         | Two-way clipboard sync |
| Sound                 | `/sound`             | Audio from remote → local speakers |
| Microphone            | `/microphone`        | Local mic → remote |
| GFX (AVC444)          | `/gfx:avc444`        | H.264 4:4:4 codec |

Passwords are always passed via `/from-stdin` (never on `argv`), so they
don't appear in `ps` output or `/proc/<pid>/cmdline`. An extra-flags field
lets you pass arbitrary `xfreerdp3` arguments (e.g. `/cert:ignore`,
`/size:1920x1080`).

## Project layout

```
src/
  app/
    api/                # route handlers
      auth/             # status, setup, unlock, lock, passphrase (add/change/DELETE)
      connections/      # CRUD
      launch/           # POST → spawn xfreerdp3, returns sessionId
      sessions/         # list, kill/purge, SSE log stream
    _components/        # client components
    manifest.ts         # PWA manifest
  lib/
    crypto.ts           # AES-256-GCM + scrypt KDF
    keystore.ts         # in-memory key (cleared on lock)
    store.ts            # JSON store, encryption transitions
    sessions.ts         # xfreerdp3 spawning, log buffers, env detection
    paths.ts            # data dir constants
public/
  sw.js                 # service worker for offline app shell
  icon.svg              # PWA icon
scripts/
  install-service.mjs   # cross-platform service installer
  run-next.mjs          # loads .env.local before `next dev`/`next start`
data/                   # .gitignored — store.json lives here at runtime
```

## Requirements

- Node.js 20+ (this repo was built and tested on Node 25)
- `xfreerdp3` on `PATH` for launching connections
- Linux: a logged-in GUI session for xfreerdp3 to draw into
