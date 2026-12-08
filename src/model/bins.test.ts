import { beforeEach, describe, expect, it } from 'vitest';
import {
  addBlank, addSize, adoptTypes, asFileTypes, BINS_KEY, binTypes, binUsage, catalogTwin, codeProblem, copyToMine, emptyBin, emptyBins, freeCode, freeColor, loadBins, parseRegistry,
  remapTypes, removeMine, restoreMine, sameSize, saveBins, setColor, setOwned, updateMine, usedTypes,
  type BinRegistry, type FileBinType, type MyBin,
} from './bins';
import { defaultLayout, PALETTE } from './defaults';
import { addBin } from './ops';
import { binsOf, isBin, validateLayout } from './rules';
import { bare, sized } from './sized';
import { fakeStorage } from './testing';
import type { Layout } from './types';

const hexes = PALETTE.map((c) => c.hex);
const TOTE: MyBin = { id: 'mb-tote', code: 'TOTE', name: 'Grey tote', w: 12, d: 15, h: 8, overlap: 0.5, color: '#475569' };
const CRATE: MyBin = { id: 'mb-crate', code: 'CRATE', name: 'Milk crate', w: 13, d: 13, h: 11, overlap: 0, color: '#16a34a' };
const withMine = (...mine: MyBin[]): BinRegistry => ({ ...emptyBins(), mine });
/** A size as a file carries it. */
const file = (patch: Partial<FileBinType>): FileBinType => ({ id: 'f-1', code: 'X', name: 'X', w: 10, d: 10, h: 5, overlap: 0, owned: null, color: '#2563eb', ...patch });
const codes = (reg: BinRegistry) => reg.mine.map((m) => m.code);

/** A layout with `n` bins of a size on its first tier (stacked as the rules allow), seen with a registry's sizes. */
function layoutWith(reg: BinRegistry, typeId: string, n: number, name = 'Garage'): Layout {
  let l = sized(defaultLayout(name), binTypes(reg));
  for (let i = 0; i < n; i++) {
    const r = addBin(l, typeId, l.units[0].shelves[1].id);
    if (!r.ok) throw new Error(r.reason);
    l = r.layout;
  }
  return bare(l);
}

describe('the bin sizes: the catalog, then Custom bins', () => {
  it('Custom bins come after the catalog lines, in the order they were added, as their own group', () => {
    const types = binTypes(withMine(TOTE, CRATE));
    expect(types).toHaveLength(45);
    expect(types.slice(43)).toEqual([{ ...TOTE, group: 'mine', owned: null }, { ...CRATE, group: 'mine', owned: null }]);
  });

  it('one owned count per size, for catalog sizes and Custom bins alike', () => {
    const reg: BinRegistry = { mine: [TOTE], owned: { 'rs-xl': 6, 'mb-tote': 0 }, colors: {} };
    const by = Object.fromEntries(binTypes(reg).map((t) => [t.id, t.owned]));
    expect([by['rs-xl'], by['mb-tote'], by['rs-l'], by['akro-30210']]).toEqual([6, 0, null, null]);
  });

  it('a colour chosen for a catalog size replaces the catalog’s, and only that', () => {
    const [xl, l] = binTypes({ ...emptyBins(), colors: { 'rs-xl': '#000000' } });
    expect([xl.color, xl.w, l.color]).toEqual(['#000000', 16.5, '#0891b2']);
  });
});

