/**
 * The full backup: one file with everything needed to put the whole app back in another browser.
 * All layouts, which one was open, the bin registry (Custom bins, how many of each size are owned,
 * the colours chosen for catalog sizes), the Custom library, and the preferences (theme, the view
 * that was open, which built-in lines ADD shows, inches or centimetres). One-time flags such as "this hint was seen" are not
 * part of it.
 *
 * It is a different file from a single layout (io.ts, "schema": "shelfvis"): it has its own
 * schema marker and version. Each layout inside is an ordinary layout of whatever version it was
 * saved with, and goes through the same migration and checks as one read from browser storage.
 */
import { adoptTypes, asFileTypes, emptyBins, parseRegistry, remapTypes, usedTypes, type BinRegistry, type FileBinType, type MyBin } from './bins';
import { CATALOG, type CatalogLine } from './catalog';
import { layoutName, uid } from './defaults';
import { parseLayout, parseSavedLayout } from './io';
import { LIBRARY_FIELD, libraryFromFile, parseLibrary, type LibraryEntry } from './library';
import { linkItems } from './links';
import { ImportError, LAYOUT_VERSION, LINKS_SINCE } from './migrate';
import type { Store } from './storage';
import type { Layout } from './types';
import { parseUnits, type Units } from './units';

const BACKUP_SCHEMA = 'shelfvis-backup';
/** The name of the bin registry in a backup file. */
const BINS_FIELD = 'bins';
/**
 * The version of the backup file this build writes.
 *
 *  1  schema, version, exportedAt, activeId, layouts[], customLibrary[], preferences { theme, view }.
 *     Every layout has its own bin sizes (layout versions 1 and 2).
 *  2  Adds `bins`: the registry the layouts refer to (layout version 3, which has no sizes of
 *     its own), and `preferences.add`: which built-in lines ADD shows (readyspace, akrobins). Files written
 *     while ADD also listed the owner's own sizes have a `mine` flag there too; it is ignored.
 *     Later files of this version also have `preferences.units` ("in" or "cm"): how lengths are shown.
 *     The lengths in the file are in inches whatever it says; a file without it changes no unit.
 *  3  The layouts are of layout version 4 (each bin names its own size; stacks can be turned or
 *     mixed), a Custom bin can have a lid group (`bins.mine[].lid`), `preferences.add` covers the
 *     lines added to the catalog since, and `preferences.collapsed` lists the lines whose heading
 *     under ADD is folded.
 *  4  The layouts are of layout version 5 (an item's column holds a stack of items; an item may
 *     name the saved item it is a copy of), and an entry of `customLibrary` may say that its
 *     copies stack (`stacks`).
 *  5  The layouts are of layout version 6 (a column is one list of things, bins and items mixed,
 *     and says how far back it stands; each layout says whether smaller things go on larger
 *     ones). A Custom bin can say it has a flat top (`bins.mine[].flatTop`), and an entry of
 *     `customLibrary` that nothing goes on top of its copies (`noTop`).
 */
export const BACKUP_VERSION = 5;

export type ThemeMode = 'system' | 'light' | 'dark';

/**
 * Which built-in lines ADD shows. A line that is not mentioned is shown.
 * (The owner's own sizes are not ADD's to show: they are under CUSTOM, always.)
 */
export type AddGroups = Record<CatalogLine['id'], boolean>;

const lineIds = (): Array<CatalogLine['id']> => CATALOG.map((line) => line.id);

/** Every line shown: what a visitor who never touched the checklist has. */
export const ALL_GROUPS = Object.fromEntries(lineIds().map((id) => [id, true])) as AddGroups;

/**
 * Read which lines ADD shows from anything saved.
 *
 *  - A line that is mentioned is shown unless it says a clear "no".
 *  - A line that is not mentioned was added to the catalog after this was saved. It is shown to
 *    someone who never unticked anything (so a visitor who left the checklist alone sees every
 *    line), and left unticked for someone who did: they chose what ADD lists, and it does not
 *    grow by itself.
 *
 * Anything else in there is left out: what was saved while ADD also listed the owner's own
 * sizes has a `mine` flag, which means nothing any more.
 */
export function parseAddGroups(v: unknown): AddGroups {
  const o = isObj(v) ? v : {};
  const chose = lineIds().some((id) => o[id] === false);
  return Object.fromEntries(lineIds().map((id) => [id, id in o ? o[id] !== false : !chose])) as AddGroups;
}

