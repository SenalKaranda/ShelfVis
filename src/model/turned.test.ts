import { describe, expect, it } from 'vitest';
import { adoptTypes, asFileTypes, binTypes, emptyBins, lidChoice, lidChoices, setLid, type BinRegistry, type MyBin } from './bins';
import { defaultLayout } from './defaults';
import { exportCSV, exportJSON, exportText, parseLayout, search } from './io';
import { addBin, addItem, applyDrop, moveToHolding, newItem, rotate, updateShelf } from './ops';
import {
  autoPlace, binsOf, columnBoxes, columnDims, columnTurned, countBins, describeColumn, isBin, isItem, isMixed, pairRule, resolveDrop, stackCode, stackOf, turnedToFit, turnToFit, validateLayout,
  type DragPayload, type ThingLike,
} from './rules';
import { sized } from './sized';
import type { SizedLayout, Column, StackingRule } from './types';

/** A new layout (one unit, 70 × 22: three 17" tiers under an open top) with the real catalog sizes and these Custom bins. */
const room = (reg: BinRegistry = emptyBins(), stacking: StackingRule = 'identical'): SizedLayout => {
  const l = sized(defaultLayout(), binTypes(reg));
  l.settings.stacking = stacking;
  // These tests are about turning and about which bins stack as bins: "smaller things on larger ones" is off, so that it does not answer for them.
  l.settings.freeStack = false;
  return l;
};
/** The rule by which a bin of the second size may stand on a bin of the first, or null. */
const stackable = (l: SizedLayout, [lower, upper]: [string, string]) => pairRule(l, { kind: 'bin', typeId: lower }, { kind: 'bin', typeId: upper });
const tier = (l: SizedLayout, i = 1) => l.units[0].shelves[i];
const stacksOn = (l: SizedLayout, i = 1) => tier(l, i).columns.filter((c): c is Column => isBin(c.things[0]));
function must<R extends { ok: boolean; layout: SizedLayout; reason?: string }>(r: R): R {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}
/** Add a bin of a size to Tier 3, on the stack given if it can take it. */
const put = (l: SizedLayout, typeId: string, onto?: string | null, turned = false) => must(addBin(l, typeId, tier(l).id, onto, turned)).layout;

