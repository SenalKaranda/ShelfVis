/**
 * Browser storage (localStorage). Each visitor keeps their own layouts in
 * their own browser; nothing is sent to a server.
 */
import { defaultLayout } from './defaults';
import { ImportError, parseLayout } from './io';
import type { Layout } from './types';

const KEY = 'shelfvis.v1';

export interface Store {
  activeId: string;
  layouts: Layout[];
}

export interface LoadResult {
  store: Store;
  /** Set when storage could not be read (private mode, disabled, corrupted). */
  warning?: string;
}

function fresh(): Store {
  const l = defaultLayout();
  return { activeId: l.id, layouts: [l] };
}

export function loadStore(): LoadResult {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return { store: fresh(), warning: 'Browser storage is unavailable (private browsing or blocked). Changes will NOT be saved — use Export → JSON backup.' };
  }
  if (!raw) return { store: fresh() };
  try {
    const parsed = JSON.parse(raw) as { activeId?: unknown; layouts?: unknown };
    const layouts: Layout[] = [];
    const errors: string[] = [];
    if (Array.isArray(parsed.layouts)) {
      for (const l of parsed.layouts) {
        try {
          const ok = parseLayout(JSON.stringify(l));
          ok.updatedAt = typeof (l as Layout).updatedAt === 'string' ? (l as Layout).updatedAt : ok.updatedAt;
          layouts.push(ok);
        } catch (e) {
          errors.push(e instanceof ImportError ? e.message : String(e));
        }
      }
    }
    if (!layouts.length) {
      try { localStorage.setItem(KEY + '.corrupt-backup', raw); } catch { /* ignore */ }
      return { store: fresh(), warning: 'Saved data could not be read, so a fresh layout was started. The old data was kept under "shelfvis.v1.corrupt-backup".' };
    }
    const activeId = typeof parsed.activeId === 'string' && layouts.some((l) => l.id === parsed.activeId) ? parsed.activeId : layouts[0].id;
    return { store: { activeId, layouts }, warning: errors.length ? `Some saved layouts were skipped: ${errors.join('; ')}` : undefined };
  } catch {
    try { localStorage.setItem(KEY + '.corrupt-backup', raw); } catch { /* ignore */ }
    return { store: fresh(), warning: 'Saved data was corrupted, so a fresh layout was started. The old data was kept under "shelfvis.v1.corrupt-backup".' };
  }
}

export function saveStore(store: Store): string | null {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
    return null;
  } catch (e) {
    const quota = e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22);
    return quota
      ? 'Browser storage is full — your latest changes are not saved. Export a JSON backup and delete old layouts.'
      : 'Could not save to browser storage. Export a JSON backup to keep your work.';
  }
}

export const STORAGE_KEY = KEY;
