import { describe, expect, it } from 'vitest';
import { ImportError, LAYOUT_VERSION, migrate } from './migrate';

const bin = (id: string) => ({ id, label: id, contents: '', notes: '', color: null });
const stack = (id: string, x: number, bins: string[], typeId = 'tote') => ({ id, kind: 'stack', x, typeId, bins: bins.map(bin) });
const item = (id: string, x: number, label: string) => ({ id, kind: 'item', x, item: { id: 'i-' + id, label, w: 10, d: 8, h: 2, contents: '', notes: '', color: '#475569' } });
const shelf = (id: string, columns: unknown[]) => ({ id, name: id, code: id.toUpperCase(), w: 70, d: 22, h: 17, open: false, columns });
/** A copy with every permanent ID taken out again. */
/** Without what later versions added or moved: IDs, the size a stack or bin names, and (4 → 5) an item's column holding a list of one. */
const strip = (v: unknown): unknown =>
  JSON.parse(JSON.stringify(v, (k, val: unknown) => (k === 'ref' || k === 'typeId' ? undefined : k === 'item' ? [val] : val)).replaceAll('"item":[', '"items":['));

/** A version-1 file as the first release wrote it: no IDs, no counter, no `codes` setting. Its one bin size is the owner's own. */
function v1() {
  return {
    schema: 'shelfvis',
    version: 1,
    id: 'l-old',
    name: 'Old room',
    settings: { gap: 0.25, headroom: 0.5, snap: 0.25 },
    binTypes: [{ id: 'tote', code: 'TOTE', name: 'Tote', w: 4, d: 7, h: 3, overlap: 0, owned: null, color: '#ea580c' }],
    units: [
      {
        id: 'u-1',
        name: 'Unit 1',
        shelves: [
          // stored right-to-left on purpose: IDs follow position, not file order
          shelf('top', [stack('c-right', 30, ['r1', 'r2']), item('c-mid', 10, 'Laptop'), stack('c-left', 0, ['l1', 'l2', 'l3'])]),
          shelf('low', [stack('c-low', 5, ['low1'])]),
        ],
      },
      { id: 'u-2', name: 'Unit 2', shelves: [shelf('t2', [item('c-bag', 0, 'Bag'), stack('c-u2', 20, ['u2a'])])] },
    ],
    holding: [stack('c-hold', 0, ['h1', 'h2']), item('c-hold-item', 0, 'Spare')],
    updatedAt: '2025-01-01T00:00:00.000Z',
  };
}

/** [internal id, permanent ID] of everything, in file order. */
function refs(layout: Record<string, unknown>) {
  type Col = { kind: string; bins?: Array<{ id: string; ref: string }>; items?: Array<{ id: string; ref: string }> };
  const cols = [
    ...(layout.units as Array<{ shelves: Array<{ columns: Col[] }> }>).flatMap((u) => u.shelves.flatMap((s) => s.columns)),
    ...(layout.holding as Col[]),
  ];
  return Object.fromEntries(cols.flatMap((c) => (c.kind === 'item' ? c.items!.map((i) => [i.id, i.ref]) : c.bins!.map((b) => [b.id, b.ref]))));
}


type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Columns in today's shape, written the way version 5 had them: bins or items under the column, the column a stack or an item. */
const olderColumns = (cols: unknown): unknown =>
  !Array.isArray(cols)
    ? cols
    : cols.map((c: unknown) => {
        if (!isObj(c) || !Array.isArray(c.things)) return c;
        const { z: _z, things, ...rest } = c;
        const list = (things as Json[]).map(({ kind: _kind, turned: _turned, ...t }) => t);
        return (things as Json[])[0]?.kind === 'item' ? { ...rest, kind: 'item', items: list } : { ...rest, kind: 'stack', bins: list };
      });
/**
 * A file brought up to date, with its columns written the way version 5 had them. The steps up
 * to 5 are tested by what they did then; what the step to 6 does with that is tested further down.
 */
