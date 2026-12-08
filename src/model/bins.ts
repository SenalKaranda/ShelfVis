/**
 * Bin sizes: the one place they live, for every layout.
 *
 * There are two kinds. The catalog (catalog.ts) is built in and the same for everybody. "Custom bins"
 * are the sizes the owner typed in; they are kept in this browser under their own storage key,
 * like the Custom library, and are shared by every layout. Beside them the registry keeps how
 * many of each size are owned (one count per size, whatever layout it is used in) and the
 * colours chosen for catalog sizes.
 *
 * A layout holds no sizes, only the ids its stacks refer to. `binTypes(registry)` makes the list
 * the rules work with; sized.ts puts it beside a layout. A file is different: it has to open in a
 * browser that has never seen these sizes, so it carries the ones it uses (io.ts, backup.ts), and
 * `adoptTypes` takes them into the registry when the file is opened.
 */
import { CATALOG, catalogEntry, isCatalogId, LID_GROUPS } from './catalog';
import { layoutName, PALETTE, uid } from './defaults';
import { binsOf } from './rules';
import type { BinType, Bin, Column, Layout } from './types';

export const BINS_KEY = 'shelfvis.bins.v1';
const MAX_MINE = 500;
const DEFAULT_COLOR = '#64748b';

/**
 * One of the owner's own sizes. It may be in a lid group (`lid`): a catalog one, or one made of
 * the owner's own sizes. It carries smaller things only if the owner says it has a flat top
 * (`flatTop`): a size without it is taken for an open bin.
 */
export type MyBin = Omit<BinType, 'group' | 'owned' | 'frontOpening' | 'lidded'>;

export interface BinRegistry {
  /** Custom bins, in the order they were added. Their codes differ from each other (not necessarily from the catalog's). */
  mine: MyBin[];
  /** How many are owned, by size id, for catalog sizes and Custom bins alike. A size that is not here is not tracked. */
  owned: Record<string, number>;
  /** The colour chosen for a catalog size, by id, where it is not the catalog's own. */
  colors: Record<string, string>;
}

export const emptyBins = (): BinRegistry => ({ mine: [], owned: {}, colors: {} });

const has = (o: Record<string, unknown>, key: string) => Object.hasOwn(o, key);

/**
 * Every bin size there is, in the order they are shown: the catalog lines, then Custom bins.
 * This list is what "the bin sizes" means anywhere in the app.
 */
export function binTypes(reg: BinRegistry): BinType[] {
  const owned = (id: string) => (has(reg.owned, id) ? reg.owned[id] : null);
  return [
    ...CATALOG.flatMap((line) =>
      line.bins.map((b) => ({
        id: b.id, group: line.id, code: b.code, name: b.name, w: b.w, d: b.d, h: b.h, overlap: 0, owned: owned(b.id),
        color: has(reg.colors, b.id) ? reg.colors[b.id] : b.color,
        ...(b.lid ? { lid: b.lid } : {}),
        ...(line.frontOpening ? { frontOpening: true } : {}),
        // A box with its lid on has a flat top: things can stand on it.
        ...(line.lidded ? { lidded: true, flatTop: true } : {}),
      })),
    ),
    ...reg.mine.map((m) => ({ ...m, group: 'mine' as const, owned: owned(m.id) })),
  ];
}

// ---------------------------------------------------------------------------
// Codes, colours and what counts as the same size
// ---------------------------------------------------------------------------

/** A code as it is compared: codes differ by more than case and spaces. */
export const codeKey = (code: string): string => code.trim().toUpperCase();

/** A code no row has: the one asked for, or XL-2, XL-3… if it is taken. */
export function freeCode(code: string, rows: ReadonlyArray<{ code: string }>): string {
  const taken = new Set(rows.map((t) => codeKey(t.code)));
  if (!taken.has(codeKey(code))) return code;
  for (let i = 2; ; i++) if (!taken.has(codeKey(`${code}-${i}`))) return `${code}-${i}`;
}

/**
 * The colour for a new row: the one asked for if no row has it, else the palette colour that the
 * fewest rows have (the first of them). So rows differ in colour until the palette runs out.
 */
