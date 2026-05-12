"use client";
import { useEffect, useState } from "react";
import {
  DEFAULT_FLAGS,
  FLAG_META,
  type FlagKey,
  type FreerdpFlags,
  type PublicConnection,
} from "./types";

type Props = {
  initial?: PublicConnection | null;
  onClose: () => void;
  onSaved: () => void;
};

export function ConnectionForm({ initial, onClose, onSaved }: Props) {
  const editing = !!initial;
  const [name, setName] = useState(initial?.name ?? "");
  const [host, setHost] = useState(initial?.host ?? "");
  const [username, setUsername] = useState(initial?.username ?? "");
  const [domain, setDomain] = useState(initial?.domain ?? "");
  const [password, setPassword] = useState("");
  const [extraArgs, setExtraArgs] = useState((initial?.extraArgs ?? []).join(" "));
  const [flags, setFlags] = useState<FreerdpFlags>(
    initial?.flags ?? { ...DEFAULT_FLAGS },
  );

  function toggleFlag(key: FlagKey) {
    setFlags((f) => ({ ...f, [key]: !f[key] }));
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
    setBusy(true);
    const body = {
      name: name.trim(),
      host: host.trim(),
      username: username.trim(),
      domain,
      password,
      flags,
      extraArgs: extraArgs.split(/\s+/).filter(Boolean),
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={submit}
        className="w-full max-w-lg space-y-3 rounded-2xl border border-white/10 bg-zinc-950 p-6 shadow-2xl"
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

        <div className="grid grid-cols-2 gap-3">
          <Field label="Display name" required>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
              placeholder="Personal PC"
              autoFocus
            />
          </Field>
          <Field label="Host (/v:)" required>
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              className={inputCls}
              placeholder="personal"
            />
          </Field>
          <Field label="Username (/u:)" required>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={inputCls}
              placeholder="Remote"
            />
          </Field>
          <Field label="Domain (/d:)">
            <input
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className={inputCls}
              placeholder="(blank for workgroup)"
            />
          </Field>
          <Field
            label={editing ? "New password (leave blank to keep)" : "Password (/p:)"}
            required={!editing}
            colSpan={2}
          >
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputCls}
              placeholder={editing ? "•••••• (unchanged)" : ""}
            />
          </Field>
          <Field label="Extra flags" colSpan={2}>
            <input
              value={extraArgs}
              onChange={(e) => setExtraArgs(e.target.value)}
              className={inputCls}
              placeholder="/cert:ignore /size:1920x1080"
            />
          </Field>
        </div>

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
    <label className={`block ${colSpan === 2 ? "col-span-2" : ""}`}>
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
