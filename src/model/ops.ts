/**
 * Pure layout operations. Each returns a NEW layout (input is never mutated).
 * Operations that place things go through rules.ts first, so they can only
 * produce arrangements that physically fit.
 */
import { binRef, itemRef, makeShelf, uid } from './defaults';
import {
  autoPlace, binType, checkFloor, columnDims, describeColumn, EPS, findBin, findColumn, settle, sortedColumns, stackable, stackDims, usableHeight,
  type DragPayload, type DropResult,
} from './rules';
import { lenText } from './units';
import type { Bin, Column, CustomItem, ItemColumn, Layout, Selection, Shelf, SizedLayout, StackColumn, Unit } from './types';

const clone = <T,>(x: T): T => structuredClone(x);

/** A copy of the layout to change. The bin sizes are not copied: the copy points at the same shared list. */
function draftOf(layout: SizedLayout): SizedLayout {
  const { binTypes, ...rest } = layout;
  return { ...structuredClone(rest), binTypes };
}

/** A new bin for this draft, with the next permanent ID. */
function newBin(draft: SizedLayout, typeId: string, patch: Partial<Omit<Bin, 'id' | 'ref' | 'typeId'>> = {}): Bin {
  draft.lastRef.bin += 1;
  return { label: '', contents: '', notes: '', color: null, ...patch, typeId, id: uid('b-'), ref: binRef(draft.lastRef.bin) };
}

function nextItemRef(draft: SizedLayout): string {
  draft.lastRef.item += 1;
  return itemRef(draft.lastRef.item);
}

export interface OpResult {
  ok: boolean;
  layout: SizedLayout;
  select?: Selection;
  reason?: string;
}

/** The container array (shelf columns or holding) that owns a column, in a draft. */
function containerOf(draft: SizedLayout, columnId: string): Column[] | null {
  for (const u of draft.units) for (const s of u.shelves) if (s.columns.some((c) => c.id === columnId)) return s.columns;
  if (draft.holding.some((c) => c.id === columnId)) return draft.holding;
  return null;
}

function draftShelf(draft: SizedLayout, shelfId: string): Shelf | null {
  for (const u of draft.units) for (const s of u.shelves) if (s.id === shelfId) return s;
  return null;
}

type Lifted =
  /** `turned`: how the bins stood (or, for a new one, are to stand). On a stack they stand as the stack does. */
  | { kind: 'bins'; bins: Bin[]; columnId: string | null; turned: boolean }
  | { kind: 'item'; column: ItemColumn };

/** Remove the payload from the draft and return it. */
function lift(draft: SizedLayout, payload: DragPayload, keepColumnId?: string): Lifted | null {
  if (payload.kind === 'new-bin') return { kind: 'bins', bins: [newBin(draft, payload.typeId)], columnId: null, turned: !!payload.turned };
  if (payload.kind === 'new-item') {
    const { w, d } = payload.item;
    const size = payload.turned ? { w: d, d: w } : {};
    return { kind: 'item', column: { id: uid('c-'), kind: 'item', x: 0, item: { ...newItem({ ...payload.item, ...size }), ref: nextItemRef(draft) } } };
  }
  if (payload.kind === 'bin') {
    for (const arr of [draft.holding, ...draft.units.flatMap((u) => u.shelves.map((s) => s.columns))]) {
      for (let ci = 0; ci < arr.length; ci++) {
        const c = arr[ci];
        if (c.kind !== 'stack') continue;
        const bi = c.bins.findIndex((b) => b.id === payload.binId);
        if (bi < 0) continue;
        const [bin] = c.bins.splice(bi, 1);
        const emptied = c.bins.length === 0 && c.id !== keepColumnId;
        if (emptied) arr.splice(ci, 1);
        // A lone bin takes its column with it, so the column keeps its identity when moved.
        return { kind: 'bins', bins: [bin], columnId: emptied ? c.id : null, turned: !!c.turned };
      }
    }
    return null;
  }
  const arr = containerOf(draft, payload.columnId);
  if (!arr) return null;
  const i = arr.findIndex((c) => c.id === payload.columnId);
  const [col] = arr.splice(i, 1);
  if (col.kind === 'item') return { kind: 'item', column: col };
  return { kind: 'bins', bins: col.bins, columnId: col.id, turned: !!col.turned };
}

function selectionFor(l: Lifted, columnId: string): Selection {
  if (l.kind === 'bins' && l.bins.length === 1) return { kind: 'bin', binId: l.bins[0].id };
  return { kind: 'column', columnId };
}

