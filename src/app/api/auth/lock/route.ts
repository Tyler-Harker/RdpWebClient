import { NextResponse } from "next/server";
import { clearKey } from "@/lib/keystore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  clearKey();
  return NextResponse.json({ ok: true });
}
