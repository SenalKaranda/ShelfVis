import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, defaultLayout } from './defaults';
import { exportCSV, exportText, parseLayout, exportJSON, search } from './io';
import { addBin, addItem, alignShelf, applyDrop, duplicate, moveToShelf, newItem, nudge, removeSelection, updateItem } from './ops';
import { binsOf, itemsOf, isBin, isItem,
  autoPlace, columnDims, errorColumnIds, findBin, freeIntervals, freeWidth, locationCode, resolveDrop, stackHeight, structuralProblems, usableHeight, validateLayout,
  type DragPayload, type DropTarget,
} from './rules';
import { fourUnits, reopen, testRoom } from './testing';
import type { SizedLayout, Selection, Settings } from './types';

/** Resolve a drop at a target and apply it, as the drag controller does. */
const drop = (layout: SizedLayout, payload: DragPayload, target: DropTarget) => applyDrop(layout, payload, resolveDrop(layout, payload, target));

const T = { XL: 'bt-xl', L: 'bt-l', MW: 'bt-mw', MT: 'bt-mt', M: 'bt-m', S: 'bt-s', XS: 'bt-xs' };

/** The rules most of these tests are about: a ¼" gap between neighbours and ½" of headroom. (New layouts start with 0 and 0.) */
const SPACED: Settings = { ...DEFAULT_SETTINGS, gap: 0.25, headroom: 0.5 };

function setup(settings = SPACED) {
  const layout = { ...testRoom(), settings: { ...settings } };
  const unit = layout.units[0];
  const top = unit.shelves[0]; // open top, 24" clear
  const tier = unit.shelves[1]; // 70 x 22 x 17
  return { layout, top, tier };
}

/** Put `n` new bins of one type side by side on the floor of a shelf, starting at the left. */
function sideBySide(layout: SizedLayout, typeId: string, shelfId: string, n: number): SizedLayout {
  const w = layout.binTypes.find((t) => t.id === typeId)!.w;
  for (let i = 0; i < n; i++) {
    const r = drop(layout, { kind: 'new-bin', typeId }, { area: 'shelf', shelfId, x: i * (w + layout.settings.gap), y: 0 });
    if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
    layout = r.layout;
  }
  return layout;
}

const shelfOf = (layout: SizedLayout, shelfId: string) => layout.units.flatMap((u) => u.shelves).find((s) => s.id === shelfId)!;
/** What is on a shelf, left to right: "S×5" for a stack, "item" for a custom item. */
const row = (layout: SizedLayout, shelfId: string) =>
  [...shelfOf(layout, shelfId).columns].sort((a, b) => a.x - b.x).map((c) => (isBin(c.things[0]) ? `${binsOf(c)[0].typeId.slice(3).toUpperCase()}×${binsOf(c).length}` : 'item'));

function must<T extends { ok: boolean; layout: SizedLayout; reason?: string }>(r: T): T {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}

describe('defaults', () => {
  it('a new layout is one unit: 3 tiers under an open top', () => {
    const l = testRoom();
    expect(defaultLayout().units).toEqual([expect.objectContaining({ name: 'Unit 1' })]);
    expect(l.units).toHaveLength(1);
    const [u] = l.units;
    expect(u.name).toBe('Unit 1');
    expect(u.shelves.map((s) => s.code)).toEqual(['TOP', 'T3', 'T2', 'T1']);
    expect(u.shelves.map((s) => s.open)).toEqual([true, false, false, false]);
    expect(u.shelves[0]).toMatchObject({ w: 70, d: 22, h: 24 });
    expect(u.shelves[1]).toMatchObject({ w: 70, d: 22, h: 17 });
    expect(l.holding).toEqual([]);
    expect(validateLayout(l)).toEqual([]);
    // the layout itself holds no bin sizes: they are beside it
    expect('binTypes' in defaultLayout()).toBe(false);
  });

  it('a second unit copies the first, so a bigger room is a few clicks in Rack setup', () => {
    const l = fourUnits();
    expect(l.units.map((u) => u.name)).toEqual(['Unit 1', 'Unit 2', 'Unit 3', 'Unit 4']);
    for (const u of l.units) {
      expect(u.shelves.map((s) => s.code)).toEqual(['TOP', 'T3', 'T2', 'T1']);
      expect(u.shelves.map((s) => s.open)).toEqual([true, false, false, false]);
    }
    expect(new Set(l.units.flatMap((u) => u.shelves.map((s) => s.id))).size).toBe(16);
  });

  it('a new layout has no gap and no headroom: neighbours touch and a stack may fill the clear height', () => {
    let { layout, tier } = setup(DEFAULT_SETTINGS);
    expect(defaultLayout().settings).toMatchObject({ gap: 0, headroom: 0, snap: 0.25 });
    expect(usableHeight(layout, tier)).toBe(17);
    for (const x of [0, 30]) layout = must(drop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x, y: 0 })).layout;
    // dropped ½" short of the first one, it snaps flush against it: no gap is kept
    const beside = resolveDrop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 8.5, y: 0 });
    expect(beside).toMatchObject({ ok: true, mode: 'floor', x: 8 });
    expect(freeIntervals(layout, layout.units[0].shelves[1])).toEqual([[8, 30], [38, 70]]);
    expect(validateLayout(must(applyDrop(layout, { kind: 'new-bin', typeId: T.L }, beside)).layout)).toEqual([]);
    // 17" clear takes an item exactly 17" tall, and says so plainly when one is taller
    expect(addItem(layout, newItem({ label: 'Tower', w: 8, d: 18, h: 17 }), tier.id).ok).toBe(true);
    expect(addItem(layout, newItem({ label: 'Tower', w: 8, d: 18, h: 17.5 }), tier.id).reason).toBe('Too tall: "Tower" is 17.5" tall, this shelf allows 17".');
    expect(exportText(layout)).toContain('Rules: columns may touch, no headroom above stacks.');
  });
});

describe('floor placement', () => {
  it('auto-places things that cannot stack left to right with the gap', () => {
    let { layout, tier } = setup();
    for (const typeId of [T.XL, T.L, T.MW, T.MT]) layout = must(addBin(layout, typeId, tier.id)).layout;
    expect(layout.units[0].shelves[1].columns.map((c) => c.x)).toEqual([0, 16.75, 25, 36.25]);
    layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), tier.id)).layout;
    expect(layout.units[0].shelves[1].columns[4].x).toBe(47.5);
  });

  it('rejects anything that would hang off the shelf or overlap', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.XL, tier.id)).layout; // 0 .. 16.5
    // an L bin (8 wide) dropped within an inch of the XL's right edge snaps beside it, keeping the gap
    const r = resolveDrop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 16, y: 0 });
    expect(r).toMatchObject({ ok: true, x: 16.75 });
    expect(r.moves).toBeUndefined();
    // past the right end: pulled back inside
    expect(resolveDrop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 69, y: 0 })).toMatchObject({ ok: true, x: 62 });
    // a custom item wider than the shelf fits nowhere
    const plank = must(addItem(layout, newItem({ label: 'Plank', w: 72, d: 4, h: 1 }), null)).layout;
    const bad = resolveDrop(plank, { kind: 'column', columnId: plank.holding[0].id }, { area: 'shelf', shelfId: tier.id, x: 20, y: 0 });
    expect(bad.ok).toBe(false);
    expect(bad.reason).toMatch(/Too wide/);
  });

  it('refuses a custom item that is too deep or too tall', () => {
    const { layout, tier } = setup();
    expect(addItem(layout, newItem({ label: 'Monitor box', w: 26, d: 24, h: 16 }), tier.id).reason).toMatch(/Too deep/);
    expect(addItem(layout, newItem({ label: 'Tower', w: 8, d: 18, h: 17 }), tier.id).reason).toMatch(/Too tall/);
    // 16.5 fits exactly with 0.5 headroom
    expect(addItem(layout, newItem({ label: 'Tower', w: 8, d: 18, h: 16.5 }), tier.id).ok).toBe(true);
  });

  it('refuses when the shelf is full and reports the largest gap', () => {
    let { layout, tier } = setup();
    layout = sideBySide(layout, T.XL, tier.id, 4); // 4 × 16.5 + 3 × 0.25 = 66.75 → 3.25" left, less the gap
    const r = addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), tier.id);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/largest free space is 3"/);
  });
});

