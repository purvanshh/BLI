/**
 * Per-browser persistence so a refresh never loses the pasted transcripts
 * or the last analysis. Storage can be unavailable (private windows,
 * blocked site data); every call is guarded and the app works without it.
 */

const PREFIX = "contradiction-review:v2:";

export function loadJSON<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function saveJSON(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Quota exceeded or storage blocked - persistence is best effort.
  }
}

export function removeKey(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    // Ignore.
  }
}
