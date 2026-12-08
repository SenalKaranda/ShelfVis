/**
 * The full backup: one file with everything needed to put the whole app back in another browser.
 * All layouts, which one was open, the Custom library, and the preferences (theme, and the view
 * that was open). One-time flags such as "this hint was seen" are not part of it.
 *
 * It is a different file from a single layout (io.ts, "schema": "shelfvis"): it has its own
 * schema marker and version. Each layout inside is an ordinary layout of whatever version it was
 * saved with, and goes through the same migration and checks as one read from browser storage.
 */
import { layoutName, uid } from './defaults';
import { parseLayout, parseSavedLayout } from './io';
import { LIBRARY_FIELD, libraryFromFile, parseLibrary, type LibraryEntry } from './library';
import { ImportError } from './migrate';
import { countBins } from './rules';
import type { Store } from './storage';
import type { Layout } from './types';

const BACKUP_SCHEMA = 'shelfvis-backup';
/**
 * The version of the backup file this build writes.
 *
 *  1  schema, version, exportedAt, activeId, layouts[], customLibrary[], preferences { theme, view }.
 */
export const BACKUP_VERSION = 1;

export type ThemeMode = 'system' | 'light' | 'dark';

/** What a backup carries besides the data: how the app was set, and where you were. */
export interface Preferences {
  theme: ThemeMode;
  view: { shelfId: string | null; depth: boolean };
}

export interface BackupFile {
  schema: typeof BACKUP_SCHEMA;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  /** The layout that was open. */
  activeId: string;
  layouts: Layout[];
  [LIBRARY_FIELD]: LibraryEntry[];
  preferences: Preferences;
}

export function buildBackup(store: Store, library: LibraryEntry[], preferences: Preferences, now: Date = new Date()): BackupFile {
  return {
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    activeId: store.activeId,
    layouts: store.layouts,
    [LIBRARY_FIELD]: library,
    preferences,
  };
}

export const exportBackup = (store: Store, library: LibraryEntry[], preferences: Preferences, now?: Date): string =>
  JSON.stringify(buildBackup(store, library, preferences, now), null, 2);

/** A backup file that has been read and checked. Nothing in the app has changed yet. */
export interface ParsedBackup {
  /** When the file was made; null if it does not say. */
  exportedAt: string | null;
  /** The layout that was open when it was made, if it is among `layouts`. */
  activeId: string | null;
  /** The layouts that can be read, each with an id of its own. */
  layouts: Layout[];
  /** The layouts that cannot: they are never left out without the owner being told. */
  invalid: Array<{ name: string; reason: string }>;
  library: LibraryEntry[];
  /** Null for a file without preferences. */
  preferences: Preferences | null;
}