export function freeColor(rows: ReadonlyArray<{ color: string }>, wanted?: string): string {
  const used = new Map<string, number>();
  for (const t of rows) used.set(t.color.toLowerCase(), (used.get(t.color.toLowerCase()) ?? 0) + 1);
  const count = (hex: string) => used.get(hex.toLowerCase()) ?? 0;
  if (wanted && count(wanted) === 0) return wanted;
  let best = PALETTE[0].hex;
  for (const c of PALETTE) if (count(c.hex) < count(best)) best = c.hex;
  return wanted && count(wanted) === count(best) ? wanted : best;
}

type Size = Pick<BinType, 'code' | 'w' | 'd' | 'h' | 'overlap'>;
const near = (a: number, b: number) => Math.abs(a - b) < 0.0005;

/** Two sizes are the same bin when code, width, depth, height and stack overlap all match. Name and colour do not count. */
export const sameSize = (a: Size, b: Size): boolean =>
  codeKey(a.code) === codeKey(b.code) && near(a.w, b.w) && near(a.d, b.d) && near(a.h, b.h) && near(a.overlap || 0, b.overlap || 0);

/** The catalog size that is exactly this one (code and all, or the code it had before), if there is one. */
export function catalogTwin(t: Size): BinType | undefined {
  for (const line of CATALOG) {
    for (const { oldCode, ...b } of line.bins) {
      const twin = sameSize({ ...b, overlap: 0 }, t) || (oldCode !== undefined && sameSize({ ...b, code: oldCode, overlap: 0 }, t));
      if (twin) return { ...b, group: line.id, overlap: 0, owned: null };
    }
  }
  return undefined;
}

/**
 * What is wrong with a code for one of the Custom bins: it is missing, or another of the Custom bins has it.
 * (A catalog size may have the same code: the two are told apart by where they are listed.)
 */
export function codeProblem(mine: ReadonlyArray<Pick<MyBin, 'id' | 'code'>>, id: string, code: string): string | undefined {
  const key = codeKey(code);
  if (!key) return 'Give it a code';
  return mine.some((m) => m.id !== id && codeKey(m.code) === key) ? `Another of your bins is called ${key}` : undefined;
}

// ---------------------------------------------------------------------------
// Changing the registry. Each returns a new registry; the one given is never changed.
// ---------------------------------------------------------------------------

/**
 * A row with nothing typed yet, for a list that is still being written (the setup): no code, no
 * name, and sizes of 0, which stand for "not measured yet". The registry cannot hold such a row.
 */
export function emptyBin(rows: ReadonlyArray<{ color: string }>): MyBin {
  return { id: uid('mb-'), code: '', name: '', w: 0, d: 0, h: 0, overlap: 0, color: freeColor(rows) };
}

/** Add a size with placeholder numbers for the owner to correct. Its code is "NEW", or "NEW2", "NEW3"… if that is taken. */
export function addBlank(reg: BinRegistry): { registry: BinRegistry; bin: MyBin } {
  let code = 'NEW';
  for (let i = 2; reg.mine.some((t) => codeKey(t.code) === code); i++) code = `NEW${i}`;
  const bin: MyBin = { id: uid('mb-'), code, name: 'New bin size', w: 10, d: 10, h: 5, overlap: 0, color: freeColor(reg.mine) };
  return { registry: { ...reg, mine: [...reg.mine, bin] }, bin };
}

/**
 * Add a size the owner typed in whole (the quick form under CUSTOM): the code in capitals, the
 * name the code unless one was given, a colour no other of their sizes has. Refused (null) for a
 * code that cannot be used, a size that is not one, and when the list is full.
 */
export function addSize(reg: BinRegistry, size: Pick<MyBin, 'code' | 'name' | 'w' | 'd' | 'h' | 'flatTop'>): { registry: BinRegistry; bin: MyBin } | null {
  if (codeProblem(reg.mine, '', size.code) || reg.mine.length >= MAX_MINE) return null;
  if (![size.w, size.d, size.h].every((n) => Number.isFinite(n) && n > 0)) return null;
  const code = codeKey(size.code);
  const bin: MyBin = { id: uid('mb-'), code, name: size.name.trim() || code, w: size.w, d: size.d, h: size.h, overlap: 0, color: freeColor(reg.mine), ...(size.flatTop ? { flatTop: true } : {}) };
  return { registry: { ...reg, mine: [...reg.mine, bin] }, bin };
}

