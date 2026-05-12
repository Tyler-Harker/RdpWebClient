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

export type FlagKey = keyof FreerdpFlags;

export const FLAG_META: {
  key: FlagKey;
  label: string;
  arg: string;
  description: string;
}[] = [
  {
    key: "dynamicResolution",
    label: "Dynamic resolution",
    arg: "/dynamic-resolution",
    description:
      "Auto-resizes the remote desktop when you resize the window. Disable if the remote host can't handle resolution changes mid-session.",
  },
  {
    key: "clipboard",
    label: "Clipboard",
    arg: "+clipboard",
    description:
      "Two-way clipboard sync (copy/paste text between local and remote). Disable for sensitive sessions where you don't want data to flow.",
  },
  {
    key: "sound",
    label: "Sound",
    arg: "/sound",
    description:
      "Streams audio from the remote machine to your local speakers.",
  },
  {
    key: "microphone",
    label: "Microphone",
    arg: "/microphone",
    description:
      "Forwards your local microphone to the remote machine. Useful for Teams / calls running on the remote.",
  },
  {
    key: "gfxAvc444",
    label: "GFX (AVC444)",
    arg: "/gfx:avc444",
    description:
      "Uses the H.264 4:4:4 GFX codec for sharper text and better color. Requires a capable remote host (Windows 10+ usually) and a fast network.",
  },
];

export type PublicConnection = {
  id: string;
  name: string;
  host: string;
  username: string;
  domain: string;
  flags: FreerdpFlags;
  extraArgs: string[];
  hasPassword: true;
  createdAt: string;
  updatedAt: string;
};

export type SessionInfo = {
  id: string;
  connectionId: string;
  connectionName: string;
  pid: number | null;
  startedAt: number;
  endedAt: number | null;
  status: "running" | "exited";
  exitCode: number | null;
  exitSignal: string | null;
  command: string;
  args: string[];
};

export type LogLine = {
  t: number;
  stream: "stdout" | "stderr" | "system";
  line: string;
};

export type Protection = "none" | "passphrase";
export type AuthStatus = {
  initialized: boolean;
  protection: Protection;
  unlocked: boolean;
};
