/**
 * Physical rules: what fits where. Pure functions, no React.
 *
 * Rules enforced
 *  1. A column stands somewhere on the floor of its shelf: `x` from the left end, `z` back from
 *     the front edge. Things are put down at the front (z = 0) and can be moved back afterwards,
 *     so one thing may stand behind another.
 *  2. Nothing sticks out of the shelf: x + width stays inside its width, z + depth inside its depth.
 *  3. Height (the whole column) must not exceed shelf clear height − headroom.
 *  4. Two columns clash only if they overlap from side to side AND from front to back. Side by
 *     side they keep `gap` between them; one behind the other they may touch (nothing is lifted
 *     out front to back). Dropping something where a neighbour is slides the neighbours that
 *     share depth with it aside (see `shove`).
 *  5. What may stand on what, pair by pair up a column (see `pairRule`):
 *       - a bin on a bin of its own size, always;
 *       - a bin on a bin of a size that takes the same lid, in a layout that allows it
 *         (settings.stacking 'lid');
 *       - a copy of a saved item on another copy of it, where that item says its copies stack;
 *       - anything on a thing with a flat top that is at least as wide and as deep as it is, as
 *         the two stand, in a layout that allows it (settings.freeStack). A lidded box has a
 *         flat top, and so has a custom item unless it says otherwise; an open bin has none.
 *     The first three stand the same way round; in the last, each may be turned on its own.
 */
import type { Template } from './library';
import { fmt, lenText } from './units';
import type { Bin, BinType, Column, ColumnRef, CustomItem, Layout, Shelf, SizedLayout, Thing, Unit } from './types';

export const EPS = 1e-6;

function roundTo(n: number, step: number): number {
  if (!(step > 0)) return n;
  return Math.round(n / step) * step;
}

export function getType(layout: SizedLayout, typeId: string): BinType | undefined {
  return layout.binTypes.find((t) => t.id === typeId);
}

/** Height of n stacked bins of a type. */
export function stackHeight(type: Pick<BinType, 'h' | 'overlap'>, n: number): number {
  if (n <= 0) return 0;
  return n * type.h - (n - 1) * Math.max(0, type.overlap || 0);
}

export interface Dims {
  w: number;
  d: number;
  h: number;
}

/** What a bin is taken for when its size is not among the bin sizes: drawn small and grey, and reported as a problem. */
const MISSING_TYPE: BinType = {
  id: '?', group: 'mine', code: '?', name: 'Unknown bin size', w: 1, d: 1, h: 1, overlap: 0, owned: null, color: '#999999',
};

/** The size of one bin. */
export function binType(layout: SizedLayout, bin: Pick<Bin, 'typeId'>): BinType {
  return getType(layout, bin.typeId) ?? MISSING_TYPE;
}

// ---------------------------------------------------------------------------
// Things, and what may stand on what
// ---------------------------------------------------------------------------

/** As much of a bin as the rules need: which size it is, how it stands, and whether it says nothing goes on it. A bin that is still being dragged out of ADD is one of these. */
export type BinLike = Pick<Bin, 'kind' | 'typeId' | 'turned' | 'noTop'>;
/** The same for a custom item. */
export type ItemLike = Pick<CustomItem, 'kind' | 'label' | 'w' | 'd' | 'h' | 'color' | 'link' | 'stacks' | 'noTop' | 'turned'>;
export type ThingLike = BinLike | ItemLike;

export const isBin = <T extends { kind: 'bin' | 'item' }>(t: T): t is Extract<T, { kind: 'bin' }> => t.kind === 'bin';
export const isItem = <T extends { kind: 'bin' | 'item' }>(t: T): t is Extract<T, { kind: 'item' }> => t.kind === 'item';

/** The bins of a column, bottom first. */
export const binsOf = (col: Pick<Column, 'things'>): Bin[] => col.things.filter(isBin);
/** The custom items of a column, bottom first. */
export const itemsOf = (col: Pick<Column, 'things'>): CustomItem[] => col.things.filter(isItem);

/** Every thing of the column stands turned a quarter. */
export const columnTurned = (col: Pick<Column, 'things'>): boolean => col.things.every((t) => t.turned === true);

/** The same thing, turned a quarter from how it stands. */
export function turnOver<T extends { turned?: boolean }>(t: T): T {
  const { turned, ...rest } = t;
  return (turned ? rest : { ...rest, turned: true }) as T;
}

/** A thing as it stands on the shelf: turned, its depth is across the front and its width front to back. */
export function thingDims(layout: SizedLayout, t: ThingLike): Dims {
  const s = t.kind === 'bin' ? binType(layout, t) : t;
  return t.turned ? { w: s.d, d: s.w, h: s.h } : { w: s.w, d: s.d, h: s.h };
}

/** The colour a thing is drawn in: its own, or for a bin without one, its size's. */
export const thingColor = (layout: SizedLayout, t: Thing): string => (t.kind === 'bin' ? (t.color ?? binType(layout, t).color) : t.color);

/** What a thing is called in a message: "XL bin", or its label in quotes for a custom item. */
export function thingName(layout: SizedLayout, t: ThingLike): string {
  return t.kind === 'bin' ? `${binType(layout, t).code} bin` : `"${t.label.trim() || 'custom item'}"`;
}

/**
 * One bin, by what tells it from the others of its size: its label in quotes, else its permanent
 * ID ("B-004"), else (where the layout shows position codes only) "the S5L bin".
 */
export function binCalled(layout: SizedLayout, b: BinLike & Partial<Pick<Bin, 'label' | 'ref'>>): string {
  const label = b.label?.trim();
  if (label) return `"${label}"`;
  return showsIds(layout) && b.ref ? b.ref : `the ${thingName(layout, b)}`;
}

/** Why nothing goes on a bin that says so: "Nothing goes on top of B-004 (it says so)." */
const noTopWords = (layout: SizedLayout, b: BinLike): string => `Nothing goes on top of ${binCalled(layout, b)} (it says so).`;

/** Things can stand on it: a bin whose size has a flat top, or a custom item that does not say "nothing goes on top". */
function hasFlatTop(layout: SizedLayout, t: ThingLike): boolean {
  return t.kind === 'bin' ? binType(layout, t).flatTop === true : t.noTop !== true;
}

/** Which rule lets `upper` stand directly on `lower`. */
export type PairRule =
  /** Two bins of one size. */
  | 'identical'
  /** Two bins whose sizes take the same lid, in a layout that stacks those. */
  | 'lid'
  /** Two copies of one saved item whose copies stack. */
  | 'copies'
  /** Something no wider and no deeper than the flat top it stands on, in a layout that allows that. */
  | 'free';

const sameTurn = (a: ThingLike, b: ThingLike) => !a.turned === !b.turned;

/**
 * May `upper` stand directly on `lower`, as the two stand? The rule that allows it, or null.
 * The first that applies is the answer, so a pair of identical lidded boxes is 'identical', not 'free'.
 */
export function pairRule(layout: SizedLayout, lower: ThingLike, upper: ThingLike): PairRule | null {
  // A bin that says nothing goes on it carries nothing at all, not even one of its own size.
  if (lower.kind === 'bin' && lower.noTop) return null;
  if (lower.kind === 'bin' && upper.kind === 'bin' && sameTurn(lower, upper)) {
    if (lower.typeId === upper.typeId) return 'identical';
    const lid = getType(layout, lower.typeId)?.lid;
    if (layout.settings.stacking === 'lid' && lid !== undefined && lid === getType(layout, upper.typeId)?.lid) return 'lid';
  }
  if (lower.kind === 'item' && upper.kind === 'item' && sameTurn(lower, upper) && lower.link !== undefined && lower.link === upper.link && lower.stacks === true && upper.stacks === true)
    return 'copies';
  if (layout.settings.freeStack && hasFlatTop(layout, lower)) {
    const on = thingDims(layout, lower);
    const it = thingDims(layout, upper);
    if (it.w <= on.w + EPS && it.d <= on.d + EPS) return 'free';
  }
  return null;
}

/**
 * Two items that were copies of one saved item, stacked while that was allowed, whose saved item
 * has since been deleted: they stopped following it, but they are still the same thing, and the
 * stack stands. Nothing more goes on such a stack by this (that is `pairRule`, which says no).
 */
function formerCopies(lower: ThingLike, upper: ThingLike): boolean {
  return (
    lower.kind === 'item' && upper.kind === 'item' && sameTurn(lower, upper) && lower.link === undefined && upper.link === undefined && lower.stacks === true && upper.stacks === true &&
    lower.label === upper.label && lower.w === upper.w && lower.d === upper.d && lower.h === upper.h && lower.color === upper.color
  );
}

/** May this pair stay as it is? As `pairRule`, and also what is left of a stack of copies (see formerCopies). */
export const pairStands = (layout: SizedLayout, lower: ThingLike, upper: ThingLike): boolean => pairRule(layout, lower, upper) !== null || formerCopies(lower, upper);

/** The codes of some bins, each once: "XL", or "4243+4244". */
const codesOf = (layout: SizedLayout, bins: ReadonlyArray<BinLike>, by = '+'): string => [...new Set(bins.map((b) => binType(layout, b).code))].join(by);

/**
 * Why `upper` cannot stand on `lower`, in the owner's words. (Asked once neither way round fits:
 * the sizes named are as the two stand now.)
 */
