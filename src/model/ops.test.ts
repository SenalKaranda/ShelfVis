import { describe, expect, it } from 'vitest';
import { defaultLayout } from './defaults';
import { addBin, addBinType, addItem, newItem, removalSummary, removeBinType, removeSelection, updateBinType } from './ops';
import { countBins, validateLayout } from './rules';
import type { Layout } from './types';

const T = { XL: 'bt-xl', L: 'bt-l', S: 'bt-s' };

function must<R extends { ok: boolean; layout: Layout; reason?: string }>(r: R): R {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}

/** XL ×2 and L ×1 on Unit 1 › Tier 3 with a custom item, XL ×1 on Unit 2 › Tier 3, and one XL and one S in holding. */
function stocked() {
  let layout = defaultLayout();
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
