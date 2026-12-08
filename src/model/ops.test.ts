import { describe, expect, it } from 'vitest';
import { defaultLayout } from './defaults';
import { parseLayout } from './io';
import {
  addBin, addBinType, addItem, addShelf, addUnit, alignShelf, applyDrop, isTopShelf, moveShelf, newItem, removalSummary, removeBinType, removeSelection, removeShelf, updateBinType,
  updateShelf,
} from './ops';
import { countBins, resolveDrop, validateLayout } from './rules';
import { fourUnits } from './testing';
import type { Layout } from './types';

const T = { XL: 'bt-xl', L: 'bt-l', S: 'bt-s' };

function must<R extends { ok: boolean; layout: Layout; reason?: string }>(r: R): R {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}

/** XL ×2 and L ×1 on Unit 1 › Tier 3 with a custom item, XL ×1 on Unit 2 › Tier 3, and one XL and one S in holding. */
function stocked() {
  let layout = fourUnits();
  const tier = layout.units[0].shelves[1].id;
  const other = layout.units[1].shelves[1].id;
  for (const [type, shelf] of [[T.XL, tier], [T.L, tier], [T.XL, other], [T.XL, null], [T.S, null]] as const) layout = must(addBin(layout, type, shelf)).layout;
  layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), tier)).layout;
  // a second XL on top of the first, so one stack holds two bins
  const first = layout.units[0].shelves[1].columns[0];
  if (first.kind === 'stack') first.bins.push({ ...first.bins[0], id: 'b-second', ref: 'B-099' });
  return layout;
}

const shelfKinds = (l: Layout, unit: number) => l.units[unit].shelves[1].columns.map((c) => (c.kind === 'stack' ? c.typeId : 'item'));

describe('addBinType', () => {
  it('appends a placeholder type and leaves the input alone', () => {
    const before = defaultLayout();
    const snapshot = structuredClone(before);
    const after = addBinType(before);
    expect(before).toEqual(snapshot);
    expect(after.binTypes).toHaveLength(8);
    expect(after.binTypes.slice(0, 7)).toEqual(before.binTypes);
    expect(after.binTypes[7]).toMatchObject({ code: 'NEW', name: 'New bin type', w: 10, d: 10, h: 5, overlap: 0, owned: null });
    expect(validateLayout(after)).toEqual([]);
  });

  it('gives each new type its own id and its own code', () => {
    let l = defaultLayout();
    for (let i = 0; i < 3; i++) l = addBinType(l);
    const added = l.binTypes.slice(7);
    expect(added.map((t) => t.code)).toEqual(['NEW', 'NEW2', 'NEW3']);
    expect(new Set(l.binTypes.map((t) => t.id)).size).toBe(10);
  });

  it('skips a code the owner already uses', () => {
    let l = defaultLayout();
    l = updateBinType(l, T.S, { code: 'NEW2' });
    l = addBinType(l); // NEW
    l = addBinType(l); // NEW2 is taken → NEW3
    expect(l.binTypes.slice(7).map((t) => t.code)).toEqual(['NEW', 'NEW3']);
  });
});

describe('updateBinType', () => {
  it('changes only the named type', () => {
    const before = defaultLayout();
    const after = updateBinType(before, T.L, { w: 9, name: 'Large' });
    expect(after.binTypes.find((t) => t.id === T.L)).toMatchObject({ id: T.L, code: 'L', w: 9, name: 'Large', d: 14 });
    expect(after.binTypes.filter((t) => t.id !== T.L)).toEqual(before.binTypes.filter((t) => t.id !== T.L));
    expect(before.binTypes.find((t) => t.id === T.L)!.w).toBe(8);
  });

  it('returns the same layout for a type that does not exist', () => {
    const l = defaultLayout();
    expect(updateBinType(l, 'bt-nope', { w: 1 })).toBe(l);
  });

  it('does not judge the new size: stacks that stop fitting are for validateLayout to report', () => {
    const l = updateBinType(stocked(), T.XL, { h: 9 }); // 2 × 9 = 18" on a shelf that is 17" clear
    expect(validateLayout(l).filter((p) => p.level === 'error')).toHaveLength(1);
  });
});

