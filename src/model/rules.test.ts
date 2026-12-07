import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, defaultLayout } from './defaults';
import { exportCSV, exportText, parseLayout, exportJSON, search } from './io';
import { addBin, addItem, applyDrop, compactShelf, duplicate, moveToShelf, newItem, nudge, removeSelection, updateItem } from './ops';
import {
  autoPlace, columnDims, errorColumnIds, findBin, freeIntervals, freeWidth, locationCode, resolveDrop, stackHeight, structuralProblems, usableHeight, validateLayout,
  type DragPayload, type DropTarget,
} from './rules';
import type { Layout, Selection, StackColumn } from './types';

/** Resolve a drop at a target and apply it, as the drag controller does. */
const drop = (layout: Layout, payload: DragPayload, target: DropTarget) => applyDrop(layout, payload, resolveDrop(layout, payload, target));

const T = { XL: 'bt-xl', L: 'bt-l', MW: 'bt-mw', MT: 'bt-mt', M: 'bt-m', S: 'bt-s', XS: 'bt-xs' };

/** The rules most of these tests are about: a ¼" gap between neighbours and ½" of headroom. (New layouts start with 0 and 0.) */
const SPACED = { gap: 0.25, headroom: 0.5, snap: 0.25 };

function setup(settings = SPACED) {
  const layout = { ...defaultLayout(), settings: { ...settings } };
  const unit = layout.units[0];
  const top = unit.shelves[0]; // open top, 24" clear
  const tier = unit.shelves[1]; // 70 x 22 x 17
  return { layout, top, tier };
}

/** Put `n` new bins of one type side by side on the floor of a shelf, starting at the left. */
function sideBySide(layout: Layout, typeId: string, shelfId: string, n: number): Layout {
  const w = layout.binTypes.find((t) => t.id === typeId)!.w;
  for (let i = 0; i < n; i++) {
    const r = drop(layout, { kind: 'new-bin', typeId }, { area: 'shelf', shelfId, x: i * (w + layout.settings.gap), y: 0 });
    if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
    layout = r.layout;
  }
  return layout;
}

const shelfOf = (layout: Layout, shelfId: string) => layout.units.flatMap((u) => u.shelves).find((s) => s.id === shelfId)!;
/** What is on a shelf, left to right: "S×5" for a stack, "item" for a custom item. */
const row = (layout: Layout, shelfId: string) =>
  [...shelfOf(layout, shelfId).columns].sort((a, b) => a.x - b.x).map((c) => (c.kind === 'stack' ? `${c.typeId.slice(3).toUpperCase()}×${c.bins.length}` : 'item'));

function must<T extends { ok: boolean; layout: Layout; reason?: string }>(r: T): T {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}

