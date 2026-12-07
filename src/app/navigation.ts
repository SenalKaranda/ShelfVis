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
 *   afterDrop   the end of a drag
 *   reconcile   the layout changed underneath (undo, delete, import, another layout)
 *
 * useNavigation.ts holds the state and applies these; nothing else decides
 * where the view goes.
 */
import { allShelves, findBin, findColumn, findShelf } from '../model/rules';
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
  return findColumn(layout, sel.columnId)?.shelf?.id ?? null;
}

/** Does the selected thing still exist in this layout? */
function selectionExists(layout: Layout, sel: Selection): boolean {
  if (!sel) return false;
  if (sel.kind === 'bin') return !!findBin(layout, sel.binId);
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

export interface Drop {
  /** The drop landed on a shelf in the room map, rather than on the stage or the holding area. */
  onMap: boolean;
  /** The shelf the thing went to; null for the holding area. */
  shelfId: string | null;
  /** What the operation says should be selected afterwards. */
  select: Selection | undefined;
}

/** True when a drop sent something to a shelf other than the one on the stage. */
export function sentAway(view: View, drop: Drop): boolean {
  return drop.onMap && !!drop.shelfId && drop.shelfId !== view.shelfId;
}

/**
 * The view after a drop. It never moves:
 *  - sent to another shelf through the room map: stay here, nothing selected;
 *  - anything else (the stage, the holding area, the current shelf on the map): select what was dropped.
 */
export function afterDrop(view: View, drop: Drop): View {
  return { ...view, selection: sentAway(view, drop) ? null : (drop.select ?? null) };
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