/** Click an ADD card with `sel` selected, as the app does: the new bin goes on the selected stack if it can. */
function click(layout: SizedLayout, typeId: string, shelfId: string, sel: Selection = null) {
  const prefer = sel?.kind === 'bin' ? findBin(layout, sel.binId)?.ref.column.id : sel?.kind === 'column' ? sel.columnId : null;
  return must(addBin(layout, typeId, shelfId, prefer));
}

describe('click-to-add and "Move to…" (auto-place)', () => {
  it('six S clicks on an empty tier make one stack, and a second column only at the height limit', () => {
    let { layout, tier } = setup(DEFAULT_SETTINGS); // 17" clear, S is 3" tall: five fit, six do not
    let sel: Selection = null;
    const seen: string[][] = [];
    for (let i = 0; i < 6; i++) {
      const r = click(layout, T.S, tier.id, sel);
      layout = r.layout;
      sel = r.select!; // each new bin is selected, as in the app
      seen.push(row(layout, tier.id));
    }
    expect(seen).toEqual([['S×1'], ['S×2'], ['S×3'], ['S×4'], ['S×5'], ['S×5', 'S×1']]);
    expect(shelfOf(layout, tier.id).columns.map((c) => c.x)).toEqual([0, 4]);
    expect(validateLayout(layout)).toEqual([]);
    // the new bin always lands on top
    const second = shelfOf(layout, tier.id).columns[1];
    expect(sel).toEqual({ kind: 'bin', binId: binsOf(second)[0].id });
  });

  it('prefers the selected stack, then the rightmost identical stack with room', () => {
    let { layout, tier } = setup();
    layout = sideBySide(layout, T.M, tier.id, 3); // three M columns; M is 5" tall, three fit under 16.5"
    const [a, b, c] = shelfOf(layout, tier.id).columns.map((col) => col.id);
    // nothing selected: the rightmost
    let r = click(layout, T.M, tier.id);
    expect(row(r.layout, tier.id)).toEqual(['M×1', 'M×1', 'M×2']);
    // a stack selected (as a column, or through one of its bins): that one
    r = click(r.layout, T.M, tier.id, { kind: 'column', columnId: a });
    expect(row(r.layout, tier.id)).toEqual(['M×2', 'M×1', 'M×2']);
    r = click(r.layout, T.M, tier.id, r.select);
    expect(row(r.layout, tier.id)).toEqual(['M×3', 'M×1', 'M×2']);
    expect(findBin(r.layout, (r.select as { binId: string }).binId)).toMatchObject({ binIndex: 2 });
    // the selected stack is full: the rightmost one that is not
    r = click(r.layout, T.M, tier.id, r.select);
    expect(row(r.layout, tier.id)).toEqual(['M×3', 'M×1', 'M×3']);
    r = click(r.layout, T.M, tier.id, { kind: 'column', columnId: c });
    expect(row(r.layout, tier.id)).toEqual(['M×3', 'M×2', 'M×3']);
    expect(b).toBe(shelfOf(r.layout, tier.id).columns[1].id);
  });

  it('ignores a selected stack of another type, and one on another shelf', () => {
    let { layout, tier, top } = setup();
    layout = sideBySide(layout, T.M, tier.id, 1);
    layout = must(addBin(layout, T.L, tier.id)).layout;
    layout = must(addBin(layout, T.M, top.id)).layout;
    const lStack = shelfOf(layout, tier.id).columns[1].id;
    const elsewhere = shelfOf(layout, top.id).columns[0].id;
    expect(row(click(layout, T.M, tier.id, { kind: 'column', columnId: lStack }).layout, tier.id)).toEqual(['M×2', 'L×1']);
    const r = click(layout, T.M, tier.id, { kind: 'column', columnId: elsewhere });
    expect(row(r.layout, tier.id)).toEqual(['M×2', 'L×1']);
    expect(row(r.layout, top.id)).toEqual(['M×1']);
  });

  it('starts a new column at the first free floor spot when no stack can take it', () => {
    let { layout, tier } = setup();
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.MT }, { area: 'shelf', shelfId: tier.id, x: 20, y: 0 })).layout;
    layout = must(addBin(layout, T.MT, tier.id)).layout; // 2 × 8 = 16 ≤ 16.5
    expect(row(layout, tier.id)).toEqual(['MT×2']);
    const r = must(addBin(layout, T.MT, tier.id)); // a third would be 24": new column, leftmost free spot
    expect(row(r.layout, tier.id)).toEqual(['MT×1', 'MT×2']);
    expect(shelfOf(r.layout, tier.id).columns.map((c) => c.x).sort((x, y) => x - y)).toEqual([0, 20]);
  });

  it('refuses, with the reason, when there is neither a stack nor floor for it', () => {
    let { layout, tier } = setup();
    layout = sideBySide(layout, T.XL, tier.id, 4);
    for (const c of shelfOf(layout, tier.id).columns) layout = must(drop(layout, { kind: 'new-bin', typeId: T.XL }, { area: 'shelf', shelfId: tier.id, x: c.x, y: 8 })).layout;
    expect(row(layout, tier.id)).toEqual(['XL×2', 'XL×2', 'XL×2', 'XL×2']);
    const r = addBin(layout, T.XL, tier.id);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('No room for XL bin on Unit 1 › Tier 3: largest free space is 3", needs 16.5", and no identical stack has room on top.');
    expect(r.layout).toBe(layout);
    // too deep for the shelf is said as such, not as "no room"
    const shallow = { ...layout, units: layout.units.map((u) => ({ ...u, shelves: u.shelves.map((s) => (s.id === tier.id ? { ...s, d: 5 } : s)) })) };
    expect(addBin(shallow, T.S, tier.id).reason).toMatch(/^Too deep: S bin is 7" deep, this shelf is 5" deep/);
  });

  it('"Move to…" and room-map drops: one bin goes on the rightmost identical stack; there is no selected stack to prefer', () => {
    let { layout, tier, top } = setup();
    layout = sideBySide(layout, T.M, tier.id, 2);
    layout = must(addBin(layout, T.M, top.id)).layout;
    const binId = binsOf(shelfOf(layout, top.id).columns[0])[0].id;
    const r = autoPlace(layout, { kind: 'bin', binId }, tier.id);
    expect(r).toMatchObject({ ok: true, mode: 'stack', targetColumnId: shelfOf(layout, tier.id).columns[1].id, index: 1 });
    const moved = must(moveToShelf(layout, { kind: 'bin', binId }, tier.id));
    expect(row(moved.layout, tier.id)).toEqual(['M×1', 'M×2']);
    expect(row(moved.layout, top.id)).toEqual([]);
    expect(moved.select).toEqual({ kind: 'bin', binId });
  });

  it('a bin leaving a stack is never "stacked" back onto the stack it came from', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.M, tier.id)).layout;
    layout = must(addBin(layout, T.M, tier.id)).layout;
    const stack = shelfOf(layout, tier.id).columns[0];
    expect(binsOf(stack)).toHaveLength(2);
    const r = autoPlace(layout, { kind: 'bin', binId: binsOf(stack)[1].id }, tier.id);
    expect(r).toMatchObject({ ok: true, mode: 'floor', x: 5.75 });
  });

  it('whole stacks and custom items go to the floor, even beside an identical stack with room', () => {
    let { layout, tier, top } = setup();
    layout = must(addBin(layout, T.S, tier.id)).layout;
    for (let i = 0; i < 2; i++) layout = must(addBin(layout, T.S, top.id)).layout;
    const stackId = shelfOf(layout, top.id).columns[0].id;
    const r = autoPlace(layout, { kind: 'column', columnId: stackId }, tier.id);
    expect(r).toMatchObject({ ok: true, mode: 'floor', x: 4.25 });
    layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), tier.id)).layout;
    expect(row(layout, tier.id)).toEqual(['S×1', 'item']);
  });

  it('a whole stack with no floor left still goes on an identical stack that has room for all of it', () => {
    let { layout, tier, top } = setup();
    layout = sideBySide(layout, T.XL, tier.id, 4);
    layout = must(addBin(layout, T.XL, top.id)).layout;
    const lone = shelfOf(layout, top.id).columns[0].id;
    // one XL selected as a whole stack is still one bin: stack first, on the rightmost
    expect(autoPlace(layout, { kind: 'column', columnId: lone }, tier.id)).toMatchObject({ ok: true, mode: 'stack', targetColumnId: shelfOf(layout, tier.id).columns[3].id });
    layout = must(addBin(layout, T.XL, top.id)).layout; // now a stack of two: 14" tall
    expect(autoPlace(layout, { kind: 'column', columnId: lone }, tier.id).ok).toBe(false); // 3 × 7 = 21" on any of them
    const xs = (shelfOf(layout, tier.id).columns[0]).id;
    layout = must(removeSelection(layout, { kind: 'column', columnId: xs })).layout;
    expect(autoPlace(layout, { kind: 'column', columnId: lone }, tier.id)).toMatchObject({ ok: true, mode: 'floor', x: 0 });
  });
});

