/**
 * Browser storage (localStorage). Each visitor keeps their own layouts in
 * their own browser; nothing is sent to a server.
 *
 * Layouts are under STORE_KEY and the bin sizes under their own key (bins.ts). Both are read
 * together when the app starts (loadEverything), because a layout from before sizes were shared
 * brings its own sizes, which have to go into the registry there and then. The Custom library is
 * read with them: the custom items of a layout are made to agree with the saved items they are
 * copies of (links.ts), and in a layout from before copies followed a saved item, the ones that
 * match one exactly become its copies.
 */
import { adoptTypes, binTypes, loadBins, remapTypes, saveBins, type BinRegistry, type FileBinType } from './bins';
import { defaultLayout, layoutName } from './defaults';
import { LIBRARY_FIELD, LIBRARY_KEY, libraryReadable, loadLibrary } from './library';
import { linkItems, syncLinks } from './links';
import { parseSavedLayout } from './io';
import { ImportError, LAYOUT_VERSION, LINKS_SINCE } from './migrate';
import { problemKey, validateLayout } from './rules';
import { sized } from './sized';
import type { BinType, Layout } from './types';

/** Everything the app saves lives under this key; other tabs watch it for changes. */
export const STORE_KEY = 'shelfvis.v1';
const CORRUPT_KEY = STORE_KEY + '.corrupt-backup';
/** Saved layouts that could not be read are kept here instead of being dropped. */
const SKIPPED_KEY = STORE_KEY + '.skipped';
/**
 * The saved text as it was before layouts from before shared bin sizes were brought up to date.
 * Written once, the first time that happens, and never changed or removed: if the upgrade got
 * something wrong, the original is still here (and the notice offers it as a backup file).
 */
const BEFORE_V3_KEY = STORE_KEY + '.before-v3';
/**
 * The same, for any later upgrade of the layout format (layouts saved in an older version that
 * already shared sizes): the saved text before this build rewrote it, once per version.
 */
const beforeKey = (version: number) => `${STORE_KEY}.before-v${version}`;

/** The layout version from which bin sizes are shared (migrate.ts): a layout older than this brought its own. */
const SHARED_SIZES = 3;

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

// ---------------------------------------------------------------------------
// The one-time note about bin sizes becoming shared
// ---------------------------------------------------------------------------

const NOTICE_KEY = 'shelfvis.notice';

/**
 * What happened to the bin sizes of layouts saved before sizes were shared. It is written once,
 * when those layouts are brought up to date, and shown until it is dismissed.
 */
export interface BinsNotice {
  /** Codes of the ReadySpace sizes whose numbers changed to the catalog's. */
  resized: string[];
  /** Codes of the sizes that are now among Custom bins. */
  mine: string[];
  /** Sizes that could not keep their code, because another of the Custom bins had it. */
  renamed: Array<{ from: string; to: string }>;
  /** Layouts in which things no longer fit with the catalog's numbers, each with how many. */
  problems: Array<{ layout: string; count: number }>;
}

const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

export function readNotice(): BinsNotice | null {
  try {
    const v = JSON.parse(localStorage.getItem(NOTICE_KEY) ?? 'null') as Record<string, unknown> | null;
    if (!v || typeof v !== 'object') return null;
    return {
      resized: list(v.resized).map(String),
      mine: list(v.mine).map(String),
      renamed: list(v.renamed).flatMap((r) => (isRecord(r) ? [{ from: String(r.from), to: String(r.to) }] : [])),
      problems: list(v.problems).flatMap((p) => (isRecord(p) && typeof p.count === 'number' ? [{ layout: String(p.layout), count: p.count }] : [])),
    };
  } catch {
    return null;
  }
}

/** Keep the text saved before an upgrade under this key, unless a copy is kept there already (the first one is the original). */
function keepOriginal(key: string, raw: string): void {
  try {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  } catch {
    /* storage is full: the upgrade goes ahead, as it would have on the next change anyway */
  }
}

/**
 * The layouts saved before the upgrade, as a full backup file (version 1, which is what that
 * version of ShelfVis wrote) that Export → Backup & import can read. Null when no copy was kept.
 */
export function originalAsBackup(now: Date = new Date()): string | null {
  try {
    const raw = localStorage.getItem(BEFORE_V3_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { activeId?: unknown; layouts?: unknown };
    if (!Array.isArray(saved.layouts) || !saved.layouts.length) return null;
    // The Custom library was not touched by the upgrade: today's is the same, and "Replace everything" with this file must not empty it.
    let library: unknown = [];
    try { library = JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? '[]'); } catch { /* none */ }
    return JSON.stringify({ schema: 'shelfvis-backup', version: 1, exportedAt: now.toISOString(), activeId: saved.activeId ?? null, layouts: saved.layouts, [LIBRARY_FIELD]: library }, null, 1);
  } catch {
    return null;
  }
}