/** The selection to keep if a drop puts the payload back exactly where it already is; null if it moves. */
function unchangedDrop(layout: SizedLayout, payload: DragPayload, result: DropResult): Selection {
  if (payload.kind === 'new-bin' || payload.kind === 'new-item' || result.mode === 'holding' || result.moves?.length) return null;
  if (payload.kind === 'bin') {
    const f = findBin(layout, payload.binId);
    if (!f) return null;
    const col = f.ref.column as StackColumn;
    const sel: Selection = { kind: 'bin', binId: payload.binId };
    if (result.mode === 'stack') return result.targetColumnId === col.id && result.index === f.binIndex ? sel : null;
    return col.bins.length === 1 && f.ref.shelf?.id === result.shelfId && Math.abs(col.x - result.x!) < EPS ? sel : null;
  }
  const ref = findColumn(layout, payload.columnId);
  if (!ref || result.mode !== 'floor' || ref.shelf?.id !== result.shelfId || Math.abs(ref.column.x - result.x!) >= EPS) return null;
  const c = ref.column;
  return c.kind === 'stack' && c.bins.length === 1 ? { kind: 'bin', binId: c.bins[0].id } : { kind: 'column', columnId: c.id };
}

/** Apply a drop that resolveDrop/autoPlace approved, together with any neighbours it pushes aside. */
export function applyDrop(layout: SizedLayout, payload: DragPayload, result: DropResult): OpResult {
  if (!result.ok) return { ok: false, layout, reason: result.reason };
  // Dropped back where it came from: nothing changes (same layout object, so no undo step).
  const same = unchangedDrop(layout, payload, result);
  if (same) return { ok: true, layout, select: same };
  const draft = draftOf(layout);
  const lifted = lift(draft, payload, result.mode === 'stack' ? result.targetColumnId : undefined);
  if (!lifted) return { ok: false, layout, reason: 'Could not find what you were moving.' };

  const makeColumn = (x: number): Column =>
    lifted.kind === 'item'
      ? { ...lifted.column, x }
      : { id: lifted.columnId ?? uid('c-'), kind: 'stack', x, bins: lifted.bins, ...(lifted.turned ? { turned: true } : {}) };

  if (result.mode === 'holding') {
    const col = makeColumn(0);
    draft.holding.push(col);
    return { ok: true, layout: touch(draft), select: selectionFor(lifted, col.id) };
  }
  if (result.mode === 'floor') {
    const shelf = draftShelf(draft, result.shelfId!);
    if (!shelf) return { ok: false, layout, reason: 'Unknown shelf.' };
    // The neighbours it pushes aside move in the same step: one change, one undo.
    for (const m of result.moves ?? []) {
      const pushed = shelf.columns.find((c) => c.id === m.columnId);
      if (!pushed) return { ok: false, layout, reason: 'The shelf changed while you were dragging. Try again.' };
      pushed.x = m.x;
    }
    const col = makeColumn(result.x!);
    shelf.columns.push(col);
    return { ok: true, layout: touch(draft), select: selectionFor(lifted, col.id) };
  }
  // stack
  if (lifted.kind !== 'bins') return { ok: false, layout, reason: 'Custom items cannot be stacked.' };
  const arr = containerOf(draft, result.targetColumnId!);
  const target = arr?.find((c) => c.id === result.targetColumnId) as StackColumn | undefined;
  if (!target || target.kind !== 'stack') return { ok: false, layout, reason: 'The shelf changed while you were dragging. Try again.' };
  // Putting a bin back into its own stack is always allowed; anything else has to be allowed by the layout's stacking rule.
  const own = payload.kind === 'bin' && findBin(layout, payload.binId)?.ref.column.id === target.id;
  if (!own && !stackable(draft, [...target.bins, ...lifted.bins].map((b) => b.typeId)).ok)
    return { ok: false, layout, reason: draft.settings.stacking === 'lid' ? 'These bins do not share a lid, so they cannot be stacked.' : 'Bins only stack on identical bins.' };
  target.bins.splice(Math.min(result.index ?? target.bins.length, target.bins.length), 0, ...lifted.bins);
  return { ok: true, layout: touch(draft), select: selectionFor(lifted, target.id) };
}

export function touch<L extends Layout>(l: L): L {
  l.updatedAt = new Date().toISOString();
  return l;
}