function asV5(raw: Json): Json {
  const out = migrate(raw);
  const units = !Array.isArray(out.units)
    ? out.units
    : out.units.map((u: unknown) => (!isObj(u) || !Array.isArray(u.shelves) ? u : { ...u, shelves: u.shelves.map((s: unknown) => (isObj(s) ? { ...s, columns: olderColumns(s.columns) } : s)) }));
  return { ...out, units, holding: olderColumns(out.holding) };
}

describe('migrate 1 → 2 (and on to today’s version)', () => {
  it('gives every bin and item an ID in reading order: units, shelves top to bottom, columns left to right, levels bottom to top, then holding', () => {
    const out = asV5(v1());
    expect(out.version).toBe(6);
    expect(LAYOUT_VERSION).toBe(6);
    expect(refs(out)).toEqual({
      // Unit 1 › top: left stack, the laptop, right stack
      l1: 'B-001', l2: 'B-002', l3: 'B-003', 'i-c-mid': 'I-001', r1: 'B-004', r2: 'B-005',
      // Unit 1 › low, then Unit 2
      low1: 'B-006', 'i-c-bag': 'I-002', u2a: 'B-007',
      // holding last, in its own order
      h1: 'B-008', h2: 'B-009', 'i-c-hold-item': 'I-003',
    });
    expect(out.lastRef).toEqual({ bin: 9, item: 3 });
  });

  it('is deterministic, and does not change the file it was given', () => {
    const file = v1();
    const snapshot = structuredClone(file);
    const a = asV5(file);
    expect(file).toEqual(snapshot);
    expect(asV5(v1())).toEqual(a);
    // the columns stay in file order; only the IDs follow position
    const top = (a.units as Array<{ shelves: Array<{ columns: Array<{ id: string }> }> }>)[0].shelves[0].columns;
    expect(top.map((c) => c.id)).toEqual(['c-right', 'c-mid', 'c-left']);
  });

  it('shows IDs by default and leaves the placement rules alone', () => {
    expect(asV5(v1()).settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 0.25, codes: 'id+position', stacking: 'identical', freeStack: true });
    // a rule missing from a version-1 file meant that version's default, not today's 0
    const bare = { ...v1(), settings: { snap: 1 } };
    expect(asV5(bare).settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 1, codes: 'id+position', stacking: 'identical', freeStack: true });
    const none: Record<string, unknown> = { ...v1() };
    delete none.settings;
    expect(asV5(none).settings).toEqual({ gap: 0.25, headroom: 0.5, codes: 'id+position', stacking: 'identical', freeStack: true });
  });

  it('keeps everything else as it was', () => {
    const file = v1();
    const out = asV5(file);
    expect(out).toMatchObject({ schema: 'shelfvis', id: 'l-old', name: 'Old room', binTypes: file.binTypes, updatedAt: file.updatedAt });
    // (the size each stack named is now named by each of its bins: see 3 → 4 below)
    expect(strip(out.units)).toEqual(strip(file.units));
    expect(strip(out.holding)).toEqual(strip(file.holding));
  });

  it('leaves malformed parts for the parser to report instead of throwing', () => {
    const odd = { schema: 'shelfvis', version: 1, units: [null, { shelves: 'nope' }, { shelves: [null, { columns: [null, { kind: 'stack', bins: 'x' }, { kind: 'stack', x: 'a', bins: [null, {}] }] }] }], holding: 7 };
    const out = asV5(odd);
    expect(out.version).toBe(6);
    expect(out.holding).toBe(7);
    expect(out.lastRef).toEqual({ bin: 1, item: 0 });
  });
});