export function whyNotOn(layout: SizedLayout, lower: ThingLike, upper: ThingLike): string {
  if (lower.kind === 'bin' && lower.noTop) return noTopWords(layout, lower);
  const bins = lower.kind === 'bin' && upper.kind === 'bin';
  const lid = layout.settings.stacking === 'lid';
  if (layout.settings.freeStack && hasFlatTop(layout, lower)) {
    const on = thingDims(layout, lower);
    const it = thingDims(layout, upper);
    const wide = it.w > on.w + EPS;
    return `Too ${wide ? 'wide' : 'deep'} for the top of the ${thingName(layout, lower)}: ${wide ? `${lenText(it.w)} wide on ${lenText(on.w)}` : `${lenText(it.d)} deep on ${lenText(on.d)}`}.`;
  }
  if (layout.settings.freeStack && lower.kind === 'bin') return openTop(binType(layout, lower), lid);
  if (lower.kind === 'item' && lower.noTop) return `Nothing goes on top of ${thingName(layout, lower)}.`;
  // With "smaller things on larger ones" switched off, say so where it would have allowed this.
  const off = !layout.settings.freeStack && pairRule({ ...layout, settings: { ...layout.settings, freeStack: true } }, lower, upper) ? ' Smaller things on larger ones is switched off in this layout (Setup → Placement rules).' : '';
  if (bins) {
    const mine = binType(layout, upper).code;
    const theirs = binType(layout, lower).code;
    return (lid ? `${mine} and ${theirs} do not share a lid, so one can't go on the other.` : `Bins only stack on identical bins: ${mine} can't go on ${theirs}.`) + off;
  }
  if (lower.kind === 'item' && upper.kind === 'item') return `Only copies of one saved item stack, and only when its "Copies stack" is on (${thingName(layout, lower)}).${off}`;
  return 'This layout does not put smaller things on larger ones (Setup → Placement rules).';
}

/**
 * Why nothing but its own size goes on an open bin, in the words its line is known by: "An AkroBin
 * has an open top: only AkroBins of the same size go on it." One of the owner's own sizes is named by its code.
 */
function openTop(t: BinType, lid: boolean): string {
  if (t.group === 'akrobins') return 'An AkroBin has an open top: only AkroBins of the same size go on it.';
  if (t.group === 'readyspace') return 'A ReadySpace bin has an open top: only ReadySpace bins of the same size go on it.';
  const also = lid && t.lid !== undefined ? ', or boxes that share its lid,' : '';
  return `The ${t.code} bin has an open top: only ${t.code} bins${also} go on it.`;
}

/** One thing of a column as it stands on the shelf. */
export interface Box<T extends ThingLike = Thing> {
  thing: T;
  /** Its size, for a bin; null for a custom item. */
  type: BinType | null;
  /** Across the front, front to back, and its own height (as it stands: turned or not). */
  w: number;
  d: number;
  h: number;
  /** Its bottom, above the shelf. */
  y: number;
  /** Its left edge, from the left edge of the column: a narrower thing stands in the middle of a wider one. Front to back, every thing starts at the column's front. */
  dx: number;
}

/**
 * Things standing on each other, bottom first: where each one is. A bin sinks into the bin
 * below by its own stack overlap; a thing that stands on a flat top by the "smaller on larger"
 * rule, and any custom item, sits fully on top.
 */
function standing<T extends ThingLike>(layout: SizedLayout, things: ReadonlyArray<T>): Box<T>[] {
  const sizes = things.map((t) => thingDims(layout, t));
  const width = sizes.reduce((m, s) => Math.max(m, s.w), 0);
  let top = 0;
  return things.map((thing, i) => {
    const type = thing.kind === 'bin' ? binType(layout, thing) : null;
    const below = things[i - 1];
    const sinks = i > 0 && type !== null && below.kind === 'bin' && pairRule(layout, below, thing) !== 'free';
    const y = top - (sinks ? Math.max(0, type.overlap || 0) : 0);
    top = y + sizes[i].h;
    return { thing, type, ...sizes[i], y, dx: (width - sizes[i].w) / 2 };
  });
}

/** Every thing of a column as it stands, bottom first. */
export const columnBoxes = (layout: SizedLayout, col: Pick<Column, 'things'>): Box[] => standing(layout, col.things);

/** The outside of things standing on each other: as wide and as deep as the largest of them, as tall as all of them together. */
export function stackOf(layout: SizedLayout, things: ReadonlyArray<ThingLike>): Dims {
  const boxes = standing(layout, things);
  const last = boxes[boxes.length - 1];
  return { w: boxes.reduce((m, b) => Math.max(m, b.w), 0), d: boxes.reduce((m, b) => Math.max(m, b.d), 0), h: last ? last.y + last.h : 0 };
}

/** A column as it stands on the shelf. */
/** Things standing on each other, as far as the rules look at them. */
type Pile = { things: ReadonlyArray<ThingLike> };

export const columnDims = (layout: SizedLayout, col: Pile): Dims => stackOf(layout, col.things);

/** What tells two things of a column apart as kinds of thing: a bin's size, an item's saved item (or, without one, what it is). */
const kindKey = (t: ThingLike): string => (t.kind === 'bin' ? `bin:${t.typeId}` : t.link !== undefined ? `link:${t.link}` : `item:${t.label}|${t.w}|${t.d}|${t.h}`);

/** A column of more than one kind of thing: bins of several sizes, different items, or bins and items. */
export const isMixed = (col: Pile): boolean => col.things.some((t) => kindKey(t) !== kindKey(col.things[0]));

/** One thing's kind, as a stack's name says it: a bin's code ("XL"), an item's name in quotes ("Lamp"). */
const kindName = (layout: SizedLayout, t: ThingLike): string => (t.kind === 'bin' ? binType(layout, t).code : `"${t.label || 'custom item'}"`);

/**
 * What a column is called by what is in it. Things of one kind: that kind ("XL", or "Lamp" in
 * quotes). A mixed column: its layers bottom to top, each run of one kind as `code×k`, joined with
 * "+": "S11L+S1L", "S5L×2+S1L", `S5L+"Lamp"`. A mixed name has no count after it: "×N" at the end
 * of a name always means N of one kind (see describeColumn).
 */
export function stackCode(layout: SizedLayout, col: Pile): string {
  if (!isMixed(col)) return kindName(layout, col.things[0]);
  const runs: Array<{ key: string; name: string; n: number }> = [];
  for (const t of col.things) {
    const last = runs.at(-1);
    if (last?.key === kindKey(t)) last.n++;
    else runs.push({ key: kindKey(t), name: kindName(layout, t), n: 1 });
  }
  return runs.map((r) => (r.n > 1 ? `${r.name}×${r.n}` : r.name)).join('+');
}

/** Tallest stack a shelf accepts: clear height minus headroom (never negative). */
export function usableHeight(layout: Layout, shelf: Shelf): number {
  return Math.max(0, shelf.h - layout.settings.headroom);
}

/** "this shelf allows 16.5" (17" clear − 0.5" headroom)"; without a headroom rule there is no sum to show. */
function allowance(layout: Layout, shelf: Shelf): string {
  const { headroom } = layout.settings;
  return `this shelf allows ${lenText(usableHeight(layout, shelf))}` + (headroom > 0 ? ` (${lenText(shelf.h)} clear − ${lenText(headroom)} headroom)` : '');
}

/** " after keeping the 0.25" gap between neighbours", or nothing when neighbours may touch. */
function gapNote(layout: Layout): string {
  const { gap } = layout.settings;
  return gap > 0 ? `, after keeping the ${lenText(gap)} gap between neighbours` : '';
}

/**
 * A column in a message: "XL bin", "30239 stack ×2" (two of one size), "Lamp" in quotes, "Lamp" ×3;
 * a mixed one by its layers (stackCode): "S11L+S1L stack", "S5L×2+S1L stack".
 */
export function describeColumn(layout: SizedLayout, col: Pile): string {
  const n = col.things.length;
  const [first] = col.things;
  if (isMixed(col)) return `${stackCode(layout, col)} stack`;
  if (first.kind === 'item') return `"${first.label || 'custom item'}"${n > 1 ? ` ×${n}` : ''}`;
  const code = stackCode(layout, col);
  return n === 1 ? `${code} bin` : `${code} stack ×${n}`;
}

// ---------------------------------------------------------------------------
// Lookup helpers
// ---------------------------------------------------------------------------

export function* allShelves(layout: Layout): Generator<{ unit: Unit; unitIndex: number; shelf: Shelf; shelfIndex: number }> {
  for (let u = 0; u < layout.units.length; u++) {
    const unit = layout.units[u];
    for (let s = 0; s < unit.shelves.length; s++) yield { unit, unitIndex: u, shelf: unit.shelves[s], shelfIndex: s };
  }
}

/**
 * Every column in reading order: unit by unit, shelves top to bottom, columns left to right
 * (front to back where two start at the same place); then the holding area. (Permanent IDs are
 * issued in this order.)
 */
export function* allColumns(layout: Layout): Generator<Column> {
  for (const { shelf } of allShelves(layout)) yield* sortedColumns(shelf);
  yield* layout.holding;
}

/** Every bin and item of a layout, in the same order, bottom first within a column. */
export function* allThings(layout: Layout): Generator<Thing> {
  for (const c of allColumns(layout)) yield* c.things;
}

/** Are permanent IDs (B-012, I-003) shown, or only position codes? They are stored either way. */
export const showsIds = (layout: Layout) => layout.settings.codes === 'id+position';

export function findShelf(layout: Layout, shelfId: string) {
  for (const r of allShelves(layout)) if (r.shelf.id === shelfId) return r;
  return null;
}

export function findColumn(layout: Layout, columnId: string): ColumnRef | null {
  for (const r of allShelves(layout)) {
    const i = r.shelf.columns.findIndex((c) => c.id === columnId);
    if (i >= 0) return { ...r, column: r.shelf.columns[i], columnIndex: i };
  }
  const h = layout.holding.findIndex((c) => c.id === columnId);
  if (h >= 0) return { unit: null, unitIndex: -1, shelf: null, shelfIndex: -1, column: layout.holding[h], columnIndex: h };
  return null;
}

