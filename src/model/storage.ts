/**
 * Browser storage (localStorage). Each visitor keeps their own layouts in
 * their own browser; nothing is sent to a server.
 */
import { defaultLayout } from './defaults';
import { parseLayout } from './io';
import { ImportError } from './migrate';
import type { Layout } from './types';

/** Everything the app saves lives under this key; other tabs watch it for changes. */
export const STORE_KEY = 'shelfvis.v1';
const CORRUPT_KEY = STORE_KEY + '.corrupt-backup';
/** Saved layouts that could not be read are kept here instead of being dropped. */
const SKIPPED_KEY = STORE_KEY + '.skipped';

export interface Store {
  activeId: string;
  layouts: Layout[];
}

export interface SkippedLayout {
  name: string;
  reason: string;
  skippedAt: string;
  /** The saved data exactly as it was found. */
  data: unknown;
}

export interface LoadResult {
  store: Store;
  /**
   * The saved text this store was read from; null when nothing was saved yet,
   * undefined when storage could not be read at all.
   */
  raw: string | null | undefined;
  /** False when storage cannot be read or written, so nothing will be saved. */
  canSave: boolean;
  /** Set when storage could not be read (private mode, disabled, corrupted). */
  warning?: string;
  /** Layouts left out of `store` on this load because they could not be read. */
  skipped: SkippedLayout[];
}

function fresh(): Store {
  const l = defaultLayout();
  return { activeId: l.id, layouts: [l] };
}

function canWrite(): boolean {
  try {
    localStorage.setItem(STORE_KEY + '.probe', '1');
    localStorage.removeItem(STORE_KEY + '.probe');
    return true;
  } catch {
    return false;
  }
}

/** Skipped layouts kept from this and earlier loads. */
export function readSkipped(): SkippedLayout[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SKIPPED_KEY) ?? '[]');
    return Array.isArray(v) ? (v as SkippedLayout[]) : [];
  } catch {
    return [];
  }
}

export function clearSkipped(): void {
  try {
    localStorage.removeItem(SKIPPED_KEY);
  } catch {
    /* ignore */
  }
}

/** Add to the quarantine (once each). Returns false if they could not be stored. */
function quarantine(found: SkippedLayout[]): boolean {
  const kept = readSkipped();
  const have = new Set(kept.map((k) => JSON.stringify(k.data)));
  for (const f of found) if (!have.has(JSON.stringify(f.data))) kept.push(f);
  try {
    localStorage.setItem(SKIPPED_KEY, JSON.stringify(kept));
    return true;
  } catch {
    return false;
  }
}

const NO_SAVE = 'Changes will NOT be saved — use Export → Backup & import to keep your work.';

export function loadStore(): LoadResult {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORE_KEY);
  } catch {
    return { store: fresh(), raw: undefined, canSave: false, skipped: [], warning: `Browser storage is unavailable (private browsing or blocked). ${NO_SAVE}` };
  }
  const canSave = canWrite();
  const blocked = canSave ? undefined : `Browser storage cannot be written to (private browsing, blocked or full). ${NO_SAVE}`;
  if (!raw) return { store: fresh(), raw, canSave, skipped: [], warning: blocked };
  try {
    const parsed = JSON.parse(raw) as { activeId?: unknown; layouts?: unknown };
    const layouts: Layout[] = [];
    const skipped: SkippedLayout[] = [];
    if (Array.isArray(parsed.layouts)) {
      for (const l of parsed.layouts) {
        try {
          const ok = parseLayout(JSON.stringify(l), { lenient: true });
          ok.updatedAt = typeof (l as Layout).updatedAt === 'string' ? (l as Layout).updatedAt : ok.updatedAt;
          layouts.push(ok);
        } catch (e) {
          const name = typeof (l as Layout | null)?.name === 'string' && (l as Layout).name.trim() ? (l as Layout).name : 'Unnamed layout';
          skipped.push({ name, reason: e instanceof ImportError ? e.message : String(e), skippedAt: new Date().toISOString(), data: l });
        }
      }
    }
    if (!layouts.length) {
      try { localStorage.setItem(CORRUPT_KEY, raw); } catch { /* ignore */ }
      return { store: fresh(), raw, canSave, skipped: [], warning: blocked ?? `Saved data could not be read, so a fresh layout was started. The old data was kept under "${CORRUPT_KEY}".` };
    }
    const activeId = typeof parsed.activeId === 'string' && layouts.some((l) => l.id === parsed.activeId) ? parsed.activeId : layouts[0].id;
    let warning = blocked;
    if (skipped.length) {
      const names = skipped.map((s) => `"${s.name}" (${s.reason.replace(/\.$/, '')})`).join(', ');
      const kept = quarantine(skipped);
      warning =
        `${skipped.length === 1 ? 'A saved layout' : `${skipped.length} saved layouts`} could not be read and ${skipped.length === 1 ? 'was' : 'were'} left out: ${names}. ` +
        (kept
          ? `Nothing was deleted: the data is kept in this browser under "${SKIPPED_KEY}".`
          : 'It could not be set aside in this browser, so download it now — it will be gone after your next change.');
    }
    return { store: { activeId, layouts }, raw, canSave, skipped, warning };
  } catch {
    try { localStorage.setItem(CORRUPT_KEY, raw); } catch { /* ignore */ }
    return { store: fresh(), raw, canSave, skipped: [], warning: blocked ?? `Saved data was corrupted, so a fresh layout was started. The old data was kept under "${CORRUPT_KEY}".` };
  }
}

export type SaveResult =
  | { ok: true; raw: string }
  /** Storage no longer holds what this tab last read or wrote: another tab saved. Nothing was written. */
  | { ok: false; conflict: true }
  | { ok: false; conflict: false; error: string };

/**
 * Write the store. `expected` is the saved text this tab last read or wrote;
 * if storage holds something else, another tab got there first and the write
 * is refused so that tab's work is not overwritten. Pass undefined to skip the check.
 */
export function saveStore(store: Store, expected?: string | null): SaveResult {
  try {
    if (expected !== undefined && localStorage.getItem(STORE_KEY) !== expected) return { ok: false, conflict: true };
    const raw = JSON.stringify(store);
    localStorage.setItem(STORE_KEY, raw);
    return { ok: true, raw };
  } catch (e) {
    const quota = e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22);
    return {
      ok: false,
      conflict: false,
      error: quota
        ? 'Browser storage is full — your latest changes are not saved. Export a JSON backup and delete old layouts.'
        : 'Could not save to browser storage. Export a JSON backup to keep your work.',
    };
  }
}
