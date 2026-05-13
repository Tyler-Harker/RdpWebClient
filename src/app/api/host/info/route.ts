import { NextResponse } from "next/server";
import { probeFreerdp } from "@/lib/freerdp-features";
import { listUsbDevices } from "@/lib/host-devices";
import { helperStatus } from "@/lib/usb-grant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const force = url.searchParams.get("refresh") === "1";
  const [freerdp, usbDevices, usbHelper] = await Promise.all([
    probeFreerdp(force),
    listUsbDevices(),
    helperStatus(),
  ]);
  return NextResponse.json({ freerdp, usbDevices, usbHelper });
}
