/**
 * Physical rules: what fits where. Pure functions, no React.
 *
 * Rules enforced
 *  1. Everything sits flush with the shelf front; nothing behind anything.
 *  2. Depth must not exceed the shelf depth.
 *  3. Height (whole stack) must not exceed shelf clear height − headroom.
 *  4. Columns must stay inside the shelf width and keep `gap` from neighbours.
 *     Dropping something where a neighbour is slides the neighbours aside (see `shove`).
 *  5. Bins only stack on identical bins (same bin type), or, in a layout that allows it
 *     (settings.stacking 'lid'), also on bins of a size that takes the same lid.
 *  6. Custom items sit directly on the shelf and never go on top of bins. Nothing stacks on
 *     one, except more copies of the same saved item where that item says its copies stack.
 */
import type { Template } from './library';
import { lenText } from './units';
import type { Bin, BinType, Column, ColumnRef, CustomItem, ItemColumn, Layout, Shelf, SizedLayout, StackColumn, Unit } from './types';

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

/** What a stack is taken for when its size is not among the bin sizes: drawn small and grey, and reported as a problem. */
const MISSING_TYPE: BinType = {
  id: '?', group: 'mine', code: '?', name: 'Unknown bin size', w: 1, d: 1, h: 1, overlap: 0, owned: null, color: '#999999',
};

/** The size of one bin. */
export function binType(layout: SizedLayout, bin: Pick<Bin, 'typeId'>): BinType {
  return getType(layout, bin.typeId) ?? MISSING_TYPE;
}

/** The size of a stack's bottom bin: the size of every bin in it, unless the stack is mixed (see isMixed). */
export function typeOf(layout: SizedLayout, col: StackColumn): BinType {
  return binType(layout, col.bins[0]);
}

/** A stack of more than one size. */
export const isMixed = (col: StackColumn): boolean => col.bins.some((b) => b.typeId !== col.bins[0].typeId);

/** The sizes in a stack, each once, in the order they first come from the bottom up. */
function stackTypes(layout: SizedLayout, col: StackColumn): BinType[] {
  const seen = new Set<string>();
  const out: BinType[] = [];
  for (const b of col.bins) {
    if (seen.has(b.typeId)) continue;
    seen.add(b.typeId);
    out.push(binType(layout, b));
  }
  return out;
}

/** What a stack is called by its sizes: "XL", or "4243+4244" for a mixed one. */
export function stackCode(layout: SizedLayout, col: StackColumn): string {
  return stackTypes(layout, col).map((t) => t.code).join('+');
}

/**
 * The outside of a stack of these sizes, bottom first: as wide and as deep as its largest bin,
 * and as tall as all of them together, less what each bin sinks into the one below (its own stack
 * overlap). `turned` swaps width and depth: the stack stands with its depth across the front.
 */
export function stackDims(types: ReadonlyArray<Pick<BinType, 'w' | 'd' | 'h' | 'overlap'>>, turned = false): Dims {
  let w = 0;
  let d = 0;
  let h = 0;
  types.forEach((t, i) => {
    w = Math.max(w, t.w);
    d = Math.max(d, t.d);
    h += t.h - (i > 0 ? Math.max(0, t.overlap || 0) : 0);
  });
  return turned ? { w: d, d: w, h } : { w, d, h };
}

/** One bin of a stack as it stands on the shelf. */
export interface BinBox {
  bin: Bin;
  type: BinType;
  /** Across the front, front to back, and its own height (as it stands: turned with its stack). */
  w: number;
  d: number;
  h: number;
  /** Its bottom, above the shelf. */
  y: number;
  /** Its left edge, from the left edge of the stack: a narrower bin stands in the middle of a wider one. */
  dx: number;
}

/** Every bin of a stack as it stands, bottom first. */
export function stackBoxes(layout: SizedLayout, col: StackColumn): BinBox[] {
  const types = col.bins.map((b) => binType(layout, b));
  const whole = stackDims(types, col.turned);
  let top = 0;
  return col.bins.map((bin, i) => {
    const type = types[i];
    const w = col.turned ? type.d : type.w;
    const d = col.turned ? type.w : type.d;
    const y = i === 0 ? 0 : top - Math.max(0, type.overlap || 0);
    top = y + type.h;
    return { bin, type, w, d, h: type.h, y, dx: (whole.w - w) / 2 };
  });
}

type ItemSize = Pick<CustomItem, 'w' | 'd' | 'h'>;