/** A bin or item by its id, with the column it is in and its level there (0 = bottom). */
export function findThing(layout: Layout, id: string) {
  const scan = (cols: Column[]) => {
    for (const c of cols) {
      const i = c.things.findIndex((t) => t.id === id);
      if (i >= 0) return { ref: findColumn(layout, c.id)!, column: c, index: i, thing: c.things[i] };
    }
    return null;
  };
  for (const r of allShelves(layout)) {
    const hit = scan(r.shelf.columns);
    if (hit) return hit;
  }
  return scan(layout.holding);
}

export function findBin(layout: Layout, binId: string) {
  const f = findThing(layout, binId);
  return f && f.thing.kind === 'bin' ? { ref: f.ref, column: f.column, binIndex: f.index, bin: f.thing } : null;
}

/** An item by its id, with the column it is in and its level there (0 = bottom). */
export function findItem(layout: Layout, itemId: string) {
  const f = findThing(layout, itemId);
  return f && f.thing.kind === 'item' ? { ref: f.ref, column: f.column, itemIndex: f.index, item: f.thing } : null;
}

export function shelfLabel(unit: Unit | null, shelf: Shelf | null): string {
  if (!unit || !shelf) return 'Holding area';
  return `${unit.name} › ${shelf.name}`;
}

/** Columns of a shelf sorted left → right, and front → back where two start at the same place. This is the order they are numbered in. */
export function sortedColumns(shelf: Shelf): Column[] {
  return [...shelf.columns].sort((a, b) => a.x - b.x || a.z - b.z);
}

/** Location code like U2-T1-C3 (column) or U2-T1-C3-L2 (level, 1 = bottom). */
export function locationCode(layout: Layout, columnId: string, level?: number): string {
  const ref = findColumn(layout, columnId);
  if (!ref) return '?';
  if (!ref.shelf) return `HOLD-${ref.columnIndex + 1}` + (level ? `-L${level}` : '');
  const colNo = sortedColumns(ref.shelf).findIndex((c) => c.id === columnId) + 1;
  return `U${ref.unitIndex + 1}-${ref.shelf.code || 'S' + (ref.shelfIndex + 1)}-C${colNo}` + (level ? `-L${level}` : '');
}

// ---------------------------------------------------------------------------
// Floor placement
// ---------------------------------------------------------------------------

export type Check = { ok: true } | { ok: false; reason: string };

/** A stretch of the shelf's depth: from `z` back from the front edge, `d` deep. */
export interface Band {
  z: number;
  d: number;
}

interface Candidate extends Dims, Band {
  x: number;
  label: string;
}

/** A column's footprint on the floor of its shelf. */
export interface Footprint extends Band {
  id: string;
  x: number;
  w: number;
}

export function footprint(layout: SizedLayout, c: Column): Footprint {
  const { w, d } = columnDims(layout, c);
  return { id: c.id, x: c.x, z: c.z, w, d };
}

/** Do two stretches of depth overlap? Touching (one right behind the other) is not overlapping. */
export const sharesDepth = (a: Band, b: Band): boolean => a.z < b.z + b.d - EPS && b.z < a.z + a.d - EPS;

/** Do two footprints overlap from side to side? Touching is not overlapping. */
const sharesWidth = (a: { x: number; w: number }, b: { x: number; w: number }): boolean => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS;

/** Two footprints clash: they share depth, and from side to side they are closer than the gap. */
const clash = (a: Omit<Footprint, 'id'>, b: Omit<Footprint, 'id'>, gap: number): boolean =>
  sharesDepth(a, b) && !(a.x + a.w + gap <= b.x + EPS) && !(b.x + b.w + gap <= a.x + EPS);

/**
 * Free horizontal intervals [start, end] on a shelf, respecting the gap rule.
 *
 * Without a `band`, a stretch of the front is free only where nothing stands at any depth: it
 * is clear from the front edge to the back, so anything that fits the shelf can go there. With
 * one, only the columns that reach into that stretch of the depth count.
 */
export function freeIntervals(layout: SizedLayout, shelf: Shelf, exclude: ReadonlySet<string> = new Set(), band?: Band): Array<[number, number]> {
  const gap = layout.settings.gap;
  const cols = sortedColumns(shelf).filter((c) => !exclude.has(c.id) && (!band || sharesDepth(band, footprint(layout, c))));
  const out: Array<[number, number]> = [];
  let cursor = 0;
  let first = true;
  for (const c of cols) {
    const { w } = columnDims(layout, c);
    const end = c.x - gap;
    const start = first ? 0 : cursor;
    if (end - start > EPS) out.push([start, end]);
    cursor = Math.max(cursor, c.x + w + gap);
    first = false;
  }
  const start = first ? 0 : cursor;
  if (shelf.w - start > EPS) out.push([start, shelf.w]);
  return out;
}

export function largestFree(layout: SizedLayout, shelf: Shelf, exclude?: ReadonlySet<string>, band?: Band): number {
  return freeIntervals(layout, shelf, exclude, band).reduce((m, [a, b]) => Math.max(m, b - a), 0);
}

/**
 * The one definition of "free" width shown anywhere in the app: the width of the shelf that is
 * clear from front to back, after keeping the gap from every neighbour. Room in front of or
 * behind something that does not fill the depth is not counted: how much of it can be used
 * depends on how deep the next thing is, so the number never promises more than there is.
 */
export function freeWidth(layout: SizedLayout, shelf: Shelf): number {
  return freeIntervals(layout, shelf).reduce((s, [a, b]) => s + (b - a), 0);
}

/** What the free-width figure means, for where it is shown. */
export function freeNote(layout: Layout): string {
  return `Width of this shelf that is clear from front to back${gapNote(layout)}. Room in front of or behind something is not counted.`;
}

function checkFit(layout: Layout, shelf: Shelf, c: Dims & { label: string }): Check {
  const usable = usableHeight(layout, shelf);
  if (c.d > shelf.d + EPS)
    return { ok: false, reason: `Too deep: ${c.label} is ${lenText(c.d)} deep, this shelf is ${lenText(shelf.d)} deep.` };
  if (c.h > usable + EPS)
    return {
      ok: false,
      reason: `Too tall: ${c.label} is ${lenText(c.h)} tall, ${allowance(layout, shelf)}.`,
    };
  if (c.w > shelf.w + EPS)
    return { ok: false, reason: `Too wide: ${c.label} is ${lenText(c.w)} wide, this shelf is ${lenText(shelf.w)} wide.` };
  return { ok: true };
}

export function checkFloor(layout: SizedLayout, shelf: Shelf, c: Candidate, exclude: ReadonlySet<string>): Check {
  const fit = checkFit(layout, shelf, c);
  if (!fit.ok) return fit;
  if (c.x < -EPS || c.x + c.w > shelf.w + EPS) return { ok: false, reason: `${c.label} would hang off the edge of the shelf.` };
  if (c.z < -EPS) return { ok: false, reason: `${c.label} would hang over the front edge of the shelf.` };
  if (c.z + c.d > shelf.d + EPS)
    return { ok: false, reason: `Too far back: ${c.label} is ${lenText(c.d)} deep and stands ${lenText(c.z)} back, this shelf is ${lenText(shelf.d)} deep.` };
  const gap = layout.settings.gap;
  for (const o of shelf.columns) {
    if (exclude.has(o.id)) continue;
    const of = footprint(layout, o);
    if (!clash(c, of, gap)) continue;
    return {
      ok: false,
      reason: sharesWidth(c, of)
        ? `Overlaps the ${describeColumn(layout, o)} at ${lenText(o.x)}.`
        : `Too close to the ${describeColumn(layout, o)}: keep a ${lenText(gap)} gap.`,
    };
  }
  return { ok: true };
}

/** Leftmost x at the front where something `w` wide and `d` deep fits, or null. */
function findFreeX(layout: SizedLayout, shelf: Shelf, w: number, d: number, exclude?: ReadonlySet<string>): number | null {
  for (const [a, b] of freeIntervals(layout, shelf, exclude, { z: 0, d })) if (b - a >= w - EPS) return a;
  return null;
}

// ---------------------------------------------------------------------------
// Depth: how far back a column stands
// ---------------------------------------------------------------------------

/** Where a column can slide to front to back without moving sideways, and what stops it. */
export interface DepthRoom {
  /** The nearest it can come to the front edge (0), and what stands in its way if something does. */
  front: number;
  ahead: Column | null;
  /** The farthest back it can go, and what stands behind it there if something does. */
  back: number;
  behind: Column | null;
}

/**
 * How far a column can be pulled to the front and pushed to the back where it stands. What
 * stops it is whatever is in its path: a column that overlaps it from side to side (or comes
 * closer than the gap), in front of it or behind it.
 */
export function depthRoom(layout: SizedLayout, shelf: Shelf, col: Column): DepthRoom {
  const me = footprint(layout, col);
  const gap = layout.settings.gap;
  const out: DepthRoom = { front: 0, ahead: null, back: Math.max(0, shelf.d - me.d), behind: null };
  for (const o of shelf.columns) {
    if (o.id === col.id) continue;
    const f = footprint(layout, o);
    if (me.x + me.w + gap <= f.x + EPS || f.x + f.w + gap <= me.x + EPS) continue;
    if (f.z + f.d <= me.z + EPS) {
      if (f.z + f.d > out.front) {
        out.front = f.z + f.d;
        out.ahead = o;
      }
    } else if (f.z >= me.z + me.d - EPS && f.z - me.d < out.back) {
      out.back = f.z - me.d;
      out.behind = o;
    }
  }
  return out;
}

