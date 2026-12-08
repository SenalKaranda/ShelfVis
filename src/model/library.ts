/**
 * The Custom library: custom items saved to use again ("Dell 27in monitor, 24 × 8 × 16").
 *
 * There is one library per browser, shared by every layout, under its own storage key. Placing an
 * entry makes a copy in the layout, with its own I-### ID, contents and notes. The copy remembers
 * the entry it came from (CustomItem.link) and follows it: its label, size, colour, whether
 * copies stack and whether anything goes on top of it are the entry's, in every layout (links.ts
 * keeps them so).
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

/** A saved item as it is typed or read: the template, and whether its copies may be stacked on each other. */
export interface Saved extends Template {
  /** "Copies stack": copies of this saved item go on top of each other, like identical bins. Off unless it says so. */
  stacks?: boolean;
  /** "Nothing goes on top of it": no copy of it carries anything (a backpack, a lamp). Off unless it says so: an item has a flat top. */
  noTop?: boolean;
}

export interface LibraryEntry extends Saved {
  id: string;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
/** An item as it is saved: a label, and the colour in lower case. Its sizes are kept exactly as they are (42 cm is 42 / 2.54 in, not 16.535). */
const tidy = (t: Saved): Saved => ({ label: t.label.trim() || 'Custom item', w: t.w, d: t.d, h: t.h, color: t.color.toLowerCase(), ...(t.stacks ? { stacks: true } : {}), ...(t.noTop ? { noTop: true } : {}) });

/** Two saved items are the same when label, size (to a thousandth of an inch) and colour all match. Whether copies stack, and whether things go on top, do not count. */
export function sameTemplate(a: Template, b: Template): boolean {
  const x = tidy(a);
  const y = tidy(b);
  return x.label === y.label && round(x.w) === round(y.w) && round(x.d) === round(y.d) && round(x.h) === round(y.h) && x.color === y.color;
}

export const findEntry = (library: LibraryEntry[], t: Template): LibraryEntry | null => library.find((e) => sameTemplate(e, t)) ?? null;

/** Save an item. One that is already there (same label, size and colour) is not saved twice. */
export function addEntry(library: LibraryEntry[], t: Saved): { library: LibraryEntry[]; entry: LibraryEntry; added: boolean } {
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
export function updateEntry(library: LibraryEntry[], id: string, t: Saved): LibraryEntry[] {
  if (!library.some((e) => e.id === id) || library.some((e) => e.id !== id && sameTemplate(e, t))) return library;
  return library.map((e) => (e.id === id ? { ...tidy(t), id } : e));
}

/**
 * Add the entries of another library (a file being imported), leaving out the ones already here.
 * `ids` says what each incoming entry is called here: the id of the entry that was here already
 * (the same label, size and colour: the one here stays as it is), or of the one just added. The
 * copies a file's layouts hold are pointed at those (links.ts, remapLinks).
 */
export function mergeLibrary(library: LibraryEntry[], incoming: ReadonlyArray<Saved & { id?: string }>): { library: LibraryEntry[]; added: number; ids: Map<string, string> } {
  let next = library;
  let added = 0;
  const ids = new Map<string, string>();
  for (const t of incoming) {
    const have = findEntry(next, t);
    if (!have && next.length >= MAX_ENTRIES) continue;
    const r = addEntry(next, t);
    next = r.library;
    if (r.added) added++;
    if (t.id !== undefined) ids.set(t.id, r.entry.id);
  }
  return { library: next, added, ids };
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
    const t: Saved = {
      label: typeof v.label === 'string' ? v.label.slice(0, 200) : '',
      w, d, h,
      color: typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color : DEFAULT_COLOR,
      ...(v.stacks === true ? { stacks: true } : {}),
      ...(v.noTop === true ? { noTop: true } : {}),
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

/**
 * Whether the library can be told from what is saved: nothing saved yet is a library with nothing
 * in it, but storage that cannot be read, or holds something else, says nothing about which saved
 * items exist. (Copies are only made to follow a library that can be read: links.ts.)
 */
export function libraryReadable(): boolean {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY);
    return raw === null || Array.isArray(JSON.parse(raw));
  } catch {
    return false;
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