/** Move something to a shelf, at the spot autoPlace picks: one bin on a stack first, anything else on the floor. */
export function moveToShelf(layout: SizedLayout, payload: DragPayload, shelfId: string, preferColumnId?: string | null): OpResult {
  return applyDrop(layout, payload, autoPlace(layout, payload, shelfId, preferColumnId));
}

export function moveToHolding(layout: SizedLayout, payload: DragPayload): OpResult {
  return applyDrop(layout, payload, { ok: true, mode: 'holding' });
}

/**
 * Add a new bin of a type to a shelf or to the holding area. On a shelf it goes
 * on a stack first: `preferColumnId` (the selected stack) if that can take it,
 * else the rightmost identical stack with room, else a new column.
 */
export function addBin(layout: SizedLayout, typeId: string, shelfId: string | null, preferColumnId?: string | null, turned = false): OpResult {
  const payload: DragPayload = { kind: 'new-bin', typeId, ...(turned ? { turned } : {}) };
  return shelfId ? moveToShelf(layout, payload, shelfId, preferColumnId) : moveToHolding(layout, payload);
}

/** A custom item that is not in any layout yet. It gets its permanent ID when it is added (see addItem). */
export function newItem(patch: Partial<Omit<CustomItem, 'id' | 'ref'>> = {}): CustomItem {
  return { label: 'Custom item', w: 12, d: 10, h: 4, contents: '', notes: '', color: '#475569', ...patch, id: uid('i-'), ref: '' };
}

/**
 * Add a custom item to a shelf (auto-placed on its floor: items never stack) or to the holding
 * area. It is given the next item ID.
 */
export function addItem(layout: SizedLayout, item: CustomItem, shelfId: string | null): OpResult {
  const draft = draftOf(layout);
  const col: ItemColumn = { id: uid('c-'), kind: 'item', x: 0, item: { ...item, ref: nextItemRef(draft) } };
  draft.holding.push(col);
  if (!shelfId) return { ok: true, layout: touch(draft), select: { kind: 'column', columnId: col.id } };
  const r = moveToShelf(draft, { kind: 'column', columnId: col.id }, shelfId);
  if (!r.ok) return { ok: false, layout, reason: r.reason };
  return r;
}

export function removeSelection(layout: SizedLayout, sel: Selection): OpResult {
  if (!sel || sel.kind === 'shelf') return { ok: false, layout };
  const draft = draftOf(layout);
  const payload: DragPayload = sel.kind === 'bin' ? { kind: 'bin', binId: sel.binId } : { kind: 'column', columnId: sel.columnId };
  if (!lift(draft, payload)) return { ok: false, layout };
  return { ok: true, layout: touch(draft), select: null };
}

/** What removeSelection would delete, in words: "1 bin", "3 bins", "1 item". */
export function removalSummary(layout: SizedLayout, sel: Selection): string {
  const column = sel?.kind === 'column' ? findColumn(layout, sel.columnId)?.column : null;
  if (column?.kind === 'item') return '1 item';
  const n = column ? column.bins.length : 1;
  return `${n} bin${n === 1 ? '' : 's'}`;
}

export function updateBin(layout: SizedLayout, binId: string, patch: Partial<Omit<Bin, 'id' | 'ref'>>): SizedLayout {
  const draft = draftOf(layout);
  for (const arr of [draft.holding, ...draft.units.flatMap((u) => u.shelves.map((s) => s.columns))])
    for (const c of arr) if (c.kind === 'stack') for (const b of c.bins) if (b.id === binId) Object.assign(b, patch);
  return touch(draft);
}

/** Change a custom item. Dimension changes are checked; returns ok:false with a reason if they don't fit. */
export function updateItem(layout: SizedLayout, columnId: string, patch: Partial<Omit<CustomItem, 'id' | 'ref'>>): OpResult {
  const draft = draftOf(layout);
  const arr = containerOf(draft, columnId);
  const col = arr?.find((c) => c.id === columnId);
  if (!col || col.kind !== 'item') return { ok: false, layout };
  Object.assign(col.item, patch);
  const ref = findColumn(draft, columnId)!;
  if (ref.shelf && ('w' in patch || 'd' in patch || 'h' in patch)) {
    const dims = columnDims(draft, col);
    const check = checkColumnAt(draft, ref.shelf, col, col.x);
    if (!check.ok) return { ok: false, layout, reason: `${check.reason} (${dims.w}×${dims.d}×${dims.h})` };
  }
  return { ok: true, layout: touch(draft) };
}

