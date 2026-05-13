#!/bin/bash
# One-time installer for the USB grant helper. Run with sudo.
#
# What it installs:
#   /usr/local/bin/rdp-client-usb-grant       (root:root 0755)
#   /etc/sudoers.d/rdp-client-usb-grant       (root:root 0440)
#   /etc/udev/rules.d/70-rdp-client.rules     (seed with hub rule)
#
# To remove: sudo /usr/local/bin/rdp-client-usb-grant --uninstall
#            and remove /usr/local/bin/rdp-client-usb-grant manually.

set -euo pipefail

if [[ "$EUID" -ne 0 ]]; then
    exec sudo -E "$0" "$@"
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SRC="$SCRIPT_DIR/rdp-client-usb-grant.sh"
DEST=/usr/local/bin/rdp-client-usb-grant
SUDOERS=/etc/sudoers.d/rdp-client-usb-grant

# Determine the install user (the human who triggered sudo)
INSTALL_USER="${SUDO_USER:-${USER:-}}"
if [[ -z "$INSTALL_USER" || "$INSTALL_USER" == "root" ]]; then
    echo "Could not determine non-root install user. Run as 'sudo ./install-usb-helper.sh' from your regular shell." >&2
    exit 1
fi

if [[ ! -f "$SRC" ]]; then
    echo "Missing $SRC" >&2
    exit 1
fi

install -m 0755 -o root -g root "$SRC" "$DEST"

# Sudoers entry: install user can run ONLY this exact path, no args restriction
# (the helper itself validates input).
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
cat > "$TMP" <<EOF
# Installed by rdp-client install-usb-helper.sh
Defaults!$DEST env_keep += "RDP_CLIENT_USER"
$INSTALL_USER ALL=(root) NOPASSWD: $DEST
EOF
# Validate via visudo before installing
if ! visudo -cf "$TMP" >/dev/null; then
    echo "Generated sudoers fragment failed visudo validation. Aborting." >&2
    exit 1
fi
install -m 0440 -o root -g root "$TMP" "$SUDOERS"

# Seed udev rules with the hub line (idempotent)
RULES_FILE=/etc/udev/rules.d/70-rdp-client.rules
HUB_LINE='SUBSYSTEM=="usb", DRIVER=="hub", TAG+="uaccess"'
if [[ ! -f "$RULES_FILE" ]]; then
    cat > "$RULES_FILE" <<EOF
# Managed by rdp-client. Per-device rules appended by rdp-client-usb-grant.
$HUB_LINE
EOF
    chmod 0644 "$RULES_FILE"
elif ! grep -q 'DRIVER=="hub"' "$RULES_FILE"; then
    printf "%s\n" "$HUB_LINE" >> "$RULES_FILE"
fi

udevadm control --reload
udevadm trigger --type=devices --subsystem-match=usb --action=change >/dev/null 2>&1 || true

echo
echo "Installed:"
echo "  $DEST   (root:root 0755)"
echo "  $SUDOERS   (root:root 0440)"
echo "  $RULES_FILE   (hub rule seeded)"
echo
echo "Grants in effect for user: $INSTALL_USER"
echo "From now on the RDP Client app can call 'sudo -n $DEST <VID:PID>' without prompting."
