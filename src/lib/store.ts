import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  DEFAULT_KDF,
  deriveKey,
  newSalt,
  open,
  seal,
  type KdfParams,
  type Sealed,
} from "./crypto";
import { clearKey, getKey, setKey } from "./keystore";
import { DATA_DIR, STORE_FILE, VERIFIER_PLAINTEXT } from "./paths";

export type FreerdpFlags = {
  dynamicResolution: boolean;
  clipboard: boolean;
  sound: boolean;
  microphone: boolean;
  gfxAvc444: boolean;
};

export const DEFAULT_FLAGS: FreerdpFlags = {
  dynamicResolution: true,
  clipboard: true,
  sound: true,
  microphone: true,
  gfxAvc444: true,
};

export type Plain = { plain: string };
export type PasswordRef = Sealed | Plain;
export type Protection = "none" | "passphrase";

export function isSealed(p: PasswordRef): p is Sealed {
  return (
    p !== null &&
    typeof p === "object" &&
    "iv" in p &&
    "ct" in p &&
    "tag" in p
  );
}

export type ConnectionKind = "rdp" | "ssh";

export type Connection = {
  id: string;
  kind: ConnectionKind;
  name: string;
  host: string;
  username: string;
  domain: string;
  password: PasswordRef;
  flags: FreerdpFlags;
  extraArgs: string[];
  usbDevices: string[];
  cameraRedirect: boolean;
  port?: number;
  createdAt: string;
  updatedAt: string;
  dynamicResolution?: boolean;
};

function normalizeFlags(c: {
  flags?: Partial<FreerdpFlags>;
  dynamicResolution?: boolean;
}): FreerdpFlags {
  if (c.flags && typeof c.flags === "object") {
    return {
      dynamicResolution:
        c.flags.dynamicResolution ?? DEFAULT_FLAGS.dynamicResolution,
      clipboard: c.flags.clipboard ?? DEFAULT_FLAGS.clipboard,
      sound: c.flags.sound ?? DEFAULT_FLAGS.sound,
      microphone: c.flags.microphone ?? DEFAULT_FLAGS.microphone,
      gfxAvc444: c.flags.gfxAvc444 ?? DEFAULT_FLAGS.gfxAvc444,
    };
  }
  return {
    ...DEFAULT_FLAGS,
    dynamicResolution: c.dynamicResolution ?? DEFAULT_FLAGS.dynamicResolution,
  };
}

export type Store = {
  protection: Protection;
  kdf?: KdfParams;
  verifier?: Sealed;
  connections: Connection[];
};

export type PublicConnection = Omit<
  Connection,
  "password" | "dynamicResolution"
> & {
  kind: ConnectionKind;
  hasPassword: true;
};

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  try {
    await fs.chmod(DATA_DIR, 0o700);
  } catch {}
}

export async function storeExists(): Promise<boolean> {
  try {
    await fs.access(STORE_FILE);
    return true;
  } catch {
    return false;
  }
}

function migrateStore(raw: unknown): Store {
  const r = raw as Partial<Store> & { kdf?: KdfParams; verifier?: Sealed };
  let protection: Protection = r.protection ?? "none";
  if (!r.protection && r.kdf && r.verifier) protection = "passphrase";
  return {
    protection,
    kdf: r.kdf,
    verifier: r.verifier,
    connections: Array.isArray(r.connections) ? r.connections : [],
  };
}

export async function readStore(): Promise<Store> {
  const raw = await fs.readFile(STORE_FILE, "utf8");
  return migrateStore(JSON.parse(raw));
}

export async function writeStore(store: Store): Promise<void> {
  await ensureDataDir();
  const tmp = STORE_FILE + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
  await fs.rename(tmp, STORE_FILE);
  try {
    await fs.chmod(STORE_FILE, 0o600);
  } catch {}
}

