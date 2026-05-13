"use client";
import { useEffect, useRef, useState } from "react";
import type { LogLine, SessionInfo } from "./types";

type Props = {
  sessions: SessionInfo[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onKill: (id: string) => void;
  onForceKill: (id: string) => void;
  onPurge: (id: string) => void;
};

export function SessionsPanel({
  sessions,
  selectedId,
  onSelect,
  onKill,
  onForceKill,
  onPurge,
}: Props) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide opacity-80">
          Sessions
        </h2>
        <span className="text-xs opacity-60">{sessions.length}</span>
      </div>
      <div className="flex-1 overflow-y-auto">
        {sessions.length === 0 ? (
          <div className="px-3 py-6 text-sm opacity-50">
            No sessions yet. Launch a connection to see logs here.
          </div>
        ) : (
          <ul>
            {sessions.map((s) => (
              <li
                key={s.id}
                className={`group flex items-start gap-2 border-b border-white/5 px-3 py-2 text-sm ${
                  selectedId === s.id ? "bg-sky-500/10" : "hover:bg-white/5"
                }`}
              >
                <button
                  onClick={() => onSelect(s.id === selectedId ? null : s.id)}
                  className="flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <Dot status={s.status} />
                    <span className="font-medium">{s.connectionName}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] opacity-60">
                    {s.pid ? `pid ${s.pid} · ` : ""}
                    {formatTime(s.startedAt)}
                    {s.status === "exited"
                      ? ` · exit ${s.exitCode ?? s.exitSignal ?? "?"}`
                      : ""}
                  </div>
                </button>
                {s.status === "running" ? (
                  <div className="flex items-center gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100">
                    <button
                      onClick={() => onKill(s.id)}
                      title="Send SIGTERM, auto-escalate to SIGKILL after 3s"
                      className="rounded px-1.5 py-0.5 text-xs hover:bg-red-500/20 hover:text-red-300"
                    >
                      kill
                    </button>
                    <button
                      onClick={() => {
                        if (confirm("Force-kill (SIGKILL) PID " + s.pid + "?")) {
                          onForceKill(s.id);
                        }
                      }}
                      title="Force SIGKILL now (no escalation wait)"
                      className="rounded px-1.5 py-0.5 text-xs hover:bg-red-500/30 hover:text-red-200"
                    >
                      force
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => onPurge(s.id)}
                    title="Remove"
                    className="rounded px-1.5 py-0.5 text-xs opacity-100 hover:bg-white/10 lg:opacity-0 lg:group-hover:opacity-100"
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Dot({ status }: { status: SessionInfo["status"] }) {
  return (
    <span
      className={`inline-block h-2 w-2 rounded-full ${
        status === "running" ? "bg-emerald-400 animate-pulse" : "bg-zinc-500"
      }`}
    />
  );
}

function formatTime(ms: number) {
  return new Date(ms).toLocaleTimeString();
}

type LogViewProps = {
  sessionId: string;
};

export function LogView({ sessionId }: LogViewProps) {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [connected, setConnected] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  useEffect(() => {
    setLines([]);
    setConnected(false);
    const es = new EventSource(`/api/sessions/${sessionId}/logs`);
    es.addEventListener("hello", () => setConnected(true));
    es.addEventListener("log", (e) => {
      try {
        const line = JSON.parse((e as MessageEvent).data) as LogLine;
        setLines((prev) => {
          const next = [...prev, line];
          if (next.length > 3000) next.splice(0, next.length - 3000);
          return next;
        });
      } catch {}
    });
    es.addEventListener("exit", () => {});
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, [sessionId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (stickRef.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  function onScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    const atBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight < 12;
    stickRef.current = atBottom;
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-xs">
        <span className="font-mono opacity-70">session {sessionId.slice(0, 8)}</span>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] ${
            connected
              ? "bg-emerald-500/20 text-emerald-300"
              : "bg-zinc-700 text-zinc-300"
          }`}
        >
          {connected ? "streaming" : "disconnected"}
        </span>
      </div>
      <div
        ref={containerRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto bg-black/60 p-3 font-mono text-[12px] leading-5"
      >
        {lines.length === 0 ? (
          <div className="opacity-50">Waiting for output…</div>
        ) : (
          lines.map((l, i) => (
            <div key={i} className="flex gap-2">
              <span className="shrink-0 opacity-40">
                {new Date(l.t).toLocaleTimeString()}
              </span>
              <span
                className={`shrink-0 ${
                  l.stream === "stderr"
                    ? "text-amber-400"
                    : l.stream === "system"
                      ? "text-sky-400"
                      : "text-zinc-300"
                }`}
              >
                {l.stream === "system" ? "•" : l.stream === "stderr" ? "E" : "·"}
              </span>
              <span className="whitespace-pre-wrap break-words">{l.line}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