describe('Custom bins: adding, changing, deleting', () => {
  it('a blank one has placeholder sizes and a code of its own: NEW, NEW2, NEW3', () => {
    const a = addBlank(emptyBins());
    expect(a.bin).toMatchObject({ code: 'NEW', name: 'New bin size', w: 10, d: 10, h: 5, overlap: 0 });
    expect(a.registry.mine).toEqual([a.bin]);
    const b = addBlank(a.registry);
    const c = addBlank(updateMine(b.registry, b.bin.id, { code: 'new3' }));
    expect(codes(c.registry)).toEqual(['NEW', 'NEW3', 'NEW2']);
    expect(new Set(c.registry.mine.map((m) => m.id)).size).toBe(3);
    // nothing given is changed
    expect(emptyBins().mine).toEqual([]);
    expect(a.registry.mine).toHaveLength(1);
  });

  it('a blank one is usable at once: a layout can place it', () => {
    const { registry, bin } = addBlank(emptyBins());
    expect(validateLayout(sized(layoutWith(registry, bin.id, 2), binTypes(registry)))).toEqual([]);
  });

  it('a size typed in whole is added as it is: code in capitals, the code for a name, a colour of its own, no overlap', () => {
    const a = addSize(emptyBins(), { code: ' tote ', name: '', w: 15, d: 21.25, h: 12.5 })!;
    expect(a.bin).toMatchObject({ code: 'TOTE', name: 'TOTE', w: 15, d: 21.25, h: 12.5, overlap: 0, color: hexes[0] });
    expect(a.registry.mine).toEqual([a.bin]);
    const b = addSize(a.registry, { code: 'CRATE', name: ' Milk crate ', w: 13, d: 13, h: 11 })!;
    expect(b.bin).toMatchObject({ code: 'CRATE', name: 'Milk crate', color: hexes[1] });
    expect(codes(b.registry)).toEqual(['TOTE', 'CRATE']);
    expect(b.bin.id).not.toBe(a.bin.id);
    // it is a size like any other: listed with the owner's own, not counted as owned, and a layout can place it
    expect(binTypes(b.registry).filter((t) => t.group === 'mine').map((t) => [t.code, t.owned])).toEqual([['TOTE', null], ['CRATE', null]]);
    expect(validateLayout(sized(layoutWith(b.registry, b.bin.id, 2), binTypes(b.registry)))).toEqual([]);
    // a catalog size may have the same code
    expect(addSize(b.registry, { code: 'xl', name: '', w: 20, d: 20, h: 10 })!.bin.code).toBe('XL');
  });

  it('a size typed in whole is refused without a usable code or with a size that is not one; nothing changes', () => {
    const { registry } = addSize(emptyBins(), { code: 'TOTE', name: '', w: 15, d: 21.25, h: 12.5 })!;
    expect(addSize(registry, { code: '  ', name: 'x', w: 1, d: 1, h: 1 })).toBeNull();
    expect(addSize(registry, { code: 'tote', name: '', w: 1, d: 1, h: 1 })).toBeNull();
    for (const bad of [0, -2, NaN, Infinity]) expect(addSize(registry, { code: 'B', name: '', w: 10, d: bad, h: 5 })).toBeNull();
    expect(codes(registry)).toEqual(['TOTE']);
  });

  it('a row for the setup starts with nothing in it, and a colour no other row has', () => {
    const row = emptyBin([]);
    expect(row).toMatchObject({ code: '', name: '', w: 0, d: 0, h: 0, overlap: 0, color: hexes[0] });
    expect(emptyBin([row]).color).toBe(hexes[1]);
    expect(emptyBin([]).id).not.toBe(row.id);
  });

  it('a catalog size is copied to Custom bins to be corrected: same numbers, a name that says so, the catalog untouched', () => {
    const made = copyToMine({ ...emptyBins(), colors: { 'rs-l': '#111111' } }, 'rs-l')!;
    expect(made.bin).toMatchObject({ code: 'L', name: 'ReadySpace Large (my size)', w: 8.25, d: 14.75, h: 7, overlap: 0, color: '#111111' });
    expect(made.bin.id).not.toBe('rs-l');
    expect(binTypes(made.registry).filter((t) => t.code === 'L').map((t) => t.group)).toEqual(['readyspace', 'mine']);
    // a second copy cannot have the same code among Custom bins
    expect(copyToMine(made.registry, 'rs-l')!.bin.code).toBe('L-2');
    expect(copyToMine(emptyBins(), 'mb-tote')).toBeNull();
  });

  it('changes only the named size, and never a catalog size', () => {
    const reg = withMine(TOTE, CRATE);
    const next = updateMine(reg, TOTE.id, { w: 12.5, name: 'Tote' });
    expect(next.mine).toEqual([{ ...TOTE, w: 12.5, name: 'Tote' }, CRATE]);
    expect(reg.mine[0].w).toBe(12);
    expect(updateMine(reg, 'rs-xl', { w: 1 })).toBe(reg);
    expect(updateMine(reg, 'nope', { w: 1 })).toBe(reg);
    expect(binTypes(updateMine(reg, 'rs-xl', { w: 1 }))[0].w).toBe(16.5);
  });

  it('deleting takes the size and its owned count; putting it back restores both, where it was', () => {
    const reg = setOwned(withMine(TOTE, CRATE), TOTE.id, 4);
    const gone = removeMine(reg, TOTE.id);
    expect(gone).toEqual({ mine: [CRATE], owned: {}, colors: {} });
    expect(removeMine(gone, TOTE.id)).toBe(gone);
    expect(restoreMine(gone, TOTE, 0, 4)).toEqual(reg);
    // a no-op if it is there again; and a code taken meanwhile is changed, not doubled
    expect(restoreMine(reg, TOTE, 0, 4)).toBe(reg);
    const taken = updateMine(gone, CRATE.id, { code: 'TOTE' });
    expect(codes(restoreMine(taken, TOTE, 5, null))).toEqual(['TOTE', 'TOTE-2']);
  });
});

