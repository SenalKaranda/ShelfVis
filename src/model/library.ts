/**
 * The Custom library: custom items saved to use again ("Dell 27in monitor, 24 × 8 × 16").
 *
 * There is one library per browser, shared by every layout, under its own storage key. An entry
 * is a template: placing it makes a new, independent item in the layout (with its own I-### ID),
 * so changing or deleting an entry never touches anything already placed.
 */
import { uid } from './defaults';
import type { CustomItem } from './types';

export const LIBRARY_KEY = 'shelfvis.custom.v1';
/** The name of the library in a backup file, beside the layout's own fields. */
export const LIBRARY_FIELD = 'customLibrary';
const MAX_ENTRIES = 500;
const DEFAULT_COLOR = '#475569';

/** What a saved item is made of: the things that are the same for every one you place. */
export type Template = Pick<CustomItem, 'label' | 'w' | 'd' | 'h' | 'color'>;

export interface LibraryEntry extends Template {
  id: string;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
/** An item as it is saved: a label, and the colour in lower case. Its sizes are kept exactly as they are (42 cm is 42 / 2.54 in, not 16.535). */
const tidy = (t: Template): Template => ({ label: t.label.trim() || 'Custom item', w: t.w, d: t.d, h: t.h, color: t.color.toLowerCase() });

/** Two saved items are the same when label, size (to a thousandth of an inch) and colour all match. */
export function sameTemplate(a: Template, b: Template): boolean {
  const x = tidy(a);
  const y = tidy(b);
  return x.label === y.label && round(x.w) === round(y.w) && round(x.d) === round(y.d) && round(x.h) === round(y.h) && x.color === y.color;
}

export const findEntry = (library: LibraryEntry[], t: Template): LibraryEntry | null => library.find((e) => sameTemplate(e, t)) ?? null;

/** Save an item. One that is already there (same label, size and colour) is not saved twice. */
export function addEntry(library: LibraryEntry[], t: Template): { library: LibraryEntry[]; entry: LibraryEntry; added: boolean } {
  const have = findEntry(library, t);
  if (have) return { library, entry: have, added: false };
  const entry: LibraryEntry = { ...tidy(t), id: uid('t-') };
  return { library: [...library, entry], entry, added: true };
}

export const removeEntry = (library: LibraryEntry[], id: string): LibraryEntry[] => library.filter((e) => e.id !== id);

/** Put back an entry that was removed, where it was. A no-op if it (or its twin) is there again already. */
export function restoreEntry(library: LibraryEntry[], entry: LibraryEntry, index: number): LibraryEntry[] {
  if (library.some((e) => e.id === entry.id) || findEntry(library, entry)) return library;
  const at = Math.max(0, Math.min(index, library.length));
  return [...library.slice(0, at), entry, ...library.slice(at)];
}

/**
 * Change an entry. Refused (the same library comes back) if that would make it the twin of
 * another entry, or if the entry is gone.
 */
export function updateEntry(library: LibraryEntry[], id: string, t: Template): LibraryEntry[] {
  if (!library.some((e) => e.id === id) || library.some((e) => e.id !== id && sameTemplate(e, t))) return library;
  return library.map((e) => (e.id === id ? { ...tidy(t), id } : e));
}

/** Add the entries of another library (a backup being imported), leaving out the ones already here. */
export function mergeLibrary(library: LibraryEntry[], incoming: Template[]): { library: LibraryEntry[]; added: number } {
  let next = library;
  let added = 0;
  for (const t of incoming) {
    if (next.length >= MAX_ENTRIES) break;
    const r = addEntry(next, t);
    next = r.library;
    if (r.added) added++;
  }
  return { library: next, added };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const size = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 10000 ? v : null);

/**
 * Read a library from anything: storage, or the field of a backup file. Never throws. Whatever is
 * not a usable entry is left out, and so are twins.
 */
export function parseLibrary(value: unknown): LibraryEntry[] {
  if (!Array.isArray(value)) return [];
  let out: LibraryEntry[] = [];
  const ids = new Set<string>();
  for (const v of value) {
    if (out.length >= MAX_ENTRIES) break;
    if (!isObj(v)) continue;
    const w = size(v.w);
    const d = size(v.d);
    const h = size(v.h);
    if (w === null || d === null || h === null) continue;
    const t: Template = {
      label: typeof v.label === 'string' ? v.label.slice(0, 200) : '',
      w, d, h,
      color: typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color : DEFAULT_COLOR,
    };
    const r = addEntry(out, t);
    if (!r.added) continue;
    // keep the entry's own id where it has a usable one
    const id = typeof v.id === 'string' && v.id.length > 0 && v.id.length < 100 && !ids.has(v.id) ? v.id : r.entry.id;
    ids.add(id);
    out = [...out, { ...r.entry, id }];
  }
  return out;
}

/**
 * The library a backup file carries. Empty for a file without one (every backup made before the
 * library existed), and for anything that cannot be read: the layout parser is the judge of the file.
 */
export function libraryFromFile(text: string): LibraryEntry[] {
  try {
    const file: unknown = JSON.parse(text);
    return isObj(file) ? parseLibrary(file[LIBRARY_FIELD]) : [];
  } catch {
    return [];
  }
}

/** The library saved in this browser. Empty when there is none, or storage cannot be read. */
export function loadLibrary(): LibraryEntry[] {
  try {
    return parseLibrary(JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

/** Returns false if it could not be written (storage blocked or full). */
export function saveLibrary(library: LibraryEntry[]): boolean {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(library));
    return true;
  } catch {
    return false;
  }
}