/** The seven sizes every layout used to start with, as older versions had them: MT, L, S and XS with numbers that were wrong. */
const OLD_READYSPACE = [
  { id: 'bt-xl', code: 'XL', name: 'XL Stacking Bin', w: 16.5, d: 14.75, h: 7, overlap: 0, owned: 6, color: '#2563eb' },
  { id: 'bt-l', code: 'L', name: 'L Stacking Bin', w: 8, d: 14, h: 7, overlap: 0, owned: null, color: '#0891b2' },
  { id: 'bt-mw', code: 'MW', name: 'MW Stacking Bin', w: 11, d: 11, h: 5, overlap: 0, owned: null, color: '#7c3aed' },
  { id: 'bt-mt', code: 'MT', name: 'MT Stacking Bin', w: 11, d: 7, h: 8, overlap: 0, owned: null, color: '#db2777' },
  { id: 'bt-m', code: 'M', name: 'M Stacking Bin', w: 5.5, d: 11, h: 5, overlap: 0, owned: null, color: '#16a34a' },
  { id: 'bt-s', code: 'S', name: 'S Stacking Bin', w: 4, d: 7, h: 3, overlap: 0, owned: 20, color: '#ea580c' },
  { id: 'bt-xs', code: 'XS', name: 'XS Stacking Bin', w: 4, d: 5, h: 3, overlap: 0, owned: null, color: '#ca8a04' },
];

/** A version-2 layout as its owner had it: the old ReadySpace sizes, plus a size of their own. */
function v2() {
  return {
    schema: 'shelfvis',
    version: 2,
    id: 'l-old',
    name: 'Old room',
    settings: { gap: 0.25, headroom: 0.5, snap: 0.25, codes: 'id+position' },
    binTypes: [...OLD_READYSPACE, { id: 'bt-tote', code: 'TOTE', name: 'Tote', w: 12, d: 15, h: 8, overlap: 0.5, owned: 3, color: '#475569' }],
    units: [{ id: 'u-1', name: 'Unit 1', shelves: [shelf('top', [stack('c-l', 0, ['a', 'b'], 'bt-l'), stack('c-mt', 8.25, ['c'], 'bt-mt'), stack('c-tote', 20, ['d'], 'bt-tote')])] }],
    holding: [stack('c-hold', 0, ['e'], 'bt-s')],
    lastRef: { bin: 5, item: 0 },
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}
type Type = { id: string; code: string; name: string; w: number; d: number; h: number; overlap: number; owned: number | null; color: string; was?: unknown };
const types = (out: Record<string, unknown>) => out.binTypes as Type[];
type Stack = { id: string; typeId?: string; bins: Array<{ id: string; typeId: string }> };
/** The size each stack is of, by column id (every bin of these stacks is of one size). */
const typeIds = (out: Record<string, unknown>) => {
  const units = out.units as Array<{ shelves: Array<{ columns: Stack[] }> }>;
  return Object.fromEntries([...units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...(out.holding as Stack[])].map((c) => [c.id, c.bins[0].typeId]));
};

/** A copy without the size each stack is of. */
const untyped = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, val: unknown) => (k === 'typeId' ? undefined : val)));

