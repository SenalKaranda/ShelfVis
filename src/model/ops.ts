/**
 * Pure layout operations. Each returns a NEW layout (input is never mutated).
 * Operations that place things go through rules.ts first, so they can only
 * produce arrangements that physically fit.
 */
import { binRef, itemRef, makeShelf, uid } from './defaults';
import {
  autoPlace, blockedWay, checkFloor, columnDims, depthRoom, describeColumn, EPS, findColumn, findThing, footprint, leavesStanding, pairRule, pairStands, placeBeside, settle, sharesDepth, sortedColumns, stackOf,
  thingName, turnOver, usableHeight, whyNotOn,
  type DragPayload, type DropResult, type Footprint, type Way,
} from './rules';
import { lenText } from './units';
import type { Bin, Column, CustomItem, Layout, Selection, Shelf, SizedLayout, Thing, Unit } from './types';

const clone = <T,>(x: T): T => structuredClone(x);

/** A copy of the layout to change. The bin sizes are not copied: the copy points at the same shared list. */
function draftOf(layout: SizedLayout): SizedLayout {
  const { binTypes, ...rest } = layout;
  return { ...structuredClone(rest), binTypes };
}

/** A new bin for this draft, with the next permanent ID. */
function newBin(draft: SizedLayout, typeId: string, patch: Partial<Omit<Bin, 'kind' | 'id' | 'ref' | 'typeId'>> = {}): Bin {
  draft.lastRef.bin += 1;
  return { label: '', contents: '', notes: '', color: null, ...patch, kind: 'bin', typeId, id: uid('b-'), ref: binRef(draft.lastRef.bin) };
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

/** What was lifted: the things, bottom first, and the column they were all of (null when they left a column behind, or are new). */
interface Lifted {
  things: Thing[];
  columnId: string | null;
}

/** Remove the payload from the draft and return it. */
function lift(draft: SizedLayout, payload: DragPayload, keepColumnId?: string): Lifted | null {
  if (payload.kind === 'new-bin') return { things: [newBin(draft, payload.typeId, payload.turned ? { turned: true } : {})], columnId: null };
  if (payload.kind === 'new-item') return { things: [{ ...newItem(payload.item), ref: nextItemRef(draft), ...(payload.turned ? { turned: true } : {}) }], columnId: null };
  if (payload.kind === 'item' || payload.kind === 'bin') {
    const id = payload.kind === 'item' ? payload.itemId : payload.binId;
    for (const arr of [draft.holding, ...draft.units.flatMap((u) => u.shelves.map((s) => s.columns))]) {
      for (let ci = 0; ci < arr.length; ci++) {
        const c = arr[ci];
        const ti = c.things.findIndex((t) => t.id === id && t.kind === payload.kind);
        if (ti < 0) continue;
        const [thing] = c.things.splice(ti, 1);
        const emptied = c.things.length === 0 && c.id !== keepColumnId;
        if (emptied) arr.splice(ci, 1);
        // The last thing takes its column with it, so the column keeps its identity when moved.
        return { things: [thing], columnId: emptied ? c.id : null };
      }
    }
    return null;
  }
  const arr = containerOf(draft, payload.columnId);
  if (!arr) return null;
  const i = arr.findIndex((c) => c.id === payload.columnId);
  const [col] = arr.splice(i, 1);
  return { things: col.things, columnId: col.id };
}

/**
 * What is selected after a drop: the one bin carried; the one item, if it is in a column with
 * other things (alone, an item is selected as its column); else the column.
 */
function selectionFor(l: Lifted, columnId: string, stacked = false): Selection {
  const [one] = l.things;
  if (l.things.length === 1 && one.kind === 'bin') return { kind: 'bin', binId: one.id };
  if (l.things.length === 1 && stacked) return { kind: 'item', itemId: one.id };
  return { kind: 'column', columnId };
}

/** The selection to keep if a drop puts the payload back exactly where it already is; null if it moves. */
function unchangedDrop(layout: SizedLayout, payload: DragPayload, result: DropResult): Selection {
  if (payload.kind === 'new-bin' || payload.kind === 'new-item' || result.mode === 'holding' || result.moves?.length || result.turn) return null;
  const there = (c: Column, shelfId: string | undefined) => shelfId === result.shelfId && Math.abs(c.x - result.x!) < EPS && Math.abs(c.z - (result.z ?? 0)) < EPS;
  if (payload.kind === 'item' || payload.kind === 'bin') {
    const f = findThing(layout, payload.kind === 'item' ? payload.itemId : payload.binId);
    if (!f) return null;
    const alone = f.column.things.length === 1;
    const sel: Selection = f.thing.kind === 'bin' ? { kind: 'bin', binId: f.thing.id } : alone ? { kind: 'column', columnId: f.column.id } : { kind: 'item', itemId: f.thing.id };
    if (result.mode === 'stack') return result.targetColumnId === f.column.id && result.index === f.index ? sel : null;
    return alone && there(f.column, f.ref.shelf?.id) ? sel : null;
  }
  const ref = findColumn(layout, payload.columnId);
  if (!ref || result.mode !== 'floor' || !there(ref.column, ref.shelf?.id)) return null;
  const c = ref.column;
  return c.things.length === 1 && c.things[0].kind === 'bin' ? { kind: 'bin', binId: c.things[0].id } : { kind: 'column', columnId: c.id };
}

/** Apply a drop that resolveDrop/autoPlace approved, together with any neighbours it pushes aside. */
export function applyDrop(layout: SizedLayout, payload: DragPayload, result: DropResult): OpResult {
  if (!result.ok) return { ok: false, layout, reason: result.reason };
  // Dropped back where it came from: nothing changes (same layout object, so no undo step).
  const same = unchangedDrop(layout, payload, result);
  if (same) return { ok: true, layout, select: same };
  /** Where a single thing that is being moved stands now. */
  const from = payload.kind === 'bin' || payload.kind === 'item' ? findThing(layout, payload.kind === 'bin' ? payload.binId : payload.itemId) : null;
  /** Moved inside its own column. */
  const own = result.mode === 'stack' && from?.column.id === result.targetColumnId;
  // Taken out from under something that cannot stand on what is below: refused, wherever it was going.
  const stuck = own ? null : leavesStanding(layout, payload);
  if (stuck) return { ok: false, layout, reason: stuck };
  const draft = draftOf(layout);
  const lifted = lift(draft, payload, result.mode === 'stack' ? result.targetColumnId : undefined);
  if (!lifted) return { ok: false, layout, reason: 'Could not find what you were moving.' };

  const makeColumn = (x: number, z: number): Column => ({ id: lifted.columnId ?? uid('c-'), x, z, things: lifted.things });

  if (result.mode === 'holding') {
    const col = makeColumn(0, 0);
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
    const col = makeColumn(result.x!, result.z ?? 0);
    shelf.columns.push(col);
    return { ok: true, layout: touch(draft), select: selectionFor(lifted, col.id) };
  }
  // stack
  const arr = containerOf(draft, result.targetColumnId!);
  const onto = arr?.find((c) => c.id === result.targetColumnId);
  if (!onto) return { ok: false, layout, reason: 'The shelf changed while you were dragging. Try again.' };
  const index = Math.min(result.index ?? onto.things.length, onto.things.length);
  const carried = result.turn ? lifted.things.map(turnOver) : lifted.things;
  // A thing put back where it was in its own column always may; anything else has to be allowed, pair by pair, by the layout's rules.
  if (!(own && index === from?.index)) {
    const lower = onto.things[index - 1];
    const upper = onto.things[index];
    if (lower && !pairRule(draft, lower, carried[0])) return { ok: false, layout, reason: whyNotOn(draft, lower, carried[0]) };
    if (upper && !pairRule(draft, carried[carried.length - 1], upper)) return { ok: false, layout, reason: whyNotOn(draft, carried[carried.length - 1], upper) };
    if (own && from && from.index > 0 && from.index < onto.things.length && !pairStands(draft, onto.things[from.index - 1], onto.things[from.index]))
      return { ok: false, layout, reason: whyNotOn(draft, onto.things[from.index - 1], onto.things[from.index]) };
  }
  onto.things.splice(index, 0, ...carried);
  return { ok: true, layout: touch(draft), select: selectionFor({ ...lifted, things: carried }, onto.id, true) };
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
export function newItem(patch: Partial<Omit<CustomItem, 'kind' | 'id' | 'ref'>> = {}): CustomItem {
  return { label: 'Custom item', w: 12, d: 10, h: 4, contents: '', notes: '', color: '#475569', ...patch, kind: 'item', id: uid('i-'), ref: '' };
}

/**
 * Add a custom item to a shelf or to the holding area. It is given the next item ID. On a shelf
 * it goes on the floor, unless it is a copy of a saved item whose copies stack: then, like a bin,
 * on `preferColumnId` (the selected stack) if that is a stack of the same saved item with room,
 * else on the rightmost such stack, else on the floor. `turned` puts it down with its depth
 * across the front (on a stack it stands as the stack does).
 */
export function addItem(layout: SizedLayout, item: CustomItem, shelfId: string | null, preferColumnId?: string | null, turned = false): OpResult {
  const draft = draftOf(layout);
  const { turned: _was, ...plain } = item;
  const col: Column = { id: uid('c-'), x: 0, z: 0, things: [{ ...plain, ref: nextItemRef(draft), ...(turned ? { turned: true } : {}) }] };
  draft.holding.push(col);
  if (!shelfId) return { ok: true, layout: touch(draft), select: { kind: 'column', columnId: col.id } };
  const r = moveToShelf(draft, { kind: 'column', columnId: col.id }, shelfId, preferColumnId);
  if (!r.ok) return { ok: false, layout, reason: r.reason };
  return r;
}

export function removeSelection(layout: SizedLayout, sel: Selection): OpResult {
  if (!sel || sel.kind === 'shelf') return { ok: false, layout };
  // One thing out from under others: only if what is above it can stand on what is below.
  const stuck = leavesStanding(layout, payloadOf(sel));
  if (stuck) return { ok: false, layout, reason: stuck };
  const draft = draftOf(layout);
  if (!lift(draft, payloadOf(sel))) return { ok: false, layout };
  return { ok: true, layout: touch(draft), select: null };
}

/** A selected bin, item or column as something to move. */
function payloadOf(sel: Exclude<Selection, null | { kind: 'shelf' }>): DragPayload {
  return sel.kind === 'bin' ? { kind: 'bin', binId: sel.binId } : sel.kind === 'item' ? { kind: 'item', itemId: sel.itemId } : { kind: 'column', columnId: sel.columnId };
}

/** "1 bin", "3 bins". */
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What removeSelection would delete, in words: "1 bin", "3 bins", "1 item", "2 items", "2 bins and 1 item". */
export function removalSummary(layout: SizedLayout, sel: Selection): string {
  if (sel?.kind === 'item') return '1 item';
  const column = sel?.kind === 'column' ? findColumn(layout, sel.columnId)?.column : null;
  if (!column) return '1 bin';
  const bins = column.things.filter((t) => t.kind === 'bin').length;
  const items = column.things.length - bins;
  return [bins ? count(bins, 'bin') : '', items ? count(items, 'item') : ''].filter(Boolean).join(' and ');
}

export function updateBin(layout: SizedLayout, binId: string, patch: Partial<Omit<Bin, 'kind' | 'id' | 'ref'>>): SizedLayout {
  const draft = draftOf(layout);
  for (const arr of [draft.holding, ...draft.units.flatMap((u) => u.shelves.map((s) => s.columns))])
    for (const c of arr) for (const b of c.things) if (b.kind === 'bin' && b.id === binId) Object.assign(b, patch);
  return touch(draft);
}

/**
 * Change a custom item, by its id. A change of size, or of whether things go on top of it, is
 * checked: ok:false with a reason if it no longer fits where it stands, or if it could no longer
 * stand on what is under it or carry what is on it. (What a copy takes from its saved item is
 * changed there: see links.ts.) `checked` false makes the change as it is, for a caller that
 * takes the item out of its column next (see `offStack`).
 */
export function updateItem(layout: SizedLayout, itemId: string, patch: Partial<Omit<CustomItem, 'kind' | 'id' | 'ref'>>, checked = true): OpResult {
  const draft = draftOf(layout);
  const f = findThing(draft, itemId);
  if (!f || f.thing.kind !== 'item') return { ok: false, layout };
  Object.assign(f.thing, patch);
  if ('noTop' in patch && !patch.noTop) delete f.thing.noTop;
  if (checked && ('w' in patch || 'd' in patch || 'h' in patch || 'noTop' in patch)) {
    const lower = f.column.things[f.index - 1];
    const upper = f.column.things[f.index + 1];
    if (lower && !pairStands(draft, lower, f.thing)) return { ok: false, layout, reason: whyNotOn(draft, lower, f.thing) };
    if (upper && !pairStands(draft, f.thing, upper)) return { ok: false, layout, reason: `The ${thingName(draft, upper)} stands on it. ${whyNotOn(draft, f.thing, upper)}` };
    if (f.ref.shelf) {
      const dims = columnDims(draft, f.column);
      const check = checkColumnAt(draft, f.ref.shelf, f.column, f.column.x, f.column.z);
      if (!check.ok) return { ok: false, layout, reason: `${check.reason} (${dims.w}×${dims.d}×${dims.h})` };
    }
  }
  return { ok: true, layout: touch(draft) };
}

/**
 * Change one item, and keep it where it stands if it may still stand there. If it may not (it is
 * no longer what the stack under it or over it allows, or its column no longer fits), it is taken
 * off its column: to the first free spot on the same shelf, else to the holding area. `moved` says
 * where it went. Refused, with the reason, only where it cannot be taken off either (what is above
 * it could not stand on what is below it), or it stands alone and no longer fits.
 */
export function changeOrTakeOff(layout: SizedLayout, itemId: string, patch: Partial<Omit<CustomItem, 'kind' | 'id' | 'ref'>>): OpResult & { moved?: 'beside' | 'holding' } {
  const r = updateItem(layout, itemId, patch);
  if (r.ok) return r;
  const f = findThing(layout, itemId);
  if (!f || f.column.things.length < 2) return r;
  const changed = updateItem(layout, itemId, patch, false).layout;
  const payload: DragPayload = { kind: 'item', itemId };
  const beside = f.ref.shelf ? moveToShelf(changed, payload, f.ref.shelf.id) : null;
  if (beside?.ok) return { ...beside, moved: 'beside' };
  const held = moveToHolding(changed, payload);
  return held.ok ? { ...held, moved: 'holding' } : { ok: false, layout, reason: held.reason ?? r.reason };
}

/**
 * Take off what may no longer stand on these things (by their ids), to the holding area. In each
 * column, wherever one of them no longer carries what stands on it (as the things and the
 * layout's rules say now), what is above goes to the holding area as the stack it was. Nothing
 * else moves, and nothing is checked: what stays stood as it does before. `moved` counts the
 * things taken off.
 */
export function clearTops(layout: SizedLayout, ids: ReadonlySet<string>): { layout: SizedLayout; moved: number; taken: TakenOff[] } {
  const draft = draftOf(layout);
  let moved = 0;
  const taken: TakenOff[] = [];
  for (const c of [...draft.holding, ...draft.units.flatMap((u) => u.shelves.flatMap((s) => s.columns))]) {
    // The stacks the column comes apart into, bottom first: a new one starts above each of these things that no longer carries what is on it.
    const parts: Thing[][] = [[]];
    c.things.forEach((t, i) => {
      const below = c.things[i - 1];
      if (below && ids.has(below.id) && !pairStands(draft, below, t)) parts.push([]);
      parts[parts.length - 1].push(t);
    });
    if (parts.length === 1) continue;
    c.things = parts[0];
    let under = parts[0].at(-1)!;
    for (const things of parts.slice(1)) {
      const id = uid('c-');
      draft.holding.push({ id, x: 0, z: 0, things });
      taken.push({ columnId: c.id, onId: under.id, holdingId: id, thingIds: things.map((t) => t.id) });
      under = things.at(-1)!;
      moved += things.length;
    }
  }
  return moved ? { layout: touch(draft), moved, taken } : { layout, moved: 0, taken: [] };
}

/** One stack clearTops took off what it stood on: from column `columnId`, off thing `onId`, to the holding column `holdingId`. */
export interface TakenOff {
  columnId: string;
  onId: string;
  holdingId: string;
  thingIds: string[];
}

/**
 * Put back what clearTops took off, where nothing has been done to it since: each stack that is
 * still alone in its holding column, as it was taken off, goes back on top of what it stood on,
 * if that is still the top of its column. Anything else stays where it is now; `left` counts those
 * things. Nothing is checked: this undoes a change, it does not make a new one.
 */
export function restoreTops(layout: SizedLayout, taken: ReadonlyArray<TakenOff>): { layout: SizedLayout; restored: number; left: number } {
  const draft = draftOf(layout);
  let restored = 0;
  let left = 0;
  // In the order they were taken off: a stack that stood on another one taken off goes back after it.
  for (const t of taken) {
    const held = draft.holding.find((c) => c.id === t.holdingId);
    const same = held && held.things.length === t.thingIds.length && held.things.every((x, i) => x.id === t.thingIds[i]);
    const col = findColumn(draft, t.columnId)?.column;
    if (!held || !same || !col || col.things.at(-1)?.id !== t.onId) {
      left += t.thingIds.length;
      continue;
    }
    col.things.push(...held.things);
    draft.holding = draft.holding.filter((c) => c.id !== t.holdingId);
    restored += t.thingIds.length;
  }
  return restored ? { layout: touch(draft), restored, left } : { layout, restored: 0, left };
}

/**
 * Say of a bin, or of an item of its own, that nothing goes on top of it, or no longer say so.
 * Ticked, what stands on it that may not stand there any more is taken off to the holding area,
 * as the stack it was (see clearTops); `moved` says how many things that was. One change, so one
 * undo step. (A copy of a saved item takes this from its saved item: see links.ts.)
 */
export function markNoTop(layout: SizedLayout, thingId: string, on: boolean): OpResult & { moved: number } {
  const draft = draftOf(layout);
  const f = findThing(draft, thingId);
  if (!f) return { ok: false, layout, moved: 0 };
  if (!on === !f.thing.noTop) return { ok: true, layout, moved: 0 };
  if (on) f.thing.noTop = true;
  else delete f.thing.noTop;
  const r = on ? clearTops(draft, new Set([thingId])) : { layout: draft, moved: 0 };
  return { ok: true, layout: touch(r.layout), moved: r.moved };
}

function checkColumnAt(layout: SizedLayout, shelf: Shelf, col: Column, x: number, z: number) {
  return checkFloor(layout, shelf, { ...columnDims(layout, col), x, z, label: describeColumn(layout, col) }, new Set([col.id]));
}

/** Kept to a millionth of an inch: fine enough that a run of 1 cm steps (0.3937… in each) stays on its centimetres. */
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Move a placed column by dx inches sideways and dz inches towards the back. Refused if it would
 * collide or leave the shelf, saying which way it cannot go and what is in the way (blockedWay),
 * or else why it cannot stand there.
 */
export function nudge(layout: SizedLayout, columnId: string, dx: number, dz = 0): OpResult {
  const ref = findColumn(layout, columnId);
  if (!ref || !ref.shelf) return { ok: false, layout };
  const x = round6(ref.column.x + dx);
  const z = round6(ref.column.z + dz);
  const chk = checkColumnAt(layout, ref.shelf, ref.column, x, z);
  if (!chk.ok) {
    const way: Way = dz > 0 ? 'back' : dz < 0 ? 'forward' : dx < 0 ? 'left' : 'right';
    return { ok: false, layout, reason: blockedWay(layout, ref.shelf, ref.column, way, Math.abs(dz || dx)) ?? chk.reason };
  }
  const draft = draftOf(layout);
  const col = containerOf(draft, columnId)!.find((c) => c.id === columnId)!;
  col.x = x;
  col.z = z;
  return { ok: true, layout: touch(draft) };
}

/**
 * "Push to back" and "Pull to front": slide a column straight back, or straight forward, as far
 * as it can go: to that edge of the shelf, or up against whatever stands in its way. It does not
 * move sideways and nothing else moves. Refused, saying why (blockedWay), when it is as far as it can go already.
 */
export function slideDepth(layout: SizedLayout, columnId: string, to: 'front' | 'back'): OpResult {
  const ref = findColumn(layout, columnId);
  if (!ref || !ref.shelf) return { ok: false, layout, reason: 'It is not on a shelf: put it on one first.' };
  const room = depthRoom(layout, ref.shelf, ref.column);
  const target = round6(to === 'back' ? room.back : room.front);
  const moves = to === 'back' ? target > ref.column.z + EPS : target < ref.column.z - EPS;
  if (!moves) {
    const way: Way = to === 'back' ? 'back' : 'forward';
    return { ok: false, layout, reason: blockedWay(layout, ref.shelf, ref.column, way) ?? (to === 'back' ? 'It is at the back of the shelf already.' : 'It is at the front edge already.') };
  }
  const draft = draftOf(layout);
  containerOf(draft, columnId)!.find((c) => c.id === columnId)!.z = target;
  return { ok: true, layout: touch(draft) };
}

/** The same thing again, as a new one: a new identity and the next permanent ID. A copy of a copy follows the same saved item. */
function copyOf(draft: SizedLayout, t: Thing): Thing {
  if (t.kind === 'item') return { ...clone(t), id: uid('i-'), ref: nextItemRef(draft) };
  const { kind: _kind, id: _id, ref: _ref, typeId, ...rest } = t;
  return newBin(draft, typeId, clone(rest));
}

/**
 * Duplicate the selected bin or item, or the whole selected column. One thing (a bin, an item of
 * a stack, or an item standing alone, which is selected as its column) goes right above itself on
 * its own stack, where one more of the same may stand there and there is room. Anything else goes
 * on the floor of the same shelf, as near the original as there is room, never onto another stack;
 * what finds no room there goes to the holding area. Every copy gets a new permanent ID; the
 * original keeps its own. The copy of a copy follows the same saved item.
 */
export function duplicate(layout: SizedLayout, sel: Selection): OpResult {
  if (!sel || sel.kind === 'shelf') return { ok: false, layout };
  const lone = sel.kind === 'column' ? findColumn(layout, sel.columnId)?.column.things : undefined;
  // An item alone is selected as its column and shown as the item, so it is duplicated as the item; a bin column was chosen as a stack.
  const one = lone?.length === 1 && lone[0].kind === 'item' ? lone[0] : null;
  const thingId = sel.kind === 'item' ? sel.itemId : sel.kind === 'bin' ? sel.binId : one?.id;
  if (thingId) {
    const f = findThing(layout, thingId);
    if (!f) return { ok: false, layout };
    const draft = draftOf(layout);
    const copy = copyOf(draft, f.thing);
    const picked: Selection = copy.kind === 'bin' ? { kind: 'bin', binId: copy.id } : { kind: 'item', itemId: copy.id };
    const target = containerOf(draft, f.column.id)!.find((c) => c.id === f.column.id)!;
    // One more of the same goes right above the original, as its own kind (not merely as something small enough for a flat top).
    const rule = pairRule(layout, f.thing, copy);
    const above = f.column.things[f.index + 1];
    const stacks = (rule === 'identical' || rule === 'copies') && (!above || pairStands(layout, copy, above));
    const taller = stackOf(layout, [...f.column.things.slice(0, f.index + 1), copy, ...f.column.things.slice(f.index + 1)]).h;
    if (stacks && (!f.ref.shelf || taller <= usableHeight(layout, f.ref.shelf) + EPS)) {
      target.things.splice(f.index + 1, 0, copy);
      return { ok: true, layout: touch(draft), select: picked };
    }
    // An item alone is selected as its column; a bin always as itself.
    return putBeside(draft, [copy], f.column.id, f.ref.shelf, (columnId) => (copy.kind === 'bin' ? picked : { kind: 'column', columnId }));
  }
  const ref = sel.kind === 'column' ? findColumn(layout, sel.columnId) : null;
  if (!ref) return { ok: false, layout };
  const draft = draftOf(layout);
  return putBeside(draft, ref.column.things.map((t) => copyOf(draft, t)), ref.column.id, ref.shelf, (columnId) => ({ kind: 'column', columnId }));
}

/**
 * Put copied things down as a column of their own: on the floor beside the column they were copied
 * from, if that stands on a shelf with room, else in the holding area. `select` says what to select.
 */
function putBeside(draft: SizedLayout, things: Thing[], nearId: string, shelf: Shelf | null | undefined, select: (columnId: string) => Selection): OpResult {
  const col: Column = { id: uid('c-'), x: 0, z: 0, things };
  draft.holding.push(col);
  const picked = select(col.id);
  if (!shelf) return { ok: true, layout: touch(draft), select: picked };
  const payload: DragPayload = { kind: 'column', columnId: col.id };
  const spot = placeBeside(draft, payload, shelf.id, nearId);
  const r = spot.ok ? applyDrop(draft, payload, spot) : null;
  if (r?.ok) return { ...r, select: picked };
  return { ok: true, layout: touch(draft), select: picked, reason: 'No room on this shelf — the copy is in the holding area.' };
}

/**
 * Turn a column a quarter where it stands: the depth of each thing in it goes across the front
 * and its width front to back. A whole column turns together, so `sel` may be one of its bins or
 * items; every pair in it fits turned as it did before. On a shelf it stays where it is if it
 * can; a wider footprint moves in from the end of the shelf, or pushes aside the neighbours it
 * shares depth with, and a deeper one that would reach past the back comes forward. Refused,
 * with the reason, when it would not fit turned: too deep for the shelf, or no room for its new width.
 */
export function rotate(layout: SizedLayout, sel: Selection): OpResult {
  if (!sel || sel.kind === 'shelf') return { ok: false, layout };
  const ref = sel.kind === 'column' ? findColumn(layout, sel.columnId) : findThing(layout, sel.kind === 'bin' ? sel.binId : sel.itemId)?.ref;
  if (!ref) return { ok: false, layout };
  const draft = draftOf(layout);
  const col = containerOf(draft, ref.column.id)!.find((c) => c.id === ref.column.id)!;
  col.things = col.things.map(turnOver);
  const shelf = ref.shelf && draftShelf(draft, ref.shelf.id);
  if (shelf) {
    const dims = columnDims(draft, col);
    const what = describeColumn(draft, col);
    const spot = settle(draft, shelf, { ...dims, x: col.x, z: col.z, label: what }, new Set([col.id]));
    if (!spot.ok) return { ok: false, layout, reason: `Turned, it does not fit here. ${spot.reason}` };
    col.x = spot.x;
    col.z = spot.z;
    for (const m of spot.moves) shelf.columns.find((c) => c.id === m.columnId)!.x = m.x;
  }
  return { ok: true, layout: touch(draft) };
}

/** Where alignShelf puts the things on a shelf. */
export type Alignment = 'left' | 'center' | 'right' | 'spread';

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Line up everything on a shelf from side to side. Nothing moves front to back, nothing changes
 * places, and only things that share depth are in each other's way: a row at the back is lined
 * up without regard to a row in front of it that it does not reach into.
 *
 *  - 'left' / 'right'  every thing slides to that end as far as it can go: up to the end of the
 *                      shelf, or to the gap rule's gap from whatever it shares depth with
 *  - 'center'          packed as for 'left', then all of it moved to leave equal room at both ends
 *  - 'spread'          row by row (the things that share depth with each other): the first at
 *                      the left end, the last at the right end, and the same space between each
 *                      pair of neighbours (one thing alone goes in the middle). A group in which
 *                      some things stand partly behind others is not a row, and is left as it is.
 *
 * Refused (nothing moves) if the things, with their gaps, are wider than the shelf.
 * If everything is already there, the same layout comes back, so no undo step is made.
 */
export function alignShelf(layout: SizedLayout, shelfId: string, how: Alignment): OpResult {
  const draft = draftOf(layout);
  const shelf = draftShelf(draft, shelfId);
  if (!shelf) return { ok: false, layout };
  const cols = sortedColumns(shelf);
  if (!cols.length) return { ok: true, layout };
  const gap = draft.settings.gap;
  const prints = cols.map((c) => footprint(draft, c));

  /** Each thing as far to the left as the ones already placed, and the end of the shelf, let it go. */
  const packLeft = (): number[] => {
    const xs: number[] = [];
    prints.forEach((f, i) => {
      let x = 0;
      for (let j = 0; j < i; j++) if (sharesDepth(f, prints[j])) x = Math.max(x, xs[j] + prints[j].w + gap);
      xs.push(x);
    });
    return xs;
  };
  const extent = (xs: number[]) => xs.reduce((m, x, i) => Math.max(m, x + prints[i].w), 0);
  const left = packLeft();
  const packed = extent(left);
  if (packed > shelf.w + EPS)
    return {
      ok: false,
      layout,
      reason: `These don't fit side by side any more: they need ${lenText(round3(packed))}${gap > 0 ? ` with the ${lenText(gap)} gap` : ''}, but the shelf is ${lenText(shelf.w)} wide. Move something off the shelf first.`,
    };

  let exact = left;
  let skipped = false;
  if (how === 'center') exact = left.map((x) => x + (shelf.w - packed) / 2);
  else if (how === 'right') {
    // The same from the other end: the rightmost first.
    const order = prints.map((_, i) => i).sort((a, b) => prints[b].x + prints[b].w - (prints[a].x + prints[a].w));
    const xs: number[] = [];
    for (const i of order) {
      let x = shelf.w - prints[i].w;
      for (const j of order) {
        if (j === i) break;
        if (sharesDepth(prints[i], prints[j])) x = Math.min(x, xs[j] - gap - prints[i].w);
      }
      xs[i] = x;
    }
    exact = xs;
  } else if (how === 'spread') {
    exact = prints.map((f) => f.x);
    for (const row of rowsOf(prints)) {
      // Things of a group that do not all share depth with each other stand partly behind one another: not a row to spread.
      if (row.some((a) => row.some((b) => a !== b && !sharesDepth(prints[a], prints[b])))) {
        skipped = true;
        continue;
      }
      const total = row.reduce((n, i) => n + prints[i].w, 0);
      const steps = row.length - 1;
      const between = steps > 0 ? (shelf.w - total) / steps : 0;
      let x = steps > 0 ? 0 : (shelf.w - total) / 2;
      for (const i of row) {
        exact[i] = x;
        x += prints[i].w + between;
      }
    }
  }

  // Positions are kept to a thousandth of an inch, unless rounding would push neighbours
  // closer than the gap or past an end (only with sizes finer than that).
  const rounded = exact.map(round3);
  const fits = (xs: number[]) =>
    xs.every((v, i) => v >= -EPS && v + prints[i].w <= shelf.w + EPS && xs.every((o, j) => j >= i || !sharesDepth(prints[i], prints[j]) || o + prints[j].w + gap <= v + EPS || v + prints[i].w + gap <= o + EPS));
  const xs = fits(rounded) ? rounded : exact;

  let moved = false;
  cols.forEach((c, i) => {
    if (Math.abs(c.x - xs[i]) > EPS) moved = true;
    c.x = xs[i];
  });
  const note = skipped ? { reason: 'Things that stand partly behind one another were left where they are: spreading works on things that stand side by side.' } : {};
  if (!moved) return { ok: true, layout, ...note };
  return { ok: true, layout: touch(draft), ...note };
}

/** The rows of a shelf: groups of footprints linked by sharing depth, each in order from the left. Given and returned by index. */
function rowsOf(prints: ReadonlyArray<Footprint>): number[][] {
  const row = prints.map((_, i) => i);
  const find = (i: number): number => (row[i] === i ? i : (row[i] = find(row[i])));
  prints.forEach((a, i) => prints.forEach((b, j) => {
    if (j > i && sharesDepth(a, b)) row[find(j)] = find(i);
  }));
  const groups = new Map<number, number[]>();
  prints.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));
  return [...groups.values()];
}

/** What is on a shelf, as it goes to the holding area: in order from the left, and no longer any distance back from a front edge. */
const offShelf = (shelf: Shelf): Column[] => sortedColumns(shelf).map((c) => ({ ...c, z: 0 }));

/** Move everything on a shelf to the holding area. */
export function clearShelf(layout: SizedLayout, shelfId: string): SizedLayout {
  const draft = draftOf(layout);
  const shelf = draftShelf(draft, shelfId);
  if (!shelf) return layout;
  draft.holding.push(...offShelf(shelf));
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
  for (const s of draft.units[i].shelves) draft.holding.push(...offShelf(s));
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
      draft.holding.push(...offShelf(u.shelves[i]));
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
