import { NextResponse } from "next/server";
import { canRead, getConnection } from "@/lib/store";
import { publicSession, startConnectionSession } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await canRead())) {
    return NextResponse.json({ error: "Locked" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as
    | { connectionId?: unknown }
    | null;
  const connectionId =
    body && typeof body.connectionId === "string" ? body.connectionId : "";
  if (!connectionId) {
    return NextResponse.json(
      { error: "connectionId required" },
      { status: 400 },
    );
  }
  const conn = await getConnection(connectionId);
  if (!conn) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const session = await startConnectionSession(conn);
  return NextResponse.json({ session: publicSession(session) }, { status: 201 });
}
