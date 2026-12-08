import { describe, expect, it } from 'vitest';
import { defaultLayout } from '../model/defaults';
import { addBin, moveToHolding, moveToShelf, removeBinType, removeSelection, removeShelf, updateBinType, updateShelf, updateUnit } from '../model/ops';
import { fourUnits } from '../model/testing';
import type { Layout, Selection } from '../model/types';
import {
  afterHistory, afterMove, changedShelves, firstShelfId, goThere, initialView, neighbourShelf, neighbourUnitShelf, openShelf, pick, reconcile, reveal,
  sentAway, shelfOf, springOpen,
  type View,
} from './navigation';

/**
 * These pin down the navigation policy as it is today, so a change to it is a
 * decision and not an accident.
 */

const XL = 'bt-xl';

function add(layout: Layout, shelfId: string | null) {
  const r = addBin(layout, XL, shelfId);
  if (!r.ok || !r.select || r.select.kind !== 'bin') throw new Error('could not add a bin');
  return { layout: r.layout, bin: r.select };
}

/** One bin on Unit 1 › Tier 2, one on Unit 2 › Tier 3, one in holding. */
function room() {
  const empty = fourUnits();
  const ids = empty.units.map((u) => u.shelves.map((s) => s.id));
  const a = add(empty, ids[0][2]);
  const b = add(a.layout, ids[1][1]);
  const h = add(b.layout, null);
  return { layout: h.layout, ids, onU1T2: a.bin, onU2T3: b.bin, inHolding: h.bin };
}

describe('where the app starts', () => {
  it('an empty room opens on Unit 1’s first closed tier', () => {
    const l = defaultLayout();
    expect(firstShelfId(l)).toBe(l.units[0].shelves[1].id);
    expect(initialView(l)).toEqual({ shelfId: l.units[0].shelves[1].id, selection: null });
  });

  it('otherwise it opens on the first shelf with something on it', () => {
    const { layout, ids } = room();
    expect(firstShelfId(layout)).toBe(ids[0][2]);
  });

  it('the shelf that was open last time wins, if it still exists', () => {
    const { layout, ids } = room();
    expect(initialView(layout, ids[3][0]).shelfId).toBe(ids[3][0]);
    expect(initialView(layout, 's-gone').shelfId).toBe(ids[0][2]);
    expect(initialView(layout, null).shelfId).toBe(ids[0][2]);
  });

  it('a layout with no units has no shelf to show', () => {
    const l = { ...defaultLayout(), units: [] };
    expect(firstShelfId(l)).toBeNull();
    expect(initialView(l, 's-anything')).toEqual({ shelfId: null, selection: null });
  });
});

describe('shelfOf', () => {
  it('finds the shelf a bin or stack is on; holding and nothing are null', () => {
    const { layout, ids, onU1T2, inHolding } = room();
    expect(shelfOf(layout, onU1T2)).toBe(ids[0][2]);
    expect(shelfOf(layout, { kind: 'column', columnId: layout.units[1].shelves[1].columns[0].id })).toBe(ids[1][1]);
    expect(shelfOf(layout, { kind: 'shelf', shelfId: ids[2][0] })).toBe(ids[2][0]);
    expect(shelfOf(layout, inHolding)).toBeNull();
    expect(shelfOf(layout, { kind: 'bin', binId: 'b-gone' })).toBeNull();
    expect(shelfOf(layout, null)).toBeNull();
  });
});

describe('openShelf (room map, ↑ ↓ [ ])', () => {
  it('drops a selection that lives on another shelf', () => {
    const { layout, ids, onU1T2 } = room();
    const view: View = { shelfId: ids[0][2], selection: onU1T2 };
    expect(openShelf(layout, view, ids[1][1])).toEqual({ shelfId: ids[1][1], selection: null });
  });

  it('keeps a selection that is on the shelf being opened', () => {
    const { layout, ids, onU1T2 } = room();
    const view: View = { shelfId: ids[3][3], selection: onU1T2 };
    expect(openShelf(layout, view, ids[0][2])).toEqual({ shelfId: ids[0][2], selection: onU1T2 });
  });

  it('keeps a selection that is in the holding area, whichever shelf opens', () => {
    const { layout, ids, inHolding } = room();
    const view: View = { shelfId: ids[0][2], selection: inHolding };
    expect(openShelf(layout, view, ids[2][2])).toEqual({ shelfId: ids[2][2], selection: inHolding });
  });
});