/** A copy of a catalog size among Custom bins, to correct where the owner's bin differs from the listing. */
export function copyToMine(reg: BinRegistry, catalogId: string): { registry: BinRegistry; bin: MyBin } | null {
  const entry = catalogEntry(catalogId);
  if (!entry) return null;
  const { bin: b } = entry;
  const bin: MyBin = {
    id: uid('mb-'), code: freeCode(b.code, reg.mine), name: `${b.name} (my size)`, w: b.w, d: b.d, h: b.h, overlap: 0,
    color: has(reg.colors, b.id) ? reg.colors[b.id] : b.color,
  };
  return { registry: { ...reg, mine: [...reg.mine, bin] }, bin };
}

/**
 * Change one of the Custom bins. Refused (the same registry comes back) for an id that is not one of
 * them, and for a code that is empty or that another of the Custom bins has.
 */
export function updateMine(reg: BinRegistry, id: string, patch: Partial<Omit<MyBin, 'id'>>): BinRegistry {
  const at = reg.mine.findIndex((m) => m.id === id);
  if (at < 0) return reg;
  if (patch.code !== undefined && codeProblem(reg.mine, id, patch.code)) return reg;
  const next = { ...reg.mine[at], ...patch };
  if (patch.code !== undefined) next.code = codeKey(patch.code);
  if (!next.flatTop) delete next.flatTop;
  return { ...reg, mine: reg.mine.map((m, i) => (i === at ? next : m)) };
}

// ---------------------------------------------------------------------------
// "Stacks with": the lid group of one of the Custom bins
// ---------------------------------------------------------------------------

/** What one of the Custom bins can be said to stack with: nothing but its own size, a lid group of the catalog, or another of the Custom bins. */
export interface LidChoice {
  /** '' for none; a catalog lid group id; or `bin:<id>` for another of the Custom bins. */
  value: string;
  label: string;
}

const NO_LID: LidChoice = { value: '', label: 'Only its own size' };

/** The choices for one of the Custom bins, in the order they are listed. */
export function lidChoices(reg: BinRegistry, id: string): LidChoice[] {
  return [
    NO_LID,
    ...LID_GROUPS.map((g) => ({ value: g.id, label: g.label })),
    ...reg.mine.filter((m) => m.id !== id).map((m) => ({ value: `bin:${m.id}`, label: `Custom ${m.code}` })),
  ];
}

/** The choice in force for one of the Custom bins: its catalog group, or the first other Custom bin in its own group. */
export function lidChoice(reg: BinRegistry, id: string): string {
  const lid = reg.mine.find((m) => m.id === id)?.lid;
  if (!lid) return '';
  if (LID_GROUPS.some((g) => g.id === lid)) return lid;
  const other = reg.mine.find((m) => m.id !== id && m.lid === lid);
  return other ? `bin:${other.id}` : '';
}

/**
 * Set what one of the Custom bins stacks with (a value of lidChoices). Choosing another of the
 * Custom bins joins that bin's group; if it has none yet, the two start one. Choosing nothing
 * takes the bin out of its group, and the others stay in it.
 */
export function setLid(reg: BinRegistry, id: string, value: string): BinRegistry {
  if (!reg.mine.some((m) => m.id === id)) return reg;
  const put = (pairs: Record<string, string | undefined>): BinRegistry => ({
    ...reg,
    mine: reg.mine.map((m) => {
      if (!has(pairs, m.id)) return m;
      const { lid: _was, ...rest } = m;
      return pairs[m.id] ? { ...rest, lid: pairs[m.id] } : rest;
    }),
  });
  if (!value) return put({ [id]: undefined });
  if (!value.startsWith('bin:')) return LID_GROUPS.some((g) => g.id === value) ? put({ [id]: value }) : reg;
  const other = reg.mine.find((m) => m.id === value.slice(4) && m.id !== id);
  if (!other) return reg;
  const lid = other.lid ?? uid('own-');
  return put({ [id]: lid, [other.id]: lid });
}

/** Take one of the Custom bins out, with its owned count. Whether anything still uses it is for the caller to check (binUsage). */
export function removeMine(reg: BinRegistry, id: string): BinRegistry {
  if (!reg.mine.some((m) => m.id === id)) return reg;
  const { [id]: _gone, ...owned } = reg.owned;
  return { ...reg, mine: reg.mine.filter((m) => m.id !== id), owned };
}

