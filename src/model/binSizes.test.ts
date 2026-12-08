import { describe, expect, it } from 'vitest';
import { blankBinType, emptyBinType, freeCode, freeColor, hasPreset, presetRows } from './binSizes';
import { PALETTE } from './defaults';
import { addBinTypes } from './ops';
import { BIN_PRESETS, presetBinTypes, presetTypeId } from './presets';
import { validateLayout } from './rules';
import { binProblems } from './setup';
import { testRoom } from './testing';
import type { BinType } from './types';

const [READYSPACE, AKROBINS] = BIN_PRESETS;
const rs = (code: string) => READYSPACE.bins.find((b) => b.code === code)!;
const akro = (code: string) => AKROBINS.bins.find((b) => b.code === code)!;
const hexes = PALETTE.map((c) => c.hex);
/** Append rows the way the picker's callers do. */
const add = (types: BinType[], ...rows: BinType[][]) => [...types, ...rows.flat()];
const own = (patch: Partial<BinType>): BinType => ({ ...blankBinType([]), ...patch });

describe('a row from a preset', () => {
  it('is the preset: its code, name and sizes, nothing owned, no overlap', () => {
    expect(presetRows([], [rs('XL')])).toEqual([{ id: 'bt-xl', code: 'XL', name: 'ReadySpace Extra-Large', w: 16.5, d: 14.75, h: 7, overlap: 0, owned: null, color: '#2563eb' }]);
    expect(presetRows([], [akro('239')])).toEqual([{ id: 'bt-239', code: '239', name: 'AkroBin 30239', w: 8.25, d: 10.875, h: 7, overlap: 0, owned: null, color: '#db2777' }]);
  });

  it('a whole line at once is the line, in its order', () => {
    expect(presetRows([], READYSPACE.bins)).toEqual(presetBinTypes('readyspace'));
    expect(presetRows([], AKROBINS.bins)).toEqual(presetBinTypes('akrobins'));
  });

  it('every preset has an id of its own, so brands mix in one list', () => {
    const all = BIN_PRESETS.flatMap((s) => s.bins);
    expect(new Set(all.map(presetTypeId)).size).toBe(all.length);
    const both = presetRows([], all);
    expect(both).toHaveLength(19);
    expect(new Set(both.map((t) => t.code)).size).toBe(19);
    expect(binProblems(both)).toEqual(new Map());
  });
});

describe('a preset that is in the list', () => {
  it('is not added twice: alone, or as part of its line', () => {
    const list = presetRows([], [rs('XL'), rs('M')]);
    expect(hasPreset(list, rs('XL'))).toBe(true);
    expect(hasPreset(list, rs('L'))).toBe(false);
    expect(hasPreset(list, akro('250'))).toBe(false); // the same size from another maker is another bin
    expect(presetRows(list, [rs('XL')])).toEqual([]);
    expect(presetRows(list, READYSPACE.bins).map((t) => t.code)).toEqual(['L', 'MW', 'MT', 'S', 'XS']);
    expect(presetRows([], [rs('S'), rs('S')])).toHaveLength(1);
  });

  it('stays in it however its row is edited: measured, renamed, given another code', () => {
    const [xl] = presetRows([], [rs('XL')]);
    const measured = [{ ...xl, code: 'BIG', name: 'Garage bins', w: 16.375, color: '#000000' }];
    expect(hasPreset(measured, rs('XL'))).toBe(true);
    expect(presetRows(measured, READYSPACE.bins)).toHaveLength(6);
  });

  it('is available again once its row is deleted', () => {
    const list = presetRows([], READYSPACE.bins).filter((t) => t.code !== 'MT');
    expect(READYSPACE.bins.filter((b) => !hasPreset(list, b)).map((b) => b.code)).toEqual(['MT']);
    expect(presetRows(list, READYSPACE.bins).map((t) => t.code)).toEqual(['MT']);
  });

  it('the default bins of a layout count as the ReadySpace sizes', () => {
    const room = testRoom();
    expect(READYSPACE.bins.every((b) => hasPreset(room.binTypes, b))).toBe(true);
    expect(AKROBINS.bins.some((b) => hasPreset(room.binTypes, b))).toBe(false);
  });
});