/** The lines whose heading under ADD is folded away, from anything saved: ids of lines there are, each once. */
export function parseCollapsed(v: unknown): Array<CatalogLine['id']> {
  const said = new Set(Array.isArray(v) ? v : []);
  return lineIds().filter((id) => said.has(id));
}

/** What a backup carries besides the data: how the app was set, and where you were. */
export interface Preferences {
  theme: ThemeMode;
  view: { shelfId: string | null; depth: boolean };
  /** Null for a backup from before ADD had groups to choose from. */
  add: AddGroups | null;
  /** The lines folded away under ADD. Absent in a backup from before headings could be folded. */
  collapsed?: Array<CatalogLine['id']>;
  /** The unit lengths are shown in. Absent in a backup from before there was a choice: importing it leaves the unit as it is. */
  units?: Units;
}

export interface BackupFile {
  schema: typeof BACKUP_SCHEMA;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  /** The layout that was open. */
  activeId: string;
  layouts: Layout[];
  [BINS_FIELD]: BinRegistry;
  [LIBRARY_FIELD]: LibraryEntry[];
  preferences: Preferences;
}

export function buildBackup(store: Store, bins: BinRegistry, library: LibraryEntry[], preferences: Preferences, now: Date = new Date()): BackupFile {
  return {
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    activeId: store.activeId,
    layouts: store.layouts,
    [BINS_FIELD]: bins,
    [LIBRARY_FIELD]: library,
    preferences,
  };
}

export const exportBackup = (store: Store, bins: BinRegistry, library: LibraryEntry[], preferences: Preferences, now?: Date): string =>
  JSON.stringify(buildBackup(store, bins, library, preferences, now), null, 2);

/** A backup file that has been read and checked. Nothing in the app has changed yet. */
export interface ParsedBackup {
  /** When the file was made; null if it does not say. */
  exportedAt: string | null;
  /** The layout that was open when it was made, if it is among `layouts`. */
  activeId: string | null;
  /** The layouts that can be read, each with an id of its own. Their stacks name sizes by the ids of `bins` (or of the catalog). */
  layouts: Layout[];
  /** The layouts that cannot: they are never left out without the owner being told. */
  invalid: Array<{ name: string; reason: string }>;
  /**
   * The registry the layouts refer to: the file's own, or for a backup from before sizes were
   * shared, the one its layouts make together (as when such layouts are read from storage).
   */
  bins: BinRegistry;
  /** Codes of the ReadySpace sizes that have the catalog's numbers now, where an older file had others. */
  resized: string[];
  library: LibraryEntry[];
  /** Null for a file without preferences. */
  preferences: Preferences | null;
}