describe('turning a stack or an item a quarter', () => {
  it('a turned stack stands with its depth across the front; turning it again puts it back', () => {
    let l = put(room(), 'samla-22l');
    const [col] = stacksOn(l);
    expect(columnDims(l, col)).toEqual({ w: 15.5, d: 11.25, h: 11.5 });
    l = must(rotate(l, { kind: 'column', columnId: col.id })).layout;
    expect(columnTurned(stacksOn(l)[0])).toBe(true);
    expect(columnDims(l, stacksOn(l)[0])).toEqual({ w: 11.25, d: 15.5, h: 11.5 });
    expect(validateLayout(l)).toEqual([]);
    l = must(rotate(l, { kind: 'column', columnId: col.id })).layout;
    expect(columnTurned(stacksOn(l)[0])).toBe(false);
    expect(JSON.stringify(stacksOn(l)[0])).not.toContain('turned');
    expect(columnDims(l, stacksOn(l)[0])).toEqual({ w: 15.5, d: 11.25, h: 11.5 });
  });

  it('a whole stack turns together, whichever of its bins is selected', () => {
    let l = put(room(), 'rs-m');
    l = put(l, 'rs-m', stacksOn(l)[0].id);
    const [col] = stacksOn(l);
    expect(binsOf(col)).toHaveLength(2);
    l = must(rotate(l, { kind: 'bin', binId: binsOf(col)[1].id })).layout;
    expect(stacksOn(l)).toHaveLength(1);
    expect(columnTurned(stacksOn(l)[0])).toBe(true);
    expect(columnBoxes(l, stacksOn(l)[0]).map((b) => [b.w, b.d, b.y])).toEqual([[10.875, 5.5, 0], [10.875, 5.5, 5]]);
    // the bins, their IDs and their order are the same ones
    expect(stacksOn(l)[0].things.map((b) => b.ref)).toEqual(binsOf(col).map((b) => b.ref));
  });

  it('an item turns the same way: its column is marked turned, its own size stays as listed', () => {
    const l0 = room();
    let l = must(addItem(l0, newItem({ label: 'Monitor', w: 20, d: 7, h: 17 }), tier(l0).id)).layout;
    const col = tier(l).columns[0];
    l = must(rotate(l, { kind: 'column', columnId: col.id })).layout;
    expect(columnDims(l, tier(l).columns[0])).toEqual({ w: 7, d: 20, h: 17 });
  });

  it('is refused, with the reason, when it would not fit turned; nothing changes', () => {
    // 29.375 wide: turned, it would be 29.375 deep on a shelf 22 deep
    const l = put(room(), 'sterilite-4260');
    const r = rotate(l, { kind: 'column', columnId: stacksOn(l)[0].id });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('Turned, it does not fit here. Too deep: 4260 bin is 29.375" deep, this shelf is 22" deep.');
    expect(r.layout).toBe(l);
  });

  it('a wider footprint pushes its neighbours aside where the shelf has room, and is refused where it has not', () => {
    // AkroBins 30234 is 5.5 wide and 14.75 deep: turned, it needs 14.75 of the shelf
    let l = put(room(), 'akro-30234');
    l = put(l, 'akro-30270');
    const [narrow, other] = stacksOn(l);
    expect([narrow.x, other.x]).toEqual([0, 5.5]);
    l = must(rotate(l, { kind: 'column', columnId: narrow.id })).layout;
    expect(stacksOn(l).map((c) => [c.id, c.x])).toEqual([[narrow.id, 0], [other.id, 14.75]]);
    expect(validateLayout(l)).toEqual([]);

    // a shelf that is full: no room for the extra width
    let full = updateShelf(put(room(), 'akro-30234'), tier(room()).id, {});
    full = updateShelf(full, tier(full).id, { w: 10 });
    const r = rotate(full, { kind: 'column', columnId: stacksOn(full)[0].id });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/^Turned, it does not fit here\. Too wide/);
  });

  it('in the holding area anything turns: there is nothing to fit', () => {
    let l = put(room(), 'sterilite-4260');
    const id = stacksOn(l)[0].id;
    l = must(moveToHolding(l, { kind: 'column', columnId: id })).layout;
    l = must(rotate(l, { kind: 'column', columnId: id })).layout;
    expect(l.holding[0]).toMatchObject({ things: [{ kind: 'bin', turned: true }] });
  });

  it('the rules read a turned stack as it stands: one that came in too deep is a problem to see', () => {
    const l = put(room(), 'sterilite-4260');
    stacksOn(l)[0].things[0].turned = true;
    const problems = validateLayout(l).filter((p) => p.level === 'error');
    expect(problems).toHaveLength(1);
    expect(problems[0].message).toMatch(/Too deep: 4260 bin is 29\.375" deep/);
  });

  it('open-fronted lines are marked, lidded ones too; Custom bins are neither', () => {
    const reg: BinRegistry = { ...emptyBins(), mine: [TOTE] };
    const by = Object.fromEntries(binTypes(reg).map((t) => [t.id, [!!t.frontOpening, !!t.lidded]]));
    expect(by['rs-xl']).toEqual([true, false]);
    expect(by['akro-30230']).toEqual([true, false]);
    expect(by['samla-22l']).toEqual([false, true]);
    expect(by['sterilite-4243']).toEqual([false, true]);
    expect(by[TOTE.id]).toEqual([false, false]);
  });
});

const TOTE: MyBin = { id: 'mb-tote', code: 'TOTE', name: 'Grey tote', w: 15, d: 12, h: 8, overlap: 0.5, color: '#475569' };
const LOW: MyBin = { id: 'mb-low', code: 'LOW', name: 'Low tote', w: 14, d: 12, h: 5, overlap: 0.5, color: '#64748b' };
const CRATE: MyBin = { id: 'mb-crate', code: 'CRATE', name: 'Milk crate', w: 13, d: 13, h: 11, overlap: 0, color: '#b45309' };

/** A shelf 10 deep: an AkroBins 30230 (5.5 × 10.875) is too deep for it as listed, and fits turned. */
const shallow = () => {
  const l = room();
  return updateShelf(l, tier(l).id, { d: 10 });
};