describe('a code that is taken', () => {
  it('is made unique when a preset is added: XL, then XL-2, XL-3', () => {
    const mine = [own({ id: 'mine', code: 'xl', w: 20 })];
    const [added] = presetRows(mine, [rs('XL')]);
    expect(added).toMatchObject({ id: 'bt-xl', code: 'XL-2', name: 'ReadySpace Extra-Large', w: 16.5 });
    expect(binProblems(add(mine, [added]))).toEqual(new Map());
    expect(freeCode('XL', [...mine, own({ code: ' XL-2 ' })])).toBe('XL-3');
    expect(freeCode('L', mine)).toBe('L');
  });

  it('within one go as well', () => {
    const mine = [own({ id: 'a', code: '250' }), own({ id: 'b', code: '250-2' })];
    expect(presetRows(mine, AKROBINS.bins).find((t) => t.id === 'bt-250')!.code).toBe('250-3');
  });
});

describe('the colour of a new row', () => {
  it('is the preset’s own while no row has it', () => {
    expect(presetRows([], READYSPACE.bins).map((t) => t.color)).toEqual(READYSPACE.bins.map((b) => b.color));
  });

  it('is another one from the palette when a row has it already, so rows from different makers differ', () => {
    // the ReadySpace XL and the AkroBin 30250 are both blue in their own lines
    expect(rs('XL').color).toBe(akro('250').color);
    const list = add([], presetRows([], [rs('XL')]));
    const mixed = add(list, presetRows(list, [akro('250'), akro('239')]));
    expect(mixed.map((t) => t.color)).toEqual(['#2563eb', '#0891b2', '#db2777']);
    for (const t of mixed) expect(hexes).toContain(t.color);
  });

  it('twelve rows have twelve colours; after that the colours are shared evenly', () => {
    const twelve = presetRows([], [...READYSPACE.bins, ...AKROBINS.bins.slice(0, 5)]);
    expect(new Set(twelve.map((t) => t.color)).size).toBe(12);
    const all = presetRows([], [...READYSPACE.bins, ...AKROBINS.bins]);
    const perColour = hexes.map((h) => all.filter((t) => t.color === h).length);
    expect(Math.max(...perColour)).toBe(2);
    expect(Math.min(...perColour)).toBe(1);
  });

  it('a row of one’s own gets a free palette colour too', () => {
    const list = presetRows([], [rs('XL'), rs('L')]);
    expect(blankBinType(list).color).toBe('#7c3aed');
    expect(emptyBinType(list).color).toBe('#7c3aed');
    expect(freeColor([])).toBe(hexes[0]);
    expect(freeColor([own({ color: '#2563EB' })])).toBe(hexes[1]); // however the colour is written
    expect(freeColor([own({ color: '#123456' })], '#16a34a')).toBe('#16a34a');
  });
});

describe('a row of one’s own', () => {
  it('in the setup starts with nothing in it: that is what "not typed yet" looks like', () => {
    const row = emptyBinType([]);
    expect(row).toMatchObject({ code: '', name: '', w: 0, d: 0, h: 0, overlap: 0, owned: null });
    expect(emptyBinType([]).id).not.toBe(row.id);
    expect(binProblems([row])).toEqual(new Map([[row.id, { code: 'Give it a code', sizes: true, unfinished: true }]]));
  });

  it('in a layout in use has placeholder sizes and a code of its own', () => {
    expect(blankBinType([])).toMatchObject({ code: 'NEW', name: 'New bin type', w: 10, d: 10, h: 5 });
    expect(blankBinType([own({ code: 'new' }), own({ code: 'NEW2' })]).code).toBe('NEW3');
  });
});

describe('adding bin types to a layout', () => {
  it('appends the rows, keeps what is there, and leaves the input alone', () => {
    const before = testRoom();
    const snapshot = structuredClone(before);
    const rows = presetRows(before.binTypes, [akro('239'), akro('270')]);
    const after = addBinTypes(before, rows);
    expect(before).toEqual(snapshot);
    expect(after.binTypes.slice(0, 7)).toEqual(before.binTypes);
    expect(after.binTypes.slice(7)).toEqual(rows);
    expect(after.binTypes[7]).not.toBe(rows[0]);
    expect(validateLayout(after)).toEqual([]);
    expect(addBinTypes(before, [])).toBe(before);
  });
});
