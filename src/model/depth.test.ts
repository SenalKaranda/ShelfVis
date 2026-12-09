/**
 * Depth (things standing behind other things) and free stacking (smaller things on larger ones
 * with a flat top): layout version 6. With the real catalog sizes, on the default room's Tier 3
 * (70 wide, 22 deep, 17 clear). Sizes used here, width × depth × height:
 *   SAMLA S1L 7 × 5.5 × 4, S5L 11 × 7.75 × 6, S11L 15.5 × 11.25 × 6, S22L 15.5 × 11.25 × 11.5 (all lidded)
 *   AkroBin 30230 5.5 × 10.875 × 5, 30235 11 × 10.875 × 5; ReadySpace XL 16.5 × 14.75 × 7 (open)
 */
import { describe, expect, it } from 'vitest';
import { binTypes, emptyBins, type BinRegistry, type MyBin } from './bins';
import { defaultLayout } from './defaults';
import { exportCSV, exportText, search } from './io';
import { alignShelf, applyDrop, changeOrTakeOff, moveToHolding, moveToShelf, nudge, rotate, slideDepth } from './ops';
import {
  checkFloor, columnDims, columnTurned, depthWords, freeWidth, hiddenColumns, largestFree, locationCode, pairRule, planTitle, resolveDrop, sortedColumns, validateLayout, whyNotOn,
  type DragPayload, type DropTarget,
} from './rules';
import { sized } from './sized';
import { setUnits } from './units';
import type { Column, CustomItem, Settings, SizedLayout, Thing } from './types';

let n = 0;
const bin = (typeId: string, turned = false): Thing => {
  n++;
  return { kind: 'bin', id: `b${n}`, ref: `B-${String(n).padStart(3, '0')}`, typeId, label: '', contents: '', notes: '', color: null, ...(turned ? { turned: true } : {}) };
};
const item = (patch: Partial<CustomItem> = {}): CustomItem => {
  n++;
  return { kind: 'item', id: `i${n}`, ref: `I-${String(n).padStart(3, '0')}`, label: 'Case', w: 8, d: 6, h: 3, contents: '', notes: '', color: '#475569', ...patch };
};

/** A custom bin with a lid, whose copies sink an inch into each other. */
const TRAY: MyBin = { id: 'mb-tray', code: 'TRAY', name: 'Tray', w: 16, d: 12, h: 4, overlap: 1, color: '#475569', flatTop: true };
/** A custom bin with an open top (the default for one's own bins). */
const TUB: MyBin = { id: 'mb-tub', code: 'TUB', name: 'Tub', w: 16, d: 12, h: 4, overlap: 0, color: '#475569' };
const REG: BinRegistry = { ...emptyBins(), mine: [TRAY, TUB] };

/**
 * The default room with these columns stood straight on Tier 3, each as [x, z, things bottom first].
 * Nothing is checked on the way in: each test says what it expects of what it built.
 */
function room(cols: Array<[x: number, z: number, things: Thing[]]>, settings: Partial<Settings> = {}): SizedLayout {
  const l = sized(defaultLayout('Garage'), binTypes(REG));
  l.settings = { ...l.settings, ...settings };
  l.units[0].shelves[1].columns = cols.map(([x, z, things], i): Column => ({ id: `c${i + 1}`, x, z, things }));
  l.lastRef = { bin: n, item: n };
  return l;
}
const tier = (l: SizedLayout, i = 1) => l.units[0].shelves[i];
const col = (l: SizedLayout, id: string): Column => [...l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...l.holding].find((c) => c.id === id)!;
const errors = (l: SizedLayout) => validateLayout(l).filter((p) => p.level === 'error').map((p) => p.message);
const at = (l: SizedLayout, x: number, y: number, z?: number): DropTarget => ({ area: 'shelf', shelfId: tier(l).id, x, y, ...(z === undefined ? {} : { z }) });
const drop = (l: SizedLayout, payload: DragPayload, target: DropTarget) => applyDrop(l, payload, resolveDrop(l, payload, target));
function must<R extends { ok: boolean; layout: SizedLayout; reason?: string }>(r: R): R {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}
const cand = (x: number, z: number, w = 11, d = 7.75) => ({ x, z, w, d, h: 6, label: 'S5L bin' });