/**
 * The outside of a stack of custom items, bottom first: as wide and as deep as its largest, as
 * tall as all of them together. (They are copies of one saved item, so one size, unless the
 * stack is listed as a problem.) `turned` swaps width and depth.
 */
export function itemDims(items: ReadonlyArray<ItemSize>, turned = false): Dims {
  let w = 0;
  let d = 0;
  let h = 0;
  for (const it of items) {
    w = Math.max(w, it.w);
    d = Math.max(d, it.d);
    h += it.h;
  }
  return turned ? { w: d, d: w, h } : { w, d, h };
}

/** One item of an item column as it stands on the shelf. */
export interface ItemBox {
  item: CustomItem;
  w: number;
  d: number;
  h: number;
  /** Its bottom, above the shelf. */
  y: number;
  /** Its left edge, from the left edge of the column. */
  dx: number;
}

/** Every item of a column as it stands, bottom first. */
export function itemBoxes(col: ItemColumn): ItemBox[] {
  const whole = itemDims(col.items, col.turned);
  let y = 0;
  return col.items.map((item) => {
    const w = col.turned ? item.d : item.w;
    const d = col.turned ? item.w : item.d;
    const box = { item, w, d, h: item.h, y, dx: (whole.w - w) / 2 };
    y += item.h;
    return box;
  });
}

/**
 * May these items be in one column? One item always. More only as copies of one saved item
 * whose "Copies stack" is on: nothing else goes on a custom item.
 */
export function copiesStack(items: ReadonlyArray<Pick<CustomItem, 'link' | 'stacks'>>): boolean {
  if (items.length <= 1) return true;
  const link = items[0].link;
  return link !== undefined && items.every((it) => it.stacks === true && it.link === link);
}

/**
 * May this stack of items stay as it is? As `copiesStack`, and also a stack whose saved item has
 * been deleted: the copies stopped following it, but they are still the same thing, stacked while
 * that was allowed. Nothing more goes on such a stack (that is `copiesStack`, which says no).
 */
export function itemStackStands(items: ReadonlyArray<CustomItem>): boolean {
  if (copiesStack(items)) return true;
  const [first] = items;
  return items.every((it) => it.link === undefined && it.stacks === true && it.label === first.label && it.w === first.w && it.d === first.d && it.h === first.h && it.color === first.color);
}

/** A column as it stands on the shelf: a turned stack, of bins or of items, has its width and depth swapped. */
export function columnDims(layout: SizedLayout, col: Column): Dims {
  if (col.kind === 'item') return itemDims(col.items, col.turned);
  return stackDims(col.bins.map((b) => binType(layout, b)), col.turned);
}

