import { NextResponse } from "next/server";
import { isUnlocked } from "@/lib/keystore";
import { getProtection, storeExists } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const initialized = await storeExists();
  const protection = initialized ? await getProtection() : "none";
  const unlocked = !initialized
    ? false
    : protection === "none"
      ? true
      : isUnlocked();
  return NextResponse.json({ initialized, protection, unlocked });
}
