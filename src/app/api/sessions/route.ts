import { NextResponse } from "next/server";
import { canRead } from "@/lib/store";
import { listSessions, publicSession } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await canRead())) {
    return NextResponse.json({ error: "Locked" }, { status: 401 });
  }
  return NextResponse.json({ sessions: listSessions().map(publicSession) });
}
