"use client";
import { useCallback, useEffect, useState } from "react";
import { ConnectionForm } from "./ConnectionForm";
import { Lock } from "./Lock";
import { LogView, SessionsPanel } from "./Sessions";
import { Settings } from "./Settings";
import {
  FLAG_META,
  type AuthStatus,
  type Protection,
  type PublicConnection,
  type SessionInfo,
} from "./types";

type View = "loading" | "setup" | "unlock" | "ready";

export function App() {
  const [view, setView] = useState<View>("loading");
  const [protection, setProtection] = useState<Protection>("none");
  const [connections, setConnections] = useState<PublicConnection[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [editing, setEditing] = useState<PublicConnection | null | undefined>(
    undefined,
  );
  const [showSettings, setShowSettings] = useState(false);
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  };

  const refreshStatus = useCallback(async () => {
    const res = await fetch("/api/auth/status");
    const j = (await res.json()) as AuthStatus;
    setProtection(j.protection);
    if (!j.initialized) setView("setup");
    else if (!j.unlocked) setView("unlock");
    else setView("ready");
  }, []);

  const refreshConnections = useCallback(async () => {
    const res = await fetch("/api/connections");
    if (!res.ok) return;
    const j = (await res.json()) as { connections: PublicConnection[] };
    setConnections(j.connections);
  }, []);

  const refreshSessions = useCallback(async () => {
    const res = await fetch("/api/sessions");
    if (!res.ok) return;
    const j = (await res.json()) as { sessions: SessionInfo[] };
    setSessions(j.sessions);
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (view !== "ready") return;
    refreshConnections();
    refreshSessions();
    const t = setInterval(refreshSessions, 2000);
    return () => clearInterval(t);
  }, [view, refreshConnections, refreshSessions]);

  async function launch(c: PublicConnection) {
    const res = await fetch("/api/launch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ connectionId: c.id }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(j.error || "Launch failed");
      return;
    }
    const j = (await res.json()) as { session: SessionInfo };
    setSelectedSession(j.session.id);
    showToast(`Launched ${c.name}`);
    refreshSessions();
  }

  async function remove(c: PublicConnection) {
    if (!confirm(`Delete connection "${c.name}"?`)) return;
    const res = await fetch(`/api/connections/${c.id}`, { method: "DELETE" });
    if (res.ok) {
      refreshConnections();
      showToast("Deleted");
    } else {
      showToast("Delete failed");
    }
  }

  async function killSession(id: string) {
    await fetch(`/api/sessions/${id}`, { method: "DELETE" });
    refreshSessions();
  }
  async function forceKillSession(id: string) {
    await fetch(`/api/sessions/${id}?force=1`, { method: "DELETE" });
    refreshSessions();
  }
  async function purgeSession(id: string) {
    await fetch(`/api/sessions/${id}?purge=1`, { method: "DELETE" });
    if (selectedSession === id) setSelectedSession(null);
    refreshSessions();
  }

  async function lock() {
    await fetch("/api/auth/lock", { method: "POST" });
    setConnections([]);
    setSessions([]);
    setSelectedSession(null);
    refreshStatus();
  }

  if (view === "loading") {
    return (
      <div className="flex-1 flex items-center justify-center opacity-60">
        Loading…
      </div>
    );
  }
  if (view === "setup" || view === "unlock") {
    return <Lock mode={view} onSuccess={refreshStatus} />;
  }

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-3 sm:px-4">
        <div className="flex items-center gap-2">
          <div className="grid h-7 w-7 place-items-center rounded-md bg-sky-500/20 text-sky-300">
            ▢
          </div>
          <h1 className="text-base font-semibold">RDP Client</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setEditing(null)}
            className="rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-medium text-black hover:bg-sky-400"
          >
            + New<span className="hidden sm:inline"> connection</span>
          </button>
          {protection === "passphrase" ? (
            <button
              onClick={lock}
              className="rounded-lg border border-white/10 px-3 py-1.5 text-sm hover:bg-white/5"
              title="Lock"
            >
              Lock
            </button>
          ) : null}
          <button
            onClick={() => setShowSettings(true)}
            className="rounded-lg border border-white/10 px-2.5 py-1.5 text-sm hover:bg-white/5"
            title="Settings"
            aria-label="Settings"
          >
            ⚙
          </button>
        </div>
      </header>

      <main className="grid flex-1 grid-cols-1 lg:grid-cols-[1fr_360px] min-h-0">
        <section className="overflow-y-auto p-4">
          {connections.length === 0 ? (
            <div className="grid place-items-center rounded-2xl border border-dashed border-white/10 p-12 text-center">
              <div>
                <p className="text-lg font-medium">No connections yet</p>
                <p className="mt-1 text-sm opacity-60">
                  Add an RDP or SSH connection and launch it with one click.
                </p>
                <button
                  onClick={() => setEditing(null)}
                  className="mt-4 rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-medium text-black hover:bg-sky-400"
                >
                  + Add connection
                </button>
              </div>
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {connections.map((c) => (
                <li
                  key={c.id}
                  className="group rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-sky-400/40 hover:bg-white/[0.06]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-base font-semibold">
                          {c.name}
                        </h3>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                            c.kind === "ssh"
                              ? "bg-violet-500/20 text-violet-300"
                              : "bg-sky-500/20 text-sky-300"
                          }`}
                        >
                          {c.kind === "ssh" ? "SSH" : "RDP"}
                        </span>
                      </div>
                      <p className="truncate text-xs opacity-60">
                        {c.username}
                        {c.kind === "ssh"
                          ? `@${c.host}${c.port && c.port !== 22 ? `:${c.port}` : ""}`
                          : `${c.domain ? `@${c.domain}` : ""} → ${c.host}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 opacity-100 transition lg:opacity-0 lg:group-hover:opacity-100">
                      <IconBtn
                        title="Edit"
                        onClick={() => setEditing(c)}
                        label="Edit"
                      >
                        ✎
                      </IconBtn>
                      <IconBtn
                        title="Delete"
                        onClick={() => remove(c)}
                        label="Delete"
                      >
                        🗑
                      </IconBtn>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1 text-[10px]">
                    {c.kind === "ssh"
                      ? null
                      : FLAG_META.filter((f) => c.flags[f.key]).map((f) => (
                          <Tag key={f.key} title={f.description}>
                            {f.arg}
                          </Tag>
                        ))}
                    {c.extraArgs.map((a, i) => (
                      <Tag key={`x${i}`}>{a}</Tag>
                    ))}
                  </div>
                  <button
                    onClick={() => launch(c)}
                    className="mt-4 w-full rounded-lg bg-emerald-500/90 px-3 py-2 text-sm font-medium text-black hover:bg-emerald-400"
                  >
                    {c.kind === "ssh" ? "Open terminal" : "Launch"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="border-t border-white/10 lg:border-l lg:border-t-0 grid grid-rows-[auto_1fr] lg:grid-rows-1 lg:grid-cols-1 min-h-0">
          <div className="grid grid-rows-[minmax(120px,200px)_1fr] lg:grid-rows-[minmax(150px,260px)_1fr] min-h-0">
            <SessionsPanel
              sessions={sessions}
              selectedId={selectedSession}
              onSelect={setSelectedSession}
              onKill={killSession}
              onForceKill={forceKillSession}
              onPurge={purgeSession}
            />
            <div className="border-t border-white/10 min-h-0">
              {selectedSession ? (
                <LogView sessionId={selectedSession} />
              ) : (
                <div className="grid h-full place-items-center p-4 text-center text-sm opacity-50">
                  Select a session to view live logs.
                </div>
              )}
            </div>
          </div>
        </aside>
      </main>

      {editing !== undefined ? (
        <ConnectionForm
          initial={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            refreshConnections();
          }}
        />
      ) : null}

      {showSettings ? (
        <Settings
          protection={protection}
          onClose={() => setShowSettings(false)}
          onChanged={refreshStatus}
        />
      ) : null}

      {toast ? (
        <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-zinc-900 px-4 py-1.5 text-sm shadow-lg ring-1 ring-white/10">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

function Tag({
  children,
  title,
}: {
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className="rounded bg-white/10 px-1.5 py-0.5 font-mono opacity-80"
    >
      {children}
    </span>
  );
}

function IconBtn({
  children,
  onClick,
  title,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={label}
      className="rounded p-1 text-sm hover:bg-white/10"
    >
      {children}
    </button>
  );
}
