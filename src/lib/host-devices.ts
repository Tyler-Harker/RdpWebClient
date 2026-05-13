import { promises as fs, constants as fsConstants } from "node:fs";
import path from "node:path";

const SYS_BUS_USB = "/sys/bus/usb/devices";

export type UsbKind = "camera" | "audio" | "input" | "storage" | "other";

export type UsbDevice = {
  id: string;
  vendorId: string;
  productId: string;
  vendor?: string;
  product?: string;
  bus: string;
  address: string;
  kind: UsbKind;
  interfaceClasses: string[];
  deviceAccessible: boolean;
  hubAccessible: boolean;
  redirectReady: boolean;
};

async function readTrim(p: string): Promise<string | null> {
  try {
    return (await fs.readFile(p, "utf8")).trim();
  } catch {
    return null;
  }
}

function classifyByInterfaceClasses(classes: string[]): UsbKind {
  if (classes.includes("0e")) return "camera";
  if (classes.includes("01")) return "audio";
  if (classes.includes("03")) return "input";
  if (classes.includes("08")) return "storage";
  return "other";
}

async function checkAccess(p: string): Promise<boolean> {
  try {
    await fs.access(p, fsConstants.R_OK | fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export async function listUsbDevices(): Promise<UsbDevice[]> {
  let entries: string[];
  try {
    entries = await fs.readdir(SYS_BUS_USB);
  } catch {
    return [];
  }
  const out: UsbDevice[] = [];
  for (const name of entries) {
    if (name.includes(":")) continue;
    if (!/^\d+-/.test(name)) continue;
    const base = path.join(SYS_BUS_USB, name);
    const vendorId = await readTrim(`${base}/idVendor`);
    const productId = await readTrim(`${base}/idProduct`);
    if (!vendorId || !productId) continue;
    const [manufacturer, product, busnum, devnum, deviceClass] =
      await Promise.all([
        readTrim(`${base}/manufacturer`),
        readTrim(`${base}/product`),
        readTrim(`${base}/busnum`),
        readTrim(`${base}/devnum`),
        readTrim(`${base}/bDeviceClass`),
      ]);
    if (deviceClass === "09") continue;
    let children: string[] = [];
    try {
      children = await fs.readdir(base);
    } catch {}
    const ifaceClasses: string[] = [];
    for (const c of children) {
      if (!c.startsWith(name + ":")) continue;
      const cls = await readTrim(`${base}/${c}/bInterfaceClass`);
      if (cls) ifaceClasses.push(cls);
    }
    const bus = (busnum ?? "").padStart(3, "0");
    const address = (devnum ?? "").padStart(3, "0");
    const devNode = `/dev/bus/usb/${bus}/${address}`;
    const hubNode = `/dev/bus/usb/${bus}/001`;
    const [deviceAccessible, hubAccessible] = await Promise.all([
      checkAccess(devNode),
      checkAccess(hubNode),
    ]);
    out.push({
      id: `${vendorId}:${productId}`,
      vendorId,
      productId,
      vendor: manufacturer ?? undefined,
      product: product ?? undefined,
      bus,
      address,
      kind: classifyByInterfaceClasses(ifaceClasses),
      interfaceClasses: ifaceClasses,
      deviceAccessible,
      hubAccessible,
      redirectReady: deviceAccessible && hubAccessible,
    });
  }
  out.sort((a, b) => {
    const order: Record<UsbKind, number> = {
      camera: 0,
      audio: 1,
      input: 2,
      storage: 3,
      other: 4,
    };
    if (order[a.kind] !== order[b.kind]) return order[a.kind] - order[b.kind];
    return (a.product ?? a.id).localeCompare(b.product ?? b.id);
  });
  return out;
}
