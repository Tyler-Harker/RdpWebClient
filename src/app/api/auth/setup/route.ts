import { NextResponse } from "next/server";
import { setKey } from "@/lib/keystore";
import { initStore, storeExists } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (await storeExists()) {
    return NextResponse.json(
      { error: "Already initialized." },
      { status: 409 },
    );
  }
  const body = (await req.json().catch(() => null)) as
    | { mode?: unknown; passphrase?: unknown }
    | null;
  const mode = body?.mode === "passphrase" ? "passphrase" : "none";
  const passphrase =
    typeof body?.passphrase === "string" ? body.passphrase : "";
  try {
    const { key } = await initStore(mode, passphrase);
    if (key) setKey(key);
    return NextResponse.json({ ok: true, protection: mode });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 400 },
    );
  }
}