/** Put back one of the Custom bins that was removed, where it was. A no-op if its id is there again; a code that was taken meanwhile is changed. */
export function restoreMine(reg: BinRegistry, bin: MyBin, index: number, owned: number | null): BinRegistry {
  if (reg.mine.some((m) => m.id === bin.id) || isCatalogId(bin.id)) return reg;
  const at = Math.max(0, Math.min(index, reg.mine.length));
  const back = { ...bin, code: freeCode(bin.code, reg.mine) };
  return { ...reg, mine: [...reg.mine.slice(0, at), back, ...reg.mine.slice(at)], owned: owned === null ? reg.owned : { ...reg.owned, [bin.id]: owned } };
}

/** How many of a size are owned; null stops tracking it. For a catalog size or one of the Custom bins. */
export function setOwned(reg: BinRegistry, id: string, owned: number | null): BinRegistry {
  if (!isCatalogId(id) && !reg.mine.some((m) => m.id === id)) return reg;
  if (owned === null) {
    if (!has(reg.owned, id)) return reg;
    const { [id]: _gone, ...rest } = reg.owned;
    return { ...reg, owned: rest };
  }
  const n = Math.max(0, Math.floor(owned));
  return reg.owned[id] === n && has(reg.owned, id) ? reg : { ...reg, owned: { ...reg.owned, [id]: n } };
}

/** The colour of a size. For a catalog size it is kept as a choice of this browser; choosing the catalog's own colour forgets the choice. */
export function setColor(reg: BinRegistry, id: string, color: string): BinRegistry {
  const entry = catalogEntry(id);
  if (!entry) return updateMine(reg, id, { color });
  if (color.toLowerCase() === entry.bin.color.toLowerCase()) {
    if (!has(reg.colors, id)) return reg;
    const { [id]: _gone, ...rest } = reg.colors;
    return { ...reg, colors: rest };
  }
  return { ...reg, colors: { ...reg.colors, [id]: color } };
}

// ---------------------------------------------------------------------------
// Who uses a size
// ---------------------------------------------------------------------------

function* everyBin(layout: Pick<Layout, 'units' | 'holding'>): Generator<Bin> {
  for (const u of layout.units) for (const s of u.shelves) for (const c of s.columns) yield* binsOf(c);
  for (const c of layout.holding) yield* binsOf(c);
}

/** How many bins of each size a layout has (on shelves and in holding), by size id. Sizes it does not use are not in the map. */
export function usedTypes(layout: Pick<Layout, 'units' | 'holding'>): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of everyBin(layout)) out.set(b.typeId, (out.get(b.typeId) ?? 0) + 1);
  return out;
}

/** The layouts that have bins of this size, each with how many. Empty when nothing uses it. */
export function binUsage(layouts: ReadonlyArray<Layout>, typeId: string): Array<{ name: string; bins: number }> {
  return layouts.flatMap((l) => {
    const bins = usedTypes(l).get(typeId) ?? 0;
    return bins ? [{ name: layoutName(l), bins }] : [];
  });
}

// ---------------------------------------------------------------------------
// Sizes that arrive with a file, or with a layout from before sizes were shared
// ---------------------------------------------------------------------------

/** A bin size as a file has it. */
export interface FileBinType extends MyBin {
  owned: number | null;
  /**
   * Set by the migration (migrate.ts) on a size that became a catalog entry: the numbers the file
   * had for it, when they were not the catalog's.
   */
  was?: Pick<BinType, 'w' | 'd' | 'h' | 'overlap'>;
}

export interface Adoption {
  registry: BinRegistry;
  /** The id each incoming size has here. A stack that refers to the first now means the second. */
  ids: Map<string, string>;
  /** The sizes that were not here and are now among Custom bins. */
  added: MyBin[];
  /** Sizes whose code another of the Custom bins had: the code the file used, and the one given instead. */
  renamed: Array<{ from: string; to: string }>;
}

/**
 * Take sizes that came from somewhere else into the registry, and say where each one went.
 *
 *  1. A catalog id means that catalog size, whatever numbers came with it.
 *  2. A size that is exactly a catalog size (code, width, depth, height, no overlap) is that one.
 *  3. A size that is exactly one of the Custom bins is that one: the same size from two layouts is kept once.
 *  4. Anything else becomes a new one of the Custom bins. It keeps its id where that is free, and its code
 *     unless another of the Custom bins has it (then it is XL-2, XL-3…).
 *
 * Owned counts: the larger of the count here and the one that came with the size. With `colors`,
 * a colour that differs from the catalog's is kept for a catalog size that has none chosen yet
 * (for data that was this browser's own; not for somebody else's file).
 *
 * The same registry object comes back when nothing in it had to change.
 */
