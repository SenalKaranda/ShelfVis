/**
 * Navigation and selection policy.
 *
 * The app shows one shelf at a time (the "current" shelf) and has at most one
 * thing selected. Every rule about how a user action changes those two lives
 * in this file, as pure functions from the present view to the next one:
 *
 *   openShelf   click the room map, ↑ ↓ [ ] and the arrow buttons
 *   springOpen  hovering a room-map shelf during a drag
 *   pick        click on the stage, a holding card, a problem count
 *   reveal      search hits, inspector links, and the result of any operation
 *   afterMove   something was put somewhere: the end of a drag, or "Move to…"
 *   goThere     the "Go there" button on a "Moved to…" message
 *   afterHistory  undo and redo
 *   reconcile   the layout changed underneath (delete, import, another layout)
 *
 * useNavigation.ts holds the state and applies these; nothing else decides
 * where the view goes.
 */
import { allShelves, findBin, findColumn, findItem, findShelf, shelfLabel } from '../model/rules';
import type { Layout, Selection } from '../model/types';

export interface View {
  /** The shelf on the stage; null only when the layout has no shelves. */
  shelfId: string | null;
  selection: Selection;
}

/** The shelf to show when there is nothing better to go on: the first with something on it, else Unit 1's first closed tier. */
export function firstShelfId(layout: Layout): string | null {
  for (const r of allShelves(layout)) if (r.shelf.columns.length) return r.shelf.id;
  const u = layout.units[0];
  return u?.shelves.find((s) => !s.open)?.id ?? u?.shelves[0]?.id ?? null;
}

/** The shelf a selection is on. Null for no selection, and for anything in the holding area. */
export function shelfOf(layout: Layout, sel: Selection): string | null {
  if (!sel) return null;
  if (sel.kind === 'shelf') return sel.shelfId;
  if (sel.kind === 'bin') return findBin(layout, sel.binId)?.ref.shelf?.id ?? null;
  if (sel.kind === 'item') return findItem(layout, sel.itemId)?.ref.shelf?.id ?? null;
  return findColumn(layout, sel.columnId)?.shelf?.id ?? null;
}

/** Does the selected thing still exist in this layout? */
function selectionExists(layout: Layout, sel: Selection): boolean {
  if (!sel) return false;
  if (sel.kind === 'bin') return !!findBin(layout, sel.binId);
  if (sel.kind === 'item') return !!findItem(layout, sel.itemId);
  if (sel.kind === 'column') return !!findColumn(layout, sel.columnId);
  return !!findShelf(layout, sel.shelfId);
}

/** Where the app starts: the shelf that was open last time if it still exists, nothing selected. */
export function initialView(layout: Layout, lastShelfId?: string | null): View {
  return { shelfId: lastShelfId && findShelf(layout, lastShelfId) ? lastShelfId : firstShelfId(layout), selection: null };
}

/** Open a shelf. A selection that lives on a different shelf is dropped; one in the holding area is kept. */
export function openShelf(layout: Layout, view: View, shelfId: string): View {
  const home = shelfOf(layout, view.selection);
  return { shelfId, selection: home && home !== shelfId ? null : view.selection };
}

/**
 * Open a shelf because a drag is hovering over it on the room map.
 * Unlike openShelf, the selection is left alone: the drag decides it when it ends.
 */
export function springOpen(view: View, shelfId: string): View {
  return { ...view, shelfId };
}

/** Select something (or nothing) without going anywhere. */
export function pick(view: View, selection: Selection): View {
  return { ...view, selection };
}

/**
 * Select something and show it: the view moves to the shelf it is on.
 * If it is in the holding area (or nothing is selected), the view stays where it is.
 */
export function reveal(layout: Layout, view: View, selection: Selection): View {
  return { shelfId: shelfOf(layout, selection) ?? view.shelfId, selection };
}

/** Something was put somewhere: by a drop (on the stage, the room map or the holding area) or by "Move to…". */
export interface Move {
  /** The shelf the thing went to; null for the holding area. */
  shelfId: string | null;
  /** What the operation says should be selected afterwards. */
  select: Selection | undefined;
}

/** True when a move sent something to a shelf other than the one on the stage. */
export function sentAway(view: View, move: Move): boolean {
  return !!move.shelfId && move.shelfId !== view.shelfId;
}

/**
 * The view after a move. It never goes anywhere, however the move was made:
 *  - sent to another shelf: stay here, nothing selected (the app says where it went and offers to go there);
 *  - anything else (this shelf, the holding area): select what was moved.
 */
export function afterMove(view: View, move: Move): View {
  return { ...view, selection: sentAway(view, move) ? null : (move.select ?? null) };
}

/**
 * "Go there" after a move: open the shelf the thing was sent to, and select the
 * thing if it is still on that shelf. Nothing happens if the shelf is gone.
 */
