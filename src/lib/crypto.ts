import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";

export type Sealed = { iv: string; ct: string; tag: string };
export type KdfParams = { salt: string; N: number; r: number; p: number };

export const DEFAULT_KDF: Omit<KdfParams, "salt"> = { N: 1 << 14, r: 8, p: 1 };

export function newSalt(): string {
  return randomBytes(16).toString("base64");
}

export function deriveKey(passphrase: string, kdf: KdfParams): Buffer {
  const salt = Buffer.from(kdf.salt, "base64");
  return scryptSync(passphrase.normalize("NFKC"), salt, 32, {
    N: kdf.N,
    r: kdf.r,
    p: kdf.p,
    maxmem: 128 * kdf.N * kdf.r * 2,
  });
}

export function seal(key: Buffer, plaintext: string): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    ct: ct.toString("base64"),
    tag: tag.toString("base64"),
  };
}

export function open(key: Buffer, sealed: Sealed): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(sealed.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  const pt = Buffer.concat([
    decipher.update(Buffer.from(sealed.ct, "base64")),
    decipher.final(),
  ]);
  return pt.toString("utf8");
}
