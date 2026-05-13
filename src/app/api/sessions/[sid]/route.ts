import { NextResponse } from "next/server";
import { canRead } from "@/lib/store";
import {
  getSession,
  killSession,
  publicSession,
  removeSession,
} from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ sid: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  if (!(await canRead())) {
    return NextResponse.json({ error: "Locked" }, { status: 401 });
  }
  const { sid } = await ctx.params;
  const s = getSession(sid);
  if (!s) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ session: publicSession(s), logs: s.logs });
}

export async function DELETE(req: Request, ctx: Ctx) {
  if (!(await canRead())) {
    return NextResponse.json({ error: "Locked" }, { status: 401 });
  }
  const { sid } = await ctx.params;
  const url = new URL(req.url);
  const purge = url.searchParams.get("purge") === "1";
  const force = url.searchParams.get("force") === "1";
  if (purge) {
    const ok = removeSession(sid);
    return NextResponse.json({ ok });
  }
  const ok = killSession(sid, force);
  return NextResponse.json({ ok });
}