function checkColumnAt(layout: SizedLayout, shelf: Shelf, col: Column, x: number) {
  return checkFloor(layout, shelf, { ...columnDims(layout, col), x, label: describeColumn(layout, col) }, new Set([col.id]));
}

/** Move a placed column sideways by dx inches (blocked if it would collide). */
export function nudge(layout: SizedLayout, columnId: string, dx: number): OpResult {
  const ref = findColumn(layout, columnId);
  if (!ref || !ref.shelf) return { ok: false, layout };
  // Kept to a millionth of an inch: fine enough that a run of 1 cm steps (0.3937… in each) stays on its centimetres.
  const x = Math.round((ref.column.x + dx) * 1e6) / 1e6;
  const chk = checkColumnAt(layout, ref.shelf, ref.column, x);
  if (!chk.ok) return { ok: false, layout, reason: chk.reason };
  const draft = draftOf(layout);
  const col = containerOf(draft, columnId)!.find((c) => c.id === columnId)!;
  col.x = x;
  return { ok: true, layout: touch(draft) };
}

/**
 * Duplicate the selected bin (onto its stack if there's room) or item (same shelf), else to holding.
 * Every copy gets a new permanent ID; the original keeps its own.
 */
export function duplicate(layout: SizedLayout, sel: Selection): OpResult {
  if (!sel || sel.kind === 'shelf') return { ok: false, layout };
  if (sel.kind === 'bin') {
    const f = findBin(layout, sel.binId);
    if (!f) return { ok: false, layout };
    const col = f.ref.column as StackColumn;
    const draft = draftOf(layout);
    const copy = newBin(draft, f.bin.typeId, { label: f.bin.label, contents: f.bin.contents, notes: f.bin.notes, color: f.bin.color });
    const target = containerOf(draft, col.id)!.find((c) => c.id === col.id) as StackColumn;
    const taller = stackDims([...col.bins.slice(0, f.binIndex + 1), f.bin, ...col.bins.slice(f.binIndex + 1)].map((b) => binType(layout, b))).h;
    const room = !f.ref.shelf || taller <= usableHeight(layout, f.ref.shelf) + 1e-6;
    if (room) {
      target.bins.splice(f.binIndex + 1, 0, copy);
      return { ok: true, layout: touch(draft), select: { kind: 'bin', binId: copy.id } };
    }
    // put the copy in holding then try to place it on the same shelf
    const tmp: StackColumn = { id: uid('c-'), kind: 'stack', x: 0, bins: [copy], ...(col.turned ? { turned: true } : {}) };
    draft.holding.push(tmp);
    const r = moveToShelf(draft, { kind: 'column', columnId: tmp.id }, f.ref.shelf!.id);
    if (r.ok) return { ...r, select: { kind: 'bin', binId: copy.id } };
    return { ok: true, layout: touch(draft), select: { kind: 'bin', binId: copy.id }, reason: 'No room on this shelf — the copy is in the holding area.' };
  }
  const ref = findColumn(layout, sel.columnId);
  if (!ref) return { ok: false, layout };
  const draft = draftOf(layout);
  const src = ref.column;
  const copy: Column =
    src.kind === 'item'
      ? { id: uid('c-'), kind: 'item', x: 0, item: { ...clone(src.item), id: uid('i-'), ref: nextItemRef(draft) } }
      : { id: uid('c-'), kind: 'stack', x: 0, bins: src.bins.map(({ id: _id, ref: _ref, typeId, ...b }) => newBin(draft, typeId, clone(b))), ...(src.turned ? { turned: true } : {}) };
  draft.holding.push(copy);
  if (ref.shelf) {
    const r = moveToShelf(draft, { kind: 'column', columnId: copy.id }, ref.shelf.id);
    if (r.ok) return { ...r, select: { kind: 'column', columnId: copy.id } };
    return { ok: true, layout: touch(draft), select: { kind: 'column', columnId: copy.id }, reason: 'No room on this shelf — the copy is in the holding area.' };
  }
  return { ok: true, layout: touch(draft), select: { kind: 'column', columnId: copy.id } };
}

/**
 * Turn a stack or a custom item a quarter where it stands: its depth goes across the front and
 * its width front to back. A whole stack turns together, so `sel` may be one of its bins. On a
 * shelf it stays where it is if it can; a wider footprint moves in from the end of the shelf, or
 * pushes its neighbours aside. Refused, with the reason, when it would not fit turned: too deep
 * for the shelf, or no room for its new width.
 */
