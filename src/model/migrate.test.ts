import { describe, expect, it } from 'vitest';
import { ImportError, LAYOUT_VERSION, migrate } from './migrate';

const bin = (id: string) => ({ id, label: id, contents: '', notes: '', color: null });
const stack = (id: string, x: number, bins: string[]) => ({ id, kind: 'stack', x, typeId: 'bt-s', bins: bins.map(bin) });
const item = (id: string, x: number, label: string) => ({ id, kind: 'item', x, item: { id: 'i-' + id, label, w: 10, d: 8, h: 2, contents: '', notes: '', color: '#475569' } });
const shelf = (id: string, columns: unknown[]) => ({ id, name: id, code: id.toUpperCase(), w: 70, d: 22, h: 17, open: false, columns });
/** A copy with every permanent ID taken out again. */
const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, val: unknown) => (k === 'ref' ? undefined : val)));

/** A version-1 file as the first release wrote it: no IDs, no counter, no `codes` setting. */
function v1() {
  return {
    schema: 'shelfvis',
    version: 1,
    id: 'l-old',
    name: 'Old room',
    settings: { gap: 0.25, headroom: 0.5, snap: 0.25 },
    binTypes: [{ id: 'bt-s', code: 'S', name: 'S', w: 4, d: 7, h: 3, overlap: 0, owned: null, color: '#ea580c' }],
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
  type Col = { kind: string; bins?: Array<{ id: string; ref: string }>; item?: { id: string; ref: string } };
  const cols = [
    ...(layout.units as Array<{ shelves: Array<{ columns: Col[] }> }>).flatMap((u) => u.shelves.flatMap((s) => s.columns)),
    ...(layout.holding as Col[]),
  ];
  return Object.fromEntries(cols.flatMap((c) => (c.kind === 'item' ? [[c.item!.id, c.item!.ref]] : c.bins!.map((b) => [b.id, b.ref]))));
}

describe('migrate 1 → 2', () => {
  it('gives every bin and item an ID in reading order: units, shelves top to bottom, columns left to right, levels bottom to top, then holding', () => {
    const out = migrate(v1());
    expect(out.version).toBe(2);
    expect(LAYOUT_VERSION).toBe(2);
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
    const a = migrate(file);
    expect(file).toEqual(snapshot);
    expect(migrate(v1())).toEqual(a);
    // the columns stay in file order; only the IDs follow position
    const top = (a.units as Array<{ shelves: Array<{ columns: Array<{ id: string }> }> }>)[0].shelves[0].columns;
    expect(top.map((c) => c.id)).toEqual(['c-right', 'c-mid', 'c-left']);
  });

  it('shows IDs by default and leaves the placement rules alone', () => {
    expect(migrate(v1()).settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 0.25, codes: 'id+position' });
    // a rule missing from a version-1 file meant that version's default, not today's 0
    const bare = { ...v1(), settings: { snap: 1 } };
    expect(migrate(bare).settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 1, codes: 'id+position' });
    const none: Record<string, unknown> = { ...v1() };
    delete none.settings;
    expect(migrate(none).settings).toEqual({ gap: 0.25, headroom: 0.5, codes: 'id+position' });
  });

  it('keeps everything else as it was', () => {
    const file = v1();
    const out = migrate(file);
    expect(out).toMatchObject({ schema: 'shelfvis', id: 'l-old', name: 'Old room', binTypes: file.binTypes, updatedAt: file.updatedAt });
    expect(strip(out.units)).toEqual(file.units);
    expect(strip(out.holding)).toEqual(file.holding);
  });

  it('leaves malformed parts for the parser to report instead of throwing', () => {
    const odd = { schema: 'shelfvis', version: 1, units: [null, { shelves: 'nope' }, { shelves: [null, { columns: [null, { kind: 'stack', bins: 'x' }, { kind: 'stack', x: 'a', bins: [null, {}] }] }] }], holding: 7 };
    const out = migrate(odd);
    expect(out.version).toBe(2);
    expect(out.holding).toBe(7);
    expect(out.lastRef).toEqual({ bin: 1, item: 0 });
  });
});

describe('migrate: versions', () => {
  it('returns a current file untouched', () => {
    const now = { ...migrate(v1()) };
    expect(migrate(now)).toBe(now);
  });

  it('refuses a file from a newer version with a message that says what to do', () => {
    const newer = { ...v1(), version: 3 };
    expect(() => migrate(newer)).toThrow(ImportError);
    expect(() => migrate(newer)).toThrow('This layout was saved by a newer version of ShelfVis (layout version 3; this one reads up to version 2). Reload the page to update, then try again.');
  });

  it('refuses a missing or nonsense version', () => {
    expect(() => migrate({ schema: 'shelfvis' })).toThrow('Unsupported layout version undefined.');
    expect(() => migrate({ schema: 'shelfvis', version: '2' })).toThrow('Unsupported layout version 2.');
    expect(() => migrate({ schema: 'shelfvis', version: 0 })).toThrow('Unsupported layout version 0.');
  });
});