describe('where a column stands front to back', () => {
  it('new things are put down at the front; moved along its shelf a thing keeps its depth; moved to another shelf it is at the front again', () => {
    const l = room([[0, 10, [bin('samla-5l')]]]);
    // the S1L goes in front of the S5L, which stands 10" back: it takes nothing of the front
    const added = must(moveToShelf(l, { kind: 'new-bin', typeId: 'samla-1l' }, tier(l).id)).layout;
    const fresh = tier(added).columns.find((c) => c.id !== 'c1')!;
    expect([fresh.x, fresh.z]).toEqual([0, 0]);
    expect(errors(added)).toEqual([]);
    // dragged along its shelf in the front view: the same depth
    const along = must(drop(l, { kind: 'column', columnId: 'c1' }, at(l, 30, 2))).layout;
    expect([col(along, 'c1').x, col(along, 'c1').z]).toEqual([30, 10]);
    // to another shelf: at the front
    const other = must(moveToShelf(l, { kind: 'column', columnId: 'c1' }, tier(l, 2).id)).layout;
    expect(col(other, 'c1').z).toBe(0);
    // to holding: no place at all
    expect(col(must(moveToHolding(l, { kind: 'column', columnId: 'c1' })).layout, 'c1')).toMatchObject({ x: 0, z: 0 });
  });

  it('two columns are in each other’s way only where they overlap both side to side and front to back; the gap is kept only side to side', () => {
    const l = room([[0, 0, [bin('samla-5l')]]], { gap: 0.25 });
    const none = new Set<string>();
    // right behind it, touching: no gap is needed front to back
    expect(checkFloor(l, tier(l), cand(0, 7.75), none)).toEqual({ ok: true });
    expect(checkFloor(l, tier(l), cand(0, 7.5), none)).toEqual({ ok: false, reason: 'Overlaps the S5L bin at 0".' });
    // beside it, closer than the gap
    expect(checkFloor(l, tier(l), cand(11.1, 0), none)).toEqual({ ok: false, reason: 'Too close to the S5L bin: keep a 0.25" gap.' });
    // the same distance to the side, but behind it: they share no depth, and the gap does not apply
    expect(checkFloor(l, tier(l), cand(11.1, 7.75), none)).toEqual({ ok: true });
    // nothing reaches past the back
    expect(checkFloor(l, tier(l), cand(30, 14.5), none)).toEqual({ ok: false, reason: 'Too far back: S5L bin is 7.75" deep and stands 14.5" back, this shelf is 22" deep.' });
  });

  it('what stands behind another is known as hidden, and says in plain words where it is', () => {
    const l = room([[0, 0, [bin('akro-30239')]], [0, 12, [bin('samla-5l')]], [30, 0, [bin('samla-22l')]], [50, 14.25, [bin('samla-5l')]]]);
    expect([...hiddenColumns(l, tier(l))]).toEqual(['c2']);
    expect(['c1', 'c2', 'c3', 'c4'].map((id) => depthWords(l, tier(l), col(l, id)))).toEqual(['At the front', '12" from the front', 'At the front', 'At the back']);
    expect(planTitle(l, tier(l), col(l, 'c1'))).toBe('30239 bin: 8.25" wide, 10.875" deep · At the front · 1.125" left behind it');
    expect(planTitle(l, tier(l), col(l, 'c2'))).toBe('S5L bin: 11" wide, 7.75" deep · 12" from the front · 2.25" left behind it');
    expect(planTitle(l, tier(l), col(l, 'c4'))).toBe('S5L bin: 11" wide, 7.75" deep · At the back');
    expect(errors(l)).toEqual([]);
  });
});

/** The S5L at the front; an S1L farther back, partly behind it; an S5L beside it, touching. */
const three = () => room([[0, 0, [bin('samla-5l')]], [2, 15, [bin('samla-1l')]], [11, 0, [bin('samla-5l')]]]);