describe('stacking', () => {
  it('stacks identical bins up to the height limit', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.MT, tier.id)).layout; // 8" tall
    const col = layout.units[0].shelves[1].columns[0];
    // 2 × 8 = 16 ≤ 16.5 ok
    const two = must(drop(layout, { kind: 'new-bin', typeId: T.MT }, { area: 'shelf', shelfId: tier.id, x: col.x, y: 9 }));
    // 3 × 8 = 24 > 16.5 refused
    const three = resolveDrop(two.layout, { kind: 'new-bin', typeId: T.MT }, { area: 'shelf', shelfId: tier.id, x: col.x, y: 17 });
    expect(three.ok).toBe(false);
    expect(three.reason).toMatch(/Too tall: 3 × MT = 24"/);
  });

  it('never stacks different bin types', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.XL, tier.id)).layout;
    const r = resolveDrop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 4, y: 7 });
    expect(r.mode).toBe('floor'); // never 'stack' on a different type
  });

  it('with "smaller things on larger ones" off, nothing goes on a custom item', () => {
    let { layout, tier } = setup({ ...SPACED, freeStack: false });
    layout = must(addItem(layout, newItem({ label: 'Bag', w: 20, d: 15, h: 6 }), tier.id)).layout;
    const bag = layout.units[0].shelves[1].columns[0];
    // dropped "on top of" the bag, a bin lands on the shelf and the bag slides over instead
    const r = resolveDrop(layout, { kind: 'new-bin', typeId: T.S }, { area: 'shelf', shelfId: tier.id, x: 8, y: 7 });
    expect(r).toMatchObject({ ok: true, mode: 'floor', x: 8, moves: [{ columnId: bag.id, x: 12.25 }] });
    // with nowhere for the bag to go, it is refused, and the reason says nothing sits on an item
    const wide = must(updateItem(layout, itemsOf(bag)[0].id, { w: 68 })).layout;
    const full = resolveDrop(wide, { kind: 'new-bin', typeId: T.S }, { area: 'shelf', shelfId: tier.id, x: 8, y: 7 });
    expect(full.ok).toBe(false);
    expect(full.reason).toBe('This layout does not put smaller things on larger ones (Setup → Placement rules). No room to push things aside: S bin needs 4", and only 1.75" is free on this shelf.');
    // with the rule on (as layouts start), the bin simply goes on the bag: it is smaller both ways
    expect(resolveDrop({ ...layout, settings: SPACED }, { kind: 'new-bin', typeId: T.S }, { area: 'shelf', shelfId: tier.id, x: 8, y: 7 })).toMatchObject({ ok: true, mode: 'stack', targetColumnId: bag.id, index: 1 });
  });

  it('never puts a custom item on open bins', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.XL, tier.id)).layout;
    layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), null)).layout;
    const r = resolveDrop(layout, { kind: 'column', columnId: layout.holding[0].id }, { area: 'shelf', shelfId: tier.id, x: 1, y: 8 });
    // on the shelf, snapped to its left end; the XL slides over
    expect(r).toMatchObject({ ok: true, mode: 'floor', x: 0, moves: [{ columnId: layout.units[0].shelves[1].columns[0].id, x: 14.25 }] });
    // with the shelf full of bins there is nowhere to push them, and aimed at the top of the stack, the reason says items do not go on bins
    const full = sideBySide(layout, T.XL, tier.id, 4); // the first lands on the XL already there; the row is four wide
    expect(resolveDrop(full, { kind: 'column', columnId: full.holding[0].id }, { area: 'shelf', shelfId: tier.id, x: 1, y: 13 }).reason).toBe(
      'The XL bin has an open top: only XL bins go on it. No room to push things aside: "Laptop" needs 14", and only 3" is free on this shelf.',
    );
    // aimed lower, at the side of the stack, it was never going on top: only the room is spoken of
    expect(resolveDrop(full, { kind: 'column', columnId: full.holding[0].id }, { area: 'shelf', shelfId: tier.id, x: 1, y: 8 }).reason).toBe(
      'No room to push things aside: "Laptop" needs 14", and only 3" is free on this shelf.',
    );
    // and where smaller things do not go on larger ones at all, that is the reason
    const strict = { ...full, settings: { ...full.settings, freeStack: false } };
    expect(resolveDrop(strict, { kind: 'column', columnId: full.holding[0].id }, { area: 'shelf', shelfId: tier.id, x: 1, y: 13 }).reason).toBe(
      'This layout does not put smaller things on larger ones (Setup → Placement rules). No room to push things aside: "Laptop" needs 14", and only 3" is free on this shelf.',
    );
  });

  it('honours stack overlap (nesting) in stack height', () => {
    expect(stackHeight({ h: 5, overlap: 0 }, 3)).toBe(15);
    expect(stackHeight({ h: 5, overlap: 0.5 }, 3)).toBe(14);
  });

  it('moves a single bin out of a stack, leaving the rest', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.S, tier.id)).layout;
    const colId = layout.units[0].shelves[1].columns[0].id;
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.S }, { area: 'shelf', shelfId: tier.id, x: 0, y: 3 })).layout;
    const stack = layout.units[0].shelves[1].columns[0];
    expect(binsOf(stack)).toHaveLength(2);
    const topBin = binsOf(stack)[1].id;
    layout = must(drop(layout, { kind: 'bin', binId: topBin }, { area: 'shelf', shelfId: tier.id, x: 30, y: 0 })).layout;
    const cols = layout.units[0].shelves[1].columns;
    expect(cols).toHaveLength(2);
    expect(cols.find((c) => c.id === colId)!.things).toHaveLength(1);
  });

  it('a small drag of a lone bin repositions it instead of "stacking it on itself"', () => {
    let { layout, tier } = setup();
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.MT }, { area: 'shelf', shelfId: tier.id, x: 20, y: 0 })).layout;
    const col = layout.units[0].shelves[1].columns[0];
    const binId = binsOf(col)[0].id;
    // 3" to the right: the ghost centre is still over the bin's old footprint (11" wide)
    const r = resolveDrop(layout, { kind: 'bin', binId }, { area: 'shelf', shelfId: tier.id, x: 23, y: 1 });
    expect(r).toMatchObject({ ok: true, mode: 'floor', x: 23 });
    const after = must(applyDrop(layout, { kind: 'bin', binId }, r));
    const cols = after.layout.units[0].shelves[1].columns;
    expect(cols).toHaveLength(1);
    expect(cols[0]).toMatchObject({ id: col.id, x: 23 }); // same column, new position
    expect(cols[0].things[0].id).toBe(binId);
    expect(after.select).toEqual({ kind: 'bin', binId });
  });

  it('dropping a lone bin on its exact current spot is a no-op, not a deletion', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.S, tier.id)).layout;
    const binId = binsOf(layout.units[0].shelves[1].columns[0])[0].id;
    const r = must(drop(layout, { kind: 'bin', binId }, { area: 'shelf', shelfId: tier.id, x: 0, y: 1 }));
    expect(r.layout).toBe(layout); // untouched: no undo step
    expect(r.select).toEqual({ kind: 'bin', binId });
    // same for a whole stack dragged back onto its own position
    const colId = layout.units[0].shelves[1].columns[0].id;
    expect(must(drop(layout, { kind: 'column', columnId: colId }, { area: 'shelf', shelfId: tier.id, x: 0.1, y: 0 })).layout).toBe(layout);
  });

  it('still reorders a bin inside its own stack, and leaves it alone at the same level', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.S, tier.id)).layout;
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.S }, { area: 'shelf', shelfId: tier.id, x: 0, y: 3 })).layout;
    const [bottom, top] = binsOf(layout.units[0].shelves[1].columns[0]).map((b) => b.id);
    const swapped = must(drop(layout, { kind: 'bin', binId: bottom }, { area: 'shelf', shelfId: tier.id, x: 0, y: 4 }));
    expect(binsOf(swapped.layout.units[0].shelves[1].columns[0]).map((b) => b.id)).toEqual([top, bottom]);
    expect(must(drop(layout, { kind: 'bin', binId: bottom }, { area: 'shelf', shelfId: tier.id, x: 0, y: 0 })).layout).toBe(layout);
  });

  it('moves whole stacks between shelves and refuses when too tall there', () => {
    let { layout, tier, top } = setup();
    layout = must(addBin(layout, T.XS, top.id)).layout;
    const colId = layout.units[0].shelves[0].columns[0].id;
    // grow to 7 XS = 21" on the 24" open top (23.5 usable)
    for (let i = 0; i < 6; i++) layout = must(drop(layout, { kind: 'new-bin', typeId: T.XS }, { area: 'shelf', shelfId: top.id, x: 0, y: 30 })).layout;
    expect(binsOf(layout.units[0].shelves[0].columns[0])).toHaveLength(7);
    const r = resolveDrop(layout, { kind: 'column', columnId: colId }, { area: 'shelf', shelfId: tier.id, x: 10, y: 0 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Too tall/);
    // ...but the holding area always accepts it
    const h = must(drop(layout, { kind: 'column', columnId: colId }, { area: 'holding' }));
    expect(h.layout.holding).toHaveLength(1);
    expect(h.layout.units[0].shelves[0].columns).toHaveLength(0);
  });
});


