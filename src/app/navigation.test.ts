import { describe, expect, it } from 'vitest';
import { defaultLayout } from '../model/defaults';
import { addBin, removeSelection } from '../model/ops';
import type { Layout, Selection } from '../model/types';
import {
  afterDrop, firstShelfId, initialView, neighbourShelf, neighbourUnitShelf, openShelf, pick, reconcile, reveal, sentAway, shelfOf, springOpen,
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
  const empty = defaultLayout();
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

describe('afterDrop (the end of a drag)', () => {
  const { ids, onU1T2 } = room();
  const view: View = { shelfId: ids[0][2], selection: null };
  const dropped: Selection = onU1T2;

  it('on the stage: selects what was dropped', () => {
    const drop = { onMap: false, shelfId: ids[0][2], select: dropped };
    expect(sentAway(view, drop)).toBe(false);
    expect(afterDrop(view, drop)).toEqual({ shelfId: ids[0][2], selection: dropped });
  });

  it('on another shelf in the room map: stays here with nothing selected', () => {
    const drop = { onMap: true, shelfId: ids[2][1], select: dropped };
    expect(sentAway(view, drop)).toBe(true);
    expect(afterDrop(view, drop)).toEqual({ shelfId: ids[0][2], selection: null });
  });

  it('on the current shelf in the room map: same as dropping on the stage', () => {
    const drop = { onMap: true, shelfId: ids[0][2], select: dropped };
    expect(sentAway(view, drop)).toBe(false);
    expect(afterDrop(view, drop)).toEqual({ shelfId: ids[0][2], selection: dropped });
  });

  it('on the holding area: stays here and selects it there', () => {
    const drop = { onMap: false, shelfId: null, select: dropped };
    expect(sentAway(view, drop)).toBe(false);
    expect(afterDrop(view, drop)).toEqual({ shelfId: ids[0][2], selection: dropped });
  });

  it('a drop that names nothing to select clears the selection', () => {
    expect(afterDrop({ ...view, selection: dropped }, { onMap: false, shelfId: ids[0][2], select: undefined }).selection).toBeNull();
  });

  it('a stage drop after the map sprang open to another shelf selects, because the stage is already there', () => {
    const sprung = springOpen(view, ids[2][1]);
    const drop = { onMap: false, shelfId: ids[2][1], select: dropped };
    expect(afterDrop(sprung, drop)).toEqual({ shelfId: ids[2][1], selection: dropped });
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
  const l = defaultLayout();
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
});