export async function initStore(
  mode: Protection,
  passphrase?: string,
): Promise<{ store: Store; key: Buffer | null }> {
  if (mode === "passphrase") {
    if (!passphrase || passphrase.length < 8) {
      throw new Error("Passphrase must be at least 8 characters.");
    }
    const kdf: KdfParams = { salt: newSalt(), ...DEFAULT_KDF };
    const key = deriveKey(passphrase, kdf);
    const store: Store = {
      protection: "passphrase",
      kdf,
      verifier: seal(key, VERIFIER_PLAINTEXT),
      connections: [],
    };
    await writeStore(store);
    return { store, key };
  }
  const store: Store = { protection: "none", connections: [] };
  await writeStore(store);
  return { store, key: null };
}

export function verifyPassphrase(store: Store, passphrase: string): Buffer {
  if (!store.kdf || !store.verifier) {
    throw new Error("Store has no passphrase");
  }
  const key = deriveKey(passphrase, store.kdf);
  try {
    const pt = open(key, store.verifier);
    if (pt !== VERIFIER_PLAINTEXT) throw new Error("verifier mismatch");
    return key;
  } catch {
    key.fill(0);
    throw new Error("Invalid passphrase");
  }
}

function requireSealKey(): Buffer {
  const k = getKey();
  if (!k) throw new Error("Locked");
  return k;
}

export async function getProtection(): Promise<Protection> {
  if (!(await storeExists())) return "none";
  const s = await readStore();
  return s.protection;
}

export async function canRead(): Promise<boolean> {
  if (!(await storeExists())) return false;
  const s = await readStore();
  return s.protection === "none" || getKey() !== null;
}

function sealPassword(plain: string, key: Buffer | null): PasswordRef {
  if (key) return seal(key, plain);
  return { plain };
}

function readPasswordRef(ref: PasswordRef, key: Buffer | null): string {
  if (isSealed(ref)) {
    if (!key) throw new Error("Locked");
    return open(key, ref);
  }
  return ref.plain;
}

export function toPublic(c: Connection): PublicConnection {
  const {
    password: _password,
    dynamicResolution: _legacy,
    flags,
    usbDevices,
    cameraRedirect,
    kind,
    port,
    ...rest
  } = c;
  void _password;
  void _legacy;
  return {
    ...rest,
    kind: kind ?? "rdp",
    port,
    flags: normalizeFlags({ flags, dynamicResolution: _legacy }),
    usbDevices: Array.isArray(usbDevices) ? usbDevices : [],
    cameraRedirect: typeof cameraRedirect === "boolean" ? cameraRedirect : false,
    hasPassword: true,
  };
}

export async function listConnections(): Promise<PublicConnection[]> {
  const store = await readStore();
  return store.connections.map(toPublic);
}

function normalizeConnection(c: Connection): Connection {
  return {
    ...c,
    kind: c.kind ?? "rdp",
    flags: normalizeFlags(c),
    usbDevices: Array.isArray(c.usbDevices) ? c.usbDevices : [],
    cameraRedirect: typeof c.cameraRedirect === "boolean" ? c.cameraRedirect : false,
  };
}

export async function getConnection(id: string): Promise<Connection | null> {
  const store = await readStore();
  const c = store.connections.find((c) => c.id === id);
  if (!c) return null;
  return normalizeConnection(c);
}

export async function decryptPassword(c: Connection): Promise<string> {
  const store = await readStore();
  const key = store.protection === "passphrase" ? requireSealKey() : null;
  return readPasswordRef(c.password, key);
}

type ConnectionInput = {
  kind?: ConnectionKind;
  name: string;
  host: string;
  username: string;
  domain: string;
  password: string;
  flags: FreerdpFlags;
  extraArgs: string[];
  usbDevices: string[];
  cameraRedirect: boolean;
  port?: number;
};

export async function createConnection(
  input: ConnectionInput,
): Promise<PublicConnection> {
  const store = await readStore();
  const key = store.protection === "passphrase" ? requireSealKey() : null;
  const now = new Date().toISOString();
  const kind: ConnectionKind = input.kind ?? "rdp";
  const c: Connection = {
    id: randomUUID(),
    kind,
    name: input.name,
    host: input.host,
    username: input.username,
    domain: input.domain,
    password: sealPassword(input.password, key),
    flags: input.flags,
    extraArgs: input.extraArgs,
    usbDevices: input.usbDevices,
    cameraRedirect: input.cameraRedirect,
    port: kind === "ssh" ? (input.port ?? 22) : input.port,
    createdAt: now,
    updatedAt: now,
  };
  store.connections.push(c);
  await writeStore(store);
  return toPublic(c);
}