export function goThere(layout: Layout, view: View, move: Move): View {
  if (!move.shelfId || !findShelf(layout, move.shelfId)) return view;
  const stillThere = !!move.select && shelfOf(layout, move.select) === move.shelfId;
  return stillThere ? { shelfId: move.shelfId, selection: move.select ?? null } : openShelf(layout, view, move.shelfId);
}

// ---------------------------------------------------------------------------
// Undo and redo
// ---------------------------------------------------------------------------

/** The shelves that differ between two layouts (contents or the shelf's own settings), including ones only one of them has. */
export function changedShelves(before: Layout, after: Layout): string[] {
  const was = new Map([...allShelves(before)].map((r) => [r.shelf.id, JSON.stringify(r.shelf)]));
  const out: string[] = [];
  for (const r of allShelves(after)) {
    if (was.get(r.shelf.id) !== JSON.stringify(r.shelf)) out.push(r.shelf.id);
    was.delete(r.shelf.id);
  }
  return [...out, ...was.keys()];
}

/** The parts of a layout that belong to no single shelf, each with what the app calls it. */
const WHOLE_LAYOUT: Array<[what: string, part: (l: Layout) => unknown]> = [
  ['layout name', (l) => l.name],
  ['placement rules', (l) => l.settings],
  ['rack setup', (l) => l.units.map((u) => [u.id, u.name, u.shelves.map((s) => s.id)])],
];

const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

function labelOf(layout: Layout, other: Layout, shelfId: string): string {
  const f = findShelf(layout, shelfId) ?? findShelf(other, shelfId);
  return f ? shelfLabel(f.unit, f.shelf) : 'a shelf';
}

export interface HistoryStep {
  view: View;
  /** What to tell the user, or null when the change happened in plain sight. */
  message: string | null;
}

/**
 * The view after an undo or redo that turned `before` into `after`, and what to say about it.
 *  - The change was on exactly one shelf: go to that shelf and say so ("Undone on Unit 2 › Tier 3"),
 *    unless it is the shelf on the stage already, where the change is plain to see.
 *  - It was on several shelves, or on none (a setting, the rack): stay, and say
 *    "Undone", with what changed when there is a short way to put it.
 *  - It was only in the holding area, which is always on screen: stay, say nothing.
 */
export function afterHistory(before: Layout, after: Layout, view: View, verb: 'Undone' | 'Redone'): HistoryStep {
  const whole = WHOLE_LAYOUT.filter(([, part]) => differs(part(before), part(after))).map(([what]) => what);
  const shelves = changedShelves(before, after);
  if (!whole.length && shelves.length === 1 && findShelf(after, shelves[0])) {
    if (shelves[0] === view.shelfId) return { view, message: null };
    return { view: openShelf(after, view, shelves[0]), message: `${verb} on ${labelOf(after, before, shelves[0])}` };
  }
  if (!whole.length && !shelves.length && differs(before.holding, after.holding)) return { view, message: null };
  const what =
    whole.length === 1 ? whole[0]
    : whole.length > 1 ? null
    : shelves.length === 2 ? `${labelOf(after, before, shelves[0])} and ${labelOf(after, before, shelves[1])}`
    : shelves.length > 2 ? `${shelves.length} shelves`
    : null;
  return { view, message: what ? `${verb}: ${what}` : verb };
}

/**
 * Make the view valid for a layout that changed underneath it: a shelf that
 * no longer exists falls back to the first shelf, and a selection whose bin,
 * stack, item or shelf is gone is cleared. Returns the same object when nothing needs fixing.
 */
export function reconcile(layout: Layout, view: View): View {
  const shelfOk = !!view.shelfId && !!findShelf(layout, view.shelfId);
  const selectionOk = !view.selection || selectionExists(layout, view.selection);
  if (shelfOk && selectionOk) return view;
  return { shelfId: shelfOk ? view.shelfId : firstShelfId(layout), selection: selectionOk ? view.selection : null };
}

/** The shelf before (−1) or after (+1) this one, going down each unit in turn and wrapping round at the ends. */
export function neighbourShelf(layout: Layout, shelfId: string, dir: -1 | 1): string | null {
  const order = [...allShelves(layout)].map((r) => r.shelf.id);
  return order[(order.indexOf(shelfId) + dir + order.length) % order.length] ?? null;
}

/** The shelf at the same height on the previous (−1) or next (+1) unit, wrapping round; the bottom shelf if that unit is shorter. */
export function neighbourUnitShelf(layout: Layout, shelfId: string, dir: -1 | 1): string | null {
  const here = findShelf(layout, shelfId);
  if (!here) return null;
  const unit = layout.units[(here.unitIndex + dir + layout.units.length) % layout.units.length];
  return unit.shelves[Math.min(here.shelfIndex, unit.shelves.length - 1)]?.id ?? null;
}
