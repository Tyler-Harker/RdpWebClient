import { existsSync } from "node:fs";
import path from "node:path";

export type TerminalSpec = {
  name: string;
  argv: (inner: string[]) => string[];
};

const TERMINALS: TerminalSpec[] = [
  { name: "alacritty", argv: (inner) => ["-e", ...inner] },
  { name: "kitty", argv: (inner) => inner },
  { name: "ghostty", argv: (inner) => ["-e", ...inner] },
  { name: "foot", argv: (inner) => ["-e", ...inner] },
  { name: "wezterm", argv: (inner) => ["start", "--", ...inner] },
  { name: "gnome-terminal", argv: (inner) => ["--", ...inner] },
  { name: "konsole", argv: (inner) => ["-e", ...inner] },
  { name: "xfce4-terminal", argv: (inner) => ["-x", ...inner] },
  { name: "xterm", argv: (inner) => ["-e", ...inner] },
];

function pathHas(bin: string): string | null {
  const PATH = process.env.PATH ?? "";
  for (const dir of PATH.split(":")) {
    if (!dir) continue;
    const full = path.join(dir, bin);
    if (existsSync(full)) return full;
  }
  return null;
}

export function findTerminal(): TerminalSpec | null {
  const override = process.env.RDP_CLIENT_TERMINAL;
  if (override) {
    const found = TERMINALS.find((t) => t.name === override);
    if (found && pathHas(found.name)) return found;
  }
  for (const t of TERMINALS) {
    if (pathHas(t.name)) return t;
  }
  return null;
}

const SSH_SCRIPT = `set -u
RDP_ASKPASS=""
cleanup() { [ -n "$RDP_ASKPASS" ] && rm -f "$RDP_ASKPASS"; }
trap cleanup EXIT INT TERM HUP

if [ -n "\${SSH_PASSWORD:-}" ]; then
  RDP_ASKPASS=$(mktemp -t rdp-askpass.XXXXXX 2>/dev/null) || RDP_ASKPASS=""
  if [ -n "$RDP_ASKPASS" ]; then
    chmod 700 "$RDP_ASKPASS"
    cat > "$RDP_ASKPASS" <<'ASKPASS_EOF'
#!/bin/sh
printf '%s\\n' "$SSH_PASSWORD"
ASKPASS_EOF
    export SSH_ASKPASS="$RDP_ASKPASS"
    export SSH_ASKPASS_REQUIRE=force
  fi
fi

ssh -tt -o ConnectTimeout=10 -p "$SSH_PORT" "$@" -l "$SSH_USER" "$SSH_HOST"
ec=$?
printf '\\n[ssh session ended with code %s — press Enter to close]\\n' "$ec"
read -r _ || true
`;

export function buildSshInnerArgv(extraArgs: string[] = []): string[] {
  return ["bash", "-lc", SSH_SCRIPT, "rdp-client-ssh", ...extraArgs];
}
