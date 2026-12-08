/**
 * Physical rules: what fits where. Pure functions, no React.
 *
 * Rules enforced
 *  1. Everything sits flush with the shelf front; nothing behind anything.
 *  2. Depth must not exceed the shelf depth.
 *  3. Height (whole stack) must not exceed shelf clear height − headroom.
 *  4. Columns must stay inside the shelf width and keep `gap` from neighbours.
 *     Dropping something where a neighbour is slides the neighbours aside (see `shove`).
 *  5. Bins only stack on identical bins (same bin type).
 *  6. Custom items sit directly on the shelf; nothing stacks on them and
 *     they never go on top of bins.
 */
import type { Template } from './library';
import type { BinType, Column, ColumnRef, Layout, Shelf, SizedLayout, StackColumn, Unit } from './types';

export const EPS = 1e-6;

/** Format inches: 14.75 → "14.75", 17 → "17". */
export function fmt(n: number): string {
  if (!Number.isFinite(n)) return '?';
  return String(Math.round(n * 1000) / 1000);
}
export const inch = (n: number) => `${fmt(n)}"`;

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

export function typeOf(layout: SizedLayout, col: StackColumn): BinType {
  return getType(layout, col.typeId) ?? MISSING_TYPE;
}

export function columnDims(layout: SizedLayout, col: Column): Dims {
  if (col.kind === 'item') return { w: col.item.w, d: col.item.d, h: col.item.h };
  const t = typeOf(layout, col);
  return { w: t.w, d: t.d, h: stackHeight(t, col.bins.length) };
}

/** Tallest stack a shelf accepts: clear height minus headroom (never negative). */
export function usableHeight(layout: Layout, shelf: Shelf): number {
  return Math.max(0, shelf.h - layout.settings.headroom);
}

/** "this shelf allows 16.5" (17" clear − 0.5" headroom)"; without a headroom rule there is no sum to show. */
function allowance(layout: Layout, shelf: Shelf): string {
  const { headroom } = layout.settings;
  return `this shelf allows ${inch(usableHeight(layout, shelf))}` + (headroom > 0 ? ` (${inch(shelf.h)} clear − ${inch(headroom)} headroom)` : '');
}

/** " after keeping the 0.25" gap between neighbours", or nothing when neighbours may touch. */
export function gapNote(layout: Layout): string {
  const { gap } = layout.settings;
  return gap > 0 ? `, after keeping the ${inch(gap)} gap between neighbours` : '';
}

