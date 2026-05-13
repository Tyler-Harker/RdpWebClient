import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { promisify } from "node:util";

const exec = promisify(execFile);

export type FreerdpFeatures = {
  available: boolean;
  binPath: string | null;
  version: string | null;
  libraryPath: string | null;
  channels: {
    urbdrc: boolean;
    rdpecam: boolean;
    audin: boolean;
    rdpsnd: boolean;
  };
};

const LIB_CANDIDATES = [
  "/usr/lib/libfreerdp-client3.so",
  "/usr/lib/x86_64-linux-gnu/libfreerdp-client3.so",
  "/usr/lib64/libfreerdp-client3.so",
  "/usr/local/lib/libfreerdp-client3.so",
];

async function whichBin(bin: string): Promise<string | null> {
  try {
    const { stdout } = await exec("which", [bin], { timeout: 2000 });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function findLib(): Promise<string | null> {
  for (const p of LIB_CANDIDATES) {
    try {
      await fs.access(p);
      return p;
    } catch {}
  }
  return null;
}

let cached: FreerdpFeatures | null = null;
let cacheAt = 0;
const TTL_MS = 60_000;

export async function probeFreerdp(force = false): Promise<FreerdpFeatures> {
  if (!force && cached && Date.now() - cacheAt < TTL_MS) return cached;
  const binPath = await whichBin("xfreerdp3");
  let version: string | null = null;
  if (binPath) {
    try {
      const { stdout } = await exec(binPath, ["--version"], {
        timeout: 3000,
      });
      const m = stdout.match(/version\s+([\d.]+)/i);
      version = m?.[1] ?? null;
    } catch {}
  }
  const libraryPath = await findLib();
  const channels = {
    urbdrc: false,
    rdpecam: false,
    audin: false,
    rdpsnd: false,
  };
  if (libraryPath) {
    try {
      const buf = await fs.readFile(libraryPath);
      const needle = (s: string) => buf.includes(Buffer.from(s, "utf8"));
      channels.urbdrc =
        needle("urbdrc_DVCPluginEntry") || needle("urbdrc_plugin_initialize");
      channels.rdpecam = needle("rdpecam_DVCPluginEntry");
      channels.audin = needle("audin_DVCPluginEntry");
      channels.rdpsnd = needle("rdpsnd_DVCPluginEntry");
    } catch {}
  }
  cached = {
    available: !!binPath,
    binPath,
    version,
    libraryPath,
    channels,
  };
  cacheAt = Date.now();
  return cached;
}