describe('owned counts and colours', () => {
  it('a count is a whole number of zero or more; null stops tracking the size', () => {
    let reg = setOwned(withMine(TOTE), 'rs-xl', 6.9);
    reg = setOwned(reg, TOTE.id, 0);
    expect(reg.owned).toEqual({ 'rs-xl': 6, 'mb-tote': 0 });
    expect(setOwned(reg, 'rs-xl', 6)).toBe(reg);
    expect(setOwned(reg, 'rs-xl', null).owned).toEqual({ 'mb-tote': 0 });
    expect(setOwned(reg, 'rs-l', null)).toBe(reg);
    expect(setOwned(reg, 'rs-xl', -3).owned['rs-xl']).toBe(0);
    // not for a size that does not exist
    expect(setOwned(reg, 'nope', 3)).toBe(reg);
  });

  it('a colour for a catalog size is this browser’s choice; the catalog’s own colour is no choice at all', () => {
    const reg = setColor(emptyBins(), 'rs-xl', '#000000');
    expect(reg.colors).toEqual({ 'rs-xl': '#000000' });
    expect(setColor(reg, 'rs-xl', '#2563EB').colors).toEqual({});
    expect(setColor(emptyBins(), 'rs-xl', '#2563eb')).toEqual(emptyBins());
    // for one of the Custom bins it is simply its colour
    expect(setColor(withMine(TOTE), TOTE.id, '#ff0000').mine[0].color).toBe('#ff0000');
  });
});

describe('codes', () => {
  it('differ among Custom bins, by more than case and spaces', () => {
    const mine = [TOTE, CRATE];
    expect(codeProblem(mine, CRATE.id, ' tote ')).toBe('Another of your bins is called TOTE');
    expect(codeProblem(mine, CRATE.id, '')).toBe('Give it a code');
    expect(codeProblem(mine, CRATE.id, '  ')).toBe('Give it a code');
    expect(codeProblem(mine, TOTE.id, 'tote')).toBeUndefined();
    expect(codeProblem(mine, CRATE.id, 'BOX')).toBeUndefined();
  });

  it('a code that another of the Custom bins has is never saved, nor an empty one', () => {
    const reg = withMine(TOTE, CRATE);
    expect(updateMine(reg, CRATE.id, { code: 'tote' })).toBe(reg);
    expect(updateMine(reg, CRATE.id, { code: ' ' })).toBe(reg);
    expect(codes(updateMine(reg, CRATE.id, { code: ' box ' }))).toEqual(['TOTE', 'BOX']);
  });

  it('may be a catalog code: the two are different sizes, told apart by their group', () => {
    const reg = withMine({ ...TOTE, code: 'XL' });
    expect(codeProblem(reg.mine, TOTE.id, 'XL')).toBeUndefined();
    const xls = binTypes(reg).filter((t) => t.code === 'XL');
    expect(xls.map((t) => [t.group, t.id, t.w])).toEqual([['readyspace', 'rs-xl', 16.5], ['mine', 'mb-tote', 12]]);
  });

  it('a free code is the one asked for, or XL-2, XL-3…', () => {
    expect(freeCode('L', [{ code: 'XL' }])).toBe('L');
    expect(freeCode('XL', [{ code: 'xl' }, { code: ' XL-2 ' }])).toBe('XL-3');
  });

  it('a new row gets a palette colour that the fewest rows have', () => {
    expect(freeColor([])).toBe(hexes[0]);
    expect(freeColor([{ color: '#2563EB' }])).toBe(hexes[1]); // however the colour is written
    expect(freeColor([{ color: '#123456' }], '#16a34a')).toBe('#16a34a');
    const twelve = hexes.map((color) => ({ color }));
    expect(freeColor(twelve)).toBe(hexes[0]);
    expect(freeColor([...twelve, { color: hexes[0] }])).toBe(hexes[1]);
  });
});