export function describeColumn(layout: SizedLayout, col: Column): string {
  if (col.kind === 'item') return `"${col.item.label || 'custom item'}"`;
  const t = typeOf(layout, col);
  return col.bins.length === 1 ? `${t.code} bin` : `${t.code} stack ×${col.bins.length}`;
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
    return { ok: false, reason: `Too deep: ${c.label} is ${inch(c.d)} deep, this shelf is ${inch(shelf.d)} deep.` };
  if (c.h > usable + EPS)
    return {
      ok: false,
      reason: `Too tall: ${c.label} is ${inch(c.h)} tall, ${allowance(layout, shelf)}.`,
    };
  if (c.w > shelf.w + EPS)
    return { ok: false, reason: `Too wide: ${c.label} is ${inch(c.w)} wide, this shelf is ${inch(shelf.w)} wide.` };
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
          ? `Overlaps the ${describeColumn(layout, o)} at ${inch(o.x)}.`
          : `Too close to the ${describeColumn(layout, o)}: keep a ${inch(gap)} gap.`,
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
  | { kind: 'new-bin'; typeId: string }
  /** A custom item that does not exist yet: one saved in the Custom library, about to be placed. */
  | { kind: 'new-item'; item: Template }
  | { kind: 'bin'; binId: string }
  | { kind: 'column'; columnId: string };

export interface PayloadInfo extends Dims {
  label: string;
  /** Bin type for bins/stacks; null for custom items. */
  typeId: string | null;
  /** Number of bins carried (0 for an item). */
  count: number;
  /** Column the payload comes from (null for new bins). */
  sourceColumnId: string | null;
  /** Columns that will no longer exist on their shelf once the payload is lifted. */
  vacates: Set<string>;
}

export function payloadInfo(layout: SizedLayout, p: DragPayload): PayloadInfo | null {
  if (p.kind === 'new-bin') {
    const t = getType(layout, p.typeId);
    if (!t) return null;
    return { w: t.w, d: t.d, h: t.h, label: `${t.code} bin`, typeId: t.id, count: 1, sourceColumnId: null, vacates: new Set() };
  }
  if (p.kind === 'new-item') {
    const { w, d, h, label } = p.item;
    return { w, d, h, label: label.trim() || 'Custom item', typeId: null, count: 0, sourceColumnId: null, vacates: new Set() };
  }
  if (p.kind === 'bin') {
    const f = findBin(layout, p.binId);
    if (!f) return null;
    const col = f.ref.column as StackColumn;
    const t = typeOf(layout, col);
    return {
      w: t.w, d: t.d, h: t.h, label: `${t.code} bin`, typeId: t.id, count: 1, sourceColumnId: col.id,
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
    typeId: col.kind === 'stack' ? col.typeId : null,
    count: col.kind === 'stack' ? col.bins.length : 0,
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

export function resolveDrop(layout: SizedLayout, payload: DragPayload, target: DropTarget): DropResult {
  const info = payloadInfo(layout, payload);
  if (!info) return { ok: false, mode: 'holding', reason: 'Nothing to move.' };
  if (target.area === 'holding') return { ok: true, mode: 'holding' };

  const found = findShelf(layout, target.shelfId);
  if (!found) return { ok: false, mode: 'floor', reason: 'Unknown shelf.' };
  const { shelf } = found;
  const gap = layout.settings.gap;
  const usable = usableHeight(layout, shelf);

  // --- Stack mode: ghost centre over an identical stack -------------------
  const cx = target.x + info.w / 2;
  // A column the payload empties (a whole stack, or a lone bin) is not a
  // stacking target: moving it a little is a floor move, not "stack on itself".
  const under = shelf.columns.find((c) => {
    if (info.vacates.has(c.id)) return false;
    const w = columnDims(layout, c).w;
    return cx >= c.x - EPS && cx <= c.x + w + EPS;
  });

  if (under && under.kind === 'stack' && info.typeId && under.typeId === info.typeId) {
    const t = typeOf(layout, under);
    const sameStack = under.id === info.sourceColumnId; // reordering a bin inside its own stack
    const nOther = sameStack ? under.bins.length - 1 : under.bins.length;
    const pitch = Math.max(0.1, t.h - Math.max(0, t.overlap));
    const index = Math.max(0, Math.min(nOther, Math.round(target.y / pitch)));
    const newCount = nOther + Math.max(1, info.count);
    const newH = stackHeight(t, newCount);
    const base: DropResult = {
      ok: true, mode: 'stack', shelfId: shelf.id, targetColumnId: under.id, index,
      previewX: under.x, previewW: t.w, previewH: newH,
    };
    if (newH > usable + EPS) {
      return {
        ...base,
        ok: false,
        reason: `Too tall: ${newCount} × ${t.code} = ${inch(newH)}, ${allowance(layout, shelf)}.`,
      };
    }
    return base;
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
  if (under?.kind === 'stack' && info.typeId && under.typeId !== info.typeId) {
    const mine = getType(layout, info.typeId)?.code ?? '?';
    why = `Bins only stack on identical bins: ${mine} can't go on ${typeOf(layout, under).code}. `;
  } else if (under?.kind === 'item') {
    why = `Nothing can sit on a custom item (${describeColumn(layout, under)}). `;
  } else if (under?.kind === 'stack' && info.typeId === null) {
    why = 'Custom items sit directly on the shelf, not on bins. ';
  }
  return {
    ok: false,
    mode: 'floor',
    shelfId: shelf.id,
    reason: `${why}No room to push things aside: ${info.label} needs ${inch(info.w)}, and only ${inch(pushed.free)} is free on this shelf.`,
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
 *     on this shelf, holds the same bin type and has height room;
 *  2. else on top of the rightmost identical stack that has room;
 *  3. else in a new column at the first free floor spot.
 *
 * Whole stacks and custom items take the first free floor spot; a stack that
 * finds none may still go on top of an identical stack that has room for it.
 */
export function autoPlace(layout: SizedLayout, payload: DragPayload, shelfId: string, preferColumnId?: string | null): DropResult {
  const info = payloadInfo(layout, payload);
  const found = findShelf(layout, shelfId);
  if (!info || !found) return { ok: false, mode: 'floor', reason: 'Nothing to place.' };
  const { shelf } = found;
  // Too deep, too wide or too tall for this shelf: no spot on it can work, on the floor or on a stack.
  const fit = checkFit(layout, shelf, info);
  if (!fit.ok) return { ok: false, mode: 'floor', shelfId, reason: fit.reason };

  const usable = usableHeight(layout, shelf);
  const onTopOf = (c: Column | undefined): DropResult | null => {
    if (!c || c.kind !== 'stack' || c.typeId !== info.typeId || c.id === info.sourceColumnId) return null;
    const t = typeOf(layout, c);
    const h = stackHeight(t, c.bins.length + Math.max(1, info.count));
    if (h > usable + EPS) return null;
    return { ok: true, mode: 'stack', shelfId, targetColumnId: c.id, index: c.bins.length, previewX: c.x, previewW: t.w, previewH: h };
  };
  const onAStack = (order: Column[]): DropResult | null => {
    for (const c of order) {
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
  const placed =
    info.count === 1
      ? (onTopOf(shelf.columns.find((c) => c.id === preferColumnId)) ?? onAStack(columns.reverse()) ?? onTheFloor())
      : (onTheFloor() ?? onAStack(columns));
  return (
    placed ?? {
      ok: false,
      mode: 'floor',
      shelfId,
      reason: `No room for ${info.label} on ${shelfLabel(found.unit, shelf)}: largest free space is ${inch(largestFree(layout, shelf, info.vacates))}, needs ${inch(info.w)}${info.typeId ? ', and no identical stack has room on top' : ''}.`,
    }
  );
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
      out.push(`${t.code}: stack overlap (${inch(t.overlap)}) must be less than the bin height (${inch(t.h)}).`);
  }
  let shortest: { unit: Unit; shelf: Shelf } | null = null;
  for (const r of allShelves(layout)) if (!shortest || r.shelf.h < shortest.shelf.h) shortest = r;
  if (shortest && layout.settings.headroom >= shortest.shelf.h)
    out.push(
      `Headroom (${inch(layout.settings.headroom)}) must be less than the shortest shelf: ${shelfLabel(shortest.unit, shortest.shelf)} is ${inch(shortest.shelf.h)} clear.`,
    );
  return out;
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
      if (c.kind === 'stack' && !getType(layout, c.typeId))
        out.push({ level: 'error', message: `${where}: this stack is of a bin size that no longer exists. Delete it, or put the size back in Setup → Bins.`, shelfId: shelf.id, columnId: c.id });
      const others = new Set([c.id]);
      const chk = checkFloor(layout, shelf, { ...dims, x: c.x, label }, others);
      if (!chk.ok) out.push({ level: 'error', message: `${where}: ${chk.reason}`, shelfId: shelf.id, columnId: c.id });
    });
  }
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
      const e = m.get(c.typeId) ?? { placed: 0, holding: 0, total: 0 };
      e[key] += c.bins.length;
      e.total += c.bins.length;
      m.set(c.typeId, e);
    }
  };
  for (const { shelf } of allShelves(layout)) add(shelf.columns, 'placed');
  add(layout.holding, 'holding');
  return m;
}

/** Column ids involved in an error, for red highlighting. */
export function errorColumnIds(problems: Problem[]): Set<string> {
  return new Set(problems.filter((p) => p.level === 'error' && p.columnId).map((p) => p.columnId!));
}
