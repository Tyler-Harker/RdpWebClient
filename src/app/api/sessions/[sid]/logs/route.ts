import { canRead } from "@/lib/store";
import { getSession, subscribe } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ sid: string }> };

export async function GET(req: Request, ctx: Ctx) {
  if (!(await canRead())) {
    return new Response("Locked", { status: 401 });
  }
  const { sid } = await ctx.params;
  const session = getSession(sid);
  if (!session) {
    return new Response("Not found", { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(payload));
      };

      send("hello", { id: session.id, status: session.status });
      for (const line of session.logs) send("log", line);
      if (session.status === "exited") {
        send("exit", {
          code: session.exitCode,
          signal: session.exitSignal,
          endedAt: session.endedAt,
        });
      }

      const unsubscribe = subscribe(sid, (line) => {
        try {
          send("log", line);
          if (line.stream === "system" && line.line.startsWith("Process exited")) {
            const s = getSession(sid);
            if (s) {
              send("exit", {
                code: s.exitCode,
                signal: s.exitSignal,
                endedAt: s.endedAt,
              });
            }
          }
        } catch {}
      });

      const ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {}
      }, 15000);

      const cleanup = () => {
        clearInterval(ping);
        unsubscribe();
        try {
          controller.close();
        } catch {}
      };

      req.signal.addEventListener("abort", cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