describe('springOpen (hovering the room map during a drag)', () => {
  it('changes the shelf and leaves the selection alone, even one from another shelf', () => {
    const { ids, onU1T2 } = room();
    const view: View = { shelfId: ids[0][2], selection: onU1T2 };
    expect(springOpen(view, ids[1][1])).toEqual({ shelfId: ids[1][1], selection: onU1T2 });
  });
});

describe('pick (click on the stage or a holding card)', () => {
  it('selects without going anywhere', () => {
    const { ids, onU2T3 } = room();
    const view: View = { shelfId: ids[0][2], selection: null };
    expect(pick(view, onU2T3)).toEqual({ shelfId: ids[0][2], selection: onU2T3 });
    expect(pick({ ...view, selection: onU2T3 }, null)).toEqual(view);
  });
});

describe('reveal (search, inspector links, the result of an operation)', () => {
  it('goes to the shelf the selection is on', () => {
    const { layout, ids, onU2T3 } = room();
    expect(reveal(layout, { shelfId: ids[0][2], selection: null }, onU2T3)).toEqual({ shelfId: ids[1][1], selection: onU2T3 });
  });

  it('stays put for something in the holding area', () => {
    const { layout, ids, inHolding } = room();
    expect(reveal(layout, { shelfId: ids[0][2], selection: null }, inHolding)).toEqual({ shelfId: ids[0][2], selection: inHolding });
  });

  it('stays put when revealing nothing (an operation that ends with nothing selected)', () => {
    const { layout, ids, onU1T2 } = room();
    expect(reveal(layout, { shelfId: ids[0][2], selection: onU1T2 }, null)).toEqual({ shelfId: ids[0][2], selection: null });
  });
});

describe('afterMove (the end of a drag, and "Move to…")', () => {
  const { ids, onU1T2 } = room();
  const view: View = { shelfId: ids[0][2], selection: null };
  const moved: Selection = onU1T2;

  it('onto the shelf on the stage: selects what was moved', () => {
    const move = { shelfId: ids[0][2], select: moved };
    expect(sentAway(view, move)).toBe(false);
    expect(afterMove(view, move)).toEqual({ shelfId: ids[0][2], selection: moved });
  });

  it('to another shelf, by the room map or by "Move to…": stays here with nothing selected', () => {
    const move = { shelfId: ids[2][1], select: moved };
    expect(sentAway(view, move)).toBe(true);
    expect(afterMove({ ...view, selection: moved }, move)).toEqual({ shelfId: ids[0][2], selection: null });
  });

  it('to the holding area: stays here and selects it there', () => {
    const move = { shelfId: null, select: moved };
    expect(sentAway(view, move)).toBe(false);
    expect(afterMove(view, move)).toEqual({ shelfId: ids[0][2], selection: moved });
  });

  it('a move that names nothing to select clears the selection', () => {
    expect(afterMove({ ...view, selection: moved }, { shelfId: ids[0][2], select: undefined }).selection).toBeNull();
  });

  it('a stage drop after the map sprang open to another shelf selects, because the stage is already there', () => {
    const sprung = springOpen(view, ids[2][1]);
    const move = { shelfId: ids[2][1], select: moved };
    expect(sentAway(sprung, move)).toBe(false);
    expect(afterMove(sprung, move)).toEqual({ shelfId: ids[2][1], selection: moved });
  });
});

describe('goThere (the button on a "Moved to…" message)', () => {
  const { layout, ids, onU1T2, onU2T3 } = room();
  const view: View = { shelfId: ids[0][2], selection: onU1T2 };

  it('opens the shelf the thing went to and selects it', () => {
    expect(goThere(layout, view, { shelfId: ids[1][1], select: onU2T3 })).toEqual({ shelfId: ids[1][1], selection: onU2T3 });
  });

  it('just opens the shelf if the thing has since left it or been deleted', () => {
    const gone = removeSelection(layout, onU2T3).layout;
    expect(goThere(gone, view, { shelfId: ids[1][1], select: onU2T3 })).toEqual({ shelfId: ids[1][1], selection: null });
    // it is on Unit 1 › Tier 2 now, not where the message says it went
    expect(goThere(layout, { shelfId: ids[3][0], selection: null }, { shelfId: ids[1][1], select: onU1T2 })).toEqual({ shelfId: ids[1][1], selection: null });
    expect(goThere(layout, view, { shelfId: ids[1][1], select: undefined })).toEqual({ shelfId: ids[1][1], selection: null });
  });

  it('does nothing if the shelf is gone, or the thing went to holding', () => {
    expect(goThere(layout, view, { shelfId: 's-gone', select: onU2T3 })).toBe(view);
    expect(goThere(layout, view, { shelfId: null, select: onU2T3 })).toBe(view);
  });
});

