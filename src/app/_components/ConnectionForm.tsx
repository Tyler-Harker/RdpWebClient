"use client";
import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_FLAGS,
  FLAG_META,
  type ConnectionKind,
  type FlagKey,
  type FreerdpFlags,
  type HostInfo,
  type PublicConnection,
  type UsbDevice,
  type UsbHelperStatus,
} from "./types";

type Props = {
  initial?: PublicConnection | null;
  onClose: () => void;
  onSaved: () => void;
};

export function ConnectionForm({ initial, onClose, onSaved }: Props) {
  const editing = !!initial;
  const [kind, setKind] = useState<ConnectionKind>(initial?.kind ?? "rdp");
  const [name, setName] = useState(initial?.name ?? "");
  const [host, setHost] = useState(initial?.host ?? "");
  const [username, setUsername] = useState(initial?.username ?? "");
  const [domain, setDomain] = useState(initial?.domain ?? "");
  const [password, setPassword] = useState("");
  const [port, setPort] = useState<string>(
    initial?.port != null ? String(initial.port) : "22",
  );
  const [extraArgs, setExtraArgs] = useState((initial?.extraArgs ?? []).join(" "));
  const [flags, setFlags] = useState<FreerdpFlags>(
    initial?.flags ?? { ...DEFAULT_FLAGS },
  );
  const [usbDevices, setUsbDevices] = useState<string[]>(
    initial?.usbDevices ?? [],
  );
  const [cameraRedirect, setCameraRedirect] = useState<boolean>(
    initial?.cameraRedirect ?? false,
  );
  const [hostInfo, setHostInfo] = useState<HostInfo | null>(null);
  const [hostLoading, setHostLoading] = useState(false);
  const isSsh = kind === "ssh";

  const refreshHost = useCallback(async (forceRefresh = false) => {
    setHostLoading(true);
    try {
      const url = forceRefresh ? "/api/host/info?refresh=1" : "/api/host/info";
      const res = await fetch(url);
      if (res.ok) setHostInfo((await res.json()) as HostInfo);
    } finally {
      setHostLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isSsh) return;
    refreshHost();
  }, [refreshHost, isSsh]);

  function toggleFlag(key: FlagKey) {
    setFlags((f) => ({ ...f, [key]: !f[key] }));
  }

  function toggleUsb(id: string) {
    setUsbDevices((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id],
    );
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !host.trim() || !username.trim()) {
      setError("Name, host, and username are required.");
      return;
    }
    if (!editing && password.length === 0) {
      setError("Password is required when creating a connection.");
      return;
    }
    if (isSsh) {
      const p = Number(port);
      if (!Number.isFinite(p) || p <= 0 || p > 65535) {
        setError("Port must be a number between 1 and 65535.");
        return;
      }
    }
    setBusy(true);
    const body = isSsh
      ? {
          kind,
          name: name.trim(),
          host: host.trim(),
          username: username.trim(),
          domain: "",
          password,
          port: Number(port) || 22,
          extraArgs: extraArgs.split(/\s+/).filter(Boolean),
          flags: { ...DEFAULT_FLAGS },
          usbDevices: [],
          cameraRedirect: false,
        }
      : {
          kind,
          name: name.trim(),
          host: host.trim(),
          username: username.trim(),
          domain,
          password,
          flags,
          extraArgs: extraArgs.split(/\s+/).filter(Boolean),
          usbDevices,
          cameraRedirect,
        };
    const path = editing
      ? `/api/connections/${initial!.id}`
      : "/api/connections";
    const method = editing ? "PUT" : "POST";
    try {
      const res = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setError(j.error || "Save failed");
        setBusy(false);
        return;
      }
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-sm">
      <form
        onSubmit={submit}
        className="w-full max-w-lg max-h-[95dvh] overflow-y-auto space-y-3 rounded-2xl border border-white/10 bg-zinc-950 p-4 sm:p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {editing ? "Edit connection" : "New connection"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-sm opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>

        <div className="flex gap-2 rounded-lg border border-white/10 bg-white/[0.02] p-1">
          <KindButton
            active={kind === "rdp"}
            onClick={() => setKind("rdp")}
            label="RDP"
            sub="xfreerdp3"
          />
          <KindButton
            active={kind === "ssh"}
            onClick={() => setKind("ssh")}
            label="SSH"
            sub="terminal"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Display name" required>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
              placeholder="Personal PC"
              autoFocus
            />
          </Field>
          <Field label={isSsh ? "Host" : "Host (/v:)"} required>
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              className={inputCls}
              placeholder={isSsh ? "10.0.0.5 or server.lan" : "personal"}
            />
          </Field>
          <Field label={isSsh ? "Username" : "Username (/u:)"} required>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={inputCls}
              placeholder={isSsh ? "root" : "Remote"}
            />
          </Field>
          {isSsh ? (
            <Field label="Port">
              <input
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className={inputCls}
                placeholder="22"
                inputMode="numeric"
              />
            </Field>
          ) : (
            <Field label="Domain (/d:)">
              <input
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className={inputCls}
                placeholder="(blank for workgroup)"
              />
            </Field>
          )}
          <Field
            label={
              editing
                ? "New password (leave blank to keep)"
                : isSsh
                  ? "Password"
                  : "Password (/p:)"
            }
            required={!editing && !isSsh}
            colSpan={2}
          >
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputCls}
              placeholder={
                editing
                  ? "•••••• (unchanged)"
                  : isSsh
                    ? "(leave blank to use ssh keys / agent)"
                    : ""
              }
            />
          </Field>
          <Field label={isSsh ? "Extra ssh args" : "Extra flags"} colSpan={2}>
            <input
              value={extraArgs}
              onChange={(e) => setExtraArgs(e.target.value)}
              className={inputCls}
              placeholder={
                isSsh
                  ? "-i ~/.ssh/id_ed25519 -o ServerAliveInterval=30"
                  : "/cert:ignore /size:1920x1080"
              }
            />
          </Field>
        </div>

        {!isSsh ? (
        <fieldset className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-3">
          <legend className="px-1 text-xs uppercase tracking-wide opacity-70">
            FreeRDP features
          </legend>
          <ul className="space-y-1.5">
            {FLAG_META.map((f) => (
              <li key={f.key} className="flex items-center gap-2">
                <input
                  id={`flag-${f.key}`}
                  type="checkbox"
                  checked={flags[f.key]}
                  onChange={() => toggleFlag(f.key)}
                  className="h-4 w-4"
                />
                <label
                  htmlFor={`flag-${f.key}`}
                  className="flex flex-1 cursor-pointer items-center gap-2 text-sm"
                >
                  <span>{f.label}</span>
                  <span className="font-mono text-[10px] opacity-50">
                    {f.arg}
                  </span>
                </label>
                <InfoIcon text={f.description} />
              </li>
            ))}
          </ul>
          <div className="mt-3 border-t border-white/5 pt-2 text-[11px] opacity-60">
            Password is always piped via{" "}
            <span className="font-mono">/from-stdin</span> (never on argv).
          </div>
        </fieldset>
        ) : null}

        {!isSsh ? (
        <DevicePassthrough
          hostInfo={hostInfo}
          loading={hostLoading}
          onRefresh={() => refreshHost(true)}
          selectedUsb={usbDevices}
          onToggleUsb={toggleUsb}
          cameraRedirect={cameraRedirect}
          onToggleCamera={() => setCameraRedirect((v) => !v)}
        />
        ) : (
          <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-3 text-[12px] leading-snug opacity-80">
            Launch opens a terminal emulator (alacritty/kitty/foot/gnome-terminal/…)
            running plain <span className="font-mono">ssh</span>. If a password is
            set, it's fed to ssh via{" "}
            <span className="font-mono">SSH_ASKPASS</span> (a one-shot helper
            script, chmod 700, removed on exit) — never on argv or stdin.
            Leave the password blank to use ssh keys / ssh-agent.
          </div>
        )}

        {error ? (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 px-3 py-2 text-sm hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-sky-500 px-3 py-2 text-sm font-medium text-black hover:bg-sky-400 disabled:opacity-60"
          >
            {busy ? "Saving…" : editing ? "Save" : "Create"}
          </button>
        </div>
      </form>
    </div>
  );
}