/** A way a column is moved on its shelf: from side to side, or front to back. */
export type Way = 'left' | 'right' | 'back' | 'forward';

/** What stops a column moving each way, as a message says it: the end of the shelf, and where a neighbour that stops it stands. */
const WAYS: Record<Way, { end: string; edge: string; where: string }> = {
  left: { end: 'at the left end of the shelf', edge: 'the left end of the shelf', where: 'beside it' },
  right: { end: 'at the right end of the shelf', edge: 'the right end of the shelf', where: 'beside it' },
  back: { end: 'at the back of the shelf', edge: 'the back of the shelf', where: 'behind it' },
  forward: { end: 'at the front edge', edge: 'the front edge', where: 'in front of it' },
};

/**
 * How far a column can move one way where it stands, and what stops it there (null for the end
 * of the shelf). Side to side, only the columns it shares depth with are in its way, and it keeps
 * the gap from them; front to back, the ones it overlaps from side to side (see depthRoom).
 */
function roomTowards(layout: SizedLayout, shelf: Shelf, col: Column, way: Way): { free: number; by: Column | null } {
  if (way === 'back' || way === 'forward') {
    const room = depthRoom(layout, shelf, col);
    return way === 'back' ? { free: room.back - col.z, by: room.behind } : { free: col.z - room.front, by: room.ahead };
  }
  const me = footprint(layout, col);
  const gap = layout.settings.gap;
  let lo = 0;
  let hi = shelf.w - me.w;
  let left: Column | null = null;
  let right: Column | null = null;
  for (const o of shelf.columns) {
    if (o.id === col.id) continue;
    const f = footprint(layout, o);
    if (!sharesDepth(me, f)) continue;
    if (f.x + f.w / 2 < me.x + me.w / 2) {
      if (f.x + f.w + gap > lo) [lo, left] = [f.x + f.w + gap, o];
    } else if (f.x - gap - me.w < hi) [hi, right] = [f.x - gap - me.w, o];
  }
  return way === 'left' ? { free: me.x - lo, by: left } : { free: hi - me.x, by: right };
}

/**
 * Why a column cannot go one way where it stands, in the owner's words: what is in the way and
 * how ("Can't go further back: the S5L bin is right behind it."), or which end of the shelf it is
 * at ("It is at the front edge already."). With `step` (inches), why it cannot go that far: when
 * there is some room, but less, it says how much ("…only 0.1" is free between it and…"). Null
 * when nothing that way stops it: whatever refuses the move is something else.
 */
export function blockedWay(layout: SizedLayout, shelf: Shelf, col: Column, way: Way, step?: number): string | null {
  const { free, by } = roomTowards(layout, shelf, col, way);
  const w = WAYS[way];
  const none = free <= EPS || fmt(free) === '0';
  if (step !== undefined ? step <= free + EPS : !none) return null;
  const side = way === 'left' || way === 'right';
  const gap = layout.settings.gap;
  const kept = by && side && gap > 0 ? ` (a ${lenText(gap)} gap is kept)` : '';
  if (none) return by ? `Can't go further ${way}: the ${describeColumn(layout, by)} is right ${w.where}${kept}.` : `It is ${w.end} already.`;
  const short = `Can't go ${lenText(step!)} further ${way}: only ${lenText(free)} is free`;
  return by ? `${short} between it and the ${describeColumn(layout, by)} ${w.where}${kept}.` : `${short} before ${w.edge}.`;
}

/** The column that stands in front of this one and hides it (at least partly) in the front view: the nearest one, or null. */
export function inFrontOf(layout: SizedLayout, shelf: Shelf, col: Column): Column | null {
  const me = footprint(layout, col);
  let best: Column | null = null;
  for (const o of shelf.columns) {
    if (o.id === col.id) continue;
    const f = footprint(layout, o);
    if (!sharesWidth(me, f) || f.z + f.d > me.z + EPS) continue;
    if (!best || o.z > best.z) best = o;
  }
  return best;
}

/** The nearest column that stands behind this one, hidden (at least partly) by it in the front view; or null. */
export function behindOf(layout: SizedLayout, shelf: Shelf, col: Column): Column | null {
  const me = footprint(layout, col);
  let best: Column | null = null;
  for (const o of shelf.columns) {
    if (o.id === col.id) continue;
    const f = footprint(layout, o);
    if (!sharesWidth(me, f) || f.z < me.z + me.d - EPS) continue;
    if (!best || o.z < best.z) best = o;
  }
  return best;
}

/**
 * What hides a column in the front view: each column that stands in front of it and overlaps it
 * from side to side, as the front view sees it (its left edge, width and height, in inches).
 */
export function screensOf(layout: SizedLayout, shelf: Shelf, col: Column): Array<{ x: number; w: number; h: number }> {
  const me = footprint(layout, col);
  return shelf.columns.flatMap((o) => {
    if (o.id === col.id) return [];
    const f = footprint(layout, o);
    return sharesWidth(me, f) && f.z + f.d <= me.z + EPS ? [{ x: f.x, w: f.w, h: columnDims(layout, o).h }] : [];
  });
}

/** The ids of the columns of a shelf that stand behind another one. */
export function hiddenColumns(layout: SizedLayout, shelf: Shelf): Set<string> {
  return new Set(shelf.columns.filter((c) => inFrontOf(layout, shelf, c)).map((c) => c.id));
}

/**
 * Where a column stands front to back, in plain words: "At the front", "At the back",
 * "6" from the front". `len` writes a length (the text exports and the screen differ in how).
 */
export function depthWords(layout: SizedLayout, shelf: Shelf, col: Column, len: (n: number) => string = lenText): string {
  const { d } = columnDims(layout, col);
  const front = col.z <= EPS;
  const back = Math.abs(col.z + d - shelf.d) <= EPS;
  return front && back ? 'Fills the shelf front to back' : front ? 'At the front' : back ? 'At the back' : `${len(col.z)} from the front`;
}

/**
 * What the plan says about a column when it is pointed at: what it is, how much floor it takes, where it
 * stands front to back, and how much room is left behind it (up to the back of the shelf or whatever
 * stands behind it), or how far it reaches past the back.
 */
export function planTitle(layout: SizedLayout, shelf: Shelf, col: Column, len: (n: number) => string = lenText): string {
  const d = columnDims(layout, col);
  const turned = columnTurned(col) ? ', turned' : col.things.some((t) => t.turned) ? ', partly turned' : '';
  const past = col.z + d.d - shelf.d;
  const left = depthRoom(layout, shelf, col).back - col.z;
  const behind = past > EPS ? ` — ${len(past)} ${col.z > EPS ? 'past the back of this shelf' : 'too deep for this shelf'}` : left > EPS ? ` · ${len(left)} left behind it` : '';
  return `${describeColumn(layout, col)}${turned}: ${len(d.w)} wide, ${len(d.d)} deep · ${depthWords(layout, shelf, col, len)}${behind}`;
}

/** ", 6" back" for a column that does not stand at the front edge; nothing for one that does (and for the holding area). */
export function backNote(col: Pick<Column, 'z'>, len: (n: number) => string = lenText): string {
  return col.z > EPS ? `${len(col.z)} back` : '';
}

// ---------------------------------------------------------------------------
// Drag & drop resolution
// ---------------------------------------------------------------------------

export type DragPayload =
  /** `turned`: placed with its depth across the front (see turnToFit). */
  | { kind: 'new-bin'; typeId: string; turned?: boolean }
  /**
   * A custom item that does not exist yet: one saved in the Custom library, about to be placed
   * (`link` names the saved item it will be a copy of). Turned, it stands with its depth across the front.
   */
  | { kind: 'new-item'; item: Template & Pick<CustomItem, 'link' | 'stacks' | 'noTop'>; turned?: boolean }
  | { kind: 'bin'; binId: string }
  /** One item out of a column of several things. */
  | { kind: 'item'; itemId: string }
  | { kind: 'column'; columnId: string };

export interface PayloadInfo extends Dims {
  label: string;
  /** The things carried, bottom first, as they stand. */
  things: ThingLike[];
  /** Column the payload comes from (null for something new). */
  sourceColumnId: string | null;
  /** Columns that will no longer exist on their shelf once the payload is lifted. */
  vacates: Set<string>;
}

export function payloadInfo(layout: SizedLayout, p: DragPayload): PayloadInfo | null {
  if (p.kind === 'new-bin') {
    const t = getType(layout, p.typeId);
    if (!t) return null;
    const things: ThingLike[] = [{ kind: 'bin', typeId: t.id, ...(p.turned ? { turned: true } : {}) }];
    return { ...stackOf(layout, things), label: `${t.code} bin`, things, sourceColumnId: null, vacates: new Set() };
  }
  if (p.kind === 'new-item') {
    const label = p.item.label.trim() || 'Custom item';
    const things: ThingLike[] = [{ ...p.item, kind: 'item', label, ...(p.turned ? { turned: true } : {}) }];
    return { ...stackOf(layout, things), label, things, sourceColumnId: null, vacates: new Set() };
  }
  if (p.kind === 'item' || p.kind === 'bin') {
    const f = findThing(layout, p.kind === 'item' ? p.itemId : p.binId);
    if (!f || f.thing.kind !== p.kind) return null;
    const things = [f.thing];
    return {
      ...stackOf(layout, things), label: f.thing.kind === 'bin' ? thingName(layout, f.thing) : `"${f.thing.label || 'custom item'}"`, things, sourceColumnId: f.column.id,
      vacates: f.column.things.length === 1 ? new Set([f.column.id]) : new Set(),
    };
  }
  const ref = findColumn(layout, p.columnId);
  if (!ref) return null;
  const col = ref.column;
  return { ...columnDims(layout, col), label: describeColumn(layout, col), things: col.things, sourceColumnId: col.id, vacates: new Set([col.id]) };
}