describe('afterHistory (undo and redo)', () => {
  const { layout, ids, onU1T2, onU2T3, inHolding } = room();
  const onU1 = ids[0][2];
  const onU2 = ids[1][1];
  const view: View = { shelfId: onU1, selection: onU1T2 };

  it('changedShelves names the shelves that differ, including ones only one layout has', () => {
    expect(changedShelves(layout, layout)).toEqual([]);
    expect(changedShelves(layout, structuredClone(layout))).toEqual([]);
    expect(changedShelves(layout, removeSelection(layout, onU2T3).layout)).toEqual([onU2]);
    expect(changedShelves(layout, updateShelf(layout, ids[3][3], { w: 40 }))).toEqual([ids[3][3]]);
    const both = removeSelection(removeSelection(layout, onU2T3).layout, onU1T2).layout;
    expect(changedShelves(layout, both)).toEqual([onU1, onU2]);
    const fewer = removeShelf(layout, ids[3][3]);
    expect(changedShelves(layout, fewer)).toEqual([ids[3][3]]);
    expect(changedShelves(fewer, layout)).toEqual([ids[3][3]]);
  });

  it('a change on the shelf on the stage is plain to see: stay, say nothing', () => {
    const after = removeSelection(layout, onU1T2).layout;
    expect(afterHistory(layout, after, view, 'Undone')).toEqual({ view, message: null });
    expect(afterHistory(after, layout, view, 'Redone')).toEqual({ view, message: null });
  });

  it('a change on one other shelf: go to it and say where', () => {
    const after = removeSelection(layout, onU2T3).layout;
    expect(afterHistory(layout, after, view, 'Undone')).toEqual({ view: { shelfId: onU2, selection: null }, message: 'Undone on Unit 2 › Tier 3' });
    expect(afterHistory(after, layout, view, 'Redone')).toEqual({ view: { shelfId: onU2, selection: null }, message: 'Redone on Unit 2 › Tier 3' });
    // a shelf's own settings count as a change on that shelf
    expect(afterHistory(layout, updateShelf(layout, onU2, { w: 60 }), view, 'Undone').message).toBe('Undone on Unit 2 › Tier 3');
    // something taken off another shelf into holding: the shelf is where to look
    expect(afterHistory(layout, moveToHolding(layout, { kind: 'bin', binId: onU2T3.binId }).layout, view, 'Undone').view.shelfId).toBe(onU2);
  });

  it('a selection in the holding area survives the trip', () => {
    const after = removeSelection(layout, onU2T3).layout;
    expect(afterHistory(layout, after, { shelfId: onU1, selection: inHolding }, 'Undone').view).toEqual({ shelfId: onU2, selection: inHolding });
  });

  it('a change on several shelves: stay and name them', () => {
    const moved = moveToShelf(layout, { kind: 'bin', binId: onU1T2.binId }, onU2).layout;
    expect(afterHistory(moved, layout, view, 'Undone')).toEqual({ view, message: 'Undone: Unit 1 › Tier 2 and Unit 2 › Tier 3' });
    const three = moveToShelf(removeSelection(layout, inHolding).layout, { kind: 'bin', binId: onU1T2.binId }, onU2).layout;
    const more = updateShelf(three, ids[3][3], { w: 40 });
    expect(afterHistory(layout, more, view, 'Redone')).toEqual({ view, message: 'Redone: 3 shelves' });
  });

  it('a change that belongs to no shelf: stay and say what it was', () => {
    const say = (after: Layout) => afterHistory(layout, after, view, 'Undone');
    expect(say({ ...layout, settings: { ...layout.settings, gap: 1 } })).toEqual({ view, message: 'Undone: placement rules' });
    expect(say({ ...layout, name: 'Garage' })).toEqual({ view, message: 'Undone: layout name' });
    expect(say(updateBinType(layout, 'bt-s', { w: 5 })).message).toBe('Undone: bin sizes');
    expect(say(updateUnit(layout, layout.units[0].id, { name: 'Left' })).message).toBe('Undone: rack setup');
    // deleting a bin type takes its bins off their shelves too: still one thing to say, and no trip
    expect(say(removeBinType(layout, XL))).toEqual({ view, message: 'Undone: bin sizes' });
    // a removed shelf cannot be gone to
    expect(say(removeShelf(layout, onU2))).toEqual({ view, message: 'Undone: rack setup' });
    // everything at once (an import that replaced the layout): no short way to put it
    expect(say({ ...defaultLayout(), name: 'Other' })).toEqual({ view, message: 'Undone' });
  });

  it('a change only in the holding area, which is always on screen: stay, say nothing', () => {
    expect(afterHistory(layout, removeSelection(layout, inHolding).layout, view, 'Undone')).toEqual({ view, message: null });
  });
});