/** A shelf holding the given things, by bin-type id and left edge. No gap rule unless asked for. */
function shelfWith(things: Array<[typeId: string, x: number]>, settings = DEFAULT_SETTINGS) {
  let { layout, tier } = setup(settings);
  const ids: string[] = [];
  for (const [typeId, x] of things) {
    const r = must(applyDrop(layout, { kind: 'new-bin', typeId }, { ok: true, mode: 'floor', shelfId: tier.id, x }));
    layout = r.layout;
    ids.push(findBin(layout, (r.select as { binId: string }).binId)!.ref.column.id);
  }
  expect(validateLayout(layout)).toEqual([]);
  return { layout, tier, ids };
}
const at = (shelfId: string, x: number, y = 0): DropTarget => ({ area: 'shelf', shelfId, x, y });
const newL: DragPayload = { kind: 'new-bin', typeId: T.L }; // 8" wide
/** Left edges on the tier, by column id. */
const leftEdges = (layout: SizedLayout, shelfId: string) => Object.fromEntries(shelfOf(layout, shelfId).columns.map((c) => [c.id, c.x]));

describe('dropping on an occupied spot shoves the neighbours', () => {
  it('right push: a neighbour whose centre is right of the drop slides right, just far enough', () => {
    const { layout, tier, ids: [mt] } = shelfWith([[T.MT, 20]]); // MT is 11" wide: 20–31
    const r = resolveDrop(layout, newL, at(tier.id, 20.5));
    expect(r).toMatchObject({ ok: true, mode: 'floor', x: 20.5, moves: [{ columnId: mt, x: 28.5 }] });
    const after = must(applyDrop(layout, newL, r));
    expect(leftEdges(after.layout, tier.id)).toMatchObject({ [mt]: 28.5 });
    expect(row(after.layout, tier.id)).toEqual(['L×1', 'MT×1']);
    expect(validateLayout(after.layout)).toEqual([]);
  });

  it('left push: a neighbour whose centre is left of the drop slides left', () => {
    const { layout, tier, ids: [mt] } = shelfWith([[T.MT, 20]]);
    const r = resolveDrop(layout, newL, at(tier.id, 24));
    expect(r).toMatchObject({ ok: true, x: 24, moves: [{ columnId: mt, x: 13 }] });
    expect(row(must(applyDrop(layout, newL, r)).layout, tier.id)).toEqual(['MT×1', 'L×1']);
  });

  it('pushes both ways when dropped between two things', () => {
    const { layout, tier, ids: [a, b] } = shelfWith([[T.MT, 20], [T.MW, 31]]); // 20–31, 31–42
    const r = resolveDrop(layout, newL, at(tier.id, 27.5)); // 27.5–35.5 straddles both
    expect(r).toMatchObject({ ok: true, x: 27.5 });
    expect(r.moves).toEqual(expect.arrayContaining([{ columnId: a, x: 16.5 }, { columnId: b, x: 35.5 }]));
    expect(r.moves).toHaveLength(2);
  });

  it('cascade: a pushed neighbour pushes the next one, and things out of reach stay put', () => {
    const { layout, tier, ids: [mt, mw, m, far] } = shelfWith([[T.MT, 20], [T.MW, 31], [T.M, 45], [T.S, 60]]);
    const r = resolveDrop(layout, newL, at(tier.id, 20.5)); // MT → 28.5, MW → 39.5–50.5, so M → 50.5–56; S at 60 is clear of that
    expect(r).toMatchObject({ ok: true, x: 20.5 });
    expect(r.moves).toEqual([{ columnId: mt, x: 28.5 }, { columnId: mw, x: 39.5 }, { columnId: m, x: 50.5 }]);
    const after = must(applyDrop(layout, newL, r)).layout;
    expect(leftEdges(after, tier.id)).toMatchObject({ [mt]: 28.5, [mw]: 39.5, [m]: 50.5, [far]: 60 });
    expect(row(after, tier.id)).toEqual(['L×1', 'MT×1', 'MW×1', 'M×1', 'S×1']); // the order never changes
    expect(validateLayout(after)).toEqual([]);
  });

  it('moves a neighbour only as far as needed, not all the way to the next one', () => {
    const { layout, tier, ids: [mt] } = shelfWith([[T.MT, 20], [T.MW, 45]]);
    const r = resolveDrop(layout, newL, at(tier.id, 18)); // 18–26: MT has to clear 26
    expect(r.moves).toEqual([{ columnId: mt, x: 26 }]);
  });

  it('edge bounce: when the neighbours run into the end of the shelf, the push goes the other way', () => {
    // MT against the right end (59–70). Dropped on its left half, the L cannot push it right…
    const { layout, tier, ids: [mw, mt] } = shelfWith([[T.MW, 45], [T.MT, 59]]);
    const r = resolveDrop(layout, newL, at(tier.id, 58));
    // …so it gives way to 51–59, and that pushes the MW (45–56) left instead
    expect(r).toMatchObject({ ok: true, x: 51, moves: [{ columnId: mw, x: 40 }] });
    const after = must(applyDrop(layout, newL, r)).layout;
    expect(leftEdges(after, tier.id)).toMatchObject({ [mw]: 40, [mt]: 59 });
    expect(validateLayout(after)).toEqual([]);

    // the same at the left end: an XL at 0–16.5 cannot go left, so the L lands beside it and nothing moves
    const { layout: l2, tier: t2 } = shelfWith([[T.XL, 0]]);
    const left = resolveDrop(l2, newL, at(t2.id, 10));
    expect(left).toMatchObject({ ok: true, x: 16.5 });
    expect(left.moves).toBeUndefined();
  });

  it('a cascade that reaches the end of the shelf packs that side and pushes the rest the other way', () => {
    const { layout, tier, ids: [s, mt, xl] } = shelfWith([[T.S, 32], [T.MT, 42.5], [T.XL, 53.5]]); // S 32–36, MT 42.5–53.5, XL 53.5–70
    const r = resolveDrop(layout, newL, at(tier.id, 40)); // 40–48: MT and XL are right of it and have nowhere to go
    expect(r).toMatchObject({ ok: true, x: 34.5 }); // so it lands at 34.5–42.5, which nudges the S out of 34.5–36
    expect(r.moves).toEqual([{ columnId: s, x: 30.5 }]);
    expect(leftEdges(must(applyDrop(layout, newL, r)).layout, tier.id)).toMatchObject({ [s]: 30.5, [mt]: 42.5, [xl]: 53.5 });
  });

  it('refusal: when everything cannot fit side by side it says how much is needed and how much is free', () => {
    let { layout, tier } = setup(DEFAULT_SETTINGS);
    layout = sideBySide(layout, T.XL, tier.id, 4); // 66" of 70"
    const r = resolveDrop(layout, { kind: 'new-bin', typeId: T.MT }, at(tier.id, 20));
    expect(r.ok).toBe(false);
    expect(r.moves).toBeUndefined();
    expect(r.reason).toBe('No room to push things aside: MT bin needs 11", and only 4" is free on this shelf.');
    // aimed at the top of the XL it is over, the reason first says why it does not go on it
    expect(resolveDrop(layout, { kind: 'new-bin', typeId: T.MT }, at(tier.id, 20, 6)).reason).toBe(
      'The XL bin has an open top: only XL bins go on it. No room to push things aside: MT bin needs 11", and only 4" is free on this shelf.',
    );
    // the older wording, where smaller things do not go on larger ones at all
    expect(resolveDrop({ ...layout, settings: { ...DEFAULT_SETTINGS, freeStack: false } }, { kind: 'new-bin', typeId: T.MT }, at(tier.id, 20, 6)).reason).toBe(
      'Bins only stack on identical bins: MT can\'t go on XL. No room to push things aside: MT bin needs 11", and only 4" is free on this shelf.',
    );
    const refused = applyDrop(layout, { kind: 'new-bin', typeId: T.MT }, r);
    expect(refused.ok).toBe(false);
    expect(refused.layout).toBe(layout);
    // something that does fit in what is free is let in, and everything else packs up to make the room
    const s = resolveDrop(layout, { kind: 'new-bin', typeId: T.S }, at(tier.id, 20));
    expect(s.ok).toBe(true);
    expect(validateLayout(must(applyDrop(layout, { kind: 'new-bin', typeId: T.S }, s)).layout)).toEqual([]);
  });

  it('gap respected: pushed neighbours end up a gap away, and one that is merely too close is pushed too', () => {
    const { layout, tier, ids: [mt, mw] } = shelfWith([[T.MT, 20], [T.MW, 31.25]], SPACED); // a ¼" gap rule
    const r = resolveDrop(layout, newL, at(tier.id, 20.5));
    expect(r).toMatchObject({ ok: true, x: 20.5 });
    expect(r.moves).toEqual([{ columnId: mt, x: 28.75 }, { columnId: mw, x: 40 }]);
    const after = must(applyDrop(layout, newL, r)).layout;
    expect(validateLayout(after)).toEqual([]);
    expect(freeIntervals(after, shelfOf(after, tier.id))).toEqual([[0, 20.25], [51.25, 70]]);
    // the refusal counts the gaps as well: 4 XL need 66.75" with three gaps, plus one more for the newcomer
    const fresh = setup();
    const full = sideBySide(fresh.layout, T.XL, fresh.tier.id, 4);
    expect(resolveDrop(full, { kind: 'new-bin', typeId: T.S }, at(fresh.tier.id, 20)).reason).toMatch(/S bin needs 4", and only 3" is free on this shelf\.$/);
  });

  it('a neighbour’s edge within an inch still wins: it snaps beside that one and pushes only the other', () => {
    const { layout, tier, ids: [, mw] } = shelfWith([[T.MT, 20], [T.MW, 34]]); // a 3" slot at 31–34
    const r = resolveDrop(layout, newL, at(tier.id, 30.5)); // ½" into the MT: snap to 31, push the MW
    expect(r).toMatchObject({ ok: true, x: 31 });
    expect(r.moves).toEqual([{ columnId: mw, x: 39 }]);
  });

  it('the vacated source column is excluded: a stack is not pushed by itself, only by what it lands on', () => {
    const { layout, tier, ids: [mt, l] } = shelfWith([[T.MT, 20], [T.L, 31]]);
    // moved 2" over its own old footprint: nothing is in the way
    const self = resolveDrop(layout, { kind: 'column', columnId: mt }, at(tier.id, 18));
    expect(self).toMatchObject({ ok: true, mode: 'floor', x: 18 });
    expect(self.moves).toBeUndefined();
    // moved onto the L next door: only the L moves, and the stack's own spot counts as free
    const onto = resolveDrop(layout, { kind: 'column', columnId: mt }, at(tier.id, 28)); // 28–39 over 31–39
    expect(onto).toMatchObject({ ok: true, x: 28, moves: [{ columnId: l, x: 39 }] });
    const after = must(applyDrop(layout, { kind: 'column', columnId: mt }, onto));
    expect(leftEdges(after.layout, tier.id)).toEqual({ [mt]: 28, [l]: 39 });
    expect(after.select).toEqual({ kind: 'bin', binId: (shelfOf(after.layout, tier.id).columns.find((c) => c.id === mt)!).things[0].id });
    // a lone bin is its column: the same holds for it
    const binId = binsOf(shelfOf(layout, tier.id).columns[0])[0].id;
    expect(resolveDrop(layout, { kind: 'bin', binId }, at(tier.id, 28))).toMatchObject({ ok: true, x: 28, moves: [{ columnId: l, x: 39 }] });
    // one bin lifted off a taller stack leaves the stack behind, so that stack can be pushed
    const two = must(drop(layout, { kind: 'new-bin', typeId: T.MT }, at(tier.id, 20, 9))).layout;
    const topBin = (shelfOf(two, tier.id).columns.find((c) => c.id === mt)!).things[1].id;
    expect(resolveDrop(two, { kind: 'bin', binId: topBin }, at(tier.id, 5))).toMatchObject({ ok: true, mode: 'floor', x: 5 });
    const pushOwn = resolveDrop(two, { kind: 'bin', binId: topBin }, at(tier.id, 10.5)); // 10.5–21.5, centre left of the stack it left
    expect(pushOwn).toMatchObject({ ok: true, mode: 'floor', x: 10.5 });
    expect(pushOwn.moves).toEqual([{ columnId: mt, x: 21.5 }, { columnId: l, x: 32.5 }]);
  });

  it('stack mode still wins: centred over an identical stack it goes on top and nothing is pushed', () => {
    const { layout, tier, ids: [mt, l] } = shelfWith([[T.MT, 20], [T.L, 31]]);
    const onTop = resolveDrop(layout, { kind: 'new-bin', typeId: T.MT }, at(tier.id, 22, 9));
    expect(onTop).toMatchObject({ ok: true, mode: 'stack', targetColumnId: mt, index: 1 });
    expect(onTop.moves).toBeUndefined();
    // a stack that is already full refuses; it does not turn into a shove
    const two = must(applyDrop(layout, { kind: 'new-bin', typeId: T.MT }, onTop)).layout;
    const third = resolveDrop(two, { kind: 'new-bin', typeId: T.MT }, at(tier.id, 22, 17));
    expect(third).toMatchObject({ ok: false, mode: 'stack' });
    expect(third.reason).toBe('Too tall: 3 × MT = 24", this shelf allows 17".');
    // the same bin with its centre over the L (not identical) is a shove: 28–39 pushes the L right and the MT left
    const beside = resolveDrop(layout, { kind: 'new-bin', typeId: T.MT }, at(tier.id, 28, 9)); // centre 33.5, over the L
    expect(beside).toMatchObject({ ok: true, mode: 'floor', x: 28 });
    expect(beside.moves).toEqual([{ columnId: l, x: 39 }, { columnId: mt, x: 17 }]);
  });

  it('is one change: the drop and the pushes land together, and the layout before is untouched for undo', () => {
    const { layout, tier, ids: [mt, mw] } = shelfWith([[T.MT, 20], [T.MW, 31]]);
    const before = structuredClone(layout);
    const r = must(applyDrop(layout, newL, resolveDrop(layout, newL, at(tier.id, 20.5))));
    expect(layout).toEqual(before);
    expect(r.layout).not.toBe(layout);
    expect(leftEdges(r.layout, tier.id)).toMatchObject({ [mt]: 28.5, [mw]: 39.5 });
    expect(shelfOf(r.layout, tier.id).columns).toHaveLength(3);
    // a result naming a column that is no longer there is refused whole: nothing half-applied
    const stale = applyDrop(layout, newL, { ok: true, mode: 'floor', shelfId: tier.id, x: 20.5, moves: [{ columnId: mt, x: 28.5 }, { columnId: 'c-gone', x: 39.5 }] });
    expect(stale.ok).toBe(false);
    expect(stale.layout).toBe(layout);
  });

  it('room-map drops and "Move to…" do not shove: auto-place only takes free floor or a stack', () => {
    let { layout, tier, top } = setup(DEFAULT_SETTINGS);
    layout = sideBySide(layout, T.XL, tier.id, 4);
    layout = must(addBin(layout, T.S, top.id)).layout;
    const binId = binsOf(shelfOf(layout, top.id).columns[0])[0].id;
    expect(autoPlace(layout, { kind: 'bin', binId }, tier.id)).toMatchObject({ ok: true, mode: 'floor', x: 66 });
    layout = must(addBin(layout, T.L, top.id)).layout; // 8" wide: only 4" is free in one piece
    const l = shelfOf(layout, top.id).columns[1].id;
    const r = autoPlace(layout, { kind: 'column', columnId: l }, tier.id);
    expect(r.ok).toBe(false);
    expect(r.moves).toBeUndefined();
  });
});

