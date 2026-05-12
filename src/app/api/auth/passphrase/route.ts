import { NextResponse } from "next/server";
import { isUnlocked } from "@/lib/keystore";
import {
  addPassphrase,
  changePassphrase,
  getProtection,
  removePassphrase,
  storeExists,
} from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AddBody = { action: "add"; passphrase: string };
type ChangeBody = {
  action: "change";
  currentPassphrase: string;
  passphrase: string;
};

export async function POST(req: Request) {
  if (!(await storeExists())) {
    return NextResponse.json(
      { error: "Not initialized." },
      { status: 409 },
    );
  }
  const body = (await req.json().catch(() => null)) as
    | (AddBody | ChangeBody)
    | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  try {
    if (body.action === "add") {
      if (typeof body.passphrase !== "string") {
        return NextResponse.json(
          { error: "passphrase required" },
          { status: 400 },
        );
      }
      const proto = await getProtection();
      if (proto !== "none") {
        return NextResponse.json(
          { error: "Passphrase already set. Use change instead." },
          { status: 409 },
        );
      }
      await addPassphrase(body.passphrase);
      return NextResponse.json({ ok: true, protection: "passphrase" });
    }
    if (body.action === "change") {
      if (
        typeof body.currentPassphrase !== "string" ||
        typeof body.passphrase !== "string"
      ) {
        return NextResponse.json(
          { error: "currentPassphrase and passphrase required" },
          { status: 400 },
        );
      }
      const proto = await getProtection();
      if (proto !== "passphrase") {
        return NextResponse.json(
          { error: "No passphrase set. Use add instead." },
          { status: 409 },
        );
      }
      await changePassphrase(body.currentPassphrase, body.passphrase);
      return NextResponse.json({ ok: true, protection: "passphrase" });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const msg = (err as Error).message;
    const code = msg === "Invalid passphrase" ? 401 : 400;
    return NextResponse.json({ error: msg }, { status: code });
  }
}

export async function DELETE(req: Request) {
  if (!(await storeExists())) {
    return NextResponse.json(
      { error: "Not initialized." },
      { status: 409 },
    );
  }
  const proto = await getProtection();
  if (proto !== "passphrase") {
    return NextResponse.json(
      { error: "No passphrase set." },
      { status: 409 },
    );
  }
  if (!isUnlocked()) {
    return NextResponse.json({ error: "Locked" }, { status: 401 });
  }
  const url = new URL(req.url);
  if (url.searchParams.get("confirm") !== "REMOVE") {
    return NextResponse.json(
      { error: "Confirmation phrase required (confirm=REMOVE)." },
      { status: 400 },
    );
  }
  try {
    await removePassphrase();
    return NextResponse.json({ ok: true, protection: "none" });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 400 },
    );
  }
}