export function rotate(layout: SizedLayout, sel: Selection): OpResult {
  if (!sel || sel.kind === 'shelf') return { ok: false, layout };
  const ref = sel.kind === 'bin' ? findBin(layout, sel.binId)?.ref : findColumn(layout, sel.columnId);
  if (!ref) return { ok: false, layout };
  const draft = draftOf(layout);
  const col = containerOf(draft, ref.column.id)!.find((c) => c.id === ref.column.id)!;
  if (col.kind === 'item') [col.item.w, col.item.d] = [col.item.d, col.item.w];
  else if (col.turned) delete col.turned;
  else col.turned = true;
  const shelf = ref.shelf && draftShelf(draft, ref.shelf.id);
  if (shelf) {
    const dims = columnDims(draft, col);
    const what = describeColumn(draft, col);
    const spot = settle(draft, shelf, { ...dims, x: col.x, label: what }, new Set([col.id]));
    if (!spot.ok) return { ok: false, layout, reason: `Turned, it does not fit here. ${spot.reason}` };
    col.x = spot.x;
    for (const m of spot.moves) shelf.columns.find((c) => c.id === m.columnId)!.x = m.x;
  }
  return { ok: true, layout: touch(draft) };
}

/** Where alignShelf puts the row of things on a shelf. */
export type Alignment = 'left' | 'center' | 'right' | 'spread';

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Line up everything on a shelf, keeping its order:
 *
 *  - 'left' / 'right'  packed together with the gap rule's gap, against that end of the shelf
 *  - 'center'          packed the same way, with equal room left at both ends
 *  - 'spread'          the first at the left end, the last at the right end, and the same space
 *                      between each pair of neighbours (one thing alone goes in the middle)
 *
 * Refused (nothing moves) if the row, with its gaps, is wider than the shelf.
 * If everything is already there, the same layout comes back, so no undo step is made.
 */
export function alignShelf(layout: SizedLayout, shelfId: string, how: Alignment): OpResult {
  const draft = draftOf(layout);
  const shelf = draftShelf(draft, shelfId);
  if (!shelf) return { ok: false, layout };
  const cols = sortedColumns(shelf);
  if (!cols.length) return { ok: true, layout };
  const gap = draft.settings.gap;
  const widths = cols.map((c) => columnDims(draft, c).w);
  const total = widths.reduce((a, w) => a + w, 0);
  const steps = cols.length - 1;
  const packed = total + steps * gap;
  if (packed > shelf.w + EPS)
    return {
      ok: false,
      layout,
      reason: `These don't fit side by side any more: they need ${lenText(round3(packed))}${gap > 0 ? ` with the ${lenText(gap)} gap` : ''}, but the shelf is ${lenText(shelf.w)} wide. Move something off the shelf first.`,
    };
  const spread = how === 'spread' && steps > 0;
  /** Space between neighbours, and the width of the row with those spaces. */
  const between = spread ? (shelf.w - total) / steps : gap;
  const row = spread ? shelf.w : packed;
  const start = how === 'left' || spread ? 0 : how === 'right' ? shelf.w - row : (shelf.w - row) / 2;

  const exact: number[] = [];
  let x = start;
  for (const w of widths) {
    exact.push(x);
    x += w + between;
  }
  // Positions are kept to a thousandth of an inch, unless rounding would push neighbours
  // closer than the gap or past an end (only with sizes finer than that).
  const rounded = exact.map(round3);
  const fits = (xs: number[]) =>
    xs.every((v, i) => v >= -EPS && v + widths[i] <= shelf.w + EPS && (i === 0 || xs[i - 1] + widths[i - 1] + gap <= v + EPS));
  const xs = fits(rounded) ? rounded : exact;

  let moved = false;
  cols.forEach((c, i) => {
    if (Math.abs(c.x - xs[i]) > EPS) moved = true;
    c.x = xs[i];
  });
  if (!moved) return { ok: true, layout };
  return { ok: true, layout: touch(draft) };
}

/** Move everything on a shelf to the holding area. */
export function clearShelf(layout: SizedLayout, shelfId: string): SizedLayout {
  const draft = draftOf(layout);
  const shelf = draftShelf(draft, shelfId);
  if (!shelf) return layout;
  draft.holding.push(...sortedColumns(shelf));
  shelf.columns = [];
  return touch(draft);
}

// ---------------------------------------------------------------------------
// Rack: shelves and units
// ---------------------------------------------------------------------------

