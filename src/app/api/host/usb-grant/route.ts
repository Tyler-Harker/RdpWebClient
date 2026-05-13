import { NextResponse } from "next/server";
import { grantUsb, helperStatus } from "@/lib/usb-grant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const status = await helperStatus();
  return NextResponse.json(status);
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  const status = await helperStatus();
  if (!status.installed) {
    return NextResponse.json(
      {
        error: "Helper not installed",
        reason: status.reason,
        installHint:
          "Run: sudo bash scripts/install-usb-helper.sh (or `npm run usb-helper:install`)",
      },
      { status: 412 },
    );
  }
  if (!status.callable) {
    return NextResponse.json(
      { error: "Helper not callable", reason: status.reason },
      { status: 412 },
    );
  }
  const result = await grantUsb(id);
  if (!result.ok) {
    return NextResponse.json(
      {
        error: "Grant failed",
        reason: result.reason,
        stdout: result.stdout,
        stderr: result.stderr,
      },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true, log: result.stdout || result.stderr });
}
