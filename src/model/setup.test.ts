import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, defaultLayout } from './defaults';
import { parseLayout } from './io';
import { blankBinType, emptyBinType, presetRows } from './binSizes';
import { addBin, addItem, newItem, updateBinType } from './ops';
import { BIN_PRESETS, presetBinTypes } from './presets';
import { countBins, validateLayout } from './rules';
import {
  binProblems, blankDraft, buildRoom, emptyCopy, freeName, ownerRoom, SETUP_LIMITS, shelvingProblems, tierHeights, withPerTier, withTiers, type RoomDraft,
} from './setup';

const wire: RoomDraft = { ...blankDraft(), w: 48, d: 24, clearH: 15, topH: 20 };
const shape = (l: ReturnType<typeof buildRoom>) => l.units.map((u) => u.shelves.map((s) => [s.code, s.w, s.d, s.h, s.open]));

describe('the setup draft', () => {
  it('starts with one unit of three tiers under an open top, and no measurement invented', () => {
    expect(blankDraft()).toEqual({ units: 1, w: null, d: null, tiers: 3, clearH: null, perTier: false, tierH: [null, null, null], openTop: true, topH: null });
  });

  it('asks for every measurement it needs, by field', () => {
    expect(shelvingProblems(blankDraft())).toEqual({ w: 'Enter the width', d: 'Enter the depth', clearH: 'Measure and enter it', topH: 'Enter a height' });
    expect(shelvingProblems(wire)).toEqual({});
    // no open top: its height is not asked for
    expect(shelvingProblems({ ...wire, openTop: false, topH: null })).toEqual({});
  });

  it('refuses sizes that cannot be right', () => {
    expect(shelvingProblems({ ...wire, w: SETUP_LIMITS.w + 1 })).toEqual({ w: 'At most 240″' });
    expect(shelvingProblems({ ...wire, d: 100 })).toEqual({ d: 'At most 96″' });
    expect(shelvingProblems({ ...wire, clearH: 121, topH: 500 })).toEqual({ clearH: 'At most 120″', topH: 'At most 120″' });
    expect(shelvingProblems({ ...wire, w: 0 })).toEqual({ w: 'Must be more than 0' });
    expect(shelvingProblems({ ...wire, units: 21 })).toEqual({ units: 'A whole number from 1 to 20' });
    expect(shelvingProblems({ ...wire, units: 0 })).toEqual({ units: 'A whole number from 1 to 20' });
    expect(shelvingProblems({ ...wire, units: 2.5 })).toEqual({ units: 'A whole number from 1 to 20' });
    expect(shelvingProblems(withTiers(wire, 13))).toEqual({ tiers: 'A whole number from 1 to 12' });
    expect(shelvingProblems({ ...wire, units: 20, w: 240, d: 96, clearH: 120, topH: 120 })).toEqual({});
  });

  it('tiers with different spacing: each one is asked for, starting from the common height', () => {
    const per = withPerTier(wire, true);
    expect(per.tierH).toEqual([15, 15, 15]);
    expect(shelvingProblems(per)).toEqual({});
    const uneven = { ...per, tierH: [20, null, 12] };
    expect(shelvingProblems(uneven)).toEqual({ tier2: 'Measure and enter it' });
    expect(tierHeights(uneven)).toEqual([20, null, 12]);
    // the common height no longer matters
    expect(shelvingProblems({ ...uneven, clearH: null, tierH: [20, 14, 12] })).toEqual({});
    // more tiers: the ones typed are kept, the new ones start at the common height
    expect(withTiers(uneven, 5).tierH).toEqual([20, null, 12, 15, 15]);
    expect(withTiers(uneven, 2).tierH).toEqual([20, null]);
    // back to one spacing: the common height is used again, whatever the tiers said
    expect(tierHeights(withPerTier(uneven, false))).toEqual([15, 15, 15]);
  });
});