/** What a file turned out to be. */
export type ImportFile = { kind: 'backup'; backup: ParsedBackup } | { kind: 'layout'; layout: Layout; library: LibraryEntry[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parsePreferences(v: unknown): Preferences | null {
  if (!isObj(v)) return null;
  const view = isObj(v.view) ? v.view : {};
  return {
    theme: v.theme === 'light' || v.theme === 'dark' ? v.theme : 'system',
    view: { shelfId: typeof view.shelfId === 'string' && view.shelfId.length < 100 ? view.shelfId : null, depth: view.depth === true },
  };
}

function parseBackup(file: Record<string, unknown>): ParsedBackup {
  const v = file.version;
  if (v !== BACKUP_VERSION) {
    throw new ImportError(
      typeof v === 'number' && v > BACKUP_VERSION
        ? `This backup was made by a newer version of ShelfVis (backup version ${v}; this one reads up to version ${BACKUP_VERSION}). Reload the page to update, then try again.`
        : `Unsupported backup version ${String(v)}.`,
    );
  }
  if (!Array.isArray(file.layouts) || file.layouts.length === 0) throw new ImportError('This backup has no layouts in it.');
  const layouts: Layout[] = [];
  const invalid: ParsedBackup['invalid'] = [];
  const ids = new Set<string>();
  // The open layout is found by the id it has in the file; a second layout with the same id gets a new one.
  let activeId: string | null = null;
  for (const l of file.layouts) {
    try {
      const layout = parseSavedLayout(l);
      const was = layout.id;
      if (ids.has(layout.id)) layout.id = uid('l-');
      else if (was === file.activeId) activeId = was;
      ids.add(layout.id);
      layouts.push(layout);
    } catch (e) {
      const name = isObj(l) && typeof l.name === 'string' && l.name.trim() ? l.name.slice(0, 200) : 'Unnamed layout';
      invalid.push({ name, reason: e instanceof ImportError ? e.message : String(e) });
    }
  }
  if (!layouts.length) {
    const why = invalid.map((i) => `"${i.name}" (${i.reason.replace(/\.$/, '')})`).join(', ');
    throw new ImportError(`None of the ${invalid.length === 1 ? 'layout' : `${invalid.length} layouts`} in this backup can be read: ${why}.`);
  }
  const at = file.exportedAt;
  return {
    exportedAt: typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : null,
    activeId,
    layouts,
    invalid,
    library: parseLibrary(file[LIBRARY_FIELD]),
    preferences: parsePreferences(file.preferences),
  };
}

/**
 * Read a file someone chose to import, and say what it is: a full backup, or a single layout
 * (of any version, with or without a Custom library). Throws ImportError, with a message for the
 * person importing, for anything else and for a file that cannot be used at all.
 */
export function readImportFile(text: string): ImportFile {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new ImportError('This file is not valid JSON.');
  }
  if (isObj(file) && file.schema === BACKUP_SCHEMA) return { kind: 'backup', backup: parseBackup(file) };
  if (isObj(file) && file.schema === 'shelfvis') return { kind: 'layout', layout: parseLayout(text), library: libraryFromFile(text) };
  throw new ImportError('This is not a ShelfVis file: it is neither a full backup nor a layout.');
}

/** The line a layout gets where layouts are listed: what is in it, and when it last changed. */
export interface LayoutSummary {
  name: string;
  units: number;
  shelves: number;
  bins: number;
  items: number;
  updatedAt: string;
}

export function summarize(layout: Layout): LayoutSummary {
  let bins = 0;
  for (const n of countBins(layout).values()) bins += n.total;
  const columns = [...layout.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...layout.holding];
  return {
    name: layoutName(layout),
    units: layout.units.length,
    shelves: layout.units.reduce((n, u) => n + u.shelves.length, 0),
    bins,
    items: columns.filter((c) => c.kind === 'item').length,
    updatedAt: layout.updatedAt,
  };
}

const key = (name: string) => name.trim().toLowerCase();

/** `name` if no layout is called that; else "name (imported)", then "name (imported 2)"… `taken` holds names in lower case. */
export function importedName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(key(name))) return name;
  for (let i = 1; ; i++) {
    const next = `${name} (imported${i === 1 ? '' : ` ${i}`})`;
    if (!taken.has(key(next))) return next;
  }
}

/**
 * "Replace everything": the store is the backup's layouts, with the layout that was open in the
 * backup open again. Layout ids are kept, so the saved view still points at its shelf.
 */
export function replaceWithBackup(backup: ParsedBackup): Store {
  return { activeId: backup.activeId ?? backup.layouts[0].id, layouts: backup.layouts };
}

/**
 * "Add to what I have": every layout of the backup becomes a new layout beside the ones here.
 * Each gets a new id, and a name that says it was imported if a layout by that name exists
 * already. The layout that was open in the backup is the one opened.
 */
export function addFromBackup(store: Store, backup: ParsedBackup): { store: Store; added: Layout[] } {
  const taken = new Set(store.layouts.map((l) => layoutName(l).toLowerCase()));
  let activeId: string | null = null;
  const added = backup.layouts.map((l) => {
    const name = importedName(layoutName(l), taken);
    taken.add(name.toLowerCase());
    const copy: Layout = { ...l, id: uid('l-'), name: name === layoutName(l) ? l.name : name };
    if (l.id === backup.activeId) activeId = copy.id;
    return copy;
  });
  return { store: { activeId: activeId ?? added[0].id, layouts: [...store.layouts, ...added] }, added };
}