export type DropTarget =
  | {
      area: 'shelf';
      shelfId: string;
      /** desired left edge */
      x: number;
      /** pointer height above shelf floor */
      y: number;
      /**
       * Desired distance of the front face from the shelf's front edge: given when the drop is
       * aimed in the plan (the shelf seen from above), where things are placed in depth as well.
       * Without it (the front view) a thing keeps the depth it has on its shelf, or lands at the front.
       */
      z?: number;
    }
  | { area: 'holding' };

/** A column that has to slide sideways to make room for a drop, and where its left edge ends up. */
export interface ColumnMove {
  columnId: string;
  x: number;
}

export interface DropResult {
  ok: boolean;
  reason?: string;
  mode: 'floor' | 'stack' | 'holding';
  shelfId?: string;
  x?: number;
  /** Floor mode: how far back from the front edge it lands. */
  z?: number;
  /** Floor mode: the neighbours this drop pushes aside. They move in the same step as the drop. */
  moves?: ColumnMove[];
  targetColumnId?: string;
  index?: number;
  /** Stack mode: what is carried is turned a quarter as it lands, because that is how it fits there. */
  turn?: boolean;
  /** Stack mode, with `turn`: what to say about it, when it is worth saying (it was turned to fit a flat top). */
  turnNote?: string;
  /**
   * Floor mode, from the front view: it was aimed at the top of a column that cannot carry it, and goes on the floor
   * beside it instead. Why it did not go on top, in the owner's words ("An AkroBin has an open top: …").
   */
  aside?: string;
  /**
   * Floor mode, from the front view: it was aimed low at a column whose top would take it. Only a
   * pointer at or above the middle of a column's top thing puts something on top of it, so the
   * preview says where to aim.
   */
  aimHigher?: true;
  /** Preview footprint (whole resulting column for stack mode). */
  previewX?: number;
  previewZ?: number;
  previewW?: number;
  previewD?: number;
  previewH?: number;
}

const MAGNET = 1; // inches: snap to a neighbour's edge when this close

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Make room at `x` for something `w` wide by sliding `others` aside, keeping the gap.
 *
 *  - A column whose centre is right of the new thing's centre goes right, the
 *    rest go left. Each moves only as far as it has to, and pushes on the next
 *    one only if it reaches it.
 *  - If one side runs into the end of the shelf, the new thing gives way just
 *    far enough, which pushes the other side instead.
 *  - The order of things along the shelf never changes.
 *
 * Returns where the new thing lands and which columns move, or how much room
 * could be freed when all of it cannot fit on the shelf at once.
 *
 * `others` are taken to stand in one row, side by side: see `makeRoom`, which hands over the
 * ones that share depth with the new thing and checks what comes back.
 */
function shove(layout: SizedLayout, shelf: Shelf, others: Column[], w: number, x: number): { ok: true; x: number; moves: ColumnMove[] } | { ok: false; free: number } {
  const gap = layout.settings.gap;
  const mid = x + w / 2;
  const cols = others.map((c) => ({ c, w: columnDims(layout, c).w })).sort((a, b) => a.c.x + a.w / 2 - (b.c.x + b.w / 2));
  const left = cols.filter((o) => o.c.x + o.w / 2 < mid);
  const right = cols.filter((o) => o.c.x + o.w / 2 >= mid);
  // The room each side needs when packed tight against its end of the shelf.
  const lo = left.reduce((n, o) => n + o.w + gap, 0);
  const hi = shelf.w - w - right.reduce((n, o) => n + o.w + gap, 0);
  if (hi < lo - EPS) return { ok: false, free: Math.max(0, round3(hi - lo + w)) };
  const at = round3(Math.min(Math.max(x, lo), hi));

  const moves: ColumnMove[] = [];
  const moveTo = (c: Column, nx: number) => {
    if (Math.abs(nx - c.x) > EPS) moves.push({ columnId: c.id, x: round3(nx) });
  };
  let edge = at + w + gap;
  for (const o of right) {
    const nx = Math.max(o.c.x, edge);
    moveTo(o.c, nx);
    edge = nx + o.w + gap;
  }
  edge = at - gap;
  for (const o of left.reverse()) {
    const nx = Math.min(o.c.x, edge - o.w);
    moveTo(o.c, nx);
    edge = nx - gap;
  }
  return { ok: true, x: at, moves };
}

/**
 * Make room for something at `c.x`, `c.z` by sliding aside the columns that share depth with
 * it. A column that stands wholly in front of it or behind it is not in its way and is not
 * moved. What gives way must itself stay clear of everything else: a neighbour that would be
 * pushed into something standing in another row stays put, and the answer is no (`free` null).
 */
function makeRoom(layout: SizedLayout, shelf: Shelf, c: Band & { x: number; w: number }, exclude: ReadonlySet<string>): { ok: true; x: number; moves: ColumnMove[] } | { ok: false; free: number | null } {
  const rest = shelf.columns.filter((o) => !exclude.has(o.id));
  const pushed = shove(layout, shelf, rest.filter((o) => sharesDepth(c, footprint(layout, o))), c.w, c.x);
  if (!pushed.ok || !pushed.moves.length) return pushed;
  const to = new Map(pushed.moves.map((m) => [m.columnId, m.x]));
  const after = rest.map((o) => ({ ...footprint(layout, o), x: to.get(o.id) ?? o.x }));
  const gap = layout.settings.gap;
  const me = { ...c, x: pushed.x };
  for (const a of after) {
    if (clash(a, me, gap)) return { ok: false, free: null };
    if (to.has(a.id) && after.some((b) => b.id !== a.id && clash(a, b, gap))) return { ok: false, free: null };
  }
  return pushed;
}

/** What to say when nothing can give way. */
const noRoom = (info: { label: string; w: number }, free: number | null): string =>
  free === null
    ? `${info.label} needs ${lenText(info.w)} here, and what is in its way cannot slide aside: something in front of it or behind it stands in the way.`
    : `${info.label} needs ${lenText(info.w)}, and only ${lenText(free)} is free on this shelf.`;

/** How carried things can go into a column at one level: as they stand, or turned a quarter. */
interface Fit {
  flip: boolean;
  /** The rule that lets the lowest carried thing stand on what is under it (null at the bottom of the column). */
  rule: PairRule | null;
}

/**
 * Can `carried` go into `others` at `index` (0 = under everything)? Each new pair has to be
 * allowed: what is carried on the thing below it, and the thing above on what is carried. They
 * are tried as they stand first, then turned a quarter: on a stack of its own kind a thing
 * stands as the stack does, and on a flat top it may fit only turned.
 */
function fitInto(layout: SizedLayout, others: ReadonlyArray<ThingLike>, carried: ReadonlyArray<ThingLike>, index: number): Fit | null {
  const lower = others[index - 1];
  const upper = others[index];
  for (const flip of [false, true]) {
    const c = flip ? carried.map(turnOver) : carried;
    const rule = lower ? pairRule(layout, lower, c[0]) : null;
    if (lower && !rule) continue;
    if (upper && !pairRule(layout, c[c.length - 1], upper)) continue;
    return { flip, rule };
  }
  return null;
}

/** "3 × XL" for things of one kind; null for a mixed lot. */
function countOf(layout: SizedLayout, things: ReadonlyArray<ThingLike>): string | null {
  if (isMixed({ things })) return null;
  const [t] = things;
  return `${things.length} × ${t.kind === 'bin' ? binType(layout, t).code : `"${t.label || 'custom item'}"`}`;
}

/**
 * What `under` would be with the carried things put into it at `index` (among `others`, its
 * things that are not themselves being carried), and whether that can be: not taller than the
 * shelf allows, and, where the column gets wider or deeper by it, still clear of its neighbours
 * and the shelf's back.
 */
function landOn(layout: SizedLayout, shelf: Shelf, under: Column, info: PayloadInfo, others: ReadonlyArray<Thing>, index: number, fit: Fit): DropResult {
  const carried = fit.flip ? info.things.map(turnOver) : info.things;
  const next = [...others.slice(0, index), ...carried, ...others.slice(index)];
  const dims = stackOf(layout, next);
  const base: DropResult = {
    ok: true, mode: 'stack', shelfId: shelf.id, targetColumnId: under.id, index, previewX: under.x, previewZ: under.z, previewW: dims.w, previewD: dims.d, previewH: dims.h,
    ...(fit.flip ? { turn: true } : {}),
    ...(fit.flip && fit.rule === 'free' ? { turnNote: `Turned the ${info.label} to fit on the ${thingName(layout, others[index - 1])}. It is ${lenText(thingDims(layout, carried[0]).w)} across the front now.` } : {}),
  };
  if (dims.h > usableHeight(layout, shelf) + EPS) {
    const n = countOf(layout, next);
    return { ...base, ok: false, reason: `Too tall: ${n ? `${n} = ${lenText(dims.h)}` : `this stack would be ${lenText(dims.h)} tall`}, ${allowance(layout, shelf)}.` };
  }
  const was = columnDims(layout, under);
  if (dims.w > was.w + EPS || dims.d > was.d + EPS) {
    const chk = checkFloor(layout, shelf, { ...dims, x: under.x, z: under.z, label: 'this stack' }, new Set([under.id, ...info.vacates]));
    if (!chk.ok) return { ...base, ok: false, reason: chk.reason };
  }
  return base;
}

/**
 * Taking one thing out from under others leaves the one above it standing on the one below.
 * If that pair may not stand, the thing cannot be taken out alone: the reason, or null when it can.
 */