describe('editing & validation', () => {
  it('flags conflicts created by changing a bin type size', () => {
    let { layout, tier } = setup();
    layout = sideBySide(layout, T.XL, tier.id, 4);
    expect(validateLayout(layout).filter((p) => p.level === 'error')).toHaveLength(0);
    const bigger = { ...layout, binTypes: layout.binTypes.map((t) => (t.id === T.XL ? { ...t, w: 17.5 } : t)) };
    const errors = validateLayout(bigger).filter((p) => p.level === 'error');
    expect(errors.length).toBeGreaterThan(0);
  });

  it('warns when the plan uses more bins than owned', () => {
    let { layout, tier } = setup();
    layout = { ...layout, binTypes: layout.binTypes.map((t) => (t.id === T.S ? { ...t, owned: 1 } : t)) };
    layout = must(addBin(layout, T.S, tier.id)).layout;
    layout = must(addBin(layout, T.S, tier.id)).layout;
    expect(validateLayout(layout).some((p) => p.level === 'warning' && /need 1 more/.test(p.message))).toBe(true);
  });

  it('refuses resizing a placed item into a neighbour', () => {
    let { layout, tier } = setup();
    layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), tier.id)).layout;
    layout = must(addBin(layout, T.XL, tier.id)).layout;
    const itemCol = layout.units[0].shelves[1].columns.find((c) => isItem(c.things[0]))!;
    expect(updateItem(layout, itemsOf(itemCol)[0].id, { w: 20 })).toMatchObject({ ok: false, reason: expect.stringMatching(/^Overlaps the XL bin/) });
    expect(updateItem(layout, itemsOf(itemCol)[0].id, { label: 'Work laptop' }).ok).toBe(true);
    expect(updateItem(layout, 'no-such-item', { label: 'x' }).ok).toBe(false);
  });

  it('nudges within limits only', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.XL, tier.id)).layout;
    const id = layout.units[0].shelves[1].columns[0].id;
    expect(nudge(layout, id, -1).reason).toBe('It is at the left end of the shelf already.');
    expect(nudge(layout, id, 1).ok).toBe(true);
    // a nudge never pushes a neighbour: it is refused, and nothing moves
    layout = must(addBin(layout, T.L, tier.id)).layout; // at 16.75, a gap away
    const blocked = nudge(layout, id, 0.25);
    expect(blocked.ok).toBe(false);
    // it says which way it cannot go, what is in the way, and why
    expect(blocked.reason).toBe('Can\'t go further right: the L bin is right beside it (a 0.25" gap is kept).');
    expect(nudge(layout, id, 1).reason).toBe('Can\'t go further right: the L bin is right beside it (a 0.25" gap is kept).');
    expect(blocked.layout).toBe(layout);
  });

  it('compacts a shelf to the left', () => {
    let { layout, tier } = setup();
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.M }, { area: 'shelf', shelfId: tier.id, x: 30, y: 0 })).layout;
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 50, y: 0 })).layout;
    layout = must(alignShelf(layout, tier.id, 'left')).layout;
    const xs = layout.units[0].shelves[1].columns.map((c) => c.x).sort((a, b) => a - b);
    expect(xs).toEqual([0, 5.75]);
    // already compact: nothing to do, so the same layout comes back
    expect(must(alignShelf(layout, tier.id, 'left')).layout).toBe(layout);
  });

  it('refuses to compact when the row would run past the shelf edge', () => {
    let { layout, tier } = setup();
    layout = sideBySide(layout, T.XL, tier.id, 4); // 66.75" of 70"
    const wider = { ...layout, settings: { ...layout.settings, gap: 2 } }; // now needs 4 × 16.5 + 3 × 2 = 72"
    const r = alignShelf(wider, tier.id, 'left');
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/need 72" with the 2" gap, but the shelf is 70" wide/);
    expect(r.layout).toBe(wider);
    expect(r.layout.units[0].shelves[1].columns.map((c) => c.x)).toEqual([0, 16.75, 33.5, 50.25]);
  });

  it('flags and counts every offending column, even when the message is identical', () => {
    let { layout, tier } = setup();
    layout = sideBySide(layout, T.L, tier.id, 2);
    for (const c of layout.units[0].shelves[1].columns)
      layout = must(drop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: c.x, y: 8 })).layout;
    expect(validateLayout(layout)).toHaveLength(0);
    // two identical "L stack ×2" columns (14" tall) on a shelf that is now only 10" clear
    const lower = { ...layout, units: layout.units.map((u, i) => (i ? u : { ...u, shelves: u.shelves.map((s) => (s.id === tier.id ? { ...s, h: 10 } : s)) })) };
    const errors = validateLayout(lower).filter((p) => p.level === 'error');
    expect(errors).toHaveLength(2);
    expect(errors.map((p) => p.message)).toEqual([
      'Unit 1 › Tier 3, column 1: Too tall: L stack ×2 is 14" tall, this shelf allows 9.5" (10" clear − 0.5" headroom).',
      'Unit 1 › Tier 3, column 2: Too tall: L stack ×2 is 14" tall, this shelf allows 9.5" (10" clear − 0.5" headroom).',
    ]);
    expect(errorColumnIds(errors).size).toBe(2);
  });

  it('never reports a negative height allowance', () => {
    const { layout, tier } = setup();
    const silly = { ...layout, settings: { ...layout.settings, headroom: 30 } };
    expect(usableHeight(silly, tier)).toBe(0);
    const r = addBin(silly, T.XS, tier.id);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/this shelf allows 0"/);
    expect(r.reason).not.toMatch(/-\d/);
  });

  it('reports overlap ≥ height and headroom ≥ shortest shelf as problems', () => {
    const { layout } = setup();
    expect(structuralProblems(layout)).toEqual([]);
    const bad = {
      ...layout,
      settings: { ...layout.settings, headroom: 17 },
      binTypes: layout.binTypes.map((t) => (t.id === T.S ? { ...t, overlap: 3 } : t)),
    };
    const msgs = structuralProblems(bad);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatch(/^S: stack overlap \(3"\) must be less than the bin height \(3"\)/);
    expect(msgs[1]).toMatch(/^Headroom \(17"\) must be less than the shortest shelf: Unit 1 › Tier 3 is 17" clear/);
    expect(validateLayout(bad).filter((p) => p.level === 'error').map((p) => p.message)).toEqual(msgs);
  });

  it('has one definition of free width: what is left after the gaps', () => {
    let { layout, tier } = setup();
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 10, y: 0 })).layout;
    // [0, 9.75] + [18.25, 70] = 61.5, not 70 − 8 = 62
    expect(freeWidth(layout, layout.units[0].shelves[1])).toBe(61.5);
    const text = exportText(layout);
    expect(text).toContain('free width: 61.5" (largest space 51.75")');
    expect(text).toContain('Rules: 0.25" gap between columns, 0.5" headroom above stacks.');
  });

  it('duplicates a bin onto its own stack when there is room', () => {
    let { layout, tier } = setup();
    const r = must(addBin(layout, T.M, tier.id));
    layout = r.layout;
    const d = must(duplicate(layout, r.select!));
    expect(binsOf(d.layout.units[0].shelves[1].columns[0])).toHaveLength(2);
  });

  it('duplicates onto the selected stack, never onto another stack of the same bin; a stack chosen whole gets a copy beside it', () => {
    let { layout, tier } = setup();
    const w = layout.binTypes.find((t) => t.id === T.M)!.w;
    const gap = layout.settings.gap;
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.M }, { area: 'shelf', shelfId: tier.id, x: 0, y: 0 })).layout;
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.M }, { area: 'shelf', shelfId: tier.id, x: 40, y: 0 })).layout;
    const [left, right] = [...shelfOf(layout, tier.id).columns].sort((a, b) => a.x - b.x);
    layout = must(addBin(layout, T.M, tier.id, right.id)).layout;
    /** Each column on Tier 3, left to right: where it stands and how many bins it holds. */
    const shape = (l: SizedLayout) => [...shelfOf(l, tier.id).columns].sort((a, b) => a.x - b.x).map((c) => [c.x, binsOf(c).length]);
    expect(shape(layout)).toEqual([[0, 1], [40, 2]]);
    // the lone bin on the left: onto its own stack, not onto the stack on the right that was made last
    let r = must(duplicate(layout, { kind: 'bin', binId: left.things[0].id }));
    expect(shape(r.layout)).toEqual([[0, 2], [40, 2]]);
    // its column, chosen whole (Shift): a stack of one beside it
    r = must(duplicate(layout, { kind: 'column', columnId: left.id }));
    expect(shape(r.layout)).toEqual([[0, 1], [w + gap, 1], [40, 2]]);
    expect(r.select).toEqual({ kind: 'column', columnId: shelfOf(r.layout, tier.id).columns.find((c) => c.x === w + gap)!.id });
    // the stack on the right, whole: beside it, on its right where there is room
    r = must(duplicate(layout, { kind: 'column', columnId: right.id }));
    expect(shape(r.layout)).toEqual([[0, 1], [40, 2], [40 + w + gap, 2]]);
    // with no room on its right, on its left: the nearest free spot
    r = must(duplicate(must(nudge(layout, right.id, 70 - w - 40)).layout, { kind: 'column', columnId: right.id }));
    expect(shape(r.layout)).toEqual([[0, 1], [70 - 2 * w - gap, 2], [70 - w, 2]]);
    // a stack in the back row: its copy goes beside it in that row, not in front of it
    const back = structuredClone(layout);
    shelfOf(back, tier.id).columns.find((c) => c.id === left.id)!.z = 10;
    r = must(duplicate(back, { kind: 'column', columnId: left.id }));
    expect([...shelfOf(r.layout, tier.id).columns].sort((a, b) => a.x - b.x).map((c) => [c.x, c.z])).toEqual([[0, 10], [w + gap, 10], [40, 0]]);
  });

  it('removes a bin and drops the empty stack', () => {
    let { layout, tier } = setup();
    const r = must(addBin(layout, T.M, tier.id));
    const after = must(removeSelection(r.layout, r.select!));
    expect(after.layout.units[0].shelves[1].columns).toHaveLength(0);
  });

  it('computes free intervals honouring the gap', () => {
    let { layout, tier } = setup();
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 10, y: 0 })).layout;
    expect(freeIntervals(layout, layout.units[0].shelves[1])).toEqual([[0, 9.75], [18.25, 70]]);
  });

  it('auto-place reports why it failed', () => {
    const { layout, tier } = setup();
    const big = addItem(layout, newItem({ w: 80, d: 10, h: 2 }), null);
    const col = big.layout.holding[0];
    const r = autoPlace(big.layout, { kind: 'column', columnId: col.id }, tier.id);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Too wide/);
    expect(applyDrop(big.layout, { kind: 'column', columnId: col.id }, r).ok).toBe(false);
  });
});