describe('the room a setup makes', () => {
  it('has as many identical units as asked for, tiers under an open top, the chosen bins, and nothing on it', () => {
    const room = buildRoom('Garage', { ...wire, units: 3 }, presetBinTypes('akrobins'));
    expect(room.name).toBe('Garage');
    expect(room.units.map((u) => u.name)).toEqual(['Unit 1', 'Unit 2', 'Unit 3']);
    const unit = [['TOP', 48, 24, 20, true], ['T3', 48, 24, 15, false], ['T2', 48, 24, 15, false], ['T1', 48, 24, 15, false]];
    expect(shape(room)).toEqual([unit, unit, unit]);
    expect(room.units[0].shelves.map((s) => s.name)).toEqual(['Top', 'Tier 3', 'Tier 2', 'Tier 1']);
    expect(room.binTypes).toEqual(presetBinTypes('akrobins'));
    expect(room.settings).toEqual(DEFAULT_SETTINGS);
    expect(room.holding).toEqual([]);
    expect(room.lastRef).toEqual({ bin: 0, item: 0 });
    expect(validateLayout(room)).toEqual([]);
    // every unit, shelf and the layout have ids of their own
    const ids = [room.id, ...room.units.flatMap((u) => [u.id, ...u.shelves.map((s) => s.id)])];
    expect(new Set(ids).size).toBe(ids.length);
    // and it is a layout like any other: it survives a save and a load
    expect(shape(parseLayout(JSON.stringify(room)))).toEqual(shape(room));
  });

  it('per-tier spacing puts each height on its own tier, Tier 1 at the bottom', () => {
    const room = buildRoom('', { ...withPerTier(wire, true), tierH: [22, 14, 10] }, []);
    expect(shape(room)).toEqual([[['TOP', 48, 24, 20, true], ['T3', 48, 24, 10, false], ['T2', 48, 24, 14, false], ['T1', 48, 24, 22, false]]]);
    expect(room.name).toBe('Default');
    expect(room.binTypes).toEqual([]);
  });

  it('without an open top the highest tier is the top shelf, and it is closed', () => {
    const room = buildRoom('Closet', { ...withTiers(wire, 2), openTop: false }, []);
    expect(shape(room)).toEqual([[['T2', 48, 24, 15, false], ['T1', 48, 24, 15, false]]]);
  });

  it('tidies the codes and names of the bin sizes', () => {
    const [a] = presetBinTypes('readyspace');
    const room = buildRoom('x', wire, [{ ...a, code: ' xl ', name: '  ' }]);
    expect(room.binTypes[0]).toMatchObject({ code: 'XL', name: 'XL' });
  });
});

describe('bin sizes in the setup', () => {
  it('an empty list and the presets are fine', () => {
    expect(binProblems([])).toEqual(new Map());
    expect(binProblems(presetBinTypes('readyspace'))).toEqual(new Map());
    expect(binProblems(presetBinTypes('akrobins'))).toEqual(new Map());
  });

  it('names what is wrong with a row: no code, a code used twice, a size that is missing', () => {
    const [xl, l, mw] = presetBinTypes('readyspace');
    const twin = { ...l, id: 'twin', code: 'xl' };
    const blank = { ...mw, code: ' ' };
    const flat = { ...blankBinType([]), id: 'flat', h: 0 };
    const taken = 'Another size is also called XL';
    expect(binProblems([xl, twin, blank, flat])).toEqual(
      new Map([
        [xl.id, { code: taken, sizes: false, unfinished: false }],
        ['twin', { code: taken, sizes: false, unfinished: false }],
        [mw.id, { code: 'Give it a code', sizes: false, unfinished: true }],
        ['flat', { sizes: true, unfinished: true }],
      ]),
    );
  });

  it('two rows with no code yet are unfinished, not twins of each other', () => {
    const [a, b] = [emptyBinType([]), emptyBinType([])];
    expect(binProblems([a, b])).toEqual(
      new Map([[a.id, { code: 'Give it a code', sizes: true, unfinished: true }], [b.id, { code: 'Give it a code', sizes: true, unfinished: true }]]),
    );
  });

  it('a mix of makers and sizes of one’s own makes the room with exactly those bins', () => {
    const [READYSPACE, AKROBINS] = BIN_PRESETS;
    let bins = presetRows([], [READYSPACE.bins[0]]);
    bins = [...bins, ...presetRows(bins, [AKROBINS.bins[6]])];
    bins = [...bins, { ...emptyBinType(bins), code: 'TOTE', name: 'Grey tote', w: 15, d: 21.25, h: 12.5 }];
    expect(binProblems(bins)).toEqual(new Map());
    const room = buildRoom('Mixed', wire, bins);
    expect(room.binTypes.map((t) => [t.code, t.w, t.d, t.h])).toEqual([['XL', 16.5, 14.75, 7], ['239', 8.25, 10.875, 7], ['TOTE', 15, 21.25, 12.5]]);
    expect(new Set(room.binTypes.map((t) => t.color)).size).toBe(3);
    expect(validateLayout(room)).toEqual([]);
    expect(validateLayout(buildRoom('Bare', wire, []))).toEqual([]);
  });
});

