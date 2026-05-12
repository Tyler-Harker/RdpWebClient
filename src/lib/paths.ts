import path from "node:path";

export const DATA_DIR = path.resolve(process.cwd(), "data");
export const STORE_FILE = path.join(DATA_DIR, "store.json");
export const VERIFIER_PLAINTEXT = "rdp-client-verifier-v1";