describe('migrate 2 → 3: the old ReadySpace sizes become the catalog’s', () => {
  it('each of the seven old ids, still under its code, gets the catalog id, name and numbers', () => {
    const out = asV5(v2());
    expect(out.version).toBe(6);
    expect(types(out).slice(0, 7).map((t) => [t.id, t.code, t.name, t.w, t.d, t.h, t.overlap])).toEqual([
      ['rs-xl', 'XL', 'ReadySpace Extra-Large', 16.5, 14.75, 7, 0],
      ['rs-l', 'L', 'ReadySpace Large', 8.25, 14.75, 7, 0],
      ['rs-mw', 'MW', 'ReadySpace Medium-Wide', 11, 10.875, 5, 0],
      ['rs-mt', 'MT', 'ReadySpace Medium-Tall', 8.25, 10.875, 7, 0],
      ['rs-m', 'M', 'ReadySpace Medium', 5.5, 10.875, 5, 0],
      ['rs-s', 'S', 'ReadySpace Small', 4.125, 7.375, 3, 0],
      ['rs-xs', 'XS', 'ReadySpace Extra-Small', 4.125, 5.375, 3, 0],
    ]);
  });

  it('notes what the numbers were where they differed, and only there', () => {
    const was = Object.fromEntries(types(asV5(v2())).map((t) => [t.code, t.was]));
    expect(was).toEqual({
      XL: undefined, TOTE: undefined,
      L: { w: 8, d: 14, h: 7, overlap: 0 },
      MW: { w: 11, d: 11, h: 5, overlap: 0 },
      MT: { w: 11, d: 7, h: 8, overlap: 0 },
      M: { w: 5.5, d: 11, h: 5, overlap: 0 },
      S: { w: 4, d: 7, h: 3, overlap: 0 },
      XS: { w: 4, d: 5, h: 3, overlap: 0 },
    });
  });

  it('owned counts and colours stay with the size', () => {
    const out = types(asV5(v2()));
    expect(out.map((t) => t.owned)).toEqual([6, null, null, null, null, 20, null, 3]);
    expect(out.map((t) => t.color)).toEqual([...OLD_READYSPACE.map((t) => t.color), '#475569']);
  });

  it('every stack points at the new id; nothing else about it changes: same bins, IDs, positions and order', () => {
    const file = v2();
    const out = asV5(file);
    expect(typeIds(out)).toEqual({ 'c-l': 'rs-l', 'c-mt': 'rs-mt', 'c-tote': 'bt-tote', 'c-hold': 'rs-s' });
    expect(untyped(out.units)).toEqual(untyped(file.units));
    expect(untyped(out.holding)).toEqual(untyped(file.holding));
    expect(out).toMatchObject({ id: file.id, name: file.name, settings: { ...file.settings, stacking: 'identical', freeStack: true }, lastRef: file.lastRef, updatedAt: file.updatedAt });
  });

  it('a size of the owner’s own is left exactly as it is', () => {
    const file = v2();
    expect(types(asV5(file))[7]).toEqual(file.binTypes[7]);
  });

  it('an old id whose code was changed is no longer that ReadySpace bin: it is left alone too', () => {
    const file = v2();
    file.binTypes[1] = { ...file.binTypes[1], code: 'WIDE', name: 'Wide ones', w: 9 };
    const out = asV5(file);
    expect(types(out)[1]).toEqual(file.binTypes[1]);
    expect(typeIds(out)['c-l']).toBe('bt-l');
    // the code is compared as codes are: case and spaces around it do not make it another bin
    file.binTypes[1] = { ...file.binTypes[1], code: ' l ' };
    expect(types(asV5(file))[1]).toMatchObject({ id: 'rs-l', code: 'L', w: 8.25, was: { w: 9, d: 14, h: 7, overlap: 0 } });
  });

  it('a stack overlap the owner had set on one of them goes too, and is noted', () => {
    const file = v2();
    file.binTypes[0] = { ...file.binTypes[0], overlap: 0.5 };
    expect(types(asV5(file))[0]).toMatchObject({ id: 'rs-xl', overlap: 0, was: { w: 16.5, d: 14.75, h: 7, overlap: 0.5 } });
  });

  it('is deterministic, does not change what it was given, and a version-1 file goes all the way', () => {
    const file = v2();
    const snapshot = structuredClone(file);
    const a = asV5(file);
    expect(file).toEqual(snapshot);
    expect(asV5(v2())).toEqual(a);
    const old = { ...v1(), binTypes: OLD_READYSPACE, units: [], holding: [stack('c-hold', 0, ['e'], 'bt-mt')] };
    const out = asV5(old);
    expect(out.version).toBe(6);
    expect(typeIds(out)).toEqual({ 'c-hold': 'rs-mt' });
    expect((out.holding as Array<{ bins: Array<{ ref: string }> }>)[0].bins[0].ref).toBe('B-001');
  });

  it('leaves malformed parts for the parser to report instead of throwing', () => {
    const odd = { schema: 'shelfvis', version: 2, binTypes: [null, 7, { id: 'bt-xl' }, { id: 'bt-l', code: 5 }], units: [null, { shelves: [null, { columns: 'x' }] }], holding: [null, { kind: 'stack', typeId: 7 }] };
    const out = asV5(odd);
    expect(out.version).toBe(6);
    expect(out.binTypes).toEqual(odd.binTypes);
    expect(asV5({ schema: 'shelfvis', version: 2, binTypes: 'none', units: 3, holding: null })).toMatchObject({ version: 6, binTypes: 'none', units: 3, holding: null });
  });
});