export function adoptTypes(reg: BinRegistry, incoming: ReadonlyArray<FileBinType>, opts: { colors?: boolean } = {}): Adoption {
  let mine = reg.mine;
  let owned = reg.owned;
  let colors = reg.colors;
  const ids = new Map<string, string>();
  const added: MyBin[] = [];
  const renamed: Adoption['renamed'] = [];
  const taken = (id: string) => isCatalogId(id) || mine.some((m) => m.id === id);
  const freeId = (id: string) => {
    if (id && !taken(id)) return id;
    for (let i = 2; ; i++) if (!taken(`${id || 'mb'}-${i}`)) return `${id || 'mb'}-${i}`;
  };
  /** Lid groups of the owner's own making: what an incoming group is called here, once one of its sizes turned out to be in a group already. */
  const lids = new Map<string, string>();
  const lidHere = (lid: string | undefined) => (lid ? (lids.get(lid) ?? lid) : undefined);
  for (const t of incoming) {
    if (ids.has(t.id)) continue;
    let target = isCatalogId(t.id) ? t.id : (catalogTwin(t)?.id ?? mine.find((m) => sameSize(m, t))?.id);
    // A size that is here already keeps the lid group it has here; one without a group joins the incoming one, so stacks that came with it still hold.
    const here = target ? mine.find((m) => m.id === target) : undefined;
    if (here && t.lid) {
      if (here.lid) lids.set(t.lid, lids.get(t.lid) ?? here.lid);
      else mine = mine.map((m) => (m.id === here.id ? { ...m, lid: lidHere(t.lid) } : m));
    }
    // The same for a flat top: where the incoming size has one, the one here gets it, so what came standing on it still may.
    if (here && t.flatTop && !here.flatTop) mine = mine.map((m) => (m.id === here.id ? { ...m, flatTop: true } : m));
    if (!target) {
      if (mine.length >= MAX_MINE) continue;
      const code = freeCode(codeKey(t.code), mine);
      if (code !== codeKey(t.code)) renamed.push({ from: codeKey(t.code), to: code });
      const bin: MyBin = { id: freeId(t.id), code, name: t.name.trim() || code, w: t.w, d: t.d, h: t.h, overlap: t.overlap || 0, color: t.color, ...(t.lid ? { lid: lidHere(t.lid) } : {}), ...(t.flatTop ? { flatTop: true } : {}) };
      mine = [...mine, bin];
      added.push(bin);
      target = bin.id;
    }
    ids.set(t.id, target);
    if (t.owned !== null && !(has(owned, target) && owned[target] >= t.owned)) owned = { ...owned, [target]: t.owned };
    const entry = opts.colors ? catalogEntry(target) : undefined;
    if (entry && !has(colors, target) && t.color.toLowerCase() !== entry.bin.color.toLowerCase()) colors = { ...colors, [target]: t.color };
  }
  const same = mine === reg.mine && owned === reg.owned && colors === reg.colors;
  return { registry: same ? reg : { mine, owned, colors }, ids, added, renamed };
}

/** A registry's own sizes as a file would carry them: what `adoptTypes` takes in when two registries are joined. */
export function asFileTypes(reg: BinRegistry): FileBinType[] {
  return binTypes(reg)
    .filter((t) => t.group === 'mine' || t.owned !== null)
    .map(asFileType);
}

/** A size as a file carries it: without what the catalog says about its line. */
export const asFileType = ({ group: _group, frontOpening: _front, lidded: _lidded, ...t }: BinType): FileBinType => t;

