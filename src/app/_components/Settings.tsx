"use client";
import { useEffect, useState } from "react";
import type { Protection } from "./types";

type View = "menu" | "add" | "change" | "remove";

type Props = {
  protection: Protection;
  onClose: () => void;
  onChanged: () => void;
};

export function Settings({ protection, onClose, onChanged }: Props) {
  const [view, setView] = useState<View>("menu");

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (view !== "menu") setView("menu");
        else onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, onClose]);

  return (
    <ModalShell onClose={onClose} title="Settings">
      {view === "menu" ? (
        <MenuView
          protection={protection}
          onAdd={() => setView("add")}
          onChange={() => setView("change")}
          onRemove={() => setView("remove")}
        />
      ) : null}
      {view === "add" ? (
        <AddPassphrase
          onCancel={() => setView("menu")}
          onDone={() => {
            onChanged();
            onClose();
          }}
        />
      ) : null}
      {view === "change" ? (
        <ChangePassphrase
          onCancel={() => setView("menu")}
          onDone={() => {
            onChanged();
            onClose();
          }}
        />
      ) : null}
      {view === "remove" ? (
        <RemovePassphrase
          onCancel={() => setView("menu")}
          onDone={() => {
            onChanged();
            onClose();
          }}
        />
      ) : null}
    </ModalShell>
  );
}

function MenuView({
  protection,
  onAdd,
  onChange,
  onRemove,
}: {
  protection: Protection;
  onAdd: () => void;
  onChange: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium">Master passphrase</div>
            <div className="mt-0.5 text-[12px] opacity-70">
              {protection === "passphrase" ? (
                <>
                  Enabled. Passwords are encrypted at rest with AES-256-GCM,
                  key derived via scrypt.
                </>
              ) : (
                <>
                  Disabled. Passwords are stored in plaintext (file
                  permissions only).
                </>
              )}
            </div>
          </div>
          <StatusPill protection={protection} />
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {protection === "none" ? (
            <button onClick={onAdd} className={primaryBtn}>
              Add a passphrase
            </button>
          ) : (
            <>
              <button onClick={onChange} className={secondaryBtn}>
                Change passphrase
              </button>
              <button onClick={onRemove} className={dangerBtn}>
                Remove passphrase
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function AddPassphrase({
  onCancel,
  onDone,
}: {
  onCancel: () => void;
  onDone: () => void;
}) {
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (pass.length < 8) return setError("Passphrase must be ≥ 8 characters.");
    if (pass !== confirm) return setError("Passphrases do not match.");
    setBusy(true);
    const res = await fetch("/api/auth/passphrase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "add", passphrase: pass }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setError(j.error || "Failed");
      setBusy(false);
      return;
    }
    onDone();
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm opacity-80">
        Choose a master passphrase. All existing passwords will be re-encrypted
        under the new key.
      </p>
      <PassField label="Passphrase" value={pass} onChange={setPass} autoFocus />
      <PassField label="Confirm" value={confirm} onChange={setConfirm} />
      {error ? <ErrorBox>{error}</ErrorBox> : null}
      <Actions
        onCancel={onCancel}
        submitLabel={busy ? "Adding…" : "Add passphrase"}
        disabled={busy}
      />
    </form>
  );
}

function ChangePassphrase({
  onCancel,
  onDone,
}: {
  onCancel: () => void;
  onDone: () => void;
}) {
  const [current, setCurrent] = useState("");
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (pass.length < 8) return setError("New passphrase must be ≥ 8 characters.");
    if (pass !== confirm) return setError("New passphrases do not match.");
    setBusy(true);
    const res = await fetch("/api/auth/passphrase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "change",
        currentPassphrase: current,
        passphrase: pass,
      }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setError(j.error || "Failed");
      setBusy(false);
      return;
    }
    onDone();
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm opacity-80">
        Enter your current passphrase, then choose a new one.
      </p>
      <PassField
        label="Current passphrase"
        value={current}
        onChange={setCurrent}
        autoFocus
      />
      <PassField label="New passphrase" value={pass} onChange={setPass} />
      <PassField label="Confirm new" value={confirm} onChange={setConfirm} />
      {error ? <ErrorBox>{error}</ErrorBox> : null}
      <Actions
        onCancel={onCancel}
        submitLabel={busy ? "Changing…" : "Change passphrase"}
        disabled={busy}
      />
    </form>
  );
}

function RemovePassphrase({
  onCancel,
  onDone,
}: {
  onCancel: () => void;
  onDone: () => void;
}) {
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit = confirmText === "REMOVE";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!canSubmit) {
      setError('Type REMOVE (all caps) to confirm.');
      return;
    }
    setBusy(true);
    const res = await fetch("/api/auth/passphrase?confirm=REMOVE", {
      method: "DELETE",
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setError(j.error || "Failed");
      setBusy(false);
      return;
    }
    onDone();
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-red-300">
          <span className="text-base">⚠</span>
          <span>This is destructive and reduces security.</span>
        </div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px] leading-snug text-red-200/90">
          <li>
            Every saved RDP password will be decrypted and rewritten as{" "}
            <span className="font-mono">plaintext</span> in{" "}
            <span className="font-mono">data/store.json</span>.
          </li>
          <li>
            File permissions (chmod&nbsp;600) become the only thing protecting
            them. Anyone who can read your home directory can read every
            password.
          </li>
          <li>
            Backup software, sync clients (Dropbox/iCloud/etc.), and any
            process running as you can see the plaintext.
          </li>
          <li>
            If <span className="font-mono">store.json</span> is exfiltrated,
            the attacker gets every credential immediately — no cracking
            required.
          </li>
        </ul>
        <div className="mt-2 text-[12px] text-red-200/90">
          You can re-add a passphrase later (Settings → Add a passphrase) to
          re-encrypt everything.
        </div>
      </div>

      <label className="block">
        <span className="text-xs uppercase tracking-wide opacity-70">
          Type <span className="font-mono">REMOVE</span> to confirm
        </span>
        <input
          autoFocus
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          className={inputCls}
          placeholder="REMOVE"
        />
      </label>

      {error ? <ErrorBox>{error}</ErrorBox> : null}

      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} className={secondaryBtn}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !canSubmit}
          className={`${dangerBtn} disabled:opacity-50`}
        >
          {busy ? "Removing…" : "Remove passphrase"}
        </button>
      </div>
    </form>
  );
}