describe('removeBinType', () => {
  it('removes the type and every stack of it, on shelves and in holding', () => {
    const before = stocked();
    expect(countBins(before).get(T.XL)).toEqual({ placed: 3, holding: 1, total: 4 });
    const after = removeBinType(before, T.XL);

    expect(after.binTypes.map((t) => t.id)).not.toContain(T.XL);
    expect(after.binTypes).toHaveLength(6);
    expect(shelfKinds(after, 0)).toEqual([T.L, 'item']);
    expect(shelfKinds(after, 1)).toEqual([]);
    expect(after.holding.map((c) => c.kind === 'stack' && c.typeId)).toEqual([T.S]);
    expect(countBins(after).has(T.XL)).toBe(false);
    expect(validateLayout(after)).toEqual([]);
  });

  it('leaves everything else exactly where it was', () => {
    const before = stocked();
    const after = removeBinType(before, T.XL);
    const rest = (l: Layout) => l.units[0].shelves[1].columns.filter((c) => !(c.kind === 'stack' && c.typeId === T.XL));
    expect(rest(after)).toEqual(rest(before));
    expect(after.units.map((u) => u.shelves.map((s) => s.id))).toEqual(before.units.map((u) => u.shelves.map((s) => s.id)));
    expect(after.settings).toEqual(before.settings);
  });

  it('does not mutate its input, so undo can bring the bins back', () => {
    const before = stocked();
    const snapshot = structuredClone(before);
    removeBinType(before, T.XL);
    expect(before).toEqual(snapshot);
  });

  it('removes a type nobody uses without touching any shelf', () => {
    const before = stocked();
    const after = removeBinType(before, 'bt-mw');
    expect(after.binTypes).toHaveLength(6);
    expect(after.units).toEqual(before.units);
    expect(after.holding).toEqual(before.holding);
  });

  it('returns the same layout for a type that does not exist', () => {
    const l = stocked();
    expect(removeBinType(l, 'bt-nope')).toBe(l);
  });
});

const smallBins = (l: Layout) => countBins(l).get(T.S)?.total ?? 0;

describe('removalSummary (what a delete says it deleted)', () => {
  it('counts what removeSelection takes away: one bin, a whole stack, or one item', () => {
    let l = defaultLayout();
    const shelf = l.units[0].shelves[1].id;
    for (let i = 0; i < 3; i++) l = must(addBin(l, T.S, shelf)).layout;
    const item = must(addItem(l, newItem({ label: 'Bag' }), shelf));
    l = item.layout;
    const stack = l.units[0].shelves[1].columns.find((c) => c.kind === 'stack')!;
    if (stack.kind !== 'stack') throw new Error('expected a stack');

    const oneBin = { kind: 'bin', binId: stack.bins[1].id } as const;
    expect(removalSummary(l, oneBin)).toBe('1 bin');
    expect(smallBins(removeSelection(l, oneBin).layout)).toBe(2);

    const wholeStack = { kind: 'column', columnId: stack.id } as const;
    expect(removalSummary(l, wholeStack)).toBe('3 bins');
    expect(smallBins(removeSelection(l, wholeStack).layout)).toBe(0);

    expect(removalSummary(l, item.select!)).toBe('1 item');
    expect(removalSummary(removeSelection(l, oneBin).layout, wholeStack)).toBe('2 bins');
  });
});

const opens = (l: Layout, unit = 0) => l.units[unit].shelves.map((s) => s.open);