/** What a file turned out to be. */
export type ImportFile =
  | { kind: 'backup'; backup: ParsedBackup }
  /** A single layout, with the sizes it uses (`types`; its stacks name them by the file's ids) and what an older file had differently. */
  | { kind: 'layout'; layout: Layout; types: FileBinType[]; resized: string[]; library: LibraryEntry[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parsePreferences(v: unknown): Preferences | null {
  if (!isObj(v)) return null;
  const view = isObj(v.view) ? v.view : {};
  return {
    theme: v.theme === 'light' || v.theme === 'dark' ? v.theme : 'system',
    view: { shelfId: typeof view.shelfId === 'string' && view.shelfId.length < 100 ? view.shelfId : null, depth: view.depth === true },
    add: isObj(v.add) ? parseAddGroups(v.add) : null,
    ...(Array.isArray(v.collapsed) ? { collapsed: parseCollapsed(v.collapsed) } : {}),
    ...(parseUnits(v.units) ? { units: parseUnits(v.units) } : {}),
  };
}

const CATALOG_IDS = CATALOG.flatMap((line) => line.bins.map((b) => b.id));
const resizedCodes = (types: ReadonlyArray<FileBinType>) => types.filter((t) => t.was).map((t) => t.code);

function parseBackup(file: Record<string, unknown>): ParsedBackup {
  const v = file.version;
  if (v !== 1 && v !== 2 && v !== 3 && v !== BACKUP_VERSION) {
    throw new ImportError(
      typeof v === 'number' && v > BACKUP_VERSION
        ? `This backup was made by a newer version of ShelfVis (backup version ${v}; this one reads up to version ${BACKUP_VERSION}). Reload the page to update, then try again.`
        : `Unsupported backup version ${String(v)}.`,
    );
  }
  if (!Array.isArray(file.layouts) || file.layouts.length === 0) throw new ImportError('This backup has no layouts in it.');
  let bins = v === 1 ? emptyBins() : parseRegistry(file[BINS_FIELD]);
  // A layout without sizes of its own can only use what the file's registry has.
  const known = new Set([...CATALOG_IDS, ...bins.mine.map((m) => m.id)]);
  const library = parseLibrary(file[LIBRARY_FIELD]);
  const layouts: Layout[] = [];
  const invalid: ParsedBackup['invalid'] = [];
  const resized = new Set<string>();
  const ids = new Set<string>();
  // The open layout is found by the id it has in the file; a second layout with the same id gets a new one.
  let activeId: string | null = null;
  for (const l of file.layouts) {
    try {
      const read = parseSavedLayout(l, known);
      // An older layout brings its own sizes: they make up the registry, as they would in storage.
      const taken = adoptTypes(bins, read.types, { colors: true });
      bins = taken.registry;
      // From before copies followed their saved item: the items that are exactly one of the file's saved items become its copies.
      const layout = read.from < LINKS_SINCE ? linkItems(remapTypes(read.layout, taken.ids), library) : remapTypes(read.layout, taken.ids);
      if (read.from < LAYOUT_VERSION) for (const code of resizedCodes(read.types)) resized.add(code);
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
    bins,
    resized: [...resized],
    library,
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
  if (isObj(file) && file.schema === 'shelfvis') {
    const read = parseLayout(text);
    const library = libraryFromFile(text);
    const layout = read.from < LINKS_SINCE ? linkItems(read.layout, library) : read.layout;
    return { kind: 'layout', layout, types: read.types, resized: read.from < LAYOUT_VERSION ? resizedCodes(read.types) : [], library };
  }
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
  for (const n of usedTypes(layout).values()) bins += n;
  const columns = [...layout.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...layout.holding];
  return {
    name: layoutName(layout),
    units: layout.units.length,
    shelves: layout.units.reduce((n, u) => n + u.shelves.length, 0),
    bins,
    items: columns.reduce((n, c) => n + c.things.filter((t) => t.kind === 'item').length, 0),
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
 * The bin registry becomes the backup's (`backup.bins`), as it is.
 */
export function replaceWithBackup(backup: ParsedBackup): Store {
  return { activeId: backup.activeId ?? backup.layouts[0].id, layouts: backup.layouts };
}

/**
 * "Add to what I have": every layout of the backup becomes a new layout beside the ones here.
 * Each gets a new id, and a name that says it was imported if a layout by that name exists
 * already. The layout that was open in the backup is the one opened.
 *
 * The backup's bin sizes join the registry here (`bins`): Custom bins that are not here yet are added,
 * the same size is kept once, and of two owned counts for a size the larger one stays. The added
 * layouts point at the sizes as they are called here. Colours chosen here for catalog sizes stay.
 */
export function addFromBackup(store: Store, bins: BinRegistry, backup: ParsedBackup): { store: Store; bins: BinRegistry; added: Layout[]; newBins: MyBin[] } {
  const joined = adoptTypes(bins, asFileTypes(backup.bins));
  const taken = new Set(store.layouts.map((l) => layoutName(l).toLowerCase()));
  let activeId: string | null = null;
  const added = backup.layouts.map((l) => {
    const name = importedName(layoutName(l), taken);
    taken.add(name.toLowerCase());
    const copy: Layout = { ...remapTypes(l, joined.ids), id: uid('l-'), name: name === layoutName(l) ? l.name : name };
    if (l.id === backup.activeId) activeId = copy.id;
    return copy;
  });
  return { store: { activeId: activeId ?? added[0].id, layouts: [...store.layouts, ...added] }, bins: joined.registry, added, newBins: joined.added };
}

/**
 * A single layout from a file, ready to join this browser: the sizes it came with are taken into
 * the registry (the same rules as for a backup that is added), and its stacks point at them.
 */
export function takeLayout(bins: BinRegistry, layout: Layout, types: ReadonlyArray<FileBinType>): { layout: Layout; bins: BinRegistry; newBins: MyBin[] } {
  const taken = adoptTypes(bins, types);
  return { layout: remapTypes(layout, taken.ids), bins: taken.registry, newBins: taken.added };
}