export function clearNotice(): void {
  try {
    localStorage.removeItem(NOTICE_KEY);
  } catch {
    /* ignore */
  }
}

/** The sizes an older layout came with, as they were before the catalog's numbers replaced any of them, under the ids they have now. */
function asTheyWere(types: ReadonlyArray<FileBinType>, ids: ReadonlyMap<string, string>): BinType[] {
  return types.map(({ was, ...t }) => ({ ...t, ...was, id: ids.get(t.id) ?? t.id, group: 'mine' }));
}

/**
 * What changed for one layout whose sizes were just taken into the registry: which catalog sizes
 * have other numbers than it was saved with, and how many things no longer fit because of that.
 * Things that did not fit before are not counted.
 */
export function sizeChanges(layout: Layout, types: ReadonlyArray<FileBinType>, ids: ReadonlyMap<string, string>, now: ReadonlyArray<BinType>): { resized: string[]; problems: number } {
  const resized = types.filter((t) => t.was).map((t) => t.code);
  if (!resized.length) return { resized, problems: 0 };
  const errors = (sizes: ReadonlyArray<BinType>) => validateLayout(sized(layout, sizes)).filter((p) => p.level === 'error');
  const before = new Set(errors(asTheyWere(types, ids)).map(problemKey));
  return { resized, problems: errors(now).filter((p) => !before.has(problemKey(p))).length };
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

interface Read extends LoadResult {
  /** The registry, with the sizes that the layouts brought. */
  bins: BinRegistry;
  /** Something read is not in today's shape (an older layout, sizes inside a layout): storage should be rewritten. */
  upgraded: boolean;
  /** Some layout was saved by an older version of the layout format. */
  outdated: boolean;
  /** Set when layouts from before sizes were shared were brought up to date. */
  notice: BinsNotice | null;
  /** Layouts that could not be read could not be set aside either: storage must be left as it is. */
  keep: boolean;
}

function readStore(registry: BinRegistry): Read {
  const plain = { bins: registry, upgraded: false, outdated: false, notice: null, keep: false };
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORE_KEY);
  } catch {
    return { ...plain, store: fresh(), raw: undefined, canSave: false, skipped: [], warning: `Browser storage is unavailable (private browsing or blocked). ${NO_SAVE}` };
  }
  const canSave = canWrite();
  const blocked = canSave ? undefined : `Browser storage cannot be written to (private browsing, blocked or full). ${NO_SAVE}`;
  if (!raw) return { ...plain, store: fresh(), raw, canSave, skipped: [], warning: blocked };
  try {
    const parsed = JSON.parse(raw) as { activeId?: unknown; layouts?: unknown };
    const layouts: Layout[] = [];
    const skipped: SkippedLayout[] = [];
    let bins = registry;
    let upgraded = false;
    let outdated = false;
    /** Layouts from before sizes were shared, with what they brought. */
    const older: Array<{ layout: Layout; types: FileBinType[]; ids: Map<string, string> }> = [];
    // A library that cannot be read says nothing about which saved items exist: the copies are then left exactly as they are.
    const library = libraryReadable() ? loadLibrary() : null;
    const mine = new Set<string>();
    const renamed: BinsNotice['renamed'] = [];
    if (Array.isArray(parsed.layouts)) {
      for (const l of parsed.layouts) {
        try {
          const read = parseSavedLayout(l);
          // The sizes it brought go into the registry; its stacks then point at them there.
          const taken = adoptTypes(bins, read.types, { colors: true });
          bins = taken.registry;
          const sizedUp = remapTypes(read.layout, taken.ids);
          // Its copies say what their saved items say; before there were copies, the items that are exactly a saved item become its copies.
          const layout = library ? syncLinks(read.from < LINKS_SINCE ? linkItems(sizedUp, library) : sizedUp, library) : sizedUp;
          layouts.push(layout);
          if (read.from < LAYOUT_VERSION || read.types.length || layout !== sizedUp) upgraded = true;
          if (read.from < LAYOUT_VERSION) outdated = true;
          if (read.from < SHARED_SIZES) {
            older.push({ layout, types: read.types, ids: taken.ids });
            for (const t of read.types) {
              const here = bins.mine.find((m) => m.id === taken.ids.get(t.id));
              if (here) mine.add(here.code);
            }
            renamed.push(...taken.renamed);
          }
        } catch (e) {
          const name = typeof (l as Layout | null)?.name === 'string' && (l as Layout).name.trim() ? (l as Layout).name : 'Unnamed layout';
          skipped.push({ name, reason: e instanceof ImportError ? e.message : String(e), skippedAt: new Date().toISOString(), data: l });
        }
      }
    }
    if (!layouts.length) {
      try { localStorage.setItem(CORRUPT_KEY, raw); } catch { /* ignore */ }
      return { ...plain, store: fresh(), raw, canSave, skipped: [], warning: blocked ?? `Saved data could not be read, so a fresh layout was started. The old data was kept under "${CORRUPT_KEY}".` };
    }
    const activeId = typeof parsed.activeId === 'string' && layouts.some((l) => l.id === parsed.activeId) ? parsed.activeId : layouts[0].id;
    let notice: BinsNotice | null = null;
    if (older.length) {
      const now = binTypes(bins);
      const resized = new Set<string>();
      const problems: BinsNotice['problems'] = [];
      for (const o of older) {
        const c = sizeChanges(o.layout, o.types, o.ids, now);
        for (const code of c.resized) resized.add(code);
        if (c.problems) problems.push({ layout: layoutName(o.layout), count: c.problems });
      }
      notice = { resized: [...resized], mine: [...mine], renamed, problems };
    }
    let warning = blocked;
    let keep = false;
    if (skipped.length) {
      const names = skipped.map((s) => `"${s.name}" (${s.reason.replace(/\.$/, '')})`).join(', ');
      const kept = quarantine(skipped);
      keep = !kept;
      warning =
        `${skipped.length === 1 ? 'A saved layout' : `${skipped.length} saved layouts`} could not be read and ${skipped.length === 1 ? 'was' : 'were'} left out: ${names}. ` +
        (kept
          ? `Nothing was deleted: the data is kept in this browser under "${SKIPPED_KEY}".`
          : 'It could not be set aside in this browser, so download it now — it will be gone after your next change.');
    }
    return { store: { activeId, layouts }, raw, canSave, skipped, warning, bins, upgraded, outdated, notice, keep };
  } catch {
    try { localStorage.setItem(CORRUPT_KEY, raw); } catch { /* ignore */ }
    return { ...plain, store: fresh(), raw, canSave, skipped: [], warning: blocked ?? `Saved data was corrupted, so a fresh layout was started. The old data was kept under "${CORRUPT_KEY}".` };
  }
}