export function leavesStanding(layout: SizedLayout, payload: DragPayload): string | null {
  if (payload.kind !== 'bin' && payload.kind !== 'item') return null;
  const f = findThing(layout, payload.kind === 'bin' ? payload.binId : payload.itemId);
  if (!f) return null;
  const lower = f.column.things[f.index - 1];
  const upper = f.column.things[f.index + 1];
  if (!lower || !upper || pairStands(layout, lower, upper)) return null;
  return `Take the ${thingName(layout, upper)} off it first: without this between them, it would stand on the ${thingName(layout, lower)}. ${whyNotOn(layout, lower, upper)}`;
}

/** The things of a column that stay when the payload is one of them (a thing being moved inside its own column), and where it was. */
function withoutCarried(under: Column, payload: DragPayload): { others: Thing[]; was: number } {
  const id = payload.kind === 'bin' ? payload.binId : payload.kind === 'item' ? payload.itemId : null;
  const was = id === null ? -1 : under.things.findIndex((t) => t.id === id);
  return was < 0 ? { others: under.things, was } : { others: under.things.filter((t) => t.id !== id), was };
}

/**
 * Is the pointer (`y` above the floor) aimed at the top of these things: at or above the middle
 * of the one on top? Only then may a drop that cannot go in at the level it points at go on top.
 */
function aimedAtTop(layout: SizedLayout, things: ReadonlyArray<ThingLike>, y: number): boolean {
  const top = standing(layout, things).at(-1);
  return !top || y >= top.y + top.h / 2 - EPS;
}

/**
 * Where on `under` the carried things can go: at the level the pointer is at (`y` above the
 * floor: above every thing whose middle it is over), or failing that on top, if the pointer is
 * aimed at the top (see aimedAtTop) or the drop is aimed in the plan (`plan`). Null if neither.
 * A thing put back where it was in its own column always may.
 */
function placeOn(layout: SizedLayout, under: Column, info: PayloadInfo, payload: DragPayload, y: number, plan: boolean): { others: Thing[]; index: number; fit: Fit } | null {
  const own = under.id === info.sourceColumnId;
  const { others, was } = own ? withoutCarried(under, payload) : { others: under.things, was: -1 };
  // Exactly at a thing's middle counts as above it, as aimedAtTop has it: the top, never under.
  const pointed = standing(layout, others).filter((b) => y >= b.y + b.h / 2 - EPS).length;
  const top = plan || aimedAtTop(layout, others, y);
  for (const index of pointed === others.length || !top ? [pointed] : [pointed, others.length]) {
    if (own && index === was) return { others, index, fit: { flip: false, rule: null } };
    // Inside its own column, moving it must not leave what was above it on something that cannot carry it.
    if (own && was > 0 && was < others.length && index !== was && !pairStands(layout, others[was - 1], others[was])) continue;
    const fit = fitInto(layout, others, info.things, index);
    if (fit) return { others, index, fit };
  }
  return null;
}

/** Why what is carried did not simply go on top of the column under it. Ends with a space, to go before what happened instead. */
function wontStack(layout: SizedLayout, info: PayloadInfo, under: Column): string {
  return whyNotOn(layout, under.things[under.things.length - 1], info.things[0]) + ' ';
}

/** The spots within MAGNET of the one asked for, nearest first, then the one asked for. */
const near = (edges: number[], want: number, max: number) => [
  ...[...new Set(edges.map(round3))].filter((v) => v >= -EPS && v <= max + EPS && v !== want && Math.abs(v - want) <= MAGNET).sort((a, b) => Math.abs(a - want) - Math.abs(b - want)),
  want,
];

export function resolveDrop(layout: SizedLayout, payload: DragPayload, target: DropTarget): DropResult {
  const info = payloadInfo(layout, payload);
  if (!info) return { ok: false, mode: 'holding', reason: 'Nothing to move.' };
  const stuck = leavesStanding(layout, payload);
  if (target.area === 'holding') return stuck ? { ok: false, mode: 'holding', reason: stuck } : { ok: true, mode: 'holding' };

  const found = findShelf(layout, target.shelfId);
  if (!found) return { ok: false, mode: 'floor', reason: 'Unknown shelf.' };
  const { shelf } = found;
  const gap = layout.settings.gap;
  /** Aimed in the plan: placed in depth as well as from side to side. */
  const plan = target.z !== undefined;

  // --- Stack mode: ghost centre over a column it may go on -----------------
  const cx = target.x + info.w / 2;
  const cz = (target.z ?? 0) + info.d / 2;
  // A column the payload empties (a whole stack, or a lone bin) is not a
  // stacking target: moving it a little is a floor move, not "stack on itself".
  const across = sortedColumns(shelf).filter((c) => {
    if (info.vacates.has(c.id)) return false;
    const f = footprint(layout, c);
    return cx >= f.x - EPS && cx <= f.x + f.w + EPS && (!plan || (cz >= f.z - EPS && cz <= f.z + f.d + EPS));
  });
  // In the plan, the one the ghost's centre is over; from the front, the one the pointer is on as the front view shows it.
  const under = plan ? [...across].sort((a, b) => a.z - b.z)[0] : seenAt(layout, across, target.y);

  // Something that cannot be taken out from under what stands on it can still be moved inside its own column.
  if (under && (!stuck || under.id === info.sourceColumnId)) {
    const spot = placeOn(layout, under, info, payload, target.y, plan);
    if (spot) return landOn(layout, shelf, under, info, spot.others, spot.index, spot.fit);
  }
  if (stuck) return { ok: false, mode: 'floor', shelfId: shelf.id, reason: stuck, previewX: target.x, previewZ: target.z ?? 0, previewW: info.w, previewD: info.d, previewH: info.h };

  // --- Floor mode ---------------------------------------------------------
  const exclude = info.vacates;
  const others = shelf.columns.filter((c) => !exclude.has(c.id)).map((c) => footprint(layout, c));
  const snap = layout.settings.snap;
  const desired = Math.max(0, Math.min(shelf.w - info.w, roundTo(target.x, snap)));
  // Seen from the front, a thing that only moves along its own shelf stays as far back as it was; anything else is put down at the front.
  const source = info.sourceColumnId && info.vacates.has(info.sourceColumnId) ? shelf.columns.find((c) => c.id === info.sourceColumnId) : undefined;
  const deepest = Math.max(0, shelf.d - info.d);
  const wantZ = plan ? Math.max(0, Math.min(deepest, roundTo(target.z!, snap))) : Math.min(deepest, source?.z ?? 0);
  const cand = (x: number, z: number): Candidate => ({ x, z, w: info.w, d: info.d, h: info.h, label: info.label });
  const preview = (x: number, z: number) => ({ previewX: x, previewZ: z, previewW: info.w, previewD: info.d, previewH: info.h });

  const fit = checkFit(layout, shelf, cand(desired, wantZ));
  if (!fit.ok) return { ok: false, mode: 'floor', shelfId: shelf.id, reason: fit.reason, ...preview(desired, wantZ) };

  // From the front, what is under the pointer was not stacked on. Aimed at its top (the upper half of its top thing, or above):
  // say why it did not go on. Aimed lower, at a top that would take it: say where to aim.
  const above = under && !plan ? (under.id === info.sourceColumnId ? withoutCarried(under, payload).others : under.things) : undefined;
  const high = above ? aimedAtTop(layout, above, target.y) : false;
  const aside = above && high ? whyNotOn(layout, above[above.length - 1], info.things[0]) : undefined;
  const aimHigher = under && above && !high && takesOnTop(layout, shelf, under, info, above) ? { aimHigher: true as const } : {};
  /** Why it did not go on top, said before a refusal: only where it was aimed there. */
  const notOnTop = aside ? `${aside} ` : '';
  const floor = (x: number, z: number, moves?: ColumnMove[]): DropResult => ({
    ok: true, mode: 'floor', shelfId: shelf.id, x, z, moves: moves?.length ? moves : undefined, ...(aside ? { aside } : {}), ...aimHigher, ...preview(x, z),
  });
  if (plan) {
    // In the plan a thing goes where it is put, or not at all: nothing is pushed aside. It snaps to the ends of the shelf and its
    // front and back edges, and to its neighbours: beside one (keeping the gap), right in front of or behind one, or in line with one's front or back.
    const xs = near([0, shelf.w - info.w, ...others.flatMap((o) => [o.x - gap - info.w, o.x + o.w + gap, o.x, o.x + o.w - info.w])], desired, shelf.w - info.w);
    const zs = near([0, deepest, ...others.flatMap((o) => [o.z + o.d, o.z - info.d, o.z, o.z + o.d - info.d])], wantZ, deepest);
    const spots = xs.flatMap((x) => zs.map((z) => ({ x, z, far: Math.abs(x - desired) + Math.abs(z - wantZ), exact: (x === desired ? 1 : 0) + (z === wantZ ? 1 : 0) })));
    // A spot that snaps both ways is tried before one that snaps one way, and the spot asked for last; among equals, the nearest.
    spots.sort((a, b) => a.exact - b.exact || a.far - b.far);
    for (const s of spots) if (checkFloor(layout, shelf, cand(s.x, s.z), exclude).ok) return floor(s.x, s.z);
    const chk = checkFloor(layout, shelf, cand(desired, wantZ), exclude);
    return { ok: false, mode: 'floor', shelfId: shelf.id, reason: `${under ? wontStack(layout, info, under) : ''}${chk.ok ? 'That won’t fit there.' : chk.reason}`, ...preview(desired, wantZ) };
  }

  // A neighbour's edge (or an end of the shelf) within MAGNET wins over the exact spot. Only the neighbours it shares depth with count.
  const beside = others.filter((o) => sharesDepth({ z: wantZ, d: info.d }, o));
  const xs = near([0, shelf.w - info.w, ...beside.flatMap((o) => [o.x - gap - info.w, o.x + o.w + gap])], desired, shelf.w - info.w);
  for (const x of xs) if (checkFloor(layout, shelf, cand(x, wantZ), exclude).ok) return floor(x, wantZ);

  // The spot is taken: the neighbours slide aside to make room.
  const pushed = makeRoom(layout, shelf, { x: xs[0], z: wantZ, w: info.w, d: info.d }, exclude);
  if (pushed.ok) return floor(pushed.x, wantZ, pushed.moves);

  // Nothing can give way. Say so, after why it did not simply go on top of what it was aimed at.
  return {
    ok: false,
    mode: 'floor',
    shelfId: shelf.id,
    reason: `${notOnTop}No room to push things aside: ${noRoom(info, pushed.free)}`,
    ...aimHigher,
    ...preview(desired, wantZ),
  };
}

