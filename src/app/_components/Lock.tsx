"use client";
import { useState } from "react";
import type { Protection } from "./types";

type Props = {
  mode: "setup" | "unlock";
  onSuccess: () => void;
};

export function Lock({ mode, onSuccess }: Props) {
  if (mode === "unlock") return <UnlockForm onSuccess={onSuccess} />;
  return <SetupForm onSuccess={onSuccess} />;
}

function UnlockForm({ onSuccess }: { onSuccess: () => void }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (pass.length === 0) {
      setError("Enter your passphrase.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/auth/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passphrase: pass }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setError(j.error || "Failed");
      setBusy(false);
      return;
    }
    onSuccess();
  }

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6 shadow-2xl backdrop-blur"
      >
        <div>
          <h1 className="text-xl font-semibold">Unlock RDP Client</h1>
          <p className="mt-1 text-sm opacity-70">
            Enter your master passphrase to decrypt saved connections.
          </p>
        </div>
        <label className="block">
          <span className="text-xs uppercase tracking-wide opacity-70">
            Passphrase
          </span>
          <input
            type="password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            autoFocus
            className={inputCls}
          />
        </label>
        {error ? <ErrorBox>{error}</ErrorBox> : null}
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy ? "Unlocking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}

function SetupForm({ onSuccess }: { onSuccess: () => void }) {
  const [choice, setChoice] = useState<Protection>("passphrase");
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (choice === "passphrase") {
      if (pass.length < 8) {
        setError("Passphrase must be at least 8 characters.");
        return;
      }
      if (pass !== confirm) {
        setError("Passphrases do not match.");
        return;
      }
    }
    setBusy(true);
    const res = await fetch("/api/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        choice === "passphrase"
          ? { mode: "passphrase", passphrase: pass }
          : { mode: "none" },
      ),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setError(j.error || "Setup failed");
      setBusy(false);
      return;
    }
    onSuccess();
  }

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-lg space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6 shadow-2xl backdrop-blur"
      >
        <div>
          <h1 className="text-xl font-semibold">First-time setup</h1>
          <p className="mt-1 text-sm opacity-70">
            Choose how RDP passwords are protected on disk. You can change
            this later in Settings.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <ChoiceCard
            selected={choice === "passphrase"}
            onClick={() => setChoice("passphrase")}
            title="Master passphrase"
            blurb="AES-256 + scrypt. You'll re-enter it after server restarts."
            recommended
          />
          <ChoiceCard
            selected={choice === "none"}
            onClick={() => setChoice("none")}
            title="No passphrase"
            blurb="Plaintext on disk, chmod 600. No unlock step. Anyone with file access can read passwords."
          />
        </div>

        {choice === "passphrase" ? (
          <div className="space-y-3">
            <label className="block">
              <span className="text-xs uppercase tracking-wide opacity-70">
                Passphrase
              </span>
              <input
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                className={inputCls}
                autoFocus
              />
            </label>
            <label className="block">
              <span className="text-xs uppercase tracking-wide opacity-70">
                Confirm
              </span>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={inputCls}
              />
            </label>
          </div>
        ) : (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] leading-snug text-amber-200">
            Heads-up: in this mode, anyone who can read your home directory
            can read every saved RDP password. Only choose this on a
            single-user machine you trust.
          </div>
        )}

        {error ? <ErrorBox>{error}</ErrorBox> : null}

        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy ? "Setting up…" : "Continue"}
        </button>
      </form>
    </div>
  );
}

function ChoiceCard({
  selected,
  onClick,
  title,
  blurb,
  recommended,
}: {
  selected: boolean;
  onClick: () => void;
  title: string;
  blurb: string;
  recommended?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left rounded-xl border p-3 transition ${
        selected
          ? "border-sky-400 bg-sky-500/10"
          : "border-white/10 bg-white/[0.02] hover:border-white/20"
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{title}</span>
        {recommended ? (
          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-sky-300">
            recommended
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-[12px] leading-snug opacity-70">{blurb}</p>
    </button>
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
  "mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 outline-none focus:border-sky-400";
const primaryBtn =
  "w-full rounded-lg bg-sky-500 px-3 py-2 font-medium text-black hover:bg-sky-400 disabled:opacity-60";