const b = (id: string, n: number) => ({ id, ref: `B-00${n}`, label: id, contents: 'x\ny', notes: 'n', color: n === 2 ? '#dc2626' : null });
const refsOf = (l: { units: unknown; holding: unknown }) => JSON.stringify([l.units, l.holding]).match(/"ref":"[^"]+"/g);

/** A version-3 layout: sizes by id, one size to a stack, named on the stack. */
function v3() {
  return {
    schema: 'shelfvis',
    version: 3,
    id: 'l-three',
    name: 'Garage',
    settings: { gap: 0.25, headroom: 0.5, snap: 0.5, codes: 'position' },
    units: [{ id: 'u-1', name: 'Unit 1', shelves: [shelf('top', [
      { id: 'c-xl', kind: 'stack', x: 12.5, typeId: 'rs-xl', bins: [b('a', 1), b('b', 2)] },
      item('c-mid', 40, 'Laptop'),
      { id: 'c-tote', kind: 'stack', x: 0, typeId: 'mb-tote', bins: [b('c', 3)] },
    ])] }],
    holding: [{ id: 'c-hold', kind: 'stack', x: 0, typeId: 'akro-30230', bins: [b('d', 4), b('e', 5)] }],
    lastRef: { bin: 7, item: 2 },
    updatedAt: '2026-06-01T00:00:00.000Z',
  };
}

describe('migrate 3 → 4: each bin names its own size', () => {
  it('the size a stack named is the size of each of its bins, and the stack no longer names one', () => {
    const out = asV5(v3());
    expect(out.version).toBe(6);
    const cols = [...(out.units as Array<{ shelves: Array<{ columns: Stack[] }> }>)[0].shelves[0].columns, ...(out.holding as Stack[])];
    expect(cols.filter((c) => 'bins' in c).map((c) => [c.id, 'typeId' in c, c.bins.map((x) => [x.id, x.typeId])])).toEqual([
      ['c-xl', false, [['a', 'rs-xl'], ['b', 'rs-xl']]],
      ['c-tote', false, [['c', 'mb-tote']]],
      ['c-hold', false, [['d', 'akro-30230'], ['e', 'akro-30230']]],
    ]);
  });

  it('nothing else changes: the same bins with their ids, IDs, labels, colours, positions and order; no stack is turned', () => {
    const file = v3();
    const out = asV5(file);
    expect(strip(out.units)).toEqual(strip(file.units));
    expect(strip(out.holding)).toEqual(strip(file.holding));
    expect(refsOf(out as never)).toEqual(refsOf(file));
    expect(JSON.stringify(out)).not.toContain('turned');
    expect(out).toMatchObject({ id: file.id, name: file.name, lastRef: file.lastRef, updatedAt: file.updatedAt });
  });

  it('the layout stacks only identical bins, as it did before there was a choice; its other rules stay', () => {
    expect(asV5(v3()).settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 0.5, codes: 'position', stacking: 'identical', freeStack: true });
  });

  it('is deterministic, does not change what it was given, and leaves malformed parts for the parser', () => {
    const file = v3();
    const snapshot = structuredClone(file);
    expect(asV5(file)).toEqual(asV5(v3()));
    expect(file).toEqual(snapshot);
    const odd = { schema: 'shelfvis', version: 3, units: [null, { shelves: [null, { columns: 'x' }, { columns: [null, { kind: 'stack', typeId: 't', bins: 'x' }, { kind: 'stack', typeId: 't', bins: [null, { id: 'b' }] }] }] }], holding: 7 };
    const out = asV5(odd) as { version: number; holding: unknown; units: Array<null | { shelves: Array<null | { columns: unknown }> }> };
    expect(out.version).toBe(6);
    expect(out.holding).toBe(7);
    // a bin that is not one still gets the size its stack named: the parser makes an empty bin of it, as it always did
    expect(out.units[1]!.shelves[2]!.columns).toEqual([null, { kind: 'stack', typeId: 't', bins: 'x' }, { kind: 'stack', bins: [{ typeId: 't' }, { id: 'b', typeId: 't' }] }]);
  });
});

