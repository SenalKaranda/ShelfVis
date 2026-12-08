/** "Nothing goes on top of it" on one bin (Bin.noTop). */
import { describe, expect, it } from 'vitest';
import { binTypes, emptyBins, type BinRegistry } from './bins';
import { defaultLayout } from './defaults';
import { exportJSON, exportText, parseLayout } from './io';
import { addBin, markNoTop } from './ops';
import { findThing, pairRule, resolveDrop, validateLayout, whyNotOn, type DragPayload } from './rules';
import { sized } from './sized';
import type { Bin, Column, CustomItem, Settings, SizedLayout, Thing } from './types';

let n = 0;
const bin = (typeId: string, patch: Partial<Bin> = {}): Bin => {
  n++;
  return { kind: 'bin', id: `b${n}`, ref: `B-${String(n).padStart(3, '0')}`, typeId, label: '', contents: '', notes: '', color: null, ...patch };
};
const item = (patch: Partial<CustomItem> = {}): CustomItem => {
  n++;
  return { kind: 'item', id: `i${n}`, ref: `I-${String(n).padStart(3, '0')}`, label: 'Case', w: 8, d: 6, h: 3, contents: '', notes: '', color: '#475569', ...patch };
};

/** The default room with these columns stood on Tier 3, each as [x, things bottom first], ids c1, c2… */
function room(cols: Array<[x: number, things: Thing[]]>, settings: Partial<Settings> = {}, reg: BinRegistry = emptyBins()): SizedLayout {
  const l = sized(defaultLayout('Garage'), binTypes(reg));
  l.settings = { ...l.settings, ...settings };
  l.units[0].shelves[1].columns = cols.map(([x, things], i): Column => ({ id: `c${i + 1}`, x, z: 0, things }));
  l.lastRef = { bin: n, item: n };
  return l;
}
const tier = (l: SizedLayout) => l.units[0].shelves[1];
const col = (l: SizedLayout, id: string): Column => [...tier(l).columns, ...l.holding].find((c) => c.id === id)!;
const ids = (c: Column) => c.things.map((t) => t.id);
const errors = (l: SizedLayout) => validateLayout(l).filter((p) => p.level === 'error').map((p) => p.message);
function must<R extends { ok: boolean; layout: SizedLayout; reason?: string }>(r: R): R {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}
const s5l: DragPayload = { kind: 'new-bin', typeId: 'samla-5l' };

describe('one bin that says nothing goes on top of it', () => {
  it('carries nothing, not even a bin of its own size, and says why by its label, its ID, or its size', () => {
    const fragile = bin('samla-5l', { noTop: true });
    const l = room([[0, [fragile]]]);
    expect(pairRule(l, fragile, { kind: 'bin', typeId: 'samla-5l' })).toBeNull();
    expect(pairRule(l, fragile, { kind: 'bin', typeId: 'samla-1l' })).toBeNull();
    expect(pairRule(l, fragile, item({ w: 2, d: 2 }))).toBeNull();
    expect(whyNotOn(l, fragile, { kind: 'bin', typeId: 'samla-5l' })).toBe(`Nothing goes on top of ${fragile.ref} (it says so).`);
    const books: Bin = { ...fragile, label: 'Books' };
    expect(whyNotOn(l, books, { kind: 'bin', typeId: 'samla-5l' })).toBe('Nothing goes on top of "Books" (it says so).');
    const codes = { ...l, settings: { ...l.settings, codes: 'position' as const } };
    expect(whyNotOn(codes, fragile, { kind: 'bin', typeId: 'samla-5l' })).toBe('Nothing goes on top of the S5L bin (it says so).');
    // without it, as before: another S5L goes on
    expect(pairRule(l, bin('samla-5l'), { kind: 'bin', typeId: 'samla-5l' })).toBe('identical');
  });

  it('a drop aimed at its top goes beside it and says why; a click on Add with it selected puts the new bin beside it', () => {
    const l = room([[0, [bin('samla-5l', { noTop: true })]]]);
    const r = resolveDrop(l, s5l, { area: 'shelf', shelfId: tier(l).id, x: 5.5, y: 5.5 });
    expect(r).toMatchObject({ ok: true, mode: 'floor', aside: 'Nothing goes on top of B-' + String(n).padStart(3, '0') + ' (it says so).' });
    expect(r.aimHigher).toBeUndefined();
    const added = must(addBin(l, 'samla-5l', tier(l).id, 'c1')).layout;
    expect(tier(added).columns.map((c) => c.things.length)).toEqual([1, 1]);
  });

  it('is a problem where something stands on it, as a file may have it', () => {
    const l = room([[0, [bin('samla-5l', { noTop: true }), bin('samla-5l')]]]);
    expect(errors(l)).toEqual([
      `Unit 1 › Tier 3, column 1: the S5L bin stands on B-${String(n - 1).padStart(3, '0')}, but nothing goes on top of that bin (it says so). Take it off, or untick "Nothing goes on top of it" for that bin.`,
    ]);
  });

  it('is kept in the file, and absent where it is not said; the text export says it', () => {
    const l = room([[0, [bin('samla-5l', { noTop: true, label: 'Books' })]], [20, [bin('samla-5l')]]]);
    const back = parseLayout(exportJSON(l)).layout;
    expect(back.units[0].shelves[1].columns.map((c) => c.things[0].noTop)).toEqual([true, undefined]);
    expect('noTop' in back.units[0].shelves[1].columns[1].things[0]).toBe(false);
    expect(exportText(l)).toMatch(/L1 .*"Books", nothing on top\n/);
  });

  it('ticked while things stand on it: they go to the holding area as the stack they were, in one change; nothing else moves', () => {
    const under = bin('samla-5l');
    const fragile = bin('samla-5l');
    const l = room([[0, [under, fragile, bin('samla-5l'), bin('samla-5l')]], [20, [bin('samla-1l')]]]);
    const r = markNoTop(l, fragile.id, true);
    expect(r).toMatchObject({ ok: true, moved: 2 });
    expect(ids(col(r.layout, 'c1'))).toEqual([under.id, fragile.id]);
    expect(r.layout.holding).toHaveLength(1);
    expect(r.layout.holding[0].things).toHaveLength(2);
    expect(findThing(r.layout, fragile.id)!.thing.noTop).toBe(true);
    expect(tier(r.layout).columns.map((c) => [c.id, c.x])).toEqual([['c1', 0], ['c2', 20]]);
    expect(errors(r.layout)).toEqual([]);
    // with nothing on it, nothing moves; unticked, the mark is gone (not false)
    expect(markNoTop(room([[0, [bin('samla-5l')]]]), `b${n}`, true).moved).toBe(0);
    const off = must(markNoTop(r.layout, fragile.id, false)).layout;
    expect('noTop' in findThing(off, fragile.id)!.thing).toBe(false);
    expect(off.holding).toHaveLength(1);
  });
});