describe('something new that is too deep for the shelf, but not when turned', () => {

  it('a new bin is turned to fit, and only then', () => {
    const l = shallow();
    const bin: DragPayload = { kind: 'new-bin', typeId: 'akro-30230' };
    expect(turnToFit(l, bin, tier(l).id)).toEqual({ kind: 'new-bin', typeId: 'akro-30230', turned: true });
    // it fits as it is: the same payload
    const small: DragPayload = { kind: 'new-bin', typeId: 'akro-30210' };
    expect(turnToFit(l, small, tier(l).id)).toBe(small);
    // too deep either way (16.5 × 18): left as it is, to be refused with the usual reason
    const big: DragPayload = { kind: 'new-bin', typeId: 'akro-30270' };
    expect(turnToFit(l, big, tier(l).id)).toBe(big);
    // on a shelf deep enough nothing is turned
    expect(turnToFit(l, bin, tier(l, 2).id)).toBe(bin);
  });

  it('a saved item is turned the same way; something already in the layout never is', () => {
    const l = shallow();
    const item: DragPayload = { kind: 'new-item', item: { label: 'Monitor', w: 8, d: 20, h: 10, color: '#475569' } };
    expect(turnToFit(l, item, tier(l).id)).toMatchObject({ turned: true });
    const placed = put(l, 'akro-30210');
    const moving: DragPayload = { kind: 'column', columnId: stacksOn(placed)[0].id };
    expect(turnToFit(placed, moving, tier(placed).id)).toBe(moving);
  });

  it('placed that way it stands turned, fits, and the message says what happened', () => {
    let l = shallow();
    const asked: DragPayload = { kind: 'new-bin', typeId: 'akro-30230' };
    expect(addBin(l, 'akro-30230', tier(l).id).ok).toBe(false);
    const turned = turnToFit(l, asked, tier(l).id);
    const drop = autoPlace(l, turned, tier(l).id);
    expect(drop.ok).toBe(true);
    l = must(applyDrop(l, turned, drop)).layout;
    expect(stacksOn(l)[0]).toMatchObject({ things: [{ turned: true }], x: 0, z: 0 });
    expect(columnDims(l, stacksOn(l)[0])).toEqual({ w: 10.875, d: 5.5, h: 5 });
    expect(validateLayout(l)).toEqual([]);
    expect(turnedToFit(l, asked, tier(l).id)).toBe('Turned the 30230 bin to fit: this shelf is 10" deep. Rotate (R) turns it back.');
    // dragged to a spot, the same
    const at = resolveDrop(l, turned, { area: 'shelf', shelfId: tier(l).id, x: 30, y: 0 });
    expect(at).toMatchObject({ ok: true, mode: 'floor', x: 30, previewW: 10.875 });
    // a saved item placed turned stands with its depth across the front
    const item: DragPayload = { kind: 'new-item', item: { label: 'Monitor', w: 8, d: 20, h: 10, color: '#475569' }, turned: true };
    const itemDrop = autoPlace(l, item, tier(l).id);
    l = must(applyDrop(l, item, itemDrop)).layout;
    const placed = tier(l).columns.find((c) => isItem(c.things[0]))!;
    expect(columnDims(l, placed)).toEqual({ w: 20, d: 8, h: 10 });
  });
});

const turnedRoom = () => {
  let l = put(room(), 'samla-22l', null, true);
  l = put(l, 'samla-11l');
  return l;
};

describe('turned stacks in the exports and the search', () => {

  it('the text list gives the size as it stands and says "turned"', () => {
    const text = exportText(turnedRoom());
    expect(text).toContain('S22L stack × 1, turned  (11.25 W × 15.5 D, 11.5 tall)');
    expect(text).toContain('S11L stack × 1  (15.5 W × 11.25 D, 6 tall)');
  });

  it('the CSV has a Turned column, and width and depth as the bin stands', () => {
    const [head, first, second] = exportCSV(turnedRoom()).trim().split(/\r?\n/);
    expect(head.endsWith(',Width (in),Depth (in),Height (in),From left (in),Turned,From front (in)')).toBe(true);
    expect(first.endsWith(',11.25,15.5,11.5,0,yes,0')).toBe(true);
    expect(second.endsWith(',15.5,11.25,6,11.25,,0')).toBe(true);
  });

  it('search finds turned bins by the word, and says so in what it shows', () => {
    const hits = search(turnedRoom(), 'turned');
    expect(hits.map((h) => h.title)).toEqual(['(no label) · S22L · turned']);
  });

  it('a layout file keeps which stacks are turned', () => {
    const l = turnedRoom();
    const back = parseLayout(exportJSON(l)).layout;
    expect(back.units[0].shelves[1].columns.map((c) => isBin(c.things[0]) && columnTurned(c))).toEqual([true, false]);
    expect(back.version).toBe(6);
  });
});