/**
 * Which of the columns the ghost's centre is over the front view shows under the pointer (`y`
 * above the floor): the front-most one the pointer is inside of (at or below its top). With the
 * pointer above all of them, the tallest: its top is the first surface under the pointer (the
 * front-most, of two as tall).
 */
function seenAt(layout: SizedLayout, cols: ReadonlyArray<Column>, y: number): Column | undefined {
  const front = [...cols].sort((a, b) => a.z - b.z);
  const tall = new Map(front.map((c) => [c.id, columnDims(layout, c).h]));
  const inside = front.find((c) => y <= tall.get(c.id)! + EPS);
  if (inside) return inside;
  let best: Column | undefined;
  for (const c of front) if (!best || tall.get(c.id)! > tall.get(best.id)! + EPS) best = c;
  return best;
}

/** Would the top of `under` (its things `others`, without what is carried) take what is carried, as it stands or turned, with room for it? */
function takesOnTop(layout: SizedLayout, shelf: Shelf, under: Column, info: PayloadInfo, others: ReadonlyArray<Thing>): boolean {
  const fit = fitInto(layout, others, info.things, others.length);
  return !!fit && landOn(layout, shelf, under, info, others, others.length, fit).ok;
}

/**
 * Find a spot on a shelf automatically. Whatever it finds is at the front of the shelf: a thing
 * that stands far enough back leaves room in front of it, and anything nearer the front is in the way.
 *
 * One bin goes on a stack before it takes up floor:
 *  1. on top of the stack named by `preferColumnId` (the selected one), if it is
 *     on this shelf, may take this bin (the same size, or one that shares its lid
 *     where the layout allows that) and has height room;
 *  2. else on top of the rightmost identical stack that has room;
 *  3. else in a new column at the first free floor spot.
 *
 * Whole stacks take the first free floor spot; a stack that finds none may still
 * go on top of an identical stack that has room for it.
 *
 * Custom items go the same way where copies of their saved item stack (one copy on a
 * stack of its own kind first); any other item takes the first free floor spot.
 *
 * Nothing is put on a flat top this way: what goes on a larger thing is for the owner to
 * choose, by dragging it there.
 */
export function autoPlace(layout: SizedLayout, payload: DragPayload, shelfId: string, preferColumnId?: string | null): DropResult {
  const info = payloadInfo(layout, payload);
  const found = findShelf(layout, shelfId);
  if (!info || !found) return { ok: false, mode: 'floor', reason: 'Nothing to place.' };
  const { shelf } = found;
  const stuck = leavesStanding(layout, payload);
  if (stuck) return { ok: false, mode: 'floor', shelfId, reason: stuck };
  // Too deep, too wide or too tall for this shelf: no spot on it can work, on the floor or on a stack.
  const fit = checkFit(layout, shelf, info);
  if (!fit.ok) return { ok: false, mode: 'floor', shelfId, reason: fit.reason };

  /** On top of this column, if the rule allows these things there (as its own kind, not merely as something smaller) and they fit. */
  const onTopOf = (c: Column | undefined): DropResult | null => {
    if (!c || c.id === info.sourceColumnId) return null;
    const how = fitInto(layout, c.things, info.things, c.things.length);
    if (!how || how.rule === 'free') return null;
    const r = landOn(layout, shelf, c, info, c.things, c.things.length, how);
    return r.ok ? r : null;
  };
  /** Things of one kind: what is carried, if it is all the same. */
  const kind = isMixed(info) ? null : kindKey(info.things[0]);
  /** The first of these columns that takes it. Only stacks of the very same kind are tried: one that merely shares a lid is for the owner to choose. */
  const onAStack = (order: Column[]): DropResult | null => {
    for (const c of order) {
      if (kind === null || c.things.some((t) => kindKey(t) !== kind)) continue;
      const r = onTopOf(c);
      if (r) return r;
    }
    return null;
  };
  const onTheFloor = (): DropResult | null => {
    const x = findFreeX(layout, shelf, info.w, info.d, info.vacates);
    return x === null ? null : { ok: true, mode: 'floor', shelfId, x, z: 0, previewX: x, previewZ: 0, previewW: info.w, previewD: info.d, previewH: info.h };
  };

  const columns = sortedColumns(shelf);
  const [one] = info.things;
  const stacking = one.kind === 'bin' || one.stacks === true;
  const placed =
    info.things.length === 1
      ? (onTopOf(shelf.columns.find((c) => c.id === preferColumnId)) ?? onAStack(columns.reverse()) ?? onTheFloor())
      : (onTheFloor() ?? onAStack(columns));
  return (
    placed ?? {
      ok: false,
      mode: 'floor',
      shelfId,
      reason: `No room for ${info.label} on ${shelfLabel(found.unit, shelf)}: largest free space ${hasBackRow(shelf) ? 'at the front ' : ''}is ${lenText(largestFree(layout, shelf, info.vacates, { z: 0, d: info.d }))}, needs ${lenText(info.w)}${stacking ? ', and no identical stack has room on top' : ''}.`,
    }
  );
}

/**
 * Where a copy of the column `nearId` goes on the floor of its shelf (see duplicate): as near that
 * column as there is room, right beside it first, then left of it, then the nearest free spot
 * further along; as far back as it stands, else at the front. Never on a stack: a copy that could
 * not go on its original does not belong on another one. Not ok when the shelf has no room for it
 * on the floor.
 */
export function placeBeside(layout: SizedLayout, payload: DragPayload, shelfId: string, nearId: string): DropResult {
  const info = payloadInfo(layout, payload);
  const found = findShelf(layout, shelfId);
  if (!info || !found) return { ok: false, mode: 'floor', reason: 'Nothing to place.' };
  const { shelf } = found;
  const fit = checkFit(layout, shelf, info);
  if (!fit.ok) return { ok: false, mode: 'floor', shelfId, reason: fit.reason };
  const original = shelf.columns.find((c) => c.id === nearId);
  const gap = layout.settings.gap;
  // The two spots right next to it, the right one first.
  const wants = original ? [original.x + columnDims(layout, original).w + gap, original.x - gap - info.w] : [0];
  // In its own row first: a copy of something in the back row does not go in front of it while there is room beside it.
  const rows = original && original.z > EPS && original.z + info.d <= shelf.d + EPS ? [original.z, 0] : [0];
  for (const z of rows) {
    const free = freeIntervals(layout, shelf, info.vacates, { z, d: info.d }).filter(([a, b]) => b - a >= info.w - EPS);
    // The spot nearest to where it is wanted; on a tie, its right before its left.
    let best: { x: number; off: number } | null = null;
    for (const want of wants) {
      for (const [a, b] of free) {
        const x = Math.min(Math.max(want, a), b - info.w);
        const off = Math.abs(x - want);
        if (!best || off < best.off - EPS) best = { x, off };
      }
    }
    if (best) return { ok: true, mode: 'floor', shelfId, x: best.x, z, previewX: best.x, previewZ: z, previewW: info.w, previewD: info.d, previewH: info.h };
  }
  return { ok: false, mode: 'floor', shelfId, reason: `No room for ${info.label} on ${shelfLabel(found.unit, shelf)}.` };
}

/** Something on the shelf stands back from the front edge. */
export const hasBackRow = (shelf: Shelf): boolean => shelf.columns.some((c) => c.z > EPS);

/**
 * Where something of this size can stand on a shelf, as near `c.x` as there is room and as far
 * back as `c.z` (or as far back as it can be, if it has become too deep for that): there, or
 * moved in from the end of the shelf, or with the neighbours it shares depth with pushed aside.
 * Not ok, with the reason, when the shelf cannot take it at all.
 */
export function settle(layout: SizedLayout, shelf: Shelf, c: Candidate, exclude: ReadonlySet<string>): { ok: true; x: number; z: number; moves: ColumnMove[] } | { ok: false; reason: string } {
  const fit = checkFit(layout, shelf, c);
  if (!fit.ok) return fit;
  const x = round3(Math.max(0, Math.min(shelf.w - c.w, c.x)));
  const z = Math.max(0, Math.min(shelf.d - c.d, c.z));
  if (checkFloor(layout, shelf, { ...c, x, z }, exclude).ok) return { ok: true, x, z, moves: [] };
  const pushed = makeRoom(layout, shelf, { x, z, w: c.w, d: c.d }, exclude);
  if (pushed.ok) return { ...pushed, z };
  return { ok: false, reason: `No room: ${noRoom(c, pushed.free)}` };
}

/**
 * Something new from ADD or CUSTOM that is too deep for a shelf the way it is listed, but not when
 * turned a quarter: the same payload, turned. Anything else comes back as it is (the same object).
 */