describe('Push to back and Pull to front', () => {
  it('pushed back as far as it goes: up against what stands behind it, or to the back edge; and refused, saying why, when it is there already', () => {
    let l = three();
    l = must(slideDepth(l, 'c1', 'back')).layout;
    expect(col(l, 'c1').z).toBe(7.25); // 15 − 7.75: its back against the S1L's front
    expect(slideDepth(l, 'c1', 'back').reason).toBe("Can't go further back: the S1L bin is right behind it.");
    // the one beside it is not in its way
    l = must(slideDepth(l, 'c3', 'back')).layout;
    expect(col(l, 'c3').z).toBe(14.25);
    expect(slideDepth(l, 'c3', 'back').reason).toBe('It is at the back of the shelf already.');
    l = must(slideDepth(l, 'c2', 'back')).layout;
    expect(col(l, 'c2').z).toBe(16.5);
    expect(errors(l)).toEqual([]);
  });

  it('pulled forward as far as it goes: up against what stands in front of it, or to the front edge', () => {
    let l = must(slideDepth(three(), 'c1', 'back')).layout;
    l = must(slideDepth(l, 'c2', 'back')).layout;
    l = must(slideDepth(l, 'c2', 'front')).layout;
    expect(col(l, 'c2').z).toBe(15); // against the back of the S5L in front of it
    expect(slideDepth(l, 'c2', 'front').reason).toBe("Can't go further forward: the S5L bin is right in front of it.");
    l = must(slideDepth(l, 'c1', 'front')).layout;
    expect(col(l, 'c1').z).toBe(0);
    expect(slideDepth(l, 'c1', 'front').reason).toBe('It is at the front edge already.');
    // off the shelf there is nothing to push
    expect(slideDepth(must(moveToHolding(l, { kind: 'column', columnId: 'c1' })).layout, 'c1', 'back').reason).toBe('It is not on a shelf: put it on one first.');
  });

  it('nudged a step at a time (Alt+↑ / Alt+↓), and not past the back or into what is behind', () => {
    let l = three();
    l = must(nudge(l, 'c1', 0, 0.25)).layout;
    expect(col(l, 'c1').z).toBe(0.25);
    // a step it has some room for, but not all: refused, saying how much room there is
    expect(nudge(l, 'c1', 0, -0.5).reason).toBe('Can\'t go 0.5" further forward: only 0.25" is free before the front edge.');
    expect(nudge(l, 'c1', 0, 7.25).reason).toBe('Can\'t go 7.25" further back: only 7" is free between it and the S1L bin behind it.');
    expect(nudge(l, 'c3', 0, 14.5).reason).toBe('Can\'t go 14.5" further back: only 14.25" is free before the back of the shelf.');
    // no room at all: what is in the way, or which end of the shelf it is at
    l = must(nudge(l, 'c1', 0, 7)).layout;
    expect(nudge(l, 'c1', 0, 0.25).reason).toBe("Can't go further back: the S1L bin is right behind it.");
    expect(nudge(l, 'c3', 0, -0.25).reason).toBe('It is at the front edge already.');
    l = must(nudge(l, 'c3', 0, 14.25)).layout;
    expect(nudge(l, 'c3', 0, 0.25).reason).toBe('It is at the back of the shelf already.');
  });
});

/**
 * Two 30239 at the front, an S5L right behind them, an S11L a gap to the right of the S5L and an
 * S1L a gap to the right of that; the gap is 0.25".
 */
const ways = () => room([[0, 0, [bin('akro-30239'), bin('akro-30239')]], [0, 10.875, [bin('samla-5l')]], [11.25, 0, [bin('samla-11l')]], [27, 0, [bin('samla-1l')]]], { gap: 0.25 });

describe('a refused nudge or slide says which way it cannot go, what is in the way, and how', () => {
  it('front to back: what stands right in front or behind, or that it is at the edge', () => {
    const l = ways();
    expect(errors(l)).toEqual([]);
    const front = "Can't go further forward: the 30239 stack ×2 is right in front of it.";
    expect(nudge(l, 'c2', 0, -0.25).reason).toBe(front);
    expect(slideDepth(l, 'c2', 'front').reason).toBe(front);
    const back = "Can't go further back: the S5L bin is right behind it.";
    expect(nudge(l, 'c1', 0, 0.25).reason).toBe(back);
    expect(slideDepth(l, 'c1', 'back').reason).toBe(back);
    expect(nudge(l, 'c1', 0, -1).reason).toBe('It is at the front edge already.');
    const atBack = must(slideDepth(l, 'c4', 'back')).layout;
    expect(nudge(atBack, 'c4', 0, 0.25).reason).toBe('It is at the back of the shelf already.');
    expect(slideDepth(atBack, 'c4', 'back').reason).toBe('It is at the back of the shelf already.');
  });

  it('side to side: what stands right beside it, with the gap that is kept, or that it is at the end', () => {
    const l = ways();
    expect(nudge(l, 'c4', -0.25).reason).toBe('Can\'t go further left: the S11L bin is right beside it (a 0.25" gap is kept).');
    expect(nudge(l, 'c1', -0.25).reason).toBe('It is at the left end of the shelf already.');
    const end = must(nudge(l, 'c4', 36)).layout; // 70 − 7: at the right end
    expect(nudge(end, 'c4', 0.25).reason).toBe('It is at the right end of the shelf already.');
    // with no gap, none is spoken of
    const touching = room([[0, 0, [bin('samla-5l')]], [11, 0, [bin('samla-5l')]]]);
    expect(nudge(touching, 'c1', 1).reason).toBe("Can't go further right: the S5L bin is right beside it.");
  });

  it('a step it has some room for, but not all: how much room there is', () => {
    const l = must(nudge(ways(), 'c4', 0.125)).layout;
    expect(nudge(l, 'c4', -0.25).reason).toBe('Can\'t go 0.25" further left: only 0.125" is free between it and the S11L bin beside it (a 0.25" gap is kept).');
    expect(nudge(l, 'c4', -0.125).ok).toBe(true);
  });

  it('in centimetres when that is the unit shown', () => {
    setUnits('cm');
    try {
      const l = must(nudge(ways(), 'c4', 0.125)).layout;
      expect(nudge(l, 'c4', -0.25).reason).toBe("Can't go 0.6 cm further left: only 0.3 cm is free between it and the S11L bin beside it (a 0.6 cm gap is kept).");
      expect(nudge(l, 'c2', 0, -0.25).reason).toBe("Can't go further forward: the 30239 stack ×2 is right in front of it.");
    } finally {
      setUnits('in');
    }
  });
});