describe('migrate: versions', () => {
  it('returns a current file untouched', () => {
    const now = { ...migrate(v1()) };
    expect(migrate(now)).toBe(now);
  });

  it('refuses a file from a newer version with a message that says what to do', () => {
    const newer = { ...v1(), version: 7 };
    expect(() => migrate(newer)).toThrow(ImportError);
    expect(() => migrate(newer)).toThrow('This layout was saved by a newer version of ShelfVis (layout version 7; this one reads up to version 6). Reload the page to update, then try again.');
  });

  it('refuses a missing or nonsense version', () => {
    expect(() => migrate({ schema: 'shelfvis' })).toThrow('Unsupported layout version undefined.');
    expect(() => migrate({ schema: 'shelfvis', version: '2' })).toThrow('Unsupported layout version 2.');
    expect(() => migrate({ schema: 'shelfvis', version: 0 })).toThrow('Unsupported layout version 0.');
  });
});

/** A custom item as version 5 stored one; with `link`, a copy of a saved item whose copies stack. */
const crate = (id: string, n: number, link?: string) => ({ id, ref: `I-00${n}`, label: 'Crate', w: 12, d: 10, h: 4, contents: '', notes: '', color: '#475569', ...(link ? { link, stacks: true } : {}) });

/** A version-5 layout: stacks of bins and stacks of items, one of each turned, all flush with the front. */
function v5() {
  return {
    schema: 'shelfvis',
    version: 5,
    id: 'l-five',
    name: 'Garage',
    settings: { gap: 0.25, headroom: 0.5, snap: 0.5, codes: 'position', stacking: 'lid' },
    units: [{ id: 'u-1', name: 'Unit 1', shelves: [shelf('top', [
      { id: 'c-xl', kind: 'stack', x: 12.5, turned: true, bins: [{ ...b('a', 1), typeId: 'rs-xl' }, { ...b('b', 2), typeId: 'rs-xl' }] },
      { id: 'c-crates', kind: 'item', x: 40, items: [crate('i1', 1, 'lib-1'), crate('i2', 2, 'lib-1')] },
      { id: 'c-tote', kind: 'stack', x: 0, bins: [{ ...b('c', 3), typeId: 'mb-tote' }] },
    ])] }],
    holding: [{ id: 'c-hold', kind: 'item', x: 0, turned: true, items: [crate('i3', 3)] }],
    lastRef: { bin: 7, item: 5 },
    updatedAt: '2026-09-01T00:00:00.000Z',
  };
}
type Col6 = { id: string; x: number; z: number; things: Array<Json> };
const columns6 = (out: Json) => [...(out.units as Array<{ shelves: Array<{ columns: Col6[] }> }>).flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...(out.holding as Col6[])];