/** May bins of these sizes be in one stack? If not, which rule says so. */
export function stackable(layout: SizedLayout, typeIds: Iterable<string>): { ok: true } | { ok: false; rule: 'identical' | 'lid' } {
  const ids = new Set(typeIds);
  if (ids.size <= 1) return { ok: true };
  if (layout.settings.stacking !== 'lid') return { ok: false, rule: 'identical' };
  const lids = new Set([...ids].map((id) => getType(layout, id)?.lid ?? `none:${id}`));
  return lids.size === 1 ? { ok: true } : { ok: false, rule: 'lid' };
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
export function gapNote(layout: Layout): string {
  const { gap } = layout.settings;
  return gap > 0 ? `, after keeping the ${lenText(gap)} gap between neighbours` : '';
}

export function describeColumn(layout: SizedLayout, col: Column): string {
  if (col.kind === 'item') return `"${col.items[0].label || 'custom item'}"${col.items.length > 1 ? ` ×${col.items.length}` : ''}`;
  const code = stackCode(layout, col);
  return col.bins.length === 1 ? `${code} bin` : `${code} stack ×${col.bins.length}`;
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
 * Every stack and item in reading order: unit by unit, shelves top to bottom,
 * columns left to right; then the holding area. (Permanent IDs are issued in this order.)
 */
export function* allColumns(layout: Layout): Generator<Column> {
  for (const { shelf } of allShelves(layout)) yield* sortedColumns(shelf);
  yield* layout.holding;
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

export function findBin(layout: Layout, binId: string) {
  const scan = (cols: Column[]) => {
    for (const c of cols) {
      if (c.kind !== 'stack') continue;
      const i = c.bins.findIndex((b) => b.id === binId);
      if (i >= 0) return { columnId: c.id, binIndex: i };
    }
    return null;
  };
  for (const r of allShelves(layout)) {
    const hit = scan(r.shelf.columns);
    if (hit) {
      const ref = findColumn(layout, hit.columnId)!;
      return { ref, binIndex: hit.binIndex, bin: (ref.column as StackColumn).bins[hit.binIndex] };
    }
  }
  const hit = scan(layout.holding);
  if (hit) {
    const ref = findColumn(layout, hit.columnId)!;
    return { ref, binIndex: hit.binIndex, bin: (ref.column as StackColumn).bins[hit.binIndex] };
  }
  return null;
}

/** An item by its id, with the column it is in and its level there (0 = bottom). */
export function findItem(layout: Layout, itemId: string) {
  for (const c of allColumns(layout)) {
    if (c.kind !== 'item') continue;
    const i = c.items.findIndex((it) => it.id === itemId);
    if (i >= 0) return { ref: findColumn(layout, c.id)!, column: c, itemIndex: i, item: c.items[i] };
  }
  return null;
}

export function shelfLabel(unit: Unit | null, shelf: Shelf | null): string {
  if (!unit || !shelf) return 'Holding area';
  return `${unit.name} › ${shelf.name}`;
}

/** Columns of a shelf sorted left → right. */
export function sortedColumns(shelf: Shelf): Column[] {
  return [...shelf.columns].sort((a, b) => a.x - b.x);
}

/** Location code like U2-T1-C3 (column) or U2-T1-C3-L2 (bin level, 1 = bottom). */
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

interface Candidate extends Dims {
  x: number;
  label: string;
}

/** Free horizontal intervals [start, end] on a shelf, respecting the gap rule. */
export function freeIntervals(layout: SizedLayout, shelf: Shelf, exclude: ReadonlySet<string> = new Set()): Array<[number, number]> {
  const gap = layout.settings.gap;
  const cols = sortedColumns(shelf).filter((c) => !exclude.has(c.id));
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

export function largestFree(layout: SizedLayout, shelf: Shelf, exclude?: ReadonlySet<string>): number {
  return freeIntervals(layout, shelf, exclude).reduce((m, [a, b]) => Math.max(m, b - a), 0);
}

/**
 * The one definition of "free" width shown anywhere in the app: the width you
 * can still place things in, i.e. what is left after keeping the gap from
 * every neighbour.
 */
export function freeWidth(layout: SizedLayout, shelf: Shelf): number {
  return freeIntervals(layout, shelf).reduce((s, [a, b]) => s + (b - a), 0);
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
  const gap = layout.settings.gap;
  for (const o of shelf.columns) {
    if (exclude.has(o.id)) continue;
    const ow = columnDims(layout, o).w;
    const left = c.x + c.w + gap <= o.x + EPS;
    const right = o.x + ow + gap <= c.x + EPS;
    if (!left && !right) {
      const touching = c.x < o.x + ow && o.x < c.x + c.w;
      return {
        ok: false,
        reason: touching
          ? `Overlaps the ${describeColumn(layout, o)} at ${lenText(o.x)}.`
          : `Too close to the ${describeColumn(layout, o)}: keep a ${lenText(gap)} gap.`,
      };
    }
  }
  return { ok: true };
}

/** Leftmost x where something `w` wide fits, or null. */
function findFreeX(layout: SizedLayout, shelf: Shelf, w: number, exclude?: ReadonlySet<string>): number | null {
  for (const [a, b] of freeIntervals(layout, shelf, exclude)) if (b - a >= w - EPS) return a;
  return null;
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
  | { kind: 'new-item'; item: Template & Pick<CustomItem, 'link' | 'stacks'>; turned?: boolean }
  | { kind: 'bin'; binId: string }
  /** One item out of a stack of items. */
  | { kind: 'item'; itemId: string }
  | { kind: 'column'; columnId: string };

export interface PayloadInfo extends Dims {
  label: string;
  /** The size of each bin carried, bottom first; empty for a custom item. */
  types: string[];
  /** Number of bins carried (0 for an item). */
  count: number;
  /** The custom items carried, bottom first, as far as stacking them goes; empty for bins. */
  copies: Array<Pick<CustomItem, 'w' | 'd' | 'h' | 'link' | 'stacks' | 'label'>>;
  /** Bins or items that stand turned (see StackColumn.turned). */
  turned: boolean;
  /** Column the payload comes from (null for new bins). */
  sourceColumnId: string | null;
  /** Columns that will no longer exist on their shelf once the payload is lifted. */
  vacates: Set<string>;
}

export function payloadInfo(layout: SizedLayout, p: DragPayload): PayloadInfo | null {
  if (p.kind === 'new-bin') {
    const t = getType(layout, p.typeId);
    if (!t) return null;
    const turned = !!p.turned;
    return { ...stackDims([t], turned), label: `${t.code} bin`, types: [t.id], count: 1, copies: [], turned, sourceColumnId: null, vacates: new Set() };
  }
  if (p.kind === 'new-item') {
    const turned = !!p.turned;
    const label = p.item.label.trim() || 'Custom item';
    return { ...itemDims([p.item], turned), label, types: [], count: 0, copies: [{ ...p.item, label }], turned, sourceColumnId: null, vacates: new Set() };
  }
  if (p.kind === 'item') {
    const f = findItem(layout, p.itemId);
    if (!f) return null;
    const turned = !!f.column.turned;
    return {
      ...itemDims([f.item], turned), label: `"${f.item.label || 'custom item'}"`, types: [], count: 0, copies: [f.item], turned, sourceColumnId: f.column.id,
      vacates: f.column.items.length === 1 ? new Set([f.column.id]) : new Set(),
    };
  }
  if (p.kind === 'bin') {
    const f = findBin(layout, p.binId);
    if (!f) return null;
    const col = f.ref.column as StackColumn;
    const t = binType(layout, f.bin);
    const turned = !!col.turned;
    return {
      ...stackDims([t], turned), label: `${t.code} bin`, types: [t.id], count: 1, copies: [], turned, sourceColumnId: col.id,
      vacates: col.bins.length === 1 ? new Set([col.id]) : new Set(),
    };
  }
  const ref = findColumn(layout, p.columnId);
  if (!ref) return null;
  const col = ref.column;
  const dims = columnDims(layout, col);
  return {
    ...dims,
    label: describeColumn(layout, col),
    types: col.kind === 'stack' ? col.bins.map((b) => b.typeId) : [],
    count: col.kind === 'stack' ? col.bins.length : 0,
    copies: col.kind === 'item' ? col.items : [],
    turned: !!col.turned,
    sourceColumnId: col.id,
    vacates: new Set([col.id]),
  };
}

export type DropTarget =
  | { area: 'shelf'; shelfId: string; /** desired left edge */ x: number; /** pointer height above shelf floor */ y: number }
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
  /** Floor mode: the neighbours this drop pushes aside. They move in the same step as the drop. */
  moves?: ColumnMove[];
  targetColumnId?: string;
  index?: number;
  /** Preview footprint (whole resulting column for stack mode). */
  previewX?: number;
  previewW?: number;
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
 * What `under` would be with the carried bins put into it at `index` (among `others`, its bins
 * that are not themselves being carried), and whether that can be: not taller than the shelf
 * allows, and, where the stack gets wider or deeper by it, still clear of its neighbours and the
 * shelf's back. The carried bins stand as the stack stands (turned or not).
 */
function landOnStack(layout: SizedLayout, shelf: Shelf, under: StackColumn, info: PayloadInfo, others: Bin[], index: number): DropResult {
  const carried = info.types.map((id) => getType(layout, id) ?? MISSING_TYPE);
  const types = others.map((b) => binType(layout, b));
  const next = [...types.slice(0, index), ...carried, ...types.slice(index)];
  const dims = stackDims(next, under.turned);
  const base: DropResult = { ok: true, mode: 'stack', shelfId: shelf.id, targetColumnId: under.id, index, previewX: under.x, previewW: dims.w, previewH: dims.h };
  if (dims.h > usableHeight(layout, shelf) + EPS) {
    const what = next.every((t) => t.id === next[0].id) ? `${next.length} × ${next[0].code} = ${lenText(dims.h)}` : `this stack would be ${lenText(dims.h)} tall`;
    return { ...base, ok: false, reason: `Too tall: ${what}, ${allowance(layout, shelf)}.` };
  }
  const was = columnDims(layout, under);
  if (dims.w > was.w + EPS || dims.d > was.d + EPS) {
    const chk = checkFloor(layout, shelf, { ...dims, x: under.x, label: 'this stack' }, new Set([under.id, ...info.vacates]));
    if (!chk.ok) return { ...base, ok: false, reason: chk.reason };
  }
  return base;
}

/**
 * What a stack of items would be with the carried items put into it at `index` (among `others`,
 * its items that are not themselves being carried), and whether that can be: not taller than the
 * shelf allows. The carried items stand as the stack stands (turned or not).
 */
function landOnItems(layout: SizedLayout, shelf: Shelf, under: ItemColumn, info: PayloadInfo, others: ReadonlyArray<CustomItem>, index: number): DropResult {
  const next = [...others.slice(0, index), ...info.copies, ...others.slice(index)];
  const dims = itemDims(next, under.turned);
  const base: DropResult = { ok: true, mode: 'stack', shelfId: shelf.id, targetColumnId: under.id, index, previewX: under.x, previewW: dims.w, previewH: dims.h };
  if (dims.h > usableHeight(layout, shelf) + EPS)
    return { ...base, ok: false, reason: `Too tall: ${next.length} × "${next[0].label || 'custom item'}" = ${lenText(dims.h)}, ${allowance(layout, shelf)}.` };
  const was = columnDims(layout, under);
  if (dims.w > was.w + EPS || dims.d > was.d + EPS) {
    const chk = checkFloor(layout, shelf, { ...dims, x: under.x, label: 'this stack' }, new Set([under.id, ...info.vacates]));
    if (!chk.ok) return { ...base, ok: false, reason: chk.reason };
  }
  return base;
}

/** Why bins of one size cannot go on a stack: the rule, in the words of the layout's own setting. */
function wontStack(layout: SizedLayout, info: PayloadInfo, under: StackColumn): string {
  const mine = [...new Set(info.types)].map((id) => getType(layout, id)?.code ?? '?').join('+');
  const theirs = stackCode(layout, under);
  return layout.settings.stacking === 'lid'
    ? `${mine} and ${theirs} do not share a lid, so one can't go on the other. `
    : `Bins only stack on identical bins: ${mine} can't go on ${theirs}. `;
}

export function resolveDrop(layout: SizedLayout, payload: DragPayload, target: DropTarget): DropResult {
  const info = payloadInfo(layout, payload);
  if (!info) return { ok: false, mode: 'holding', reason: 'Nothing to move.' };
  if (target.area === 'holding') return { ok: true, mode: 'holding' };

  const found = findShelf(layout, target.shelfId);
  if (!found) return { ok: false, mode: 'floor', reason: 'Unknown shelf.' };
  const { shelf } = found;
  const gap = layout.settings.gap;

  // --- Stack mode: ghost centre over a stack it may go on -----------------
  const cx = target.x + info.w / 2;
  // A column the payload empties (a whole stack, or a lone bin) is not a
  // stacking target: moving it a little is a floor move, not "stack on itself".
  const under = shelf.columns.find((c) => {
    if (info.vacates.has(c.id)) return false;
    const w = columnDims(layout, c).w;
    return cx >= c.x - EPS && cx <= c.x + w + EPS;
  });

  if (under && under.kind === 'stack' && info.count > 0) {
    const sameStack = under.id === info.sourceColumnId; // reordering a bin inside its own stack
    const others = sameStack && payload.kind === 'bin' ? under.bins.filter((b) => b.id !== payload.binId) : under.bins;
    if (sameStack || stackable(layout, [...others.map((b) => b.typeId), ...info.types]).ok) {
      // It goes above every bin whose middle the pointer is over.
      const standing = stackBoxes(layout, { ...under, bins: others });
      const index = standing.filter((b) => b.y + b.h / 2 < target.y).length;
      return landOnStack(layout, shelf, under, info, others, index);
    }
  }

  // Copies of a saved item whose copies stack go on each other the same way.
  if (under && under.kind === 'item' && info.copies.length > 0) {
    const sameStack = under.id === info.sourceColumnId; // reordering an item inside its own stack
    const others = sameStack && payload.kind === 'item' ? under.items.filter((it) => it.id !== payload.itemId) : under.items;
    if (sameStack || copiesStack([...others, ...info.copies])) {
      const index = itemBoxes({ ...under, items: others }).filter((b) => b.y + b.h / 2 < target.y).length;
      return landOnItems(layout, shelf, under, info, others, index);
    }
  }

  // --- Floor mode ---------------------------------------------------------
  const exclude = info.vacates;
  const desired = Math.max(0, Math.min(shelf.w - info.w, roundTo(target.x, layout.settings.snap)));
  const cand = (x: number): Candidate => ({ x, w: info.w, d: info.d, h: info.h, label: info.label });

  const fit = checkFit(layout, shelf, cand(desired));
  if (!fit.ok) return { ok: false, mode: 'floor', shelfId: shelf.id, reason: fit.reason, previewX: desired, previewW: info.w, previewH: info.h };

  const others = shelf.columns.filter((c) => !exclude.has(c.id));
  const edges: number[] = [0, shelf.w - info.w];
  for (const o of others) {
    const ow = columnDims(layout, o).w;
    edges.push(o.x - gap - info.w, o.x + ow + gap);
  }
  // A neighbour's edge (or an end of the shelf) within MAGNET wins over the exact spot.
  const magnets = edges
    .filter((x) => x >= -EPS && x <= shelf.w - info.w + EPS && x !== desired && Math.abs(x - desired) <= MAGNET)
    .sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired));
  const floor = (x: number, moves?: ColumnMove[]): DropResult => ({
    ok: true, mode: 'floor', shelfId: shelf.id, x, moves: moves?.length ? moves : undefined, previewX: x, previewW: info.w, previewH: info.h,
  });
  for (const x of [...magnets, desired]) if (checkFloor(layout, shelf, cand(x), exclude).ok) return floor(x);

  // The spot is taken: the neighbours slide aside to make room.
  const pushed = shove(layout, shelf, others, info.w, magnets[0] ?? desired);
  if (pushed.ok) return floor(pushed.x, pushed.moves);

  // Nothing can give way. Say so, after why it did not simply go on top of what is there.
  let why = '';
  if (under?.kind === 'stack' && info.count > 0) {
    why = wontStack(layout, info, under);
  } else if (under?.kind === 'item' && info.copies.length > 0) {
    why = `Only copies of one saved item stack, and only when its "Copies stack" is on (${describeColumn(layout, under)}). `;
  } else if (under?.kind === 'item') {
    why = `Nothing can sit on a custom item (${describeColumn(layout, under)}). `;
  } else if (under?.kind === 'stack' && info.count === 0) {
    why = 'Custom items sit directly on the shelf, not on bins. ';
  }
  return {
    ok: false,
    mode: 'floor',
    shelfId: shelf.id,
    reason: `${why}No room to push things aside: ${info.label} needs ${lenText(info.w)}, and only ${lenText(pushed.free)} is free on this shelf.`,
    previewX: desired,
    previewW: info.w,
    previewH: info.h,
  };
}

/**
 * Find a spot on a shelf automatically.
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
 */
export function autoPlace(layout: SizedLayout, payload: DragPayload, shelfId: string, preferColumnId?: string | null): DropResult {
  const info = payloadInfo(layout, payload);
  const found = findShelf(layout, shelfId);
  if (!info || !found) return { ok: false, mode: 'floor', reason: 'Nothing to place.' };
  const { shelf } = found;
  // Too deep, too wide or too tall for this shelf: no spot on it can work, on the floor or on a stack.
  const fit = checkFit(layout, shelf, info);
  if (!fit.ok) return { ok: false, mode: 'floor', shelfId, reason: fit.reason };

  /** On top of this stack, if the rule allows these bins there and they fit. */
  const onTopOf = (c: Column | undefined): DropResult | null => {
    if (!c || c.id === info.sourceColumnId) return null;
    if (c.kind === 'item') {
      if (!info.copies.length || !copiesStack([...c.items, ...info.copies])) return null;
      const r = landOnItems(layout, shelf, c, info, c.items, c.items.length);
      return r.ok ? r : null;
    }
    if (!info.count) return null;
    if (!stackable(layout, [...c.bins.map((b) => b.typeId), ...info.types]).ok) return null;
    const r = landOnStack(layout, shelf, c, info, c.bins, c.bins.length);
    return r.ok ? r : null;
  };
  /** The first of these stacks that takes it. Only stacks of the very same size are tried: one that merely shares a lid is for the owner to choose. */
  const onAStack = (order: Column[]): DropResult | null => {
    const same = new Set(info.types);
    for (const c of order) {
      if (c.kind === 'stack' && (same.size !== 1 || c.bins.some((b) => !same.has(b.typeId)))) continue;
      const r = onTopOf(c);
      if (r) return r;
    }
    return null;
  };
  const onTheFloor = (): DropResult | null => {
    const x = findFreeX(layout, shelf, info.w, info.vacates);
    return x === null ? null : { ok: true, mode: 'floor', shelfId, x, previewX: x, previewW: info.w, previewH: info.h };
  };

  const columns = sortedColumns(shelf);
  const stacking = info.copies.length > 0 && info.copies[0].stacks === true;
  const placed =
    info.count + info.copies.length === 1
      ? (onTopOf(shelf.columns.find((c) => c.id === preferColumnId)) ?? onAStack(columns.reverse()) ?? onTheFloor())
      : (onTheFloor() ?? onAStack(columns));
  return (
    placed ?? {
      ok: false,
      mode: 'floor',
      shelfId,
      reason: `No room for ${info.label} on ${shelfLabel(found.unit, shelf)}: largest free space is ${lenText(largestFree(layout, shelf, info.vacates))}, needs ${lenText(info.w)}${info.count || stacking ? ', and no identical stack has room on top' : ''}.`,
    }
  );
}

/**
 * Where something of this size can stand on a shelf, as near `c.x` as there is room: there, or
 * moved in from the end of the shelf, or with its neighbours pushed aside. Not ok, with the
 * reason, when the shelf cannot take it at all.
 */
export function settle(layout: SizedLayout, shelf: Shelf, c: Candidate, exclude: ReadonlySet<string>): { ok: true; x: number; moves: ColumnMove[] } | { ok: false; reason: string } {
  const fit = checkFit(layout, shelf, c);
  if (!fit.ok) return fit;
  const x = round3(Math.max(0, Math.min(shelf.w - c.w, c.x)));
  if (checkFloor(layout, shelf, { ...c, x }, exclude).ok) return { ok: true, x, moves: [] };
  const pushed = shove(layout, shelf, shelf.columns.filter((o) => !exclude.has(o.id)), c.w, x);
  if (pushed.ok) return pushed;
  return { ok: false, reason: `No room: ${c.label} needs ${lenText(c.w)}, and only ${lenText(pushed.free)} is free on this shelf.` };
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
 * What is wrong with a stack of more than one size, if anything: the layout stacks only identical
 * bins (it was switched back, or the stack came with imported data), or its sizes take different lids.
 */
function mixedProblem(layout: SizedLayout, c: Column): string | null {
  if (c.kind === 'item')
    return itemStackStands(c.items)
      ? null
      : 'these items are stacked, but only copies of one saved item whose "Copies stack" is on may be. Take the stack apart, or switch "Copies stack" on for the saved item.';
  if (!isMixed(c)) return null;
  const check = stackable(layout, c.bins.map((b) => b.typeId));
  if (check.ok) return null;
  const codes = stackTypes(layout, c).map((t) => t.code).join(', ');
  return check.rule === 'identical'
    ? `this stack mixes sizes (${codes}), but this layout stacks only identical bins. Take it apart, or allow boxes that share a lid in Setup → Placement rules.`
    : `the sizes in this stack (${codes}) do not share a lid, so they cannot be stacked. Take it apart.`;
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
      if (c.kind === 'stack' && c.bins.some((b) => !getType(layout, b.typeId)))
        out.push({ level: 'error', message: `${where}: this stack is of a bin size that no longer exists. Delete it, or put the size back in Setup → Bins.`, shelfId: shelf.id, columnId: c.id });
      const mixed = mixedProblem(layout, c);
      if (mixed) out.push({ level: 'error', message: `${where}: ${mixed}`, shelfId: shelf.id, columnId: c.id });
      const others = new Set([c.id]);
      const chk = checkFloor(layout, shelf, { ...dims, x: c.x, label }, others);
      if (!chk.ok) out.push({ level: 'error', message: `${where}: ${chk.reason}`, shelfId: shelf.id, columnId: c.id });
    });
  }
  layout.holding.forEach((c, i) => {
    const mixed = mixedProblem(layout, c);
    if (mixed) out.push({ level: 'error', message: `Holding area, #${i + 1}: ${mixed}`, columnId: c.id });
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
      if (c.kind !== 'stack') continue;
      for (const b of c.bins) {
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
  for (const c of allColumns(layout)) {
    if (c.kind !== 'item') continue;
    for (const it of c.items) if (it.link !== undefined) m.set(it.link, (m.get(it.link) ?? 0) + 1);
  }
  return m;
}

/** Column ids involved in an error, for red highlighting. */
export function errorColumnIds(problems: Problem[]): Set<string> {
  return new Set(problems.filter((p) => p.level === 'error' && p.columnId).map((p) => p.columnId!));
}