/** A layout with one labelled bin and one custom item, both holding text a spreadsheet could misread. */
function sample() {
  let { layout, tier } = setup();
  const r = must(addBin(layout, T.XL, tier.id));
  layout = r.layout;
  const binId = (r.select as { binId: string }).binId;
  const col = layout.units[0].shelves[1].columns[0];
  col.things[0] = { ...col.things[0], label: 'Cables, misc', contents: 'HDMI\n=SUM(A1)', notes: 'he said "hi"' };
  layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1, notes: '=1+1' }), tier.id)).layout;
  return { layout, binId };
}

describe('import / export', () => {

  it('round-trips JSON', () => {
    const { layout } = sample();
    const back = reopen(exportJSON(layout));
    expect(back.units[0].shelves[1].columns).toEqual(layout.units[0].shelves[1].columns);
    // the file carries the sizes it uses, and only those
    expect(back.binTypes).toEqual(layout.binTypes.filter((t) => t.id === T.XL));
  });

  it('rejects junk with a readable message', () => {
    expect(() => parseLayout('nope')).toThrow(/not valid JSON/);
    expect(() => parseLayout('{"a":1}')).toThrow(/not a ShelfVis layout/);
    const { layout } = sample();
    const bad = JSON.parse(exportJSON(layout));
    bad.binTypes[0].w = -3;
    expect(() => parseLayout(JSON.stringify(bad))).toThrow(/width must be greater than 0/);
  });

  it('rejects files whose sizes make no physical sense, but still opens its own saved data', () => {
    const { layout } = sample();
    const sunk = JSON.parse(exportJSON(layout));
    sunk.binTypes[0].overlap = 7; // XL (the one size in use) is 7" tall
    expect(() => parseLayout(JSON.stringify(sunk))).toThrow(/XL: stack overlap \(7"\) must be less than the bin height \(7"\)/);
    const roomy = JSON.parse(exportJSON(layout));
    roomy.settings.headroom = 20; // tiers are 17" clear
    expect(() => parseLayout(JSON.stringify(roomy))).toThrow(/Headroom \(20"\) must be less than the shortest shelf/);
    const kept = reopen(JSON.stringify(roomy), { lenient: true });
    expect(kept.settings.headroom).toBe(20);
    expect(validateLayout(kept).some((p) => p.level === 'error' && /Headroom/.test(p.message))).toBe(true);
  });

  it('exports CSV with escaping and formula neutralising', () => {
    const csv = exportCSV(sample().layout);
    expect(csv).toContain('"Cables, misc"');
    expect(csv).toContain('"HDMI\n=SUM(A1)"'); // multi-line kept quoted
    expect(csv).toContain(",'=1+1,"); // leading = neutralised
    expect(csv).toContain('"he said ""hi"""');
    expect(csv.charCodeAt(0)).toBe(0xfeff); // UTF-8 byte-order mark, so Excel does not garble non-ASCII
    expect(csv.slice(1).split('\r\n')[0]).toMatch(/^ID,Location,Unit,Shelf/);
    expect(csv.indexOf('\uFEFF', 1)).toBe(-1);
  });

  it('exports readable text with location codes and totals', () => {
    const { layout } = sample();
    const txt = exportText(layout);
    expect(txt).toContain('UNIT 1');
    expect(txt).toContain('U1-T3-C1-L1');
    expect(txt).toContain('"Cables, misc"');
    expect(txt).toContain('Custom item "Laptop"');
    expect(txt).toContain('None — everything fits.');
  });

  it('finds things by contents', () => {
    const { layout } = sample();
    const hits = search(layout, 'hdmi');
    expect(hits).toHaveLength(1);
    expect(hits[0].code).toBe('U1-T3-C1-L1');
    expect(locationCode(layout, layout.units[0].shelves[1].columns[1].id)).toBe('U1-T3-C2');
    expect(columnDims(layout, layout.units[0].shelves[1].columns[1]).w).toBe(14);
  });
});