describe('the plan: placing in depth as well as from side to side', () => {
  it('a drop goes where it is put, on the snap step, or snapped to an edge or a neighbour’s face within an inch', () => {
    const l = room([[0, 0, [bin('samla-5l')]]]);
    const s1l: DragPayload = { kind: 'new-bin', typeId: 'samla-1l' };
    // nothing near: on the ¼" step
    expect(resolveDrop(l, s1l, at(l, 30, 0, 9.1))).toMatchObject({ ok: true, mode: 'floor', x: 30, z: 9 });
    // within an inch of the line of the S5L's back face: on it
    expect(resolveDrop(l, s1l, at(l, 30, 0, 8.5))).toMatchObject({ ok: true, mode: 'floor', x: 30, z: 7.75 });
    // right behind the S5L, in line with its left side: snapped both ways
    expect(resolveDrop(l, s1l, at(l, 1, 0, 8.2))).toMatchObject({ ok: true, mode: 'floor', x: 0, z: 7.75 });
    // at the back edge
    expect(resolveDrop(l, s1l, at(l, 40, 0, 16))).toMatchObject({ ok: true, mode: 'floor', z: 16.5 });
  });

  it('a column dragged in the plan moves front to back; nothing is pushed aside, and a drop on something that cannot carry it is refused with why', () => {
    const l = room([[0, 0, [bin('akro-30235')]], [20, 0, [bin('samla-5l')]]]);
    const moved = must(drop(l, { kind: 'column', columnId: 'c2' }, at(l, 20, 0, 5))).layout;
    expect([col(moved, 'c2').x, col(moved, 'c2').z]).toEqual([20, 5]);
    // onto the AkroBin from above: it carries nothing smaller, and it is not moved aside
    const r = resolveDrop(l, { kind: 'new-bin', typeId: 'samla-1l' }, at(l, 2, 0, 3));
    expect(r).toMatchObject({ ok: false, reason: 'An AkroBin has an open top: only AkroBins of the same size go on it. Overlaps the 30235 bin at 0".' });
    // onto the S5L from above: it goes on its lid
    expect(resolveDrop(l, { kind: 'new-bin', typeId: 'samla-1l' }, at(l, 22, 0, 1))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c2' });
  });
});

describe('the front view: aimed at a top that cannot carry it', () => {
  it('it goes beside, as before, and the drop says why it did not go on top; aimed low, at the side of it, nothing is said', () => {
    const l = room([[0, 0, [bin('akro-30235')]], [40, 0, [bin('samla-5l')]]]);
    const s1l: DragPayload = { kind: 'new-bin', typeId: 'samla-1l' };
    // the pointer over the top half of the 30235 (5" tall): beside it, pushing it aside, and why
    const high = resolveDrop(l, s1l, at(l, 2, 4));
    expect(high).toMatchObject({ ok: true, mode: 'floor', aside: 'An AkroBin has an open top: only AkroBins of the same size go on it.' });
    expect(high.moves?.length).toBe(1);
    // the pointer low on its side: a move along the floor, with nothing to explain
    const low = resolveDrop(l, s1l, at(l, 2, 1));
    expect(low).toMatchObject({ ok: true, mode: 'floor' });
    expect(low.aside).toBeUndefined();
    // a top that carries it: on it, with nothing to explain
    const on = resolveDrop(l, s1l, at(l, 42, 5));
    expect(on).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c2' });
    expect(on.aside).toBeUndefined();
    // the plan places in depth: there is no "aside"
    expect(resolveDrop(l, s1l, at(l, 2, 1e3, 12)).aside).toBeUndefined();
  });
});

describe('the front view: where the pointer is aimed', () => {
  const s1l: DragPayload = { kind: 'new-bin', typeId: 'samla-1l' };

  it('on top only when aimed at the top (the upper half of the top thing, or above); lower, it goes beside, and the preview says where to aim', () => {
    // an S22L, 11.5" tall: the middle of its top is 5.75" up
    const l = room([[0, 0, [bin('samla-22l')]], [40, 0, [bin('samla-5l')]]]);
    expect(resolveDrop(l, s1l, at(l, 4, 6))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1' });
    expect(resolveDrop(l, s1l, at(l, 4, 5.75))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1' });
    const low = resolveDrop(l, s1l, at(l, 4, 5));
    expect(low).toMatchObject({ ok: true, mode: 'floor', aimHigher: true });
    expect(low.aside).toBeUndefined();
    // the same lower down, on its side
    expect(resolveDrop(l, s1l, at(l, 4, 0))).toMatchObject({ ok: true, mode: 'floor', aimHigher: true });
    // nothing under the pointer: a plain move along the floor, with nothing to say
    const bare = resolveDrop(l, s1l, at(l, 25, 0));
    expect(bare).toMatchObject({ ok: true, mode: 'floor' });
    expect(bare.aimHigher).toBeUndefined();
    // aimed low at a top that would not take it either: nothing to say (aimed high, the "aside" says why)
    const akro = room([[0, 0, [bin('akro-30235')]]]);
    const side = resolveDrop(akro, s1l, at(akro, 2, 1));
    expect(side.aimHigher).toBeUndefined();
    expect(side.aside).toBeUndefined();
    // a top that would take it but is too near the shelf above: no hint either
    const tall = room([[0, 0, [bin('samla-22l'), bin('samla-1l')]]], { headroom: 2 });
    expect(resolveDrop(tall, s1l, at(tall, 4, 2)).aimHigher).toBeUndefined();
  });

  it('a refused floor drop aimed low says nothing about the top, but still says where to aim when the top would take it', () => {
    // a shelf just wide enough for the S22L: nothing can be pushed aside
    const l = room([[0, 0, [bin('samla-22l')]]]);
    tier(l).w = 16;
    const low = resolveDrop(l, s1l, at(l, 4, 2));
    expect(low).toMatchObject({ ok: false, aimHigher: true, reason: 'No room to push things aside: S1L bin needs 7", and only 0.5" is free on this shelf.' });
    expect(resolveDrop(l, s1l, at(l, 4, 9))).toMatchObject({ ok: true, mode: 'stack' });
  });

  it('a level inside a stack is still taken where it may be, wherever the pointer is on it', () => {
    // two S1L (4" each): pointed between them, a third S1L goes in between
    const ones = room([[0, 0, [bin('samla-1l'), bin('samla-1l')]]]);
    expect(resolveDrop(ones, s1l, at(ones, 0, 4.5))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1', index: 1 });
    // an S1L can't go under an S5L: pointed between two of them, it goes beside, and the hint says to aim at the top
    const l = room([[0, 0, [bin('samla-5l'), bin('samla-5l')]]]);
    expect(resolveDrop(l, s1l, at(l, 2, 6.5))).toMatchObject({ ok: true, mode: 'floor', aimHigher: true });
    // a big lidded box pointed under a small one goes under it, as before
    const small = room([[10, 0, [bin('samla-1l')]]]);
    expect(resolveDrop(small, { kind: 'new-bin', typeId: 'samla-22l' }, at(small, 6, 1))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1', index: 0 });
  });

  it('exactly at the middle of the top thing is aimed at its top, as just above it is: never under it', () => {
    const small = room([[10, 0, [bin('samla-1l')]]]);
    const big = { kind: 'new-bin', typeId: 'samla-22l' } as const;
    // the S1L is 4" tall: its middle is 2" up
    for (const y of [2, 2.01]) expect(resolveDrop(small, big, at(small, 6, y))).toMatchObject({ ok: true, mode: 'floor', aside: expect.any(String) });
    expect(resolveDrop(small, big, at(small, 6, 1.99))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1', index: 0 });
  });

  it('the plan is unchanged: a drop on a shape goes on top of it, and there is no hint', () => {
    const l = room([[0, 0, [bin('samla-22l')]]]);
    const r = resolveDrop(l, s1l, at(l, 4, 0, 2));
    expect(r).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1' });
    expect(resolveDrop(l, s1l, at(l, 30, 0, 2)).aimHigher).toBeUndefined();
  });

  it('a click on an ADD card is unchanged: one bin goes on a stack of its own size first', () => {
    const l = room([[0, 0, [bin('samla-5l')]]]);
    const r = must(moveToShelf(l, { kind: 'new-bin', typeId: 'samla-5l' }, tier(l).id, 'c1'));
    expect(col(r.layout, 'c1').things).toHaveLength(2);
  });
});

/** A 30235 AkroBin (5" tall) at the front; two S5L (12" tall) right behind it, showing above it. */
const seenRows = () => room([[0, 0, [bin('akro-30235')]], [0, 14.25, [bin('samla-5l'), bin('samla-5l')]]]);

describe('the front view: what is seen under the pointer', () => {
  const s1l: DragPayload = { kind: 'new-bin', typeId: 'samla-1l' };

  it('inside a drawn column, the front-most one the pointer is in; above them all, the tallest', () => {
    const l = seenRows();
    // low on the AkroBin (inside both): the AkroBin, and it carries nothing smaller
    const low = resolveDrop(l, s1l, at(l, 2, 2));
    expect(low).toMatchObject({ ok: true, mode: 'floor' });
    expect(low.aside).toBeUndefined();
    expect(low.aimHigher).toBeUndefined();
    // the AkroBin's top half: the AkroBin's top refuses it, and says why
    expect(resolveDrop(l, s1l, at(l, 2, 4)).aside).toBe('An AkroBin has an open top: only AkroBins of the same size go on it.');
    // above the AkroBin, on the SAMLA stack behind it, low on its top box: beside, and aim higher
    const between = resolveDrop(l, s1l, at(l, 2, 8));
    expect(between).toMatchObject({ ok: true, mode: 'floor', aimHigher: true });
    expect(between.aside).toBeUndefined();
    // the upper half of its top box: on the SAMLA stack, at the back
    expect(resolveDrop(l, s1l, at(l, 2, 10))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c2', index: 2, previewZ: 14.25 });
    // above both: the tallest, whose top is the first surface under the pointer
    const above = resolveDrop(l, s1l, at(l, 2, 14));
    expect(above).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c2' });
    const after = must(applyDrop(l, s1l, above)).layout;
    expect(col(after, 'c2').things.map((t) => t.kind === 'bin' && t.typeId)).toEqual(['samla-5l', 'samla-5l', 'samla-1l']);
    expect(col(after, 'c2').z).toBe(14.25);
    expect(errors(after)).toEqual([]);
  });

  it('two as tall under the pointer: the front-most', () => {
    const l = room([[0, 0, [bin('samla-5l')]], [0, 10, [bin('samla-5l')]]]);
    expect(resolveDrop(l, s1l, at(l, 2, 20))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1' });
  });

  it('the refusal says why the column seen did not take it, not the one in front', () => {
    // an S1L at the front (4" tall) would take another; the AkroBin stack behind it (15" tall) would not
    const l = room([[0, 0, [bin('samla-1l')]], [0, 11, [bin('akro-30235'), bin('akro-30235'), bin('akro-30235')]]]);
    tier(l).w = 11.5;
    const r = resolveDrop(l, s1l, at(l, 0, 14));
    expect(r).toMatchObject({ ok: false, reason: 'An AkroBin has an open top: only AkroBins of the same size go on it. No room to push things aside: S1L bin needs 7", and only 4.5" is free on this shelf.' });
    // low, on the S1L in front: on it
    expect(resolveDrop(l, s1l, at(l, 0, 3))).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1' });
  });
});

describe('smaller things on larger ones', () => {
  const l = room([]);
  const rule = (lower: Thing, upper: Thing, layout = l) => pairRule(layout, lower, upper);

  it('anything no wider and no deeper than a flat top may stand on it; as large is allowed; the first rule that applies names the pair', () => {
    expect(rule(bin('samla-22l'), bin('samla-1l'))).toBe('free');
    expect(rule(bin('samla-22l'), bin('samla-22l'))).toBe('identical');
    // the same footprint: an S11L on an S22L stands by size, or by the lid where the layout stacks those
    expect(rule(bin('samla-22l'), bin('samla-11l'))).toBe('free');
    expect(rule(bin('samla-22l'), bin('samla-11l'), { ...l, settings: { ...l.settings, stacking: 'lid' } })).toBe('lid');
    // across the lines, and between bins and items
    expect(rule(bin('sterilite-4243'), bin('samla-5l'))).toBe('free');
    expect(rule(bin('samla-5l'), item())).toBe('free');
    expect(rule(item({ w: 20, d: 15 }), bin('samla-5l'))).toBe('free');
    // larger is not
    expect(rule(bin('samla-5l'), bin('samla-22l'))).toBeNull();
    expect(whyNotOn(l, bin('samla-5l'), bin('samla-22l'))).toBe('Too wide for the top of the S5L bin: 15.5" wide on 11".');
    expect(whyNotOn(l, bin('samla-5l'), item({ w: 10, d: 9 }))).toBe('Too deep for the top of the S5L bin: 9" deep on 7.75".');
  });

  it('sizes are compared as the two stand: turned, a thing may fit where it did not; identical bins must stand the same way round', () => {
    const long = item({ w: 8, d: 12 });
    expect(rule(bin('samla-11l'), long)).toBeNull();
    expect(rule(bin('samla-11l'), { ...long, turned: true })).toBe('free');
    expect(rule(bin('samla-22l'), bin('samla-1l', true))).toBe('free');
    // two S22L, one turned: not identical as they stand, and the turned one is too deep for the other's top
    expect(rule(bin('samla-22l'), bin('samla-22l', true))).toBeNull();
  });

  it('an open bin carries only bins of its own size, and says so in the words its line is known by', () => {
    expect(rule(bin('akro-30235'), bin('samla-1l'))).toBeNull();
    expect(rule(bin('akro-30235'), bin('akro-30235'))).toBe('identical');
    expect(whyNotOn(l, bin('akro-30235'), bin('akro-30230'))).toBe('An AkroBin has an open top: only AkroBins of the same size go on it.');
    expect(whyNotOn(l, bin('rs-xl'), item())).toBe('A ReadySpace bin has an open top: only ReadySpace bins of the same size go on it.');
    // one's own bins: open unless ticked "Flat top"
    expect(rule(bin('mb-tub'), bin('samla-1l'))).toBeNull();
    expect(whyNotOn(l, bin('mb-tub'), bin('samla-1l'))).toBe('The TUB bin has an open top: only TUB bins go on it.');
    expect(rule(bin('mb-tray'), bin('samla-1l'))).toBe('free');
  });

  it('a custom item carries things unless it says nothing goes on top of it', () => {
    const lamp = item({ label: 'Lamp', w: 20, d: 15, noTop: true });
    expect(rule(lamp, bin('samla-1l'))).toBeNull();
    expect(whyNotOn(l, lamp, bin('samla-1l'))).toBe('Nothing goes on top of "Lamp".');
  });

  it('switched off, only the old rules stand, and the refusal says the switch would allow it', () => {
    const off = { ...l, settings: { ...l.settings, freeStack: false } };
    expect(rule(bin('samla-22l'), bin('samla-1l'), off)).toBeNull();
    expect(whyNotOn(off, bin('samla-22l'), bin('samla-1l'))).toBe(
      'Bins only stack on identical bins: S1L can\'t go on S22L. Smaller things on larger ones is switched off in this layout (Setup → Placement rules).',
    );
    expect(whyNotOn(off, bin('samla-22l'), item())).toBe('This layout does not put smaller things on larger ones (Setup → Placement rules).');
  });
});

describe('a column of different things', () => {
  it('a drop on a flat top it fits goes on it; one that fits only turned is turned, and the note says so', () => {
    const l = room([[0, 0, [bin('samla-11l')]]]);
    const r = resolveDrop(l, { kind: 'new-item', item: { label: 'Case', w: 8, d: 12, h: 3, color: '#475569' } }, at(l, 4, 10));
    expect(r).toMatchObject({ ok: true, mode: 'stack', targetColumnId: 'c1', turn: true, turnNote: 'Turned the Case to fit on the S11L bin. It is 12" across the front now.' });
    const after = must(applyDrop(l, { kind: 'new-item', item: { label: 'Case', w: 8, d: 12, h: 3, color: '#475569' } }, r)).layout;
    expect(col(after, 'c1').things.map((t) => [t.kind, !!t.turned])).toEqual([['bin', false], ['item', true]]);
    // the column is as wide and deep as its largest thing; a free pair does not sink into each other
    expect(columnDims(after, col(after, 'c1'))).toMatchObject({ w: 15.5, d: 11.25, h: 9 });
    expect(errors(after)).toEqual([]);
  });

  it('heights: identical bins sink into each other by their overlap, anything else stands on top', () => {
    const l = room([[0, 0, [bin('mb-tray'), bin('mb-tray'), bin('samla-1l')]]]);
    expect(columnDims(l, col(l, 'c1')).h).toBe(11); // 4 + (4 − 1) + 4
    expect(errors(l)).toEqual([]);
  });

  it('the whole column must fit under the shelf above', () => {
    const l = room([[0, 0, [bin('samla-22l')]]]);
    expect(resolveDrop(l, { kind: 'new-bin', typeId: 'samla-5l' }, at(l, 2, 14))).toMatchObject({ ok: false, reason: 'Too tall: this stack would be 17.5" tall, this shelf allows 17".' });
  });

  it('the top things come off one at a time, and a whole column turns together', () => {
    const l = room([[0, 0, [bin('samla-11l'), bin('samla-5l'), bin('samla-1l')]]]);
    const [, five, one] = col(l, 'c1').things;
    // the middle one can come out: the S1L then stands on the S11L
    const out = must(moveToHolding(l, { kind: 'bin', binId: five.id })).layout;
    expect(col(out, 'c1').things.map((t) => t.id)).toEqual([col(l, 'c1').things[0].id, one.id]);
    expect(errors(out)).toEqual([]);
    const turned = must(rotate(l, { kind: 'column', columnId: 'c1' })).layout;
    expect(columnTurned(col(turned, 'c1'))).toBe(true);
    expect(errors(turned)).toEqual([]);
  });

  it('switched off in Setup, each pair that stood by it is listed as a problem, and nothing moves', () => {
    const l = room([[0, 0, [bin('samla-22l'), bin('samla-1l')]], [20, 0, [bin('samla-22l'), item({ label: 'Lamp' })]], [40, 0, [bin('samla-5l'), bin('samla-5l')]]]);
    expect(errors(l)).toEqual([]);
    const off = { ...l, settings: { ...l.settings, freeStack: false } };
    expect(errors(off)).toEqual([
      'Unit 1 › Tier 3, column 1: the S1L bin stands on the S22L bin, but this layout stacks only identical bins, and does not put smaller things on larger ones. Take it off, or switch "Smaller things on larger ones" back on in Setup → Placement rules.',
      'Unit 1 › Tier 3, column 2: the "Lamp" stands on the S22L bin, but this layout does not put smaller things on larger ones. Take it off, or switch "Smaller things on larger ones" back on in Setup → Placement rules.',
    ]);
    const lid = { ...off, settings: { ...off.settings, stacking: 'lid' as const } };
    expect(errors(lid)[0]).toContain('the S1L bin stands on the S22L bin, but they do not share a lid, and this layout does not put smaller things on larger ones.');
  });

  it('changing an item so that it no longer fits where it stands takes it off the stack instead of refusing', () => {
    const l = room([[0, 0, [bin('samla-5l'), item({ label: 'Case' })]]]);
    const caseId = col(l, 'c1').things[1].id;
    const r = changeOrTakeOff(l, caseId, { w: 14 });
    expect(r).toMatchObject({ ok: true, moved: 'beside' });
    expect(col(r.layout, 'c1').things).toHaveLength(1);
    expect(errors(r.layout)).toEqual([]);
  });
});

/** Two in front (an S5L, an AkroBin), an S1L in a row of its own behind them. */
const rows = () => room([[5, 0, [bin('samla-5l')]], [3, 12, [bin('samla-1l')]], [40, 0, [bin('akro-30230')]]]);

describe('align and spread keep to rows', () => {
  it('left: each slides along its row only; what stands behind slides past what stands in front', () => {
    const before = rows();
    const l = must(alignShelf(before, tier(before).id, 'left')).layout;
    expect(['c1', 'c2', 'c3'].map((id) => [col(l, id).x, col(l, id).z])).toEqual([[0, 0], [0, 12], [11, 0]]);
    expect(errors(l)).toEqual([]);
  });

  it('spread: each row over the whole shelf; one alone goes in the middle', () => {
    const before = rows();
    const l = must(alignShelf(before, tier(before).id, 'spread')).layout;
    expect(['c1', 'c2', 'c3'].map((id) => col(l, id).x)).toEqual([0, 31.5, 64.5]);
    expect(errors(l)).toEqual([]);
  });

  it('spread leaves alone things that stand partly behind one another, and says so', () => {
    const l = room([[0, 0, [bin('samla-5l')]], [12, 5, [bin('samla-1l')]], [20, 9, [bin('samla-1l')]]]);
    const r = alignShelf(l, tier(l).id, 'spread');
    expect(r).toMatchObject({ ok: true, reason: 'Things that stand partly behind one another were left where they are: spreading works on things that stand side by side.' });
    expect(r.layout).toBe(l);
  });
});

describe('codes, the free figure, the exports and the search', () => {
  const l = room([[30, 12, [bin('samla-1l')]], [0, 10, [bin('samla-5l')]], [0, 0, [bin('akro-30230')]]]);

  it('columns are numbered from the left, and front to back where they start at the same place', () => {
    expect(sortedColumns(tier(l)).map((c) => c.id)).toEqual(['c3', 'c2', 'c1']);
    expect(['c3', 'c2', 'c1'].map((id) => locationCode(l, id))).toEqual(['U1-T3-C1', 'U1-T3-C2', 'U1-T3-C3']);
  });

  it('the free width counts only what is clear from front to back', () => {
    // 70 − 11 (the S5L, behind the AkroBin) − 7 (the S1L, far back)
    expect(freeWidth(l, tier(l))).toBe(52);
    expect(largestFree(l, tier(l))).toBe(33);
  });

  it('the text and CSV exports and the search say how far back a thing stands', () => {
    const text = exportText(l);
    expect(text).toContain('Everything stands at the front edge of its shelf unless it says how far back it is ("6" back").');
    expect(text).toContain('C2 @ 0" from left, 10" back: ');
    expect(text).toContain('C3 @ 30" from left, 12" back: ');
    expect(text).toContain('free width: 52" (largest space 33"), clear from front to back');
    const [head, ...lines] = exportCSV(l).trim().split(/\r?\n/);
    expect(head.endsWith(',Turned,From front (in)')).toBe(true);
    expect(lines.map((r) => r.split(',').at(-1))).toEqual(['0', '10', '12']);
    expect(search(l, 'S1L').map((h) => h.where)).toEqual(['Unit 1 › Tier 3 · 12" back']);
  });
});