describe('defaults', () => {
  it('builds 4 units of 3 tiers + an open top', () => {
    const l = defaultLayout();
    expect(l.units).toHaveLength(4);
    for (const u of l.units) {
      expect(u.shelves.map((s) => s.code)).toEqual(['TOP', 'T3', 'T2', 'T1']);
      expect(u.shelves[0].open).toBe(true);
      expect(u.shelves[1]).toMatchObject({ w: 70, d: 22, h: 17 });
    }
    expect(l.binTypes.map((t) => t.code)).toEqual(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS']);
  });

  it('a new layout has no gap and no headroom: neighbours touch and a stack may fill the clear height', () => {
    let { layout, tier } = setup(DEFAULT_SETTINGS);
    expect(defaultLayout().settings).toEqual({ gap: 0, headroom: 0, snap: 0.25 });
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
    // ask for x=5 with an L bin (8 wide): overlaps the XL, snaps to right edge of XL (16.75)
    const r = resolveDrop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 14, y: 0 });
    expect(r.ok).toBe(true);
    expect(r.x).toBe(16.75);
    // far inside the XL with no nearby valid edge → refused
    const bad = resolveDrop(layout, { kind: 'new-bin', typeId: T.XS }, { area: 'shelf', shelfId: tier.id, x: 6, y: 0 });
    expect(bad.ok).toBe(false);
    expect(bad.reason).toMatch(/identical bins/);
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

/** Click a tray card with `sel` selected, as the app does: the new bin goes on the selected stack if it can. */
function click(layout: Layout, typeId: string, shelfId: string, sel: Selection = null) {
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
    const second = shelfOf(layout, tier.id).columns[1] as StackColumn;
    expect(sel).toEqual({ kind: 'bin', binId: second.bins[0].id });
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
    const binId = (shelfOf(layout, top.id).columns[0] as StackColumn).bins[0].id;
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
    const stack = shelfOf(layout, tier.id).columns[0] as StackColumn;
    expect(stack.bins).toHaveLength(2);
    const r = autoPlace(layout, { kind: 'bin', binId: stack.bins[1].id }, tier.id);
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
    const xs = (shelfOf(layout, tier.id).columns[0] as StackColumn).id;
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

  it('never puts anything on a custom item', () => {
    let { layout, tier } = setup();
    layout = must(addItem(layout, newItem({ label: 'Bag', w: 20, d: 15, h: 6 }), tier.id)).layout;
    const r = resolveDrop(layout, { kind: 'new-bin', typeId: T.S }, { area: 'shelf', shelfId: tier.id, x: 8, y: 7 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/custom item/);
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
    const stack = layout.units[0].shelves[1].columns[0] as StackColumn;
    expect(stack.bins).toHaveLength(2);
    const topBin = stack.bins[1].id;
    layout = must(drop(layout, { kind: 'bin', binId: topBin }, { area: 'shelf', shelfId: tier.id, x: 30, y: 0 })).layout;
    const cols = layout.units[0].shelves[1].columns as StackColumn[];
    expect(cols).toHaveLength(2);
    expect(cols.find((c) => c.id === colId)!.bins).toHaveLength(1);
  });

  it('a small drag of a lone bin repositions it instead of "stacking it on itself"', () => {
    let { layout, tier } = setup();
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.MT }, { area: 'shelf', shelfId: tier.id, x: 20, y: 0 })).layout;
    const col = layout.units[0].shelves[1].columns[0] as StackColumn;
    const binId = col.bins[0].id;
    // 3" to the right: the ghost centre is still over the bin's old footprint (11" wide)
    const r = resolveDrop(layout, { kind: 'bin', binId }, { area: 'shelf', shelfId: tier.id, x: 23, y: 1 });
    expect(r).toMatchObject({ ok: true, mode: 'floor', x: 23 });
    const after = must(applyDrop(layout, { kind: 'bin', binId }, r));
    const cols = after.layout.units[0].shelves[1].columns as StackColumn[];
    expect(cols).toHaveLength(1);
    expect(cols[0]).toMatchObject({ id: col.id, x: 23 }); // same column, new position
    expect(cols[0].bins[0].id).toBe(binId);
    expect(after.select).toEqual({ kind: 'bin', binId });
  });

  it('dropping a lone bin on its exact current spot is a no-op, not a deletion', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.S, tier.id)).layout;
    const binId = (layout.units[0].shelves[1].columns[0] as StackColumn).bins[0].id;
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
    const [bottom, top] = (layout.units[0].shelves[1].columns[0] as StackColumn).bins.map((b) => b.id);
    const swapped = must(drop(layout, { kind: 'bin', binId: bottom }, { area: 'shelf', shelfId: tier.id, x: 0, y: 4 }));
    expect((swapped.layout.units[0].shelves[1].columns[0] as StackColumn).bins.map((b) => b.id)).toEqual([top, bottom]);
    expect(must(drop(layout, { kind: 'bin', binId: bottom }, { area: 'shelf', shelfId: tier.id, x: 0, y: 0 })).layout).toBe(layout);
  });

  it('moves whole stacks between shelves and refuses when too tall there', () => {
    let { layout, tier, top } = setup();
    layout = must(addBin(layout, T.XS, top.id)).layout;
    const colId = layout.units[0].shelves[0].columns[0].id;
    // grow to 7 XS = 21" on the 24" open top (23.5 usable)
    for (let i = 0; i < 6; i++) layout = must(drop(layout, { kind: 'new-bin', typeId: T.XS }, { area: 'shelf', shelfId: top.id, x: 0, y: 30 })).layout;
    expect((layout.units[0].shelves[0].columns[0] as StackColumn).bins).toHaveLength(7);
    const r = resolveDrop(layout, { kind: 'column', columnId: colId }, { area: 'shelf', shelfId: tier.id, x: 10, y: 0 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Too tall/);
    // ...but the holding area always accepts it
    const h = must(drop(layout, { kind: 'column', columnId: colId }, { area: 'holding' }));
    expect(h.layout.holding).toHaveLength(1);
    expect(h.layout.units[0].shelves[0].columns).toHaveLength(0);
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
    const itemCol = layout.units[0].shelves[1].columns.find((c) => c.kind === 'item')!;
    expect(updateItem(layout, itemCol.id, { w: 20 }).ok).toBe(false);
    expect(updateItem(layout, itemCol.id, { label: 'Work laptop' }).ok).toBe(true);
  });

  it('nudges within limits only', () => {
    let { layout, tier } = setup();
    layout = must(addBin(layout, T.XL, tier.id)).layout;
    const id = layout.units[0].shelves[1].columns[0].id;
    expect(nudge(layout, id, -1).ok).toBe(false);
    expect(nudge(layout, id, 1).ok).toBe(true);
  });

  it('compacts a shelf to the left', () => {
    let { layout, tier } = setup();
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.M }, { area: 'shelf', shelfId: tier.id, x: 30, y: 0 })).layout;
    layout = must(drop(layout, { kind: 'new-bin', typeId: T.L }, { area: 'shelf', shelfId: tier.id, x: 50, y: 0 })).layout;
    layout = must(compactShelf(layout, tier.id)).layout;
    const xs = layout.units[0].shelves[1].columns.map((c) => c.x).sort((a, b) => a - b);
    expect(xs).toEqual([0, 5.75]);
    // already compact: nothing to do, so the same layout comes back
    expect(must(compactShelf(layout, tier.id)).layout).toBe(layout);
  });

  it('refuses to compact when the row would run past the shelf edge', () => {
    let { layout, tier } = setup();
    layout = sideBySide(layout, T.XL, tier.id, 4); // 66.75" of 70"
    const wider = { ...layout, settings: { ...layout.settings, gap: 2 } }; // now needs 4 × 16.5 + 3 × 2 = 72"
    const r = compactShelf(wider, tier.id);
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
    expect((d.layout.units[0].shelves[1].columns[0] as StackColumn).bins).toHaveLength(2);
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
  const col = layout.units[0].shelves[1].columns[0] as StackColumn;
  col.bins[0] = { ...col.bins[0], label: 'Cables, misc', contents: 'HDMI\n=SUM(A1)', notes: 'he said "hi"' };
  layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1, notes: '=1+1' }), tier.id)).layout;
  return { layout, binId };
}

describe('import / export', () => {

  it('round-trips JSON', () => {
    const { layout } = sample();
    const back = parseLayout(exportJSON(layout));
    expect(back.units[0].shelves[1].columns).toEqual(layout.units[0].shelves[1].columns);
    expect(back.binTypes).toEqual(layout.binTypes);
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
    sunk.binTypes[5].overlap = 3; // S is 3" tall
    expect(() => parseLayout(JSON.stringify(sunk))).toThrow(/S: stack overlap \(3"\) must be less than the bin height \(3"\)/);
    const roomy = JSON.parse(exportJSON(layout));
    roomy.settings.headroom = 20; // tiers are 17" clear
    expect(() => parseLayout(JSON.stringify(roomy))).toThrow(/Headroom \(20"\) must be less than the shortest shelf/);
    const kept = parseLayout(JSON.stringify(roomy), { lenient: true });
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
    expect(csv.slice(1).split('\r\n')[0]).toMatch(/^Location,Unit,Shelf/);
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
