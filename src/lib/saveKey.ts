// Save keys (0.4.79 — shipped in the "Big Push: 0.4.70+8" commit, recorded
// as 0.4.79): one random key per opened "create" form, sent with
// every save attempt from it, so a retry after a lost reply (dropped
// connection, timeout, a 500 after the insert) doesn't create the record a
// second time. Pure helpers shared by the forms (components/useSaveKey.ts)
// and the routes (lib/saveKeyServer.ts). Meetings/tasks use the same key
// generator with their own column (events.client_key, 0.4.70).

export const SAVE_KEY_HEADER = "x-save-key";

// Shown when a key was already used but its first reply isn't on record:
// that save is still running, or it failed in a way that may have left the
// record behind. The form then takes a fresh key, so saving again goes
// through — after the user has been told to look first.
export const SAVE_UNCERTAIN_ERROR =
  "This may already have been saved — check the list before trying again. Saving again will create a new record.";

// crypto.getRandomValues, not randomUUID: the latter only exists on https or
// localhost pages.
export function newSaveKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// The key as the server accepts it: 32 hex characters, or null (no key /
// anything else → the request is handled as a plain create, as before).
export function parseSaveKey(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  return /^[0-9a-f]{32}$/.test(key) ? key : null;
}