function StatusPill({ protection }: { protection: Protection }) {
  if (protection === "passphrase") {
    return (
      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-300">
        ✓ enabled
      </span>
    );
  }
  return (
    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300">
      ✕ disabled
    </span>
  );
}

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg max-h-[95dvh] overflow-y-auto space-y-3 rounded-2xl border border-white/10 bg-zinc-950 p-4 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-sm opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PassField({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-wide opacity-70">
        {label}
      </span>
      <input
        type="password"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputCls}
      />
    </label>
  );
}

function Actions({
  onCancel,
  submitLabel,
  disabled,
}: {
  onCancel: () => void;
  submitLabel: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <button type="button" onClick={onCancel} className={secondaryBtn}>
        Cancel
      </button>
      <button type="submit" disabled={disabled} className={primaryBtn}>
        {submitLabel}
      </button>
    </div>
  );
}

function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
      {children}
    </div>
  );
}

const inputCls =
  "mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm outline-none focus:border-sky-400";
const primaryBtn =
  "rounded-lg bg-sky-500 px-3 py-2 text-sm font-medium text-black hover:bg-sky-400 disabled:opacity-60";
const secondaryBtn =
  "rounded-lg border border-white/10 px-3 py-2 text-sm hover:bg-white/5";
const dangerBtn =
  "rounded-lg bg-red-500 px-3 py-2 text-sm font-medium text-white hover:bg-red-400";
