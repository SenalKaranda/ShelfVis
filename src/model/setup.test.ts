import { describe, expect, it } from 'vitest';
import { adoptTypes, binTypes, emptyBin, emptyBins, type MyBin } from './bins';
import { DEFAULT_SETTINGS, defaultLayout } from './defaults';
import { parseLayout } from './io';
import { addBin, addItem, newItem } from './ops';
import { validateLayout } from './rules';
import {
  binProblems, binRowNote, blankDraft, buildRoom, catalogCodeNote, emptyCopy, freeName, isNewSize, ownerRoom, SETUP_LIMITS, shelvingProblems, tidyRows, tierHeights, withPerTier, withTiers,
  type RoomDraft,
} from './setup';
import { sized } from './sized';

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

/** With nothing of one's own: the catalog. */
const CATALOG_SIZES = binTypes(emptyBins());

describe('the room a setup makes', () => {
  it('has as many identical units as asked for, tiers under an open top, and nothing on it', () => {
    const room = buildRoom('Garage', { ...wire, units: 3 });
    expect(room.name).toBe('Garage');
    expect(room.version).toBe(3);
    expect(room.units.map((u) => u.name)).toEqual(['Unit 1', 'Unit 2', 'Unit 3']);
    const unit = [['TOP', 48, 24, 20, true], ['T3', 48, 24, 15, false], ['T2', 48, 24, 15, false], ['T1', 48, 24, 15, false]];
    expect(shape(room)).toEqual([unit, unit, unit]);
    expect(room.units[0].shelves.map((s) => s.name)).toEqual(['Top', 'Tier 3', 'Tier 2', 'Tier 1']);
    expect(room.settings).toEqual(DEFAULT_SETTINGS);
    expect(room.holding).toEqual([]);
    expect(room.lastRef).toEqual({ bin: 0, item: 0 });
    expect(validateLayout(sized(room, CATALOG_SIZES))).toEqual([]);
    // every unit, shelf and the layout have ids of their own
    const ids = [room.id, ...room.units.flatMap((u) => [u.id, ...u.shelves.map((s) => s.id)])];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('holds no bin sizes: those are not a layout’s, and every built-in size can be placed in it at once', () => {
    const room = buildRoom('Garage', wire);
    expect('binTypes' in room).toBe(false);
    const l = sized(room, CATALOG_SIZES);
    for (const id of ['rs-xl', 'akro-30239']) expect(addBin(l, id, room.units[0].shelves[1].id).ok).toBe(true);
    // and it is a layout like any other: it survives a save and a load, without sizes in it
    const saved = parseLayout(JSON.stringify(room), { lenient: true });
    expect(shape(saved.layout)).toEqual(shape(room));
    expect(saved.types).toEqual([]);
  });

  it('per-tier spacing puts each height on its own tier, Tier 1 at the bottom', () => {
    const room = buildRoom('', { ...withPerTier(wire, true), tierH: [22, 14, 10] });
    expect(shape(room)).toEqual([[['TOP', 48, 24, 20, true], ['T3', 48, 24, 10, false], ['T2', 48, 24, 14, false], ['T1', 48, 24, 22, false]]]);
    expect(room.name).toBe('Default');
  });

  it('without an open top the highest tier is the top shelf, and it is closed', () => {
    const room = buildRoom('Closet', { ...withTiers(wire, 2), openTop: false });
    expect(shape(room)).toEqual([[['T2', 48, 24, 15, false], ['T1', 48, 24, 15, false]]]);
  });
});

/** A finished row of the bins step. */
const row = (patch: Partial<MyBin>): MyBin => ({ ...emptyBin([]), code: 'TOTE', name: 'Grey tote', w: 15, d: 21.25, h: 12.5, ...patch });
const TOTE = row({ id: 'mb-tote' });

describe('the bins step: only sizes of one’s own', () => {
  it('no rows at all is fine: the built-in sizes are there anyway', () => {
    expect(binProblems([])).toEqual(new Map());
    expect(binProblems([TOTE])).toEqual(new Map());
  });

  it('names what is wrong with a row: no code, a code used twice, a size that is missing', () => {
    const twin = row({ id: 'twin', code: 'tote', w: 9 });
    const blank = row({ id: 'blank', code: ' ' });
    const flat = row({ id: 'flat', code: 'FLAT', h: 0 });
    const taken = 'Another size is also called TOTE';
    expect(binProblems([TOTE, twin, blank, flat])).toEqual(
      new Map([
        ['mb-tote', { code: taken, sizes: false, unfinished: false }],
        ['twin', { code: taken, sizes: false, unfinished: false }],
        ['blank', { code: 'Give it a code', sizes: false, unfinished: true }],
        ['flat', { sizes: true, unfinished: true }],
      ]),
    );
  });

  it('two rows with no code yet are unfinished, not twins of each other', () => {
    const [a, b] = [emptyBin([]), emptyBin([])];
    expect(binProblems([a, b])).toEqual(
      new Map([[a.id, { code: 'Give it a code', sizes: true, unfinished: true }], [b.id, { code: 'Give it a code', sizes: true, unfinished: true }]]),
    );
  });

  it('a code that one of the Custom bins has already, for another size, is refused with that size named', () => {
    const mine = [TOTE];
    const other = row({ id: 'r', code: 'tote', w: 20 });
    expect(binProblems([other], mine)).toEqual(new Map([['r', { code: 'You already have a TOTE (15 × 21.25 × 12.5″). Give this one another code.', sizes: false, unfinished: false }]]));
    // the very same size again is fine: it is that one
    expect(binProblems([row({ id: 'r', code: 'tote' })], mine)).toEqual(new Map());
    // and nothing is said while the sizes are still being typed
    expect(binProblems([row({ id: 'r', h: 0 })], mine)).toEqual(new Map([['r', { sizes: true, unfinished: true }]]));
  });

  it('a catalog code is allowed, with a note that says where each is listed', () => {
    const xl = row({ id: 'r', code: 'xl', w: 17 });
    expect(binProblems([xl])).toEqual(new Map());
    expect(binRowNote(xl)).toBe('ReadySpace also uses the code XL. Yours is listed under Custom.');
    expect(catalogCodeNote('30250')).toBe('AkroBins also uses the code 30250. Yours is listed under Custom.');
    expect(catalogCodeNote('TOTE')).toBeUndefined();
    // the note is there as soon as the code is, before the sizes are
    expect(binRowNote(row({ code: 'XL', w: 0, d: 0, h: 0 }))).toBe('ReadySpace also uses the code XL. Yours is listed under Custom.');
    expect(binRowNote(row({ code: '', w: 0 }))).toBeUndefined();
    expect(binRowNote(TOTE)).toBeUndefined();
  });

  it('a row that is a built-in size, or one of the Custom bins, says it will not be added again', () => {
    expect(binRowNote(row({ code: 'XL', w: 16.5, d: 14.75, h: 7 }))).toBe('This is the built-in ReadySpace XL. It is under Add already, so it is not added again.');
    expect(binRowNote(row({ code: '30239', w: 8.25, d: 10.875, h: 7 }))).toBe('This is the built-in AkroBins 30239. It is under Add already, so it is not added again.');
    expect(binRowNote(row({ id: 'again' }), [TOTE])).toBe('You have this size already, under Custom. It is not added again.');
  });

  it('only a size the app does not have yet counts as new, which is what the summary names', () => {
    expect(isNewSize(row({ code: 'xl', w: 16.5, d: 14.75, h: 7 }))).toBe(false);
    expect(isNewSize(row({ id: 'again' }), [TOTE])).toBe(false);
    expect(isNewSize(row({ id: 'again' }))).toBe(true);
    // a built-in code on other numbers is a size of one's own
    expect(isNewSize(row({ code: 'XL', w: 20, d: 20, h: 10 }), [TOTE])).toBe(true);
  });

  it('the rows go to Custom bins tidied: codes in capitals, a name for each; an identical one is not doubled', () => {
    const rows = tidyRows([row({ id: 'a', code: ' tote ', name: '  ' }), row({ id: 'b', code: 'xl', name: 'Mine', w: 16.5, d: 14.75, h: 7 }), row({ id: 'c', code: 'CRATE', name: 'Milk crate', w: 13, d: 13, h: 11 })]);
    expect(rows.map((r) => [r.code, r.name])).toEqual([['TOTE', 'TOTE'], ['XL', 'Mine'], ['CRATE', 'Milk crate']]);
    const adopt = (mine: MyBin[]) => adoptTypes({ ...emptyBins(), mine }, rows.map((r) => ({ ...r, owned: null })));
    // first time: the tote and the crate are new; the XL is the catalog's
    expect(adopt([]).added.map((m) => m.code)).toEqual(['TOTE', 'CRATE']);
    // running the setup again with the same tote: only the crate is new
    const again = adopt([TOTE]);
    expect(again.added.map((m) => m.code)).toEqual(['CRATE']);
    expect(again.registry.mine.map((m) => m.id)).toEqual(['mb-tote', 'c']);
  });
});

describe('the developer’s room', () => {
  it('is four units of 70 × 22, each an open top (24") over three 17" tiers, with nothing placed', () => {
    const room = ownerRoom();
    const unit = [['TOP', 70, 22, 24, true], ['T3', 70, 22, 17, false], ['T2', 70, 22, 17, false], ['T1', 70, 22, 17, false]];
    expect(shape(room)).toEqual([unit, unit, unit, unit]);
    expect(room.units.map((u) => u.name)).toEqual(['Unit 1', 'Unit 2', 'Unit 3', 'Unit 4']);
    expect(room.settings).toEqual(DEFAULT_SETTINGS);
    expect(room.name).toBe('Default');
    expect(room.units.every((u) => u.shelves.every((s) => s.columns.length === 0))).toBe(true);
    expect(room.holding).toEqual([]);
  });
});

/** A room in use: its own rules and names, a unit without an open top, things on a shelf and in holding. */
function busy() {
  let l = sized(ownerRoom('Garage'), CATALOG_SIZES);
  l = { ...l, settings: { gap: 0.5, headroom: 1, snap: 0.5, codes: 'position' } };
  l.units[1].name = 'Back wall';
  l.units[1].shelves[2] = { ...l.units[1].shelves[2], name: 'Paint', code: 'P', h: 12 };
  l.units[2].shelves.shift(); // no open top on the third unit
  const tier = l.units[0].shelves[1].id;
  l = addBin(l, 'rs-xl', tier).layout;
  l = addBin(l, 'rs-s', tier).layout;
  l = addItem(l, newItem({ label: 'Monitor', w: 24, d: 8, h: 16 }), tier).layout;
  l = addBin(l, 'rs-m', null).layout;
  return l;
}

describe('a new layout with the same shelves', () => {
  it('copies units, shelves and rules; nothing is placed and IDs start again', () => {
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
    expect(copy.settings).toEqual(from.settings);
    expect(copy.units.every((u) => u.shelves.every((s) => s.columns.length === 0))).toBe(true);
    expect(copy.holding).toEqual([]);
    expect(copy.lastRef).toEqual({ bin: 0, item: 0 });
    // bin sizes are not copied, because they are not a layout's: the copy has them all, like any layout
    expect('binTypes' in copy).toBe(false);
    expect(validateLayout(sized(copy, CATALOG_SIZES))).toEqual([]);
  });

  it('shares nothing with the layout it was copied from', () => {
    const from = busy();
    const before = JSON.stringify(from);
    const copy = emptyCopy(from, 'Layout 2');
    const fromIds = new Set(from.units.flatMap((u) => [u.id, ...u.shelves.map((s) => s.id)]));
    for (const u of copy.units) for (const id of [u.id, ...u.shelves.map((s) => s.id)]) expect(fromIds.has(id)).toBe(false);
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
