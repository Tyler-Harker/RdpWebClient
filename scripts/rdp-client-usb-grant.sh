#!/bin/bash
# rdp-client-usb-grant — installed by the RDP Client at /usr/local/bin/.
# Runs as root via a tightly scoped sudoers entry.
#
# Purpose: grant the configured user access to a specific USB device
# (and its parent hub) so libusb / FreeRDP urbdrc can claim it.
#
# Usage:
#   rdp-client-usb-grant <vid:pid>
#   rdp-client-usb-grant --uninstall
#
# Side effects (all bounded to USB redirection):
#   * setfacl u:<USER>:rw on /dev/bus/usb/BUS/ADDR for each matching device
#   * setfacl u:<USER>:rw on /dev/bus/usb/BUS/001 (parent hub)
#   * appends a "uaccess" udev rule for that VID:PID to
#     /etc/udev/rules.d/70-rdp-client.rules, plus a single
#     DRIVER=="hub" line if not already present
#   * reloads udev rules

set -euo pipefail

RULES_FILE=/etc/udev/rules.d/70-rdp-client.rules
HUB_LINE='SUBSYSTEM=="usb", DRIVER=="hub", TAG+="uaccess"'

# The install user is baked in by the installer (see install-usb-helper.sh).
# Falls back to SUDO_USER if not present, never to root.
CONF_USER="${RDP_CLIENT_USER:-${SUDO_USER:-}}"
if [[ -z "$CONF_USER" || "$CONF_USER" == "root" ]]; then
    echo "RDP_CLIENT_USER not set and could not infer non-root user; refusing." >&2
    exit 1
fi
if ! id -u "$CONF_USER" >/dev/null 2>&1; then
    echo "User '$CONF_USER' does not exist; refusing." >&2
    exit 1
fi

uninstall() {
    rm -f "$RULES_FILE"
    rm -f /etc/sudoers.d/rdp-client-usb-grant
    udevadm control --reload || true
    udevadm trigger --type=devices --subsystem-match=usb --action=change || true
    echo "Removed $RULES_FILE and sudoers entry."
    exit 0
}

if [[ "${1:-}" == "--uninstall" ]]; then
    uninstall
fi

VID_PID="${1:-}"
if [[ ! "$VID_PID" =~ ^[0-9a-fA-F]{4}:[0-9a-fA-F]{4}$ ]]; then
    echo "Invalid VID:PID format (expected aaaa:bbbb): '$VID_PID'" >&2
    exit 2
fi
VID="${VID_PID%:*}"
PID="${VID_PID#*:}"
VID="${VID,,}"
PID="${PID,,}"

ensure_rules_file() {
    if [[ ! -f "$RULES_FILE" ]]; then
        umask 022
        printf "# Managed by rdp-client. Do not edit manually.\n%s\n" "$HUB_LINE" > "$RULES_FILE"
        chmod 0644 "$RULES_FILE"
        return
    fi
    if ! grep -q 'DRIVER=="hub"' "$RULES_FILE"; then
        printf "%s\n" "$HUB_LINE" >> "$RULES_FILE"
    fi
}

add_device_rule() {
    local needle="ATTR{idVendor}==\"$VID\""
    local product="ATTR{idProduct}==\"$PID\""
    if grep -F -q "$needle" "$RULES_FILE" && grep -F "$needle" "$RULES_FILE" | grep -F -q "$product"; then
        return
    fi
    printf 'SUBSYSTEM=="usb", ATTR{idVendor}=="%s", ATTR{idProduct}=="%s", TAG+="uaccess"\n' \
        "$VID" "$PID" >> "$RULES_FILE"
}

ensure_rules_file
add_device_rule
udevadm control --reload

found=0
shopt -s nullglob
for dev in /sys/bus/usb/devices/*/; do
    [[ -e "$dev/idVendor" ]] || continue
    cur_vid="$(<"$dev/idVendor")"
    cur_pid="$(<"$dev/idProduct")"
    [[ "$cur_vid" == "$VID" && "$cur_pid" == "$PID" ]] || continue
    busnum="$(<"$dev/busnum")"
    devnum="$(<"$dev/devnum")"
    bus=$(printf "%03d" "$busnum")
    addr=$(printf "%03d" "$devnum")
    devnode="/dev/bus/usb/$bus/$addr"
    hubnode="/dev/bus/usb/$bus/001"
    if [[ -e "$devnode" ]]; then
        setfacl -m "u:$CONF_USER:rw" "$devnode"
        echo "granted $CONF_USER → $devnode"
    fi
    if [[ -e "$hubnode" ]]; then
        setfacl -m "u:$CONF_USER:rw" "$hubnode"
        echo "granted $CONF_USER → $hubnode"
    fi
    found=1
done

# Also trigger udev events so other attached devices' ACLs refresh
udevadm trigger --type=devices --subsystem-match=usb --action=change >/dev/null 2>&1 || true

if [[ "$found" == "0" ]]; then
    echo "No currently-attached USB device matches $VID:$PID — udev rule was added, replug or rescan to apply." >&2
    exit 3
fi

echo "ok"
