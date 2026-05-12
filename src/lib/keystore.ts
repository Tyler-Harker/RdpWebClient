type KeyState = { key: Buffer | null };

const g = globalThis as unknown as { __rdpKeyState?: KeyState };
if (!g.__rdpKeyState) g.__rdpKeyState = { key: null };
const state = g.__rdpKeyState;

export function setKey(key: Buffer): void {
  state.key = key;
}

export function getKey(): Buffer | null {
  return state.key;
}

export function clearKey(): void {
  if (state.key) state.key.fill(0);
  state.key = null;
}

export function isUnlocked(): boolean {
  return state.key !== null;
}