describe('open top: only the top shelf of a unit', () => {
  it('a new unit has an open top and closed tiers', () => {
    const l = defaultLayout();
    expect(opens(l)).toEqual([true, false, false, false]);
    expect(isTopShelf(l, l.units[0].shelves[0].id)).toBe(true);
    expect(isTopShelf(l, l.units[0].shelves[1].id)).toBe(false);
    expect(isTopShelf(l, 'no-such-shelf')).toBe(false);
  });

  it('updateShelf refuses to open a shelf that has one above it, and changes nothing', () => {
    const l = defaultLayout();
    const tier = l.units[0].shelves[2];
    expect(updateShelf(l, tier.id, { open: true })).toBe(l);
    // the rest of the same change still applies; only the impossible part is dropped
    const renamed = updateShelf(l, tier.id, { open: true, name: 'Middle' });
    expect(renamed.units[0].shelves[2]).toMatchObject({ name: 'Middle', open: false });
    // closing is always allowed, and so is `open: false` on a lower shelf
    expect(updateShelf(l, tier.id, { open: false }).units[0].shelves[2].open).toBe(false);
  });

  it('updateShelf opens and closes the top shelf', () => {
    const l = defaultLayout();
    const top = l.units[0].shelves[0].id;
    const closed = updateShelf(l, top, { open: false });
    expect(opens(closed)).toEqual([false, false, false, false]);
    expect(opens(updateShelf(closed, top, { open: true }))).toEqual([true, false, false, false]);
  });

  it('moving the open top down closes it; the shelf that takes its place stays closed', () => {
    const l = defaultLayout();
    const top = l.units[0].shelves[0].id;
    const moved = moveShelf(l, top, 1);
    expect(moved.units[0].shelves.map((s) => s.code)).toEqual(['T3', 'TOP', 'T2', 'T1']);
    expect(opens(moved)).toEqual([false, false, false, false]);
    // moving it back up does not reopen it by itself: that is the owner's call
    expect(opens(moveShelf(moved, top, -1))).toEqual([false, false, false, false]);
    expect(opens(l)).toEqual([true, false, false, false]);
  });

  it('moving a lower shelf above the open top closes the old top', () => {
    const l = defaultLayout();
    const moved = moveShelf(l, l.units[0].shelves[1].id, -1);
    expect(moved.units[0].shelves.map((s) => s.code)).toEqual(['T3', 'TOP', 'T2', 'T1']);
    expect(opens(moved)).toEqual([false, false, false, false]);
  });

  it('moving shelves below the top leaves the open top alone', () => {
    const l = defaultLayout();
    expect(opens(moveShelf(l, l.units[0].shelves[2].id, 1))).toEqual([true, false, false, false]);
  });

  it('removing a shelf never leaves an open shelf under another', () => {
    const l = defaultLayout();
    // remove the top: the next one becomes the top and stays closed
    expect(opens(removeShelf(l, l.units[0].shelves[0].id))).toEqual([false, false, false]);
    // remove a tier: the top stays open
    expect(opens(removeShelf(l, l.units[0].shelves[2].id))).toEqual([true, false, false]);
    // data that was already wrong is put right by the next rack change
    const wrong = structuredClone(l);
    wrong.units[0].shelves[2].open = true;
    expect(opens(removeShelf(wrong, wrong.units[0].shelves[3].id))).toEqual([true, false, false]);
    expect(opens(addShelf(wrong, wrong.units[0].id))).toEqual([true, false, false, false, false]);
  });

  it('a shelf added at the bottom is closed, and a copied unit has one open top at most', () => {
    const l = defaultLayout();
    const last = l.units.length - 1;
    const more = addShelf(l, l.units[last].id);
    expect(opens(more, last)).toEqual([true, false, false, false, false]);
    // a new unit copies the last one's shelves
    expect(opens(addUnit(more), last + 1)).toEqual([true, false, false, false, false]);
  });

  it('a saved or imported layout with an open shelf below the top is read as closed there', () => {
    const file = structuredClone(defaultLayout());
    file.units[0].shelves[2].open = true;
    file.units[0].shelves[3].open = true;
    for (const lenient of [false, true]) {
      const back = parseLayout(JSON.stringify(file), { lenient });
      expect(opens(back)).toEqual([true, false, false, false]);
    }
    // a closed top stays closed
    file.units[0].shelves[0].open = false;
    expect(opens(parseLayout(JSON.stringify(file)))).toEqual([false, false, false, false]);
  });
});

/** M (5.5"), L (8") and XL (16.5") on Unit 1 › Tier 3 (70" wide), at 10", 30" and 50", with this gap rule. */
function scattered(gap = 0) {
  let layout = defaultLayout();
  layout.settings.gap = gap;
  const tier = layout.units[0].shelves[1].id;
  for (const [typeId, x] of [['bt-m', 10], [T.L, 30], [T.XL, 50]] as const)
    layout = must(applyDrop(layout, { kind: 'new-bin', typeId }, resolveDrop(layout, { kind: 'new-bin', typeId }, { area: 'shelf', shelfId: tier, x, y: 0 }))).layout;
  return { layout, tier };
}
/** Left edges, left to right, with what is there. */
const lefts = (l: Layout) => [...l.units[0].shelves[1].columns].sort((a, b) => a.x - b.x).map((c) => [c.kind === 'stack' ? c.typeId : 'item', c.x]);