describe('migrate 5 → 6: a column is a list of things, standing somewhere front to back', () => {
  it('every column stands at the front, and holds its bins or its items as things, in the order they were', () => {
    const out = migrate(v5());
    expect(out.version).toBe(6);
    expect(columns6(out).map((c) => [c.id, c.x, c.z, c.things.map((t) => `${t.kind as string}:${t.id as string}`)])).toEqual([
      ['c-xl', 12.5, 0, ['bin:a', 'bin:b']],
      ['c-crates', 40, 0, ['item:i1', 'item:i2']],
      ['c-tote', 0, 0, ['bin:c']],
      ['c-hold', 0, 0, ['item:i3']],
    ]);
    // the column no longer says what it is, or that it is turned
    for (const c of columns6(out)) expect(Object.keys(c).sort()).toEqual(['id', 'things', 'x', 'z']);
  });

  it('a turned column turns each of its things; the others are not turned', () => {
    const turned = Object.fromEntries(columns6(migrate(v5())).flatMap((c) => c.things.map((t) => [t.id, t.turned])));
    expect(turned).toEqual({ a: true, b: true, i1: undefined, i2: undefined, c: undefined, i3: true });
  });

  it('nothing else about a thing changes: ids, permanent IDs, sizes, labels, contents, colours, links', () => {
    const file = v5();
    const out = migrate(file);
    expect(refsOf(out as never)).toEqual(refsOf(file));
    const before = ([...file.units[0].shelves[0].columns, ...file.holding] as Json[]).flatMap((c) => (c.bins ?? c.items) as Json[]);
    const after = columns6(out).flatMap((c) => c.things.map(({ kind: _kind, turned: _turned, ...t }) => t));
    expect(after).toEqual(before);
    expect(out).toMatchObject({ id: file.id, name: file.name, lastRef: file.lastRef, updatedAt: file.updatedAt });
  });

  it('the layout lets smaller things stand on larger ones; its other rules stay', () => {
    expect(migrate(v5()).settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 0.5, codes: 'position', stacking: 'lid', freeStack: true });
  });

  it('files of every older version go all the way: version 6, the same IDs, the same places', () => {
    for (const file of [v1(), v2(), v3()] as Json[]) {
      const out = migrate(file);
      expect(out.version).toBe(6);
      const was = [...(file.units as Array<{ shelves: Array<{ columns: Array<{ id: string; x: number }> }> }>).flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...(file.holding as Array<{ id: string; x: number }>)];
      expect(columns6(out).map((c) => [c.id, c.x, c.z])).toEqual(was.map((c) => [c.id, c.x, 0]));
      expect((out.settings as Json).freeStack).toBe(true);
    }
    // a version-1 file is given its IDs on the way; a version-3 file had them already, and they are the ones it has now
    for (const c of columns6(migrate(v1()))) for (const t of c.things) expect(t.ref).toMatch(/^[BI]-\d{3}$/);
    expect(refsOf(migrate(v3()) as never)).toEqual(refsOf(v3()));
  });

  it('is deterministic, does not change what it was given, and leaves malformed parts for the parser', () => {
    const file = v5();
    const snapshot = structuredClone(file);
    expect(migrate(file)).toEqual(migrate(v5()));
    expect(file).toEqual(snapshot);
    const odd = { schema: 'shelfvis', version: 5, settings: 7, units: [null, { shelves: [null, { columns: 'x' }, { columns: [null, { kind: 'stack', bins: 'x' }, { kind: 'item', x: 3, items: [null, { id: 'i' }] }] }] }], holding: 7 };
    const out = migrate(odd) as { version: number; holding: unknown; settings: unknown; units: Array<null | { shelves: Array<null | { columns: unknown }> }> };
    expect(out.version).toBe(6);
    expect(out.holding).toBe(7);
    expect(out.settings).toEqual({ freeStack: true });
    expect(out.units[1]!.shelves[2]!.columns).toEqual([null, { kind: 'stack', bins: 'x' }, { x: 3, z: 0, things: [{ kind: 'item' }, { kind: 'item', id: 'i' }] }]);
  });
});