/** The layout with its stacks pointing at the ids `adoptTypes` gave. The same object comes back if none of them changes. */
export function remapTypes<L extends Pick<Layout, 'units' | 'holding'>>(layout: L, ids: ReadonlyMap<string, string>): L {
  let changed = false;
  const col = (c: Column): Column => {
    if (!c.things.some((t) => t.kind === 'bin' && (ids.get(t.typeId) ?? t.typeId) !== t.typeId)) return c;
    changed = true;
    return { ...c, things: c.things.map((t) => (t.kind === 'bin' ? { ...t, typeId: ids.get(t.typeId) ?? t.typeId } : t)) };
  };
  const units = layout.units.map((u) => ({ ...u, shelves: u.shelves.map((s) => ({ ...s, columns: s.columns.map(col) })) }));
  const holding = layout.holding.map(col);
  return changed ? { ...layout, units, holding } : layout;
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const size = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 10000 ? v : null);
const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

/**
 * Read a registry from anything: storage, or the field of a backup file. Never throws. Whatever
 * is not usable is left out: a size without real numbers, a second size with an id or a code that
 * is taken, a count or a colour for a size that does not exist.
 */
export function parseRegistry(value: unknown): BinRegistry {
  const out = emptyBins();
  if (!isObj(value)) return out;
  for (const v of Array.isArray(value.mine) ? value.mine : []) {
    if (out.mine.length >= MAX_MINE) break;
    if (!isObj(v)) continue;
    const w = size(v.w);
    const d = size(v.d);
    const h = size(v.h);
    const id = typeof v.id === 'string' && v.id.length > 0 && v.id.length < 100 ? v.id : '';
    const code = typeof v.code === 'string' ? codeKey(v.code).slice(0, 24) : '';
    if (w === null || d === null || h === null || !id || !code) continue;
    if (isCatalogId(id) || out.mine.some((m) => m.id === id || codeKey(m.code) === code)) continue;
    const overlap = typeof v.overlap === 'number' && Number.isFinite(v.overlap) && v.overlap >= 0 && v.overlap <= 10000 ? v.overlap : 0;
    const lid = typeof v.lid === 'string' && v.lid.length > 0 && v.lid.length < 100 ? { lid: v.lid } : {};
    // Absent in what was saved before there was a choice: such a size is an open bin, as it always was.
    const flat = v.flatTop === true ? { flatTop: true } : {};
    out.mine.push({ id, code, name: typeof v.name === 'string' && v.name.trim() ? v.name.slice(0, 200) : code, w, d, h, overlap, color: hex(v.color) ? v.color : DEFAULT_COLOR, ...lid, ...flat });
  }
  const known = (id: string) => isCatalogId(id) || out.mine.some((m) => m.id === id);
  for (const [id, n] of Object.entries(isObj(value.owned) ? value.owned : {})) {
    if (known(id) && typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1_000_000) out.owned[id] = Math.floor(n);
  }
  for (const [id, c] of Object.entries(isObj(value.colors) ? value.colors : {})) {
    if (isCatalogId(id) && hex(c) && c.toLowerCase() !== catalogEntry(id)!.bin.color.toLowerCase()) out.colors[id] = c;
  }
  return out;
}

export interface LoadedBins {
  registry: BinRegistry;
  /** The saved text it was read from; null when nothing was saved yet, undefined when storage could not be read at all. */
  raw: string | null | undefined;
}

/** The registry saved in this browser. Empty when there is none, or it cannot be read. */
export function loadBins(): LoadedBins {
  let raw: string | null;
  try {
    raw = localStorage.getItem(BINS_KEY);
  } catch {
    return { registry: emptyBins(), raw: undefined };
  }
  try {
    return { registry: parseRegistry(JSON.parse(raw ?? 'null')), raw };
  } catch {
    return { registry: emptyBins(), raw };
  }
}

export type BinsSaved =
  | { ok: true; raw: string }
  /** Storage no longer holds what this tab last read or wrote: another tab saved. Nothing was written. */
  | { ok: false; conflict: true }
  | { ok: false; conflict: false };

/**
 * Write the registry. `expected` is the saved text this tab last read or wrote; if storage holds
 * something else, another tab got there first and the write is refused, as for layouts
 * (storage.ts). Pass undefined to skip the check.
 */
export function saveBins(reg: BinRegistry, expected?: string | null): BinsSaved {
  try {
    if (expected !== undefined && localStorage.getItem(BINS_KEY) !== expected) return { ok: false, conflict: true };
    const raw = JSON.stringify({ mine: reg.mine, owned: reg.owned, colors: reg.colors });
    localStorage.setItem(BINS_KEY, raw);
    return { ok: true, raw };
  } catch {
    return { ok: false, conflict: false };
  }
}