/** Is this the topmost shelf of its unit? Only that one can be an open top: every other shelf has a shelf above it. */
export function isTopShelf(layout: SizedLayout, shelfId: string): boolean {
  return layout.units.some((u) => u.shelves[0]?.id === shelfId);
}

/** A shelf that is not at the top of its unit has a shelf above it, so it cannot be open. */
function closeLowerShelves(draft: SizedLayout): void {
  for (const u of draft.units) for (let i = 1; i < u.shelves.length; i++) u.shelves[i].open = false;
}

/**
 * Change a shelf. `open: true` is refused for any shelf but the top one of its unit:
 * that part of the patch is dropped, and if nothing else was asked for, nothing changes.
 */
export function updateShelf(layout: SizedLayout, shelfId: string, patch: Partial<Omit<Shelf, 'id' | 'columns'>>): SizedLayout {
  if (patch.open && !isTopShelf(layout, shelfId)) {
    const { open: _open, ...rest } = patch;
    if (!Object.keys(rest).length) return layout;
    patch = rest;
  }
  const draft = draftOf(layout);
  const s = draftShelf(draft, shelfId);
  if (s) Object.assign(s, patch);
  return touch(draft);
}

export function updateUnit(layout: SizedLayout, unitId: string, patch: Partial<Pick<Unit, 'name'>>): SizedLayout {
  const draft = draftOf(layout);
  const u = draft.units.find((x) => x.id === unitId);
  if (u) Object.assign(u, patch);
  return touch(draft);
}

/** Add a unit copying the structure (not contents) of the last unit. */
export function addUnit(layout: SizedLayout): SizedLayout {
  const draft = draftOf(layout);
  const last = draft.units[draft.units.length - 1];
  const shelves = last
    ? last.shelves.map((s) => makeShelf(s.name, s.code, s.w, s.d, s.h, s.open))
    : [makeShelf('Top', 'TOP', 70, 22, 24, true), makeShelf('Tier 1', 'T1', 70, 22, 17)];
  draft.units.push({ id: uid('u-'), name: `Unit ${draft.units.length + 1}`, shelves });
  return touch(draft);
}

/** Remove a unit; anything on it goes to the holding area. */
export function removeUnit(layout: SizedLayout, unitId: string): SizedLayout {
  const draft = draftOf(layout);
  const i = draft.units.findIndex((u) => u.id === unitId);
  if (i < 0) return layout;
  for (const s of draft.units[i].shelves) draft.holding.push(...sortedColumns(s));
  draft.units.splice(i, 1);
  return touch(draft);
}

/** Add a shelf at the bottom of a unit, copying the current bottom shelf's size. */
export function addShelf(layout: SizedLayout, unitId: string): SizedLayout {
  const draft = draftOf(layout);
  const u = draft.units.find((x) => x.id === unitId);
  if (!u) return layout;
  const ref = u.shelves[u.shelves.length - 1];
  const n = u.shelves.filter((s) => !s.open).length + 1;
  u.shelves.push(makeShelf(`Tier ${n}`, `T${n}`, ref?.w ?? 70, ref?.d ?? 22, ref && !ref.open ? ref.h : 17));
  closeLowerShelves(draft);
  return touch(draft);
}

/** Remove a shelf; anything on it goes to the holding area. The shelf that is now at the top stays as it was (closed). */
export function removeShelf(layout: SizedLayout, shelfId: string): SizedLayout {
  const draft = draftOf(layout);
  for (const u of draft.units) {
    const i = u.shelves.findIndex((s) => s.id === shelfId);
    if (i >= 0) {
      draft.holding.push(...sortedColumns(u.shelves[i]));
      u.shelves.splice(i, 1);
      closeLowerShelves(draft);
      return touch(draft);
    }
  }
  return layout;
}

/** Move a shelf up or down within its unit. An open top that is moved down gets a shelf above it, so it becomes closed. */
export function moveShelf(layout: SizedLayout, shelfId: string, dir: -1 | 1): SizedLayout {
  const draft = draftOf(layout);
  for (const u of draft.units) {
    const i = u.shelves.findIndex((s) => s.id === shelfId);
    const j = i + dir;
    if (i >= 0 && j >= 0 && j < u.shelves.length) {
      [u.shelves[i], u.shelves[j]] = [u.shelves[j], u.shelves[i]];
      closeLowerShelves(draft);
      return touch(draft);
    }
  }
  return layout;
}