/** Everything the app starts from. */
export interface Boot extends LoadResult {
  bins: BinRegistry;
  /** The saved text of the registry, as for `raw`. */
  binsRaw: string | null | undefined;
}

/**
 * Read the layouts and the bin sizes of this browser.
 *
 * Layouts from an older version are brought up to date as they are read, and so is the registry
 * with the sizes they carried. When that happened, both are written back at once (unlike an
 * ordinary load, which writes nothing): the registry and the layouts have to say the same thing,
 * and the next visit must not do the same work on sizes that were edited in between. Another tab
 * doing this at the same moment is noticed the usual way (compare-and-swap), and the load starts
 * over from what that tab wrote.
 */
export function loadEverything(): Boot {
  for (let attempt = 0; ; attempt++) {
    const saved = loadBins();
    const { bins, upgraded, outdated, notice, keep, ...read } = readStore(saved.registry);
    const boot: Boot = { ...read, bins, binsRaw: saved.raw };
    if (!upgraded || !read.canSave || keep || saved.raw === undefined) return boot;
    const wroteBins = bins === saved.registry ? ({ ok: true, raw: saved.raw } as const) : saveBins(bins, saved.raw);
    if (!wroteBins.ok) {
      if (wroteBins.conflict && attempt < 2) continue;
      return boot;
    }
    // What was saved is kept before it is rewritten: from before shared sizes under the key the notice offers for download, otherwise under the version it is being brought up to.
    if (outdated && read.raw) keepOriginal(notice ? BEFORE_V3_KEY : beforeKey(LAYOUT_VERSION), read.raw);
    const wroteStore = saveStore(read.store, read.raw);
    if (!wroteStore.ok) {
      if (wroteStore.conflict && attempt < 2) continue;
      return { ...boot, binsRaw: wroteBins.raw };
    }
    if (notice) {
      try { localStorage.setItem(NOTICE_KEY, JSON.stringify(notice)); } catch { /* the note is a courtesy */ }
    }
    return { ...boot, raw: wroteStore.raw, binsRaw: wroteBins.raw };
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
