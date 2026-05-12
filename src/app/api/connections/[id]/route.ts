import { NextResponse } from "next/server";
import {
  DEFAULT_FLAGS,
  canRead,
  deleteConnection,
  updateConnection,
  type FreerdpFlags,
} from "@/lib/store";

function parseFlags(input: unknown): FreerdpFlags | undefined {
  if (!input || typeof input !== "object") return undefined;
  const o = input as Record<string, unknown>;
  return {
    dynamicResolution:
      typeof o.dynamicResolution === "boolean"
        ? o.dynamicResolution
        : DEFAULT_FLAGS.dynamicResolution,
    clipboard:
      typeof o.clipboard === "boolean" ? o.clipboard : DEFAULT_FLAGS.clipboard,
    sound: typeof o.sound === "boolean" ? o.sound : DEFAULT_FLAGS.sound,
    microphone:
      typeof o.microphone === "boolean"
        ? o.microphone
        : DEFAULT_FLAGS.microphone,
    gfxAvc444:
      typeof o.gfxAvc444 === "boolean"
        ? o.gfxAvc444
        : DEFAULT_FLAGS.gfxAvc444,
  };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function unlocked() {
  return NextResponse.json({ error: "Locked" }, { status: 401 });
}

export async function PUT(req: Request, ctx: Ctx) {
  if (!(await canRead())) return unlocked();
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const patch = {
    name: typeof body.name === "string" ? body.name.trim() : undefined,
    host: typeof body.host === "string" ? body.host.trim() : undefined,
    username:
      typeof body.username === "string" ? body.username.trim() : undefined,
    domain: typeof body.domain === "string" ? body.domain : undefined,
    password:
      typeof body.password === "string" && body.password.length > 0
        ? body.password
        : undefined,
    flags: parseFlags(body.flags),
    extraArgs: Array.isArray(body.extraArgs)
      ? (body.extraArgs as unknown[]).map((s) => String(s))
      : undefined,
  };
  const updated = await updateConnection(id, patch);
  if (!updated) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ connection: updated });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  if (!(await canRead())) return unlocked();
  const { id } = await ctx.params;
  const ok = await deleteConnection(id);
  if (!ok) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
