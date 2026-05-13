import { NextResponse } from "next/server";
import {
  DEFAULT_FLAGS,
  canRead,
  createConnection,
  listConnections,
  type ConnectionKind,
  type FreerdpFlags,
} from "@/lib/store";

function parseKind(input: unknown): ConnectionKind {
  return input === "ssh" ? "ssh" : "rdp";
}

function parsePort(input: unknown): number | undefined {
  const n = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(n) || n <= 0 || n > 65535) return undefined;
  return Math.floor(n);
}

function parseFlags(input: unknown): FreerdpFlags {
  if (!input || typeof input !== "object") return { ...DEFAULT_FLAGS };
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

function unlocked() {
  return NextResponse.json({ error: "Locked" }, { status: 401 });
}

export async function GET() {
  if (!(await canRead())) return unlocked();
  const conns = await listConnections();
  return NextResponse.json({ connections: conns });
}

export async function POST(req: Request) {
  if (!(await canRead())) return unlocked();
  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const kind = parseKind(body.kind);
  const name = String(body.name ?? "").trim();
  const host = String(body.host ?? "").trim();
  const username = String(body.username ?? "").trim();
  const domain = String(body.domain ?? "");
  const password = String(body.password ?? "");
  const flags = parseFlags(body.flags);
  const extraArgs = Array.isArray(body.extraArgs)
    ? (body.extraArgs as unknown[]).map((s) => String(s))
    : [];
  const usbDevices = Array.isArray(body.usbDevices)
    ? (body.usbDevices as unknown[])
        .map((s) => String(s).trim().toLowerCase())
        .filter((s) => /^[0-9a-f]{4}:[0-9a-f]{4}$/.test(s))
    : [];
  const cameraRedirect = Boolean(body.cameraRedirect);
  const port = parsePort(body.port) ?? (kind === "ssh" ? 22 : undefined);
  if (!name || !host || !username) {
    return NextResponse.json(
      { error: "name, host, and username are required" },
      { status: 400 },
    );
  }
  const created = await createConnection({
    kind,
    name,
    host,
    username,
    domain,
    password,
    flags,
    extraArgs,
    usbDevices,
    cameraRedirect,
    port,
  });
  return NextResponse.json({ connection: created }, { status: 201 });
}