describe('what counts as the same size', () => {
  it('code, width, depth, height and stack overlap; not the name or the colour', () => {
    expect(sameSize(TOTE, { ...TOTE, code: ' tote ' })).toBe(true);
    expect(sameSize(TOTE, { ...CRATE, code: 'TOTE', w: 12, d: 15, h: 8, overlap: 0.5 })).toBe(true);
    for (const patch of [{ code: 'TOTE2' }, { w: 12.25 }, { d: 14 }, { h: 9 }, { overlap: 0 }]) expect(sameSize(TOTE, { ...TOTE, ...patch })).toBe(false);
  });

  it('a size is a catalog size only when all of it matches, code included', () => {
    expect(catalogTwin({ code: 'xl', w: 16.5, d: 14.75, h: 7, overlap: 0 })).toMatchObject({ id: 'rs-xl', group: 'readyspace' });
    expect(catalogTwin({ code: '30250', w: 16.5, d: 14.75, h: 7, overlap: 0 })).toMatchObject({ id: 'akro-30250', code: '30250', group: 'akrobins' });
    // the short code AkroBins had before (250) still means that size, and the old code is not carried along
    const old = catalogTwin({ code: '250', w: 16.5, d: 14.75, h: 7, overlap: 0 });
    expect(old).toMatchObject({ id: 'akro-30250', code: '30250' });
    expect(old).not.toHaveProperty('oldCode');
    expect(catalogTwin({ code: '250', w: 16.5, d: 14.75, h: 6, overlap: 0 })).toBeUndefined();
    // the same numbers under another code, the code with other numbers, or with an overlap: a size of one's own
    expect(catalogTwin({ code: 'BIG', w: 16.5, d: 14.75, h: 7, overlap: 0 })).toBeUndefined();
    expect(catalogTwin({ code: 'XL', w: 16.375, d: 14.75, h: 7, overlap: 0 })).toBeUndefined();
    expect(catalogTwin({ code: 'XL', w: 16.5, d: 14.75, h: 7, overlap: 0.5 })).toBeUndefined();
  });
});

describe('sizes saved with the short AkroBin codes', () => {
  it('a layout whose AkroBins were added under the old codes (bt-239, code 239) gets the built-in AkroBins, not copies in Custom bins', () => {
    const r = adoptTypes(emptyBins(), [
      { id: 'bt-239', code: '239', name: 'AkroBin 30239', w: 8.25, d: 10.875, h: 7, overlap: 0, owned: 4, color: '#db2777' },
      { id: 'bt-210', code: '210', name: 'AkroBin 30210', w: 4.125, d: 5.375, h: 3, overlap: 0, owned: null, color: '#ca8a04' },
    ]);
    expect(r.registry.mine).toEqual([]);
    expect([...r.ids]).toEqual([['bt-239', 'akro-30239'], ['bt-210', 'akro-30210']]);
    expect(r.registry.owned).toEqual({ 'akro-30239': 4 });
  });
});