const inputCls =
  "mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm outline-none focus:border-sky-400";

function KindButton({
  active,
  onClick,
  label,
  sub,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  sub: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex-1 rounded-md px-3 py-1.5 text-sm transition ${
        active
          ? "bg-sky-500 text-black"
          : "text-zinc-300 hover:bg-white/5"
      }`}
    >
      <span className="font-medium">{label}</span>
      <span className={`ml-2 text-[10px] ${active ? "opacity-70" : "opacity-50"}`}>
        {sub}
      </span>
    </button>
  );
}

function Field({
  label,
  required,
  colSpan,
  children,
}: {
  label: string;
  required?: boolean;
  colSpan?: 2;
  children: React.ReactNode;
}) {
  return (
    <label className={`block ${colSpan === 2 ? "sm:col-span-2" : ""}`}>
      <span className="text-xs uppercase tracking-wide opacity-70">
        {label}
        {required ? " *" : ""}
      </span>
      {children}
    </label>
  );
}

function InfoIcon({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex">
      <span
        tabIndex={0}
        aria-label={text}
        className="grid h-4 w-4 cursor-help place-items-center rounded-full border border-white/20 text-[10px] leading-none opacity-60 hover:opacity-100"
      >
        i
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute right-0 top-5 z-10 hidden w-64 rounded-md border border-white/10 bg-zinc-900 px-3 py-2 text-[11px] leading-snug shadow-xl group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}

function deviceKindIcon(kind: UsbDevice["kind"]): string {
  switch (kind) {
    case "camera":
      return "📷";
    case "audio":
      return "🎤";
    case "input":
      return "⌨";
    case "storage":
      return "💾";
    default:
      return "🔌";
  }
}

function DevicePassthrough({
  hostInfo,
  loading,
  onRefresh,
  selectedUsb,
  onToggleUsb,
  cameraRedirect,
  onToggleCamera,
}: {
  hostInfo: HostInfo | null;
  loading: boolean;
  onRefresh: () => void;
  selectedUsb: string[];
  onToggleUsb: (id: string) => void;
  cameraRedirect: boolean;
  onToggleCamera: () => void;
}) {
  const f = hostInfo?.freerdp;
  const devices = hostInfo?.usbDevices ?? [];
  const cameras = devices.filter((d) => d.kind === "camera");
  const others = devices.filter((d) => d.kind !== "camera");

  return (
    <fieldset className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-3">
      <legend className="px-1 text-xs uppercase tracking-wide opacity-70">
        Device passthrough
      </legend>

      <FreerdpCapabilityBanner f={f} loading={loading} />

      <div className="mt-3 flex items-center justify-between">
        <div className="text-xs font-semibold uppercase tracking-wide opacity-70">
          USB devices ({devices.length})
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="rounded border border-white/10 px-2 py-0.5 text-[11px] hover:bg-white/5 disabled:opacity-50"
        >
          {loading ? "Scanning…" : "Refresh"}
        </button>
      </div>

      {cameras.length > 0 ? (
        <DeviceGroup
          title="Cameras"
          devices={cameras}
          selected={selectedUsb}
          onToggle={onToggleUsb}
        />
      ) : null}
      {others.length > 0 ? (
        <DeviceGroup
          title="Other"
          devices={others}
          selected={selectedUsb}
          onToggle={onToggleUsb}
        />
      ) : null}
      {devices.length === 0 && !loading ? (
        <div className="mt-2 text-[12px] opacity-60">
          No USB devices detected. (On Linux, the server reads{" "}
          <span className="font-mono">/sys/bus/usb/devices</span>.)
        </div>
      ) : null}

      {selectedUsb.length > 0 ? (
        <UsbAccessPanel
          selectedIds={selectedUsb}
          devices={devices}
          helper={hostInfo?.usbHelper}
          onRefresh={onRefresh}
        />
      ) : null}

      <label className="mt-3 flex items-start gap-2 border-t border-white/5 pt-3 text-sm">
        <input
          type="checkbox"
          checked={cameraRedirect}
          onChange={onToggleCamera}
          className="mt-0.5 h-4 w-4"
        />
        <span className="flex-1">
          <span className="font-medium">Camera redirection (RDPECAM)</span>
          <span className="ml-2 font-mono text-[10px] opacity-50">
            /dvc:rdpecam
          </span>
          <div className="mt-0.5 text-[11px] leading-snug opacity-60">
            Streams the camera over RDP as a video channel (Windows 11+ on
            the remote required). Lower bandwidth than USB passthrough and
            keeps the camera available locally, but server support is
            spottier. Try this first; fall back to USB if it doesn't work.
          </div>
        </span>
      </label>
    </fieldset>
  );
}

function FreerdpCapabilityBanner({
  f,
  loading,
}: {
  f: HostInfo["freerdp"] | undefined;
  loading: boolean;
}) {
  if (!f) {
    return (
      <div className="rounded-md border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] opacity-70">
        {loading ? "Probing FreeRDP…" : "FreeRDP capabilities unknown."}
      </div>
    );
  }
  const usbOK = f.channels.urbdrc;
  const camOK = f.channels.rdpecam;
  const allOK = usbOK && camOK;
  const noneOK = !usbOK && !camOK;
  const bgClass = noneOK
    ? "border-red-500/40 bg-red-500/10 text-red-200"
    : allOK
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
      : "border-amber-500/30 bg-amber-500/10 text-amber-200";
  return (
    <div
      className={`rounded-md border px-2.5 py-1.5 text-[11px] leading-snug ${bgClass}`}
    >
      <div className="font-medium">
        FreeRDP {f.version ?? "?"} on {f.binPath ?? "(not found)"}
      </div>
      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono">
        <span>USB redirection: {usbOK ? "✓ urbdrc" : "✗ urbdrc missing"}</span>
        <span>Camera (RDPECAM): {camOK ? "✓ rdpecam" : "✗ rdpecam missing"}</span>
      </div>
      {noneOK ? (
        <div className="mt-1 opacity-80">
          Your FreeRDP build doesn't include these channels — selections will
          be saved but won't take effect until you upgrade FreeRDP.
        </div>
      ) : null}
    </div>
  );
}

function DeviceGroup({
  title,
  devices,
  selected,
  onToggle,
}: {
  title: string;
  devices: UsbDevice[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <div className="mt-2">
      <div className="text-[10px] uppercase tracking-wide opacity-50">
        {title}
      </div>
      <ul className="mt-1 space-y-1">
        {devices.map((d) => {
          const isSelected = selected.includes(d.id);
          return (
            <li key={`${d.bus}-${d.address}-${d.id}`}>
              <label className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 rounded border border-transparent px-1.5 py-1 text-sm hover:border-white/10 hover:bg-white/[0.03]">
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => onToggle(d.id)}
                  className="h-4 w-4"
                />
                <span className="text-base leading-none">
                  {deviceKindIcon(d.kind)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {d.product ?? d.vendor ?? "Unknown device"}
                  {d.vendor && d.product ? (
                    <span className="ml-1 opacity-50">— {d.vendor}</span>
                  ) : null}
                </span>
                <AccessBadge device={d} highlight={isSelected} />
                <span className="basis-full pl-7 font-mono text-[10px] opacity-50 sm:basis-auto sm:pl-0">
                  {d.id} · bus {d.bus}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AccessBadge({
  device,
  highlight,
}: {
  device: UsbDevice;
  highlight: boolean;
}) {
  if (device.redirectReady) {
    return (
      <span
        title="Device and hub are accessible. udev rule is in effect."
        className={`rounded-full px-1.5 py-0.5 text-[10px] ${
          highlight
            ? "bg-emerald-500/30 text-emerald-200"
            : "bg-emerald-500/15 text-emerald-300"
        }`}
      >
        ✓ ready
      </span>
    );
  }
  const missing: string[] = [];
  if (!device.deviceAccessible) missing.push("device");
  if (!device.hubAccessible) missing.push("hub");
  return (
    <span
      title={`Not yet accessible: ${missing.join(" + ")}. Install the udev rule and replug.`}
      className={`rounded-full px-1.5 py-0.5 text-[10px] ${
        highlight
          ? "bg-amber-500/30 text-amber-200"
          : "bg-zinc-700/40 text-zinc-300"
      }`}
    >
      ✗ {missing.join("+")}
    </span>
  );
}

function UsbAccessPanel({
  selectedIds,
  devices,
  helper,
  onRefresh,
}: {
  selectedIds: string[];
  devices: UsbDevice[];
  helper: UsbHelperStatus | undefined;
  onRefresh: () => void;
}) {
  const [granting, setGranting] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function grant(id: string) {
    setGranting((g) => ({ ...g, [id]: true }));
    setErrors((e) => {
      const { [id]: _drop, ...rest } = e;
      void _drop;
      return rest;
    });
    try {
      const res = await fetch("/api/host/usb-grant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as {
          error?: string;
          reason?: string;
          stderr?: string;
        };
        setErrors((e) => ({
          ...e,
          [id]: j.stderr?.trim() || j.reason || j.error || "Grant failed",
        }));
      }
    } catch (err) {
      setErrors((e) => ({ ...e, [id]: (err as Error).message }));
    } finally {
      setGranting((g) => ({ ...g, [id]: false }));
      onRefresh();
    }
  }

  async function grantMany(ids: string[]) {
    for (const id of ids) {
      // eslint-disable-next-line no-await-in-loop
      await grant(id);
    }
  }
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const selected = devices.filter((d) => selectedIds.includes(d.id));
  const blocked = selected.filter((d) => !d.redirectReady);
  const allReady = selected.length > 0 && blocked.length === 0;
  const ready = selected.filter((d) => d.redirectReady);

  const deviceLines = selectedIds
    .filter((id) => /^[0-9a-f]{4}:[0-9a-f]{4}$/i.test(id))
    .map((id) => {
      const [vid, pid] = id.split(":");
      return `SUBSYSTEM=="usb", ATTR{idVendor}=="${vid}", ATTR{idProduct}=="${pid}", TAG+="uaccess"`;
    });
  const hubLine = `SUBSYSTEM=="usb", DRIVER=="hub", TAG+="uaccess"`;
  const rules = [...deviceLines, "# urbdrc needs hub access too:", hubLine].join("\n");
  const filename = "/etc/udev/rules.d/70-rdp-client.rules";
  const cmd = `sudo tee ${filename} <<'EOF'\n${rules}\nEOF\nsudo udevadm control --reload && sudo udevadm trigger`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  if (allReady) {
    return (
      <div className="mt-3 flex items-center justify-between rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] leading-snug text-emerald-200">
        <span>
          ✓ All selected USB devices are accessible
          {ready.length > 1 ? ` (${ready.length} devices)` : ""}.
          urbdrc will be able to claim them at launch.
        </span>
        <button
          type="button"
          onClick={onRefresh}
          className="shrink-0 rounded border border-emerald-500/30 px-1.5 py-0.5 text-[10px] hover:bg-emerald-500/10"
        >
          Recheck
        </button>
      </div>
    );
  }

  const helperCallable = helper?.callable === true;
  const blockedIds = blocked.map((b) => b.id);
  const anyGranting = blockedIds.some((id) => granting[id]);

  return (
    <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] leading-snug text-amber-200">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="font-medium">
            {blocked.length === selected.length
              ? `USB redirect blocked (${blocked.length})`
              : `${blocked.length} of ${selected.length} device(s) blocked`}
          </span>
          <div className="mt-0.5 opacity-80">
            libusb can't open the device node or parent hub.
            {helperCallable ? (
              <>
                {" "}Click <strong>Grant access</strong> to apply the udev rule
                and ACLs automatically.
              </>
            ) : (
              <>
                {" "}Run the one-time helper installer to enable one-click
                grants below.
              </>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-1">
          {helperCallable ? (
            <button
              type="button"
              onClick={() => grantMany(blockedIds)}
              disabled={anyGranting || blockedIds.length === 0}
              className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
            >
              {anyGranting ? "Granting…" : `Grant access (${blockedIds.length})`}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="rounded border border-amber-500/30 px-1.5 py-0.5 text-[10px] hover:bg-amber-500/10"
            >
              {open ? "Hide" : "Show manual fix"}
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="rounded border border-amber-500/30 px-1.5 py-0.5 text-[10px] hover:bg-amber-500/10"
          >
            Recheck
          </button>
        </div>
      </div>

      {blocked.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {blocked.map((d) => {
            const err = errors[d.id];
            const isGranting = granting[d.id];
            return (
              <li
                key={d.id}
                className="flex items-center justify-between rounded bg-black/20 px-2 py-1"
              >
                <span className="flex-1 truncate">
                  <span className="font-mono text-[10px] opacity-60">
                    {d.id}
                  </span>{" "}
                  {d.product ?? d.vendor ?? "Unknown"}
                  {err ? (
                    <span className="ml-2 text-red-300">— {err}</span>
                  ) : null}
                </span>
                {helperCallable ? (
                  <button
                    type="button"
                    onClick={() => grant(d.id)}
                    disabled={isGranting}
                    className="shrink-0 rounded border border-emerald-500/40 px-1.5 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-500/15 disabled:opacity-60"
                  >
                    {isGranting ? "…" : "Grant"}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {!helperCallable ? (
        <div className="mt-2 rounded border border-amber-500/20 bg-black/20 p-2 text-[11px]">
          <div className="font-medium">
            One-time helper install (enables one-click grants):
          </div>
          <pre className="mt-1 overflow-x-auto rounded bg-black/40 p-1.5 font-mono text-[11px]">
{`sudo bash scripts/install-usb-helper.sh
# or: npm run usb-helper:install`}
          </pre>
          <div className="mt-1 opacity-70">
            Installs <span className="font-mono">/usr/local/bin/rdp-client-usb-grant</span>{" "}
            (root-owned) plus a passwordless sudoers entry scoped to that one
            binary for your user. Status:{" "}
            <span className="font-mono">
              {helper?.installed ? "helper present but not callable" : "not installed"}
            </span>
            {helper?.reason ? ` — ${helper.reason}` : ""}.
          </div>
        </div>
      ) : null}

      {open && !helperCallable ? (
        <div className="mt-2 space-y-2">
          <div className="opacity-80">
            Or skip the helper and run this directly:
          </div>
          <pre className="overflow-x-auto rounded bg-black/50 p-2 font-mono text-[11px] leading-relaxed">
            {cmd}
          </pre>
          <div className="flex items-center justify-between">
            <span className="opacity-60">
              Replug each device after running.
            </span>
            <button
              type="button"
              onClick={copy}
              className="shrink-0 rounded border border-amber-500/30 px-2 py-0.5 text-[11px] hover:bg-amber-500/10"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
