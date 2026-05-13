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

You'll be prompted for:
- **Port** (default `3000`)
- **Bind address** (default `127.0.0.1`)
- Whether to save those to `.env.local` so `npm run dev` / `npm run start`
  use them too
- (Linux only) Whether to also install the USB redirect helper, which
  enables one-click "Grant access" in the form for USB device passthrough.
  Default Y. Skip with `--no-usb-helper`.

The single sudo prompt at the start of `service:install` covers all the
privileged operations (systemd unit + USB helper) — you only type your
password once.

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
npm run service:install -- --yes --no-usb-helper     # service only, skip USB helper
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

### VAAPI / H.264 decode (Linux)

FreeRDP's `gfx:avc444` codec path uses libavcodec for H.264 decode. When
libavcodec picks a VAAPI hwaccel context and the system's VAAPI driver
can't actually decode the stream (common on NVIDIA Blackwell + nvidia
VAAPI shim, or some AMD/Intel combos), every frame fails with
`status=-38 Function not implemented` and the session screen freezes.

To avoid this, the launch code sets `LIBVA_DRIVER_NAME=""` in xfreerdp3's
env by default, forcing libavcodec to fall back to its software H.264
decoder (reliable, low CPU cost for RDP video).

If your VAAPI actually works and you want hardware decoding, set
`RDP_ENABLE_VAAPI=1` in the environment of the Next.js server (e.g. add
`RDP_ENABLE_VAAPI=1` to `.env.local`, or `Environment=RDP_ENABLE_VAAPI=1`
to the systemd unit).

### USB redirection permissions (Linux)

`/usb:id:VID:PID` uses libusb to claim the raw USB endpoint
(`/dev/bus/usb/BUS/DEV`) **and the parent hub** (`/dev/bus/usb/BUS/001`).
The kernel grants V4L2 access (for `/dev/video*`) to your active GUI
session via ACL, but **not** the raw USB endpoints — that's what `urbdrc`
needs. Without explicit permission you'll see `LIBUSB_ERROR_ACCESS` in the
session log and the device won't forward.

#### Recommended: install via `service:install`

`npm run service:install` installs the USB helper by default (you'll be
prompted, hit Enter to accept). If you've already installed the service
and want to add the helper separately:

```bash
npm run usb-helper:install
# or:
sudo bash scripts/install-usb-helper.sh
```

This installs:

- `/usr/local/bin/rdp-client-usb-grant` — root-owned helper (mode `0755`)
- `/etc/sudoers.d/rdp-client-usb-grant` — passwordless sudoers entry **scoped
  to that one binary** for the installing user
- `/etc/udev/rules.d/70-rdp-client.rules` — seeded with the
  `DRIVER=="hub"` line

After install, the connection form shows a **Grant access** button per
blocked device. Clicking it runs the helper via `sudo -n`, which:

1. Validates `VID:PID` strictly (`^[0-9a-f]{4}:[0-9a-f]{4}$`)
2. Appends the per-device `TAG+="uaccess"` line to the udev rule (if not
   already present)
3. Runs `setfacl u:<user>:rw` on the device node and its bus root hub for
   immediate access (no replug required)
4. Reloads udev rules and triggers a USB subsystem rescan

To uninstall: `npm run usb-helper:uninstall` removes the udev rule and
sudoers entry, then you can `sudo rm /usr/local/bin/rdp-client-usb-grant`.

#### Security model

- Helper only ever calls `setfacl` against `/dev/bus/usb/*` paths and
  appends `uaccess` lines to its own managed rules file
- Input validated by regex; no shell expansion
- Sudoers entry grants the user passwordless `sudo` for **exactly one
  binary path** — no wildcards, no arguments unrestricted (the helper
  itself does the validation)
- Net effect identical to what `uaccess` already grants the active session
  user; this just automates the per-device rule churn

#### Manual fallback (if you don't want the helper)

The form's "Show manual fix" panel still emits a `sudo tee`-style
one-liner you can run yourself.

#### Alternative: skip USB entirely

For webcams, **Camera redirection (RDPECAM)** uses V4L2 (already
permissioned via session ACL) instead of libusb, and leaves the camera
available locally too. Trade-off: RDPECAM needs Windows 11 / recent
Server on the remote side, and FreeRDP's `rdpecam-v4l` client is still
relatively new (occasional encoder restarts).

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