describe('who uses a size: the guard on deleting one', () => {
  const reg = withMine(TOTE, CRATE);
  const garage = layoutWith(reg, TOTE.id, 3, 'Garage');
  const shed = layoutWith(reg, TOTE.id, 1, 'Shed');
  const attic = layoutWith(reg, 'rs-s', 2, 'Attic');

  it('counts the bins of each size in a layout, on shelves and in holding', () => {
    const l = sized(garage, binTypes(reg));
    const held = addBin(l, TOTE.id, null);
    expect(usedTypes(garage)).toEqual(new Map([[TOTE.id, 3]]));
    expect(usedTypes(held.layout)).toEqual(new Map([[TOTE.id, 4]]));
    expect(usedTypes(defaultLayout())).toEqual(new Map());
  });

  it('names every layout that has bins of a size, with how many', () => {
    expect(binUsage([garage, shed, attic], TOTE.id)).toEqual([{ name: 'Garage', bins: 3 }, { name: 'Shed', bins: 1 }]);
    expect(binUsage([garage, shed, attic], 'rs-s')).toEqual([{ name: 'Attic', bins: 2 }]);
    // a size nothing uses may go
    expect(binUsage([garage, shed, attic], CRATE.id)).toEqual([]);
    expect(binUsage([{ ...garage, name: '  ' }], TOTE.id)).toEqual([{ name: 'Untitled layout', bins: 3 }]);
  });

  it('a size deleted anyway is not lost from the layout: its stacks are reported, and nothing else breaks', () => {
    // (the app refuses this; a second tab can still get there first)
    const after = sized(garage, binTypes(removeMine(reg, TOTE.id)));
    const problems = validateLayout(after).filter((p) => p.level === 'error');
    // three totes on a 17" tier are a stack of two and a single: one problem per stack
    expect(problems).toHaveLength(2);
    for (const p of problems) expect(p.message).toMatch(/bin size that no longer exists\. Delete it, or put the size back in Setup → Bins\./);
    expect(usedTypes(after)).toEqual(new Map([[TOTE.id, 3]]));
  });
});

/** The stacks on the first tier: which, where, and the bins in each. */
const bins = (l: Layout) => l.units[0].shelves[1].columns.map((c) => isBin(c.things[0]) && [c.id, c.x, binsOf(c).map(({ typeId: _size, ...b }) => b)]);