describe('the stacking rule', () => {
  it('"identical" is what a layout starts with: a bin goes only on bins of its own size', () => {
    let l = put(room(), 'samla-22l');
    expect(l.settings.stacking).toBe('identical');
    const under = stacksOn(l)[0];
    // dropped on the stack it lands beside it, the stack pushed aside; where nothing can give way, the rule is the reason
    const at = { area: 'shelf', shelfId: tier(l).id, x: under.x + 1, y: 12 } as const;
    expect(resolveDrop(l, { kind: 'new-bin', typeId: 'samla-11l' }, at)).toMatchObject({ ok: true, mode: 'floor' });
    const drop = resolveDrop(updateShelf(l, tier(l).id, { w: 16 }), { kind: 'new-bin', typeId: 'samla-11l' }, at);
    expect(drop.ok).toBe(false);
    expect(drop.reason).toMatch(/^Bins only stack on identical bins: S11L can't go on S22L\./);
    // a click with that stack selected puts it beside the stack, not on it
    l = put(l, 'samla-11l', under.id);
    expect(stacksOn(l).map((c) => binsOf(c).map((b) => b.typeId))).toEqual([['samla-22l'], ['samla-11l']]);
    expect(stackable(l, ['samla-22l', 'samla-11l'])).toBeNull();
    expect(stackable(l, ['samla-22l', 'samla-22l'])).toBe('identical');
  });

  it('"lid" also lets a box go on another size that takes the same lid, in any order', () => {
    let l = put(room(emptyBins(), 'lid'), 'sterilite-4244');
    const under = stacksOn(l)[0];
    const onTop = resolveDrop(l, { kind: 'new-bin', typeId: 'sterilite-4243' }, { area: 'shelf', shelfId: tier(l).id, x: under.x + 1, y: 12 });
    expect(onTop).toMatchObject({ ok: true, mode: 'stack', targetColumnId: under.id, index: 1 });
    l = must(applyDrop(l, { kind: 'new-bin', typeId: 'sterilite-4243' }, onTop)).layout;
    expect(binsOf(stacksOn(l)[0]).map((b) => b.typeId)).toEqual(['sterilite-4244', 'sterilite-4243']);
    // the other way round: the tall one on the low one
    let other = put(room(emptyBins(), 'lid'), 'sterilite-4243');
    other = put(other, 'sterilite-4244', stacksOn(other)[0].id);
    expect(binsOf(stacksOn(other)[0]).map((b) => b.typeId)).toEqual(['sterilite-4243', 'sterilite-4244']);
    expect(validateLayout(l)).toEqual([]);
    expect(validateLayout(other)).toEqual([]);
  });

  it('"lid" still refuses sizes of different lid groups, and sizes the maker gives no shared lid', () => {
    const l = put(room(emptyBins(), 'lid'), 'samla-22l');
    const under = stacksOn(l)[0];
    const at = { area: 'shelf', shelfId: tier(l).id, x: under.x + 1, y: 12 } as const;
    // 45 l takes the 45/65 l lid, not the 11/22 l one; the 5 l box is given no shared lid at all
    expect(resolveDrop(l, { kind: 'new-bin', typeId: 'samla-5l' }, at)).toMatchObject({ ok: true, mode: 'floor' });
    const wrongGroup = resolveDrop(updateShelf(l, tier(l).id, { w: 16 }), { kind: 'new-bin', typeId: 'samla-5l' }, at);
    expect(wrongGroup.ok).toBe(false);
    expect(wrongGroup.reason).toMatch(/^S5L and S22L do not share a lid, so one can't go on the other\./);
    expect(stackable(l, ['samla-22l', 'samla-45l'])).toBeNull();
    // no lid is stated for the 6 Qt box, nor for the open-fronted lines
    expect(stackable(l, ['sterilite-4242', 'sterilite-4243'])).toBeNull();
    expect(stackable(l, ['rs-xl', 'rs-l'])).toBeNull();
    expect(stackable(l, ['sterilite-3932', 'sterilite-3933'])).toBeNull();
    // a click goes beside it
    const beside = put(l, 'samla-5l', under.id);
    expect(stacksOn(beside)).toHaveLength(2);
  });

  it('a click stacks on the selected stack where the rule allows it; otherwise only on an identical stack', () => {
    let l = put(room(emptyBins(), 'lid'), 'sterilite-4244');
    // nothing selected: a 4243 does not go looking for a stack of another size
    l = put(l, 'sterilite-4243');
    expect(stacksOn(l)).toHaveLength(2);
    // the 4244 stack selected: it goes on that
    l = put(l, 'sterilite-4243', stacksOn(l)[0].id);
    expect(stacksOn(l).map((c) => binsOf(c).map((b) => b.typeId))).toEqual([['sterilite-4244', 'sterilite-4243'], ['sterilite-4243']]);
  });
});

/** A 20 Qt box with a 12 Qt box on it (they share a lid), in a layout that allows that. */
const mixed = () => {
  let l = put(room(emptyBins(), 'lid'), 'sterilite-4244');
  l = put(l, 'sterilite-4243', stacksOn(l)[0].id);
  return l;
};

/** A bin of a size, as the rules look at one. */
const of = (typeId: string, turned?: boolean) => ({ kind: 'bin', typeId, ...(turned ? { turned } : {}) }) as const;

describe('a mixed stack', () => {

  it('is as tall as its bins together, less what each sinks into the one below; as wide and deep as the largest', () => {
    const l = mixed();
    const [col] = stacksOn(l);
    expect(isMixed(col)).toBe(true);
    expect(columnDims(l, col)).toEqual({ w: 16.5, d: 11.25, h: 9 + 5.375 });
    // each bin's own stack overlap is what it sinks by; the bottom one sinks into nothing
    const reg: BinRegistry = { ...emptyBins(), mine: [TOTE, LOW, { ...CRATE, overlap: 1 }].map((m) => ({ ...m, lid: 'own-1' })) };
    const sizes = room(reg, 'lid');
    expect(stackOf(sizes, [of(TOTE.id), of(LOW.id), of(CRATE.id)])).toEqual({ w: 15, d: 13, h: 8 + 4.5 + 10 });
    expect(stackOf(sizes, [of(TOTE.id, true), of(LOW.id, true)])).toEqual({ w: 12, d: 15, h: 12.5 });
    // a narrower bin stands in the middle of the wider one
    let own = put(sizes, TOTE.id);
    own = put(own, LOW.id, stacksOn(own)[0].id);
    expect(columnBoxes(own, stacksOn(own)[0]).map((b) => [b.type!.code, b.w, b.y, b.dx])).toEqual([['TOTE', 15, 0, 0], ['LOW', 14, 7.5, 0.5]]);
  });

  it('is named by its sizes, and each bin is counted under its own', () => {
    const l = mixed();
    expect(stackCode(l, stacksOn(l)[0])).toBe('4244+4243');
    expect(describeColumn(l, stacksOn(l)[0])).toContain('4244+4243');
    const counts = countBins(l);
    expect(counts.get('sterilite-4244')).toEqual({ placed: 1, holding: 0, total: 1 });
    expect(counts.get('sterilite-4243')).toEqual({ placed: 1, holding: 0, total: 1 });
  });

  it('is named by its layers, bottom first, each run of one size as code×k, with no count at the end', () => {
    const l = mixed();
    const lamp = { kind: 'item', label: 'Lamp', w: 6, d: 6, h: 10, color: '#888888' } as const;
    const name = (...things: ThingLike[]) => [stackCode(l, { things }), describeColumn(l, { things })];
    // one kind: its code, and "×N" for how many
    expect(name(of('samla-5l'), of('samla-5l'))).toEqual(['S5L', 'S5L stack ×2']);
    expect(name(of('samla-5l'))).toEqual(['S5L', 'S5L bin']);
    expect(name(lamp, lamp, lamp)).toEqual(['"Lamp"', '"Lamp" ×3']);
    // mixed: no count after the name, which already says what it is made of
    expect(name(of('samla-11l'), of('samla-1l'))).toEqual(['S11L+S1L', 'S11L+S1L stack']);
    expect(name(of('samla-5l'), of('samla-5l'), of('samla-1l'))).toEqual(['S5L×2+S1L', 'S5L×2+S1L stack']);
    expect(name(of('samla-5l'), lamp)).toEqual(['S5L+"Lamp"', 'S5L+"Lamp" stack']);
    // a kind that comes back after another is its own run: the name says the layers as they are
    expect(name(of('samla-5l'), of('samla-1l'), of('samla-5l'))).toEqual(['S5L+S1L+S5L', 'S5L+S1L+S5L stack']);
  });

  it('must fit like any stack: a bin that would make it too tall is refused', () => {
    // 9 + 5.375 + 5.375 = 19.75 on a tier that is 17 clear
    const l = mixed();
    const r = addBin(l, 'sterilite-4243', tier(l).id, stacksOn(l)[0].id);
    expect(r.ok).toBe(true);
    // refused on the stack, so it went beside it
    expect(stacksOn(r.layout)).toHaveLength(2);
    const drop = resolveDrop(l, { kind: 'new-bin', typeId: 'sterilite-4243' }, { area: 'shelf', shelfId: tier(l).id, x: 1, y: 16 });
    expect(drop.ok).toBe(false);
    expect(drop.reason).toMatch(/^Too tall: this stack would be 19\.75" tall/);
  });

  it('is in the exports with the size of each level', () => {
    const l = mixed();
    const text = exportText(l);
    // a mixed stack is named by its layers, with no count ("× 2" would read as two of the whole stack)
    expect(text).toContain('4244+4243 stack  (16.5 W × 11.25 D, 14.375 tall)');
    expect(text).not.toContain('4244+4243 stack ×');
    expect(text).toMatch(/L2 .*4243/);
    expect(text).toMatch(/L1 .*4244/);
    const rows = exportCSV(l).trim().split(/\r?\n/).slice(1);
    // width, depth, height and place of each bin: its own size, where its stack stands
    expect(rows.map((r) => r.split(',').slice(-6, -2).join(','))).toEqual(['16.5,11.25,9,0', '16.5,11.25,5.375,0']);
    expect(rows.map((r) => r.includes(',4244,') || r.includes(',4243,'))).toEqual([true, true]);
    // and it reads back from a file as it was
    const back = parseLayout(exportJSON(l)).layout;
    expect(back.settings.stacking).toBe('lid');
    const col = back.units[0].shelves[1].columns[0];
    expect(isBin(col.things[0]) && binsOf(col).map((b) => b.typeId)).toEqual(['sterilite-4244', 'sterilite-4243']);
  });

  it('stays where it is when the layout goes back to identical bins, and is a problem to see: one per stack', () => {
    let l = mixed();
    l = put(l, 'sterilite-4243');
    l = put(l, 'sterilite-4244', stacksOn(l)[1].id);
    expect(stacksOn(l).map((c) => binsOf(c).length)).toEqual([2, 2]);
    expect(validateLayout(l)).toEqual([]);
    const back: SizedLayout = { ...l, settings: { ...l.settings, stacking: 'identical' } };
    const problems = validateLayout(back).filter((p) => p.level === 'error');
    expect(problems.map((p) => p.columnId)).toEqual(stacksOn(back).map((c) => c.id));
    expect(problems[0].message).toBe(
      'Unit 1 › Tier 3, column 1: this stack mixes sizes (4244, 4243), but this layout stacks only identical bins. Take it apart, or allow boxes that share a lid in Setup → Placement rules.',
    );
    // nothing moved
    expect(stacksOn(back)).toEqual(stacksOn(l));
  });

  it('whose sizes take different lids is a problem under either rule (it can only come with imported data)', () => {
    const l = mixed();
    binsOf(stacksOn(l)[0])[1].typeId = 'samla-45l';
    const [problem] = validateLayout(l).filter((p) => p.level === 'error');
    expect(problem.message).toBe('Unit 1 › Tier 3, column 1: the sizes in this stack (4244, S45L) do not share a lid, so they cannot be stacked. Take it apart.');
    // in the holding area as well
    const held = must(moveToHolding(l, { kind: 'column', columnId: stacksOn(l)[0].id })).layout;
    expect(validateLayout(held).map((p) => p.message)).toEqual(['Holding area, #1: the sizes in this stack (4244, S45L) do not share a lid, so they cannot be stacked. Take it apart.']);
  });
});

const reg = (): BinRegistry => ({ ...emptyBins(), mine: [TOTE, LOW, CRATE] });

describe('Custom bins: "Stacks with"', () => {

  it('offers nothing, each lid group of the catalog, and each other Custom bin', () => {
    const choices = lidChoices(reg(), TOTE.id);
    expect(choices[0]).toEqual({ value: '', label: 'Only its own size' });
    expect(choices.map((c) => c.value)).toEqual([
      '', 'samla-11-22', 'samla-45-65', 'samla-55-130', 'sterilite-4243-4244', 'sterilite-4246-4248', 'sterilite-4260-4265', 'sterilite-1753-1763', 'sterilite-1755-1757',
      'bin:mb-low', 'bin:mb-crate',
    ]);
    expect(choices.find((c) => c.value === 'samla-11-22')!.label).toBe('IKEA SAMLA S11L, S22L');
    expect(choices.at(-1)!.label).toBe('Custom CRATE');
    expect(lidChoice(reg(), TOTE.id)).toBe('');
  });

  it('choosing another Custom bin puts the two in one group; a third can join; leaving takes only that one out', () => {
    let r = setLid(reg(), LOW.id, `bin:${TOTE.id}`);
    const [tote, low, crate] = r.mine;
    expect(tote.lid).toBeTruthy();
    expect(low.lid).toBe(tote.lid);
    expect(crate.lid).toBeUndefined();
    expect(lidChoice(r, LOW.id)).toBe(`bin:${TOTE.id}`);
    expect(lidChoice(r, TOTE.id)).toBe(`bin:${LOW.id}`);
    r = setLid(r, CRATE.id, `bin:${LOW.id}`);
    expect(new Set(r.mine.map((m) => m.lid)).size).toBe(1);
    r = setLid(r, TOTE.id, '');
    expect(r.mine.map((m) => !!m.lid)).toEqual([false, true, true]);
    expect('lid' in r.mine[0]).toBe(false);
  });

  it('choosing a lid group of the catalog lets it stack with those boxes, where the layout allows that', () => {
    const r = setLid(reg(), CRATE.id, 'sterilite-4243-4244');
    expect(r.mine[2].lid).toBe('sterilite-4243-4244');
    expect(lidChoice(r, CRATE.id)).toBe('sterilite-4243-4244');
    let l = put(room(r, 'lid'), 'sterilite-4243');
    l = put(l, CRATE.id, stacksOn(l)[0].id);
    expect(binsOf(stacksOn(l)[0]).map((b) => b.typeId)).toEqual(['sterilite-4243', CRATE.id]);
    // 13 deep on an 11.25-deep box: the stack is as deep as its largest
    expect(columnDims(l, stacksOn(l)[0])).toEqual({ w: 16.5, d: 13, h: 5.375 + 11 });
    expect(validateLayout(l)).toEqual([]);
    // the same registry, a layout that stacks only identical bins: beside it
    let strict = put(room(r), 'sterilite-4243');
    strict = put(strict, CRATE.id, stacksOn(strict)[0].id);
    expect(stacksOn(strict)).toHaveLength(2);
  });

  it('a value that means nothing changes nothing', () => {
    const r = reg();
    expect(setLid(r, TOTE.id, 'no-such-group')).toBe(r);
    expect(setLid(r, TOTE.id, 'bin:mb-gone')).toBe(r);
    expect(setLid(r, TOTE.id, `bin:${TOTE.id}`)).toBe(r);
    expect(setLid(r, 'mb-gone', 'samla-11-22')).toBe(r);
  });

  it('travels with the sizes in a file: two Custom bins that stack with each other still do in another browser', () => {
    const r = setLid(reg(), LOW.id, `bin:${TOTE.id}`);
    const taken = adoptTypes(emptyBins(), asFileTypes(r)).registry;
    const [tote, low, crate] = taken.mine;
    expect(tote.lid).toBeTruthy();
    expect(low.lid).toBe(tote.lid);
    expect(crate.lid).toBeUndefined();
  });
});