describe('reconcile (the layout changed underneath)', () => {
  it('returns the very same view when nothing is wrong', () => {
    const { layout, ids, onU1T2 } = room();
    const view: View = { shelfId: ids[0][2], selection: onU1T2 };
    expect(reconcile(layout, view)).toBe(view);
    const none: View = { shelfId: ids[0][2], selection: null };
    expect(reconcile(layout, none)).toBe(none);
  });

  it('clears a selection whose bin is gone, and keeps the shelf', () => {
    const { layout, ids, onU2T3 } = room();
    const after = removeSelection(layout, onU2T3).layout;
    expect(reconcile(after, { shelfId: ids[1][1], selection: onU2T3 })).toEqual({ shelfId: ids[1][1], selection: null });
  });

  it('falls back to the first shelf when the current one is gone, and keeps a selection that survived', () => {
    const { layout, ids, onU1T2 } = room();
    expect(reconcile(layout, { shelfId: 's-gone', selection: onU1T2 })).toEqual({ shelfId: ids[0][2], selection: onU1T2 });
    expect(reconcile(layout, { shelfId: null, selection: null })).toEqual({ shelfId: ids[0][2], selection: null });
  });

  it('a different layout: neither the shelf nor the selection means anything there', () => {
    const { ids, onU1T2 } = room();
    const other = defaultLayout();
    expect(reconcile(other, { shelfId: ids[0][2], selection: onU1T2 })).toEqual({ shelfId: other.units[0].shelves[1].id, selection: null });
  });
});

describe('stepping', () => {
  const l = fourUnits();
  const ids = l.units.map((u) => u.shelves.map((s) => s.id));

  it('↑ ↓ walk down each unit in turn and wrap round at both ends', () => {
    expect(neighbourShelf(l, ids[0][1], 1)).toBe(ids[0][2]);
    expect(neighbourShelf(l, ids[0][3], 1)).toBe(ids[1][0]);
    expect(neighbourShelf(l, ids[1][0], -1)).toBe(ids[0][3]);
    expect(neighbourShelf(l, ids[3][3], 1)).toBe(ids[0][0]);
    expect(neighbourShelf(l, ids[0][0], -1)).toBe(ids[3][3]);
  });

  it('[ ] keep the height and change unit, wrapping round', () => {
    expect(neighbourUnitShelf(l, ids[0][2], 1)).toBe(ids[1][2]);
    expect(neighbourUnitShelf(l, ids[0][2], -1)).toBe(ids[3][2]);
    expect(neighbourUnitShelf(l, ids[3][0], 1)).toBe(ids[0][0]);
  });

  it('[ ] land on the bottom shelf of a unit that is shorter', () => {
    const short = structuredClone(l);
    short.units[1].shelves.length = 2;
    expect(neighbourUnitShelf(short, ids[0][3], 1)).toBe(ids[1][1]);
  });

  it('a shelf that does not exist has no unit neighbour', () => {
    expect(neighbourUnitShelf(l, 's-gone', 1)).toBeNull();
  });

  it('in a room of one unit (what a new layout is), ↑ ↓ wrap within it and [ ] stay put', () => {
    const one = defaultLayout();
    const [top, , , bottom] = one.units[0].shelves.map((s) => s.id);
    expect(neighbourShelf(one, bottom, 1)).toBe(top);
    expect(neighbourShelf(one, top, -1)).toBe(bottom);
    expect(neighbourUnitShelf(one, bottom, 1)).toBe(bottom);
    expect(neighbourUnitShelf(one, bottom, -1)).toBe(bottom);
  });
});
