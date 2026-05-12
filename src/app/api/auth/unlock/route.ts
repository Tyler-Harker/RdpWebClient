import { NextResponse } from "next/server";
import { setKey } from "@/lib/keystore";
import { readStore, storeExists, verifyPassphrase } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await storeExists())) {
    return NextResponse.json(
      { error: "Not initialized. Use /api/auth/setup first." },
      { status: 409 },
    );
  }
  const body = (await req.json().catch(() => null)) as
    | { passphrase?: unknown }
    | null;
  const passphrase =
    body && typeof body.passphrase === "string" ? body.passphrase : "";
  try {
    const store = await readStore();
    const key = verifyPassphrase(store, passphrase);
    setKey(key);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Invalid passphrase" },
      { status: 401 },
    );
  }
}