export async function updateConnection(
  id: string,
  input: Partial<ConnectionInput>,
): Promise<PublicConnection | null> {
  const store = await readStore();
  const key = store.protection === "passphrase" ? requireSealKey() : null;
  const idx = store.connections.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  const existing = store.connections[idx];
  const updated: Connection = {
    ...existing,
    kind: input.kind ?? existing.kind ?? "rdp",
    name: input.name ?? existing.name,
    host: input.host ?? existing.host,
    username: input.username ?? existing.username,
    domain: input.domain ?? existing.domain,
    flags: input.flags ?? normalizeFlags(existing),
    extraArgs: input.extraArgs ?? existing.extraArgs,
    usbDevices: input.usbDevices ?? existing.usbDevices ?? [],
    cameraRedirect:
      input.cameraRedirect ?? existing.cameraRedirect ?? false,
    port: input.port ?? existing.port,
    password:
      input.password && input.password.length > 0
        ? sealPassword(input.password, key)
        : existing.password,
    updatedAt: new Date().toISOString(),
  };
  delete updated.dynamicResolution;
  store.connections[idx] = updated;
  await writeStore(store);
  return toPublic(updated);
}

export async function deleteConnection(id: string): Promise<boolean> {
  const store = await readStore();
  const before = store.connections.length;
  store.connections = store.connections.filter((c) => c.id !== id);
  if (store.connections.length === before) return false;
  await writeStore(store);
  return true;
}

export async function addPassphrase(newPassphrase: string): Promise<void> {
  if (!newPassphrase || newPassphrase.length < 8) {
    throw new Error("Passphrase must be at least 8 characters.");
  }
  const store = await readStore();
  if (store.protection !== "none") {
    throw new Error("Store already has a passphrase. Use change instead.");
  }
  const kdf: KdfParams = { salt: newSalt(), ...DEFAULT_KDF };
  const key = deriveKey(newPassphrase, kdf);
  const reencrypted: Connection[] = store.connections.map((c) => {
    const plain = readPasswordRef(c.password, null);
    return { ...c, password: seal(key, plain) };
  });
  const next: Store = {
    protection: "passphrase",
    kdf,
    verifier: seal(key, VERIFIER_PLAINTEXT),
    connections: reencrypted,
  };
  await writeStore(next);
  setKey(key);
}

export async function removePassphrase(): Promise<void> {
  const store = await readStore();
  if (store.protection !== "passphrase") {
    throw new Error("Store has no passphrase to remove.");
  }
  const key = requireSealKey();
  const decrypted: Connection[] = store.connections.map((c) => {
    const plain = readPasswordRef(c.password, key);
    return { ...c, password: { plain } };
  });
  const next: Store = {
    protection: "none",
    connections: decrypted,
  };
  await writeStore(next);
  clearKey();
}

export async function changePassphrase(
  currentPassphrase: string,
  newPassphrase: string,
): Promise<void> {
  if (!newPassphrase || newPassphrase.length < 8) {
    throw new Error("New passphrase must be at least 8 characters.");
  }
  const store = await readStore();
  if (store.protection !== "passphrase") {
    throw new Error("Store has no passphrase. Use add instead.");
  }
  const currentKey = verifyPassphrase(store, currentPassphrase);
  const kdf: KdfParams = { salt: newSalt(), ...DEFAULT_KDF };
  const newKey = deriveKey(newPassphrase, kdf);
  const reencrypted: Connection[] = store.connections.map((c) => {
    const plain = readPasswordRef(c.password, currentKey);
    return { ...c, password: seal(newKey, plain) };
  });
  const next: Store = {
    protection: "passphrase",
    kdf,
    verifier: seal(newKey, VERIFIER_PLAINTEXT),
    connections: reencrypted,
  };
  await writeStore(next);
  currentKey.fill(0);
  setKey(newKey);
}

export { ensureDataDir };
export const STORE_PATH = path.resolve(STORE_FILE);