describe('taking sizes in from a file or an older layout', () => {
  it('a catalog id is that catalog size, whatever numbers came with it', () => {
    const r = adoptTypes(emptyBins(), [file({ id: 'rs-l', code: 'L', w: 8, d: 14, h: 7 })]);
    expect(r.registry).toEqual(emptyBins());
    expect([...r.ids]).toEqual([['rs-l', 'rs-l']]);
    expect(r.added).toEqual([]);
  });

  it('a size that is exactly a catalog size becomes it, under the catalog’s id', () => {
    const start = emptyBins();
    const r = adoptTypes(start, [file({ id: 'bt-239', code: '239', name: 'AkroBin 30239', w: 8.25, d: 10.875, h: 7 }), file({ id: 'mine-xl', code: 'xl', w: 16.5, d: 14.75, h: 7 })]);
    expect(r.registry).toBe(start);
    expect([...r.ids]).toEqual([['bt-239', 'akro-30239'], ['mine-xl', 'rs-xl']]);
  });

  it('anything else becomes one of the Custom bins, keeping its id, code, name, numbers and colour', () => {
    const r = adoptTypes(emptyBins(), [file({ id: 'bt-tote', code: 'tote', name: ' ', w: 12, d: 15, h: 8, overlap: 0.5, color: '#475569' })]);
    expect(r.registry.mine).toEqual([{ id: 'bt-tote', code: 'TOTE', name: 'TOTE', w: 12, d: 15, h: 8, overlap: 0.5, color: '#475569' }]);
    expect(r.added).toEqual(r.registry.mine);
    expect([...r.ids]).toEqual([['bt-tote', 'bt-tote']]);
  });

  it('a catalog code with other numbers is a size of one’s own, not the catalog’s', () => {
    const r = adoptTypes(emptyBins(), [file({ id: 'my-xl', code: 'XL', w: 16.375, d: 14.75, h: 7 })]);
    expect(r.registry.mine).toMatchObject([{ id: 'my-xl', code: 'XL', w: 16.375 }]);
    expect(r.renamed).toEqual([]);
  });

  it('the same size from two layouts is kept once, whatever each called its id, name or colour', () => {
    const first = adoptTypes(emptyBins(), [file({ id: 'a-tote', code: 'TOTE', name: 'Tote', w: 12, d: 15, h: 8 })]);
    const second = adoptTypes(first.registry, [file({ id: 'b-tote', code: 'tote', name: 'The grey ones', w: 12, d: 15, h: 8, color: '#000000' })]);
    expect(second.registry).toBe(first.registry);
    expect(second.added).toEqual([]);
    expect([...second.ids]).toEqual([['b-tote', 'a-tote']]);
    expect(first.registry.mine).toMatchObject([{ id: 'a-tote', name: 'Tote', color: '#2563eb' }]);
  });

  it('two different sizes under one code both stay: the later one is TOTE-2, and that is reported', () => {
    const first = adoptTypes(emptyBins(), [file({ id: 'a-tote', code: 'TOTE', w: 12, d: 15, h: 8 })]);
    const second = adoptTypes(first.registry, [file({ id: 'b-tote', code: 'TOTE', w: 14, d: 15, h: 8 })]);
    expect(second.registry.mine.map((m) => [m.id, m.code, m.w])).toEqual([['a-tote', 'TOTE', 12], ['b-tote', 'TOTE-2', 14]]);
    expect(second.renamed).toEqual([{ from: 'TOTE', to: 'TOTE-2' }]);
  });

  it('two different sizes under one id both stay: the later one gets another id, the same one every time', () => {
    const first = adoptTypes(emptyBins(), [file({ id: 'bt-new', code: 'A', w: 12 })]);
    const again = () => adoptTypes(first.registry, [file({ id: 'bt-new', code: 'B', w: 14 })]);
    expect(again().registry.mine.map((m) => m.id)).toEqual(['bt-new', 'bt-new-2']);
    expect([...again().ids]).toEqual([['bt-new', 'bt-new-2']]);
    expect(again().registry).toEqual(again().registry);
  });

  it('owned counts: the larger of the one here and the one that came', () => {
    let reg: BinRegistry = { mine: [TOTE], owned: { 'rs-xl': 6, 'mb-tote': 2 }, colors: {} };
    reg = adoptTypes(reg, [file({ id: 'rs-xl', owned: 4 }), file({ id: 'rs-s', owned: 20 }), file({ ...TOTE, owned: 9 }), file({ id: 'rs-l', owned: null })]).registry;
    expect(reg.owned).toEqual({ 'rs-xl': 6, 'rs-s': 20, 'mb-tote': 9 });
    // a count of 0 is a count
    expect(adoptTypes(emptyBins(), [file({ id: 'rs-m', owned: 0 })]).registry.owned).toEqual({ 'rs-m': 0 });
  });

  it('a colour for a catalog size is kept only for this browser’s own data, and only where none was chosen', () => {
    const black = [file({ id: 'rs-xl', color: '#000000' }), file({ id: 'rs-l', color: '#0891B2' })];
    expect(adoptTypes(emptyBins(), black).registry.colors).toEqual({});
    expect(adoptTypes(emptyBins(), black, { colors: true }).registry.colors).toEqual({ 'rs-xl': '#000000' });
    const chosen = { ...emptyBins(), colors: { 'rs-xl': '#ffffff' } };
    expect(adoptTypes(chosen, black, { colors: true }).registry).toBe(chosen);
  });

  it('the stacks of a layout then point at the sizes as they are called here', () => {
    const theirs = withMine({ ...TOTE, id: 'x-tote' });
    const layout = layoutWith(theirs, 'x-tote', 2);
    const taken = adoptTypes(withMine(TOTE), asFileTypes(theirs));
    expect([...taken.ids]).toEqual([['x-tote', 'mb-tote']]);
    const here = remapTypes(layout, taken.ids);
    expect(usedTypes(here)).toEqual(new Map([['mb-tote', 2]]));
    expect(usedTypes(layout)).toEqual(new Map([['x-tote', 2]]));
    // bins, IDs and positions are the same ones
    expect(bins(here)).toEqual(bins(layout));
    expect(validateLayout(sized(here, binTypes(taken.registry)))).toEqual([]);
    // nothing to change: the same object
    expect(remapTypes(here, taken.ids)).toBe(here);
  });

  it('a registry as a file carries it: Custom bins, and the catalog sizes with a count', () => {
    const reg: BinRegistry = { mine: [TOTE], owned: { 'rs-xl': 6 }, colors: { 'rs-l': '#000000' } };
    expect(asFileTypes(reg).map((t) => [t.id, t.owned])).toEqual([['rs-xl', 6], ['mb-tote', null]]);
    expect(asFileTypes(reg).every((t) => !('group' in t))).toBe(true);
  });
});