describe('the developer’s room', () => {
  it('is four units of 70 × 22, each an open top (24") over three 17" tiers, with the ReadySpace sizes and nothing placed', () => {
    const room = ownerRoom();
    const unit = [['TOP', 70, 22, 24, true], ['T3', 70, 22, 17, false], ['T2', 70, 22, 17, false], ['T1', 70, 22, 17, false]];
    expect(shape(room)).toEqual([unit, unit, unit, unit]);
    expect(room.units.map((u) => u.name)).toEqual(['Unit 1', 'Unit 2', 'Unit 3', 'Unit 4']);
    expect(room.binTypes).toEqual(presetBinTypes('readyspace'));
    expect(room.settings).toEqual(DEFAULT_SETTINGS);
    expect(room.name).toBe('Default');
    expect([...countBins(room).values()].every((n) => n.total === 0)).toBe(true);
    expect(room.holding).toEqual([]);
  });
});

/** A room in use: its own rules and names, an owned count, a unit without an open top, things on a shelf and in holding. */
function busy() {
  let l = ownerRoom('Garage');
  l = { ...l, settings: { gap: 0.5, headroom: 1, snap: 0.5, codes: 'position' } };
  l = updateBinType(l, 'bt-xl', { owned: 6, w: 17 });
  l.units[1].name = 'Back wall';
  l.units[1].shelves[2] = { ...l.units[1].shelves[2], name: 'Paint', code: 'P', h: 12 };
  l.units[2].shelves.shift(); // no open top on the third unit
  const tier = l.units[0].shelves[1].id;
  l = addBin(l, 'bt-xl', tier).layout;
  l = addBin(l, 'bt-s', tier).layout;
  l = addItem(l, newItem({ label: 'Monitor', w: 24, d: 8, h: 16 }), tier).layout;
  l = addBin(l, 'bt-m', null).layout;
  return l;
}

describe('a new layout with the same shelves and bins', () => {
  it('copies units, shelves, bin sizes (with owned counts) and rules; nothing is placed and IDs start again', () => {
    const from = busy();
    expect(from.lastRef).toEqual({ bin: 3, item: 1 });
    const copy = emptyCopy(from, 'Layout 2');
    expect(copy.name).toBe('Layout 2');
    expect(copy.id).not.toBe(from.id);
    expect(copy.units.map((u) => [u.name, u.shelves.map((s) => [s.name, s.code, s.w, s.d, s.h, s.open])])).toEqual(
      from.units.map((u) => [u.name, u.shelves.map((s) => [s.name, s.code, s.w, s.d, s.h, s.open])]),
    );
    expect(copy.units[1].shelves[2]).toMatchObject({ name: 'Paint', code: 'P', h: 12 });
    expect(copy.units[2].shelves[0].open).toBe(false);
    expect(copy.binTypes).toEqual(from.binTypes);
    expect(copy.binTypes[0]).toMatchObject({ owned: 6, w: 17 });
    expect(copy.settings).toEqual(from.settings);
    expect(copy.units.every((u) => u.shelves.every((s) => s.columns.length === 0))).toBe(true);
    expect(copy.holding).toEqual([]);
    expect(copy.lastRef).toEqual({ bin: 0, item: 0 });
    expect(validateLayout(copy)).toEqual([]);
  });

  it('shares nothing with the layout it was copied from', () => {
    const from = busy();
    const before = JSON.stringify(from);
    const copy = emptyCopy(from, 'Layout 2');
    const fromIds = new Set(from.units.flatMap((u) => [u.id, ...u.shelves.map((s) => s.id)]));
    for (const u of copy.units) for (const id of [u.id, ...u.shelves.map((s) => s.id)]) expect(fromIds.has(id)).toBe(false);
    copy.binTypes[0].w = 1;
    copy.settings.gap = 9;
    copy.units[0].shelves[0].w = 1;
    expect(JSON.stringify(from)).toBe(before);
  });
});

describe('names for new layouts', () => {
  it('uses the name if it is free, else adds a number', () => {
    const have = [defaultLayout('Default'), defaultLayout('default 2'), defaultLayout('  ')];
    expect(freeName('Garage', have)).toBe('Garage');
    expect(freeName('Default', have)).toBe('Default 3');
    expect(freeName('Untitled layout', have)).toBe('Untitled layout 2');
    expect(freeName('Default', [])).toBe('Default');
  });
});