export function turnToFit<P extends DragPayload>(layout: SizedLayout, payload: P, shelfId: string): P {
  if ((payload.kind !== 'new-bin' && payload.kind !== 'new-item') || payload.turned) return payload;
  const shelf = findShelf(layout, shelfId)?.shelf;
  const info = shelf && payloadInfo(layout, payload);
  if (!shelf || !info) return payload;
  const fitsTurned = info.w <= shelf.d + EPS && info.d <= shelf.w + EPS;
  return info.d > shelf.d + EPS && fitsTurned ? { ...payload, turned: true } : payload;
}

/** What to say when something new was turned to fit (see turnToFit). */
export function turnedToFit(layout: SizedLayout, payload: DragPayload, shelfId: string): string {
  const shelf = findShelf(layout, shelfId)?.shelf;
  const info = payloadInfo(layout, payload);
  const what = info ? `the ${info.label}` : 'it';
  return `Turned ${what} to fit: this shelf is ${shelf ? lenText(shelf.d) : 'not'} deep. Rotate (R) turns it back.`;
}

// ---------------------------------------------------------------------------
// Whole-layout validation (catches problems created by editing sizes)
// ---------------------------------------------------------------------------

export interface Problem {
  level: 'error' | 'warning';
  message: string;
  shelfId?: string;
  columnId?: string;
}

/** Stable identity of a problem: the same message on two columns is two problems. */
export function problemKey(p: Problem): string {
  return `${p.columnId ?? ''}|${p.message}`;
}

/**
 * Settings and bin sizes that make no physical sense. The UI and file import
 * refuse to create these; data saved by older versions may still contain them.
 * (Only Custom bins can be wrong this way: catalog sizes have no stack overlap.)
 */
export function structuralProblems(layout: SizedLayout): string[] {
  const out: string[] = [];
  for (const t of layout.binTypes) {
    if (t.overlap >= t.h)
      out.push(`${t.code}: stack overlap (${lenText(t.overlap)}) must be less than the bin height (${lenText(t.h)}).`);
  }
  let shortest: { unit: Unit; shelf: Shelf } | null = null;
  for (const r of allShelves(layout)) if (!shortest || r.shelf.h < shortest.shelf.h) shortest = r;
  if (shortest && layout.settings.headroom >= shortest.shelf.h)
    out.push(
      `Headroom (${lenText(layout.settings.headroom)}) must be less than the shortest shelf: ${shelfLabel(shortest.unit, shortest.shelf)} is ${lenText(shortest.shelf.h)} clear.`,
    );
  return out;
}

/**
 * What is wrong with what stands on what in a column, if anything: the first pair, from the
 * bottom, that no rule of this layout allows. (A rule was switched off, a size or a saved item
 * changed, or the column came with imported data.)
 */
function pairProblem(layout: SizedLayout, c: Column): string | null {
  const at = c.things.findIndex((t, i) => i > 0 && !pairStands(layout, c.things[i - 1], t));
  if (at < 0) return null;
  const lower = c.things[at - 1];
  const upper = c.things[at];
  const { freeStack, stacking } = layout.settings;
  const bins = lower.kind === 'bin' && upper.kind === 'bin';
  const codes = codesOf(layout, binsOf(c), ', ');
  if (lower.kind === 'bin' && lower.noTop)
    return `the ${thingName(layout, upper)} stands on ${binCalled(layout, lower)}, but nothing goes on top of that bin (it says so). Take it off, or untick "Nothing goes on top of it" for that bin.`;
  if (bins && lower.typeId === upper.typeId) return `the bins of this stack (${codes}) do not all stand the same way round. Take it apart, or turn the whole stack.`;
  // Boxes that share a lid, in a layout that stacks only identical bins: that rule is the nearest way out.
  const lid = bins ? getType(layout, lower.typeId)?.lid : undefined;
  if (bins && stacking === 'identical' && lid !== undefined && lid === getType(layout, upper.typeId)?.lid && !lower.turned === !upper.turned)
    return `this stack mixes sizes (${codes}), but this layout stacks only identical bins. Take it apart, or allow boxes that share a lid in Setup → Placement rules.`;
  // Copies of one saved item whose copies do not stack (any more): that switch is the nearest way out.
  if (!freeStack && lower.kind === 'item' && upper.kind === 'item' && lower.link !== undefined && lower.link === upper.link)
    return 'these items are stacked, but only copies of one saved item whose "Copies stack" is on may be. Take the stack apart, or switch "Copies stack" on for the saved item.';
  // It would stand if smaller things went on larger ones here.
  // (Between bins, the stacking rule is said as well: it was a change to it, or to a lid, that made this wrong.)
  if (!freeStack && pairRule({ ...layout, settings: { ...layout.settings, freeStack: true } }, lower, upper)) {
    const rule = !bins
      ? 'this layout does not put smaller things on larger ones'
      : stacking === 'lid'
        ? 'they do not share a lid, and this layout does not put smaller things on larger ones'
        : 'this layout stacks only identical bins, and does not put smaller things on larger ones';
    return `the ${thingName(layout, upper)} stands on the ${thingName(layout, lower)}, but ${rule}. Take it off, or switch "Smaller things on larger ones" back on in Setup → Placement rules.`;
  }
  if (freeStack && hasFlatTop(layout, lower))
    return `the ${thingName(layout, upper)} stands on the ${thingName(layout, lower)}, but it is larger than what it stands on. ${whyNotOn(layout, lower, upper)} Take it off, or turn it if it fits the other way round.`;
  if (lower.kind === 'item' && upper.kind === 'item')
    return lower.noTop
      ? `these items are stacked, but nothing goes on top of ${thingName(layout, lower)}. Take the stack apart, or untick "Nothing goes on top of it" for that item.`
      : 'these items are stacked, but only copies of one saved item whose "Copies stack" is on may be. Take the stack apart, or switch "Copies stack" on for the saved item.';
  if (bins)
    return stacking === 'identical'
      ? `this stack mixes sizes (${codes}), but this layout stacks only identical bins. Take it apart, or allow boxes that share a lid in Setup → Placement rules.`
      : `the sizes in this stack (${codes}) do not share a lid, so they cannot be stacked. Take it apart.`;
  return `the ${thingName(layout, upper)} stands on the ${thingName(layout, lower)}, which cannot carry it. ${whyNotOn(layout, lower, upper)} Take it off.`;
}

export function validateLayout(layout: SizedLayout): Problem[] {
  const out: Problem[] = [];
  for (const message of structuralProblems(layout)) out.push({ level: 'error', message });
  for (const { unit, shelf } of allShelves(layout)) {
    // Columns are numbered left → right (as in location codes), so two columns
    // with the same fault read as two different lines.
    sortedColumns(shelf).forEach((c, i) => {
      const where = `${shelfLabel(unit, shelf)}, column ${i + 1}`;
      const dims = columnDims(layout, c);
      const label = describeColumn(layout, c);
      if (binsOf(c).some((b) => !getType(layout, b.typeId)))
        out.push({ level: 'error', message: `${where}: this stack is of a bin size that no longer exists. Delete it, or put the size back in Setup → Bins.`, shelfId: shelf.id, columnId: c.id });
      const pair = pairProblem(layout, c);
      if (pair) out.push({ level: 'error', message: `${where}: ${pair}`, shelfId: shelf.id, columnId: c.id });
      const others = new Set([c.id]);
      const chk = checkFloor(layout, shelf, { ...dims, x: c.x, z: c.z, label }, others);
      if (!chk.ok) out.push({ level: 'error', message: `${where}: ${chk.reason}`, shelfId: shelf.id, columnId: c.id });
    });
  }
  layout.holding.forEach((c, i) => {
    const pair = pairProblem(layout, c);
    if (pair) out.push({ level: 'error', message: `Holding area, #${i + 1}: ${pair}`, columnId: c.id });
  });
  // Inventory: more bins in the plan than you own.
  for (const [typeId, n] of countBins(layout)) {
    const t = getType(layout, typeId);
    if (t && t.owned !== null && n.total > t.owned)
      out.push({ level: 'warning', message: `${t.code}: plan uses ${n.total} but you own ${t.owned} (need ${n.total - t.owned} more).` });
  }
  // De-duplicate per column: two columns with the same fault are two problems.
  const seen = new Set<string>();
  return out.filter((p) => {
    const key = problemKey(p);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** How many bins of each size the layout has, by size id: every size there is, in the order of the list, most of them with 0. */
export function countBins(layout: SizedLayout): Map<string, { placed: number; holding: number; total: number }> {
  const m = new Map<string, { placed: number; holding: number; total: number }>();
  for (const t of layout.binTypes) m.set(t.id, { placed: 0, holding: 0, total: 0 });
  const add = (cols: Column[], key: 'placed' | 'holding') => {
    for (const c of cols) {
      for (const b of binsOf(c)) {
        const e = m.get(b.typeId) ?? { placed: 0, holding: 0, total: 0 };
        e[key] += 1;
        e.total += 1;
        m.set(b.typeId, e);
      }
    }
  };
  for (const { shelf } of allShelves(layout)) add(shelf.columns, 'placed');
  add(layout.holding, 'holding');
  return m;
}

/** How many copies of each saved item the layout has, by the saved item's id (items that stand alone are not counted). */
export function countCopies(layout: Layout): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of allThings(layout)) if (t.kind === 'item' && t.link !== undefined) m.set(t.link, (m.get(t.link) ?? 0) + 1);
  return m;
}

/** Column ids involved in an error, for red highlighting. */
export function errorColumnIds(problems: Problem[]): Set<string> {
  return new Set(problems.filter((p) => p.level === 'error' && p.columnId).map((p) => p.columnId!));
}