describe('the registry in storage', () => {
  let data: Map<string, string>;
  beforeEach(() => {
    data = fakeStorage();
  });

  it('nothing saved: an empty registry, and nothing is written for looking', () => {
    expect(loadBins()).toEqual({ registry: emptyBins(), raw: null });
    expect(data.size).toBe(0);
  });

  it('round-trips under its own key', () => {
    const reg: BinRegistry = { mine: [TOTE, CRATE], owned: { 'rs-xl': 6, 'mb-tote': 2 }, colors: { 'rs-l': '#000000' } };
    const saved = saveBins(reg, null);
    expect(saved.ok && saved.raw).toBe(data.get(BINS_KEY));
    expect([...data.keys()]).toEqual(['shelfvis.bins.v1']);
    expect(loadBins()).toEqual({ registry: reg, raw: data.get(BINS_KEY) });
  });

  it('refuses to overwrite what another tab saved in the meantime', () => {
    const first = saveBins(withMine(TOTE), null);
    if (!first.ok) throw new Error('expected the first save to work');
    const theirs = JSON.stringify(withMine(CRATE));
    data.set(BINS_KEY, theirs);
    expect(saveBins(withMine(TOTE, CRATE), first.raw)).toEqual({ ok: false, conflict: true });
    expect(data.get(BINS_KEY)).toBe(theirs);
    expect(saveBins(withMine(TOTE, CRATE), theirs).ok).toBe(true);
  });

  it('says so when storage cannot be written, and reads as empty when it cannot be read', () => {
    fakeStorage({ failWrites: true });
    expect(saveBins(withMine(TOTE), undefined)).toEqual({ ok: false, conflict: false });
    fakeStorage({ failReads: true });
    expect(loadBins()).toEqual({ registry: emptyBins(), raw: undefined });
    fakeStorage().set(BINS_KEY, '{not json');
    expect(loadBins()).toEqual({ registry: emptyBins(), raw: '{not json' });
  });

  it('reads anything without throwing, and leaves out what cannot be used', () => {
    for (const junk of [null, 'x', 3, [], { mine: 'no' }, { mine: [null, 4, {}] }]) expect(parseRegistry(junk)).toEqual(emptyBins());
    const reg = parseRegistry({
      mine: [
        TOTE,
        { ...CRATE, id: 'mb-tote' }, // an id that is taken
        { ...CRATE, code: ' tote ' }, // a code that is taken
        { ...CRATE, id: 'rs-xl' }, // a catalog id
        { ...CRATE, w: 0 }, // not a size
        { ...CRATE, id: 'mb-plain', code: 'plain', name: '', overlap: -1, color: 'red' },
      ],
      owned: { 'rs-xl': 6.7, 'mb-tote': 0, 'mb-gone': 3, 'rs-l': -1, 'rs-m': 'many' },
      colors: { 'rs-xl': '#000000', 'rs-l': '#0891b2', 'mb-tote': '#000000', 'rs-m': 'green' },
    });
    expect(reg).toEqual({
      mine: [TOTE, { id: 'mb-plain', code: 'PLAIN', name: 'PLAIN', w: 13, d: 13, h: 11, overlap: 0, color: '#64748b' }],
      owned: { 'rs-xl': 6, 'mb-tote': 0 },
      colors: { 'rs-xl': '#000000' },
    });
  });
});