describe('alignShelf (push left / center / push right / spread)', () => {
  it('left: packed against the left end, in order, with the gap', () => {
    const { layout, tier } = scattered(0.25);
    expect(lefts(must(alignShelf(layout, tier, 'left')).layout)).toEqual([['bt-m', 0], ['bt-l', 5.75], ['bt-xl', 14]]);
    // with no gap rule they touch
    const tight = scattered();
    expect(lefts(must(alignShelf(tight.layout, tight.tier, 'left')).layout)).toEqual([['bt-m', 0], ['bt-l', 5.5], ['bt-xl', 13.5]]);
  });

  it('right: the mirror image, packed against the right end', () => {
    const { layout, tier } = scattered(0.25);
    // 70 − 16.5 = 53.5; 53.5 − 0.25 − 8 = 45.25; 45.25 − 0.25 − 5.5 = 39.5
    const after = must(alignShelf(layout, tier, 'right')).layout;
    expect(lefts(after)).toEqual([['bt-m', 39.5], ['bt-l', 45.25], ['bt-xl', 53.5]]);
    expect(validateLayout(after)).toEqual([]);
  });

  it('center: packed together with the gap, with the same room at both ends', () => {
    const { layout, tier } = scattered(0.25);
    // the row is 5.5 + 0.25 + 8 + 0.25 + 16.5 = 30.5 wide, so it starts at (70 − 30.5) / 2 = 19.75
    const after = must(alignShelf(layout, tier, 'center')).layout;
    expect(lefts(after)).toEqual([['bt-m', 19.75], ['bt-l', 25.5], ['bt-xl', 33.75]]);
    expect(validateLayout(after)).toEqual([]);
  });

  it('spread: first at the left end, last at the right end, equal spaces between', () => {
    const { layout, tier } = scattered(0.25);
    // 70 − 30 = 40" of space, in two equal parts
    const after = must(alignShelf(layout, tier, 'spread')).layout;
    expect(lefts(after)).toEqual([['bt-m', 0], ['bt-l', 25.5], ['bt-xl', 53.5]]);
    expect(validateLayout(after)).toEqual([]);
  });

  it('spread: spaces that do not come out even are kept to a thousandth, and the last still ends at the edge', () => {
    let { layout, tier } = scattered();
    layout = must(addBin(layout, T.S, tier)).layout; // a fourth thing: 34" of things, 36" of space in three parts
    const after = must(alignShelf(layout, tier, 'spread')).layout;
    const cols = [...after.units[0].shelves[1].columns].sort((a, b) => a.x - b.x);
    expect(cols[0].x).toBe(0);
    const last = cols[cols.length - 1];
    expect(last.x + (last.kind === 'stack' ? after.binTypes.find((t) => t.id === last.typeId)!.w : 0)).toBeCloseTo(70, 3);
    expect(validateLayout(after)).toEqual([]);
  });

  it('one thing alone: spread and center both put it in the middle', () => {
    let layout = defaultLayout();
    const tier = layout.units[0].shelves[1].id;
    layout = must(addBin(layout, T.L, tier)).layout;
    for (const how of ['spread', 'center'] as const) expect(lefts(must(alignShelf(layout, tier, how)).layout)).toEqual([['bt-l', 31]]);
    expect(lefts(must(alignShelf(layout, tier, 'right')).layout)).toEqual([['bt-l', 62]]);
  });

  it('keeps the order, stacks and items included, and never touches other shelves or the input', () => {
    let { layout, tier } = scattered();
    layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), tier)).layout;
    const other = layout.units[0].shelves[2].id;
    layout = must(applyDrop(layout, { kind: 'new-bin', typeId: T.S }, resolveDrop(layout, { kind: 'new-bin', typeId: T.S }, { area: 'shelf', shelfId: other, x: 20, y: 0 }))).layout;
    const snapshot = structuredClone(layout);
    const order = lefts(layout).map(([kind]) => kind);
    for (const how of ['left', 'center', 'right', 'spread'] as const) {
      const after = must(alignShelf(layout, tier, how)).layout;
      expect(lefts(after).map(([kind]) => kind)).toEqual(order);
      expect(after.units[0].shelves[2]).toEqual(layout.units[0].shelves[2]);
      expect(validateLayout(after)).toEqual([]);
    }
    expect(layout).toEqual(snapshot);
  });

  it('is refused, with the reason, when the things and their gaps are wider than the shelf', () => {
    let layout = defaultLayout();
    const tier = layout.units[0].shelves[1].id;
    for (let i = 0; i < 4; i++)
      layout = must(applyDrop(layout, { kind: 'new-bin', typeId: T.XL }, resolveDrop(layout, { kind: 'new-bin', typeId: T.XL }, { area: 'shelf', shelfId: tier, x: i * 16.5, y: 0 }))).layout;
    const wider = { ...layout, settings: { ...layout.settings, gap: 2 } }; // 4 × 16.5 + 3 × 2 = 72"
    for (const how of ['left', 'center', 'right', 'spread'] as const) {
      const r = alignShelf(wider, tier, how);
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/need 72" with the 2" gap, but the shelf is 70" wide/);
      expect(r.layout).toBe(wider);
    }
  });

  it('with nothing to move the same layout comes back: an empty shelf, or one already lined up', () => {
    const empty = defaultLayout();
    const tier = empty.units[0].shelves[1].id;
    for (const how of ['left', 'center', 'right', 'spread'] as const) expect(must(alignShelf(empty, tier, how)).layout).toBe(empty);
    const { layout } = scattered();
    const id = layout.units[0].shelves[1].id;
    for (const how of ['left', 'center', 'right', 'spread'] as const) {
      const once = must(alignShelf(layout, id, how)).layout;
      expect(once).not.toBe(layout);
      expect(must(alignShelf(once, id, how)).layout).toBe(once);
    }
    expect(alignShelf(layout, 'no-such-shelf', 'left').ok).toBe(false);
  });
});
