/**
 * "Nothing goes on top of it": on one bin (Bin.noTop), and on a copy of a saved item, where the
 * change is made to that copy alone or to the saved item and every copy with it.
 */
import { describe, expect, it } from 'vitest';
import { binTypes, emptyBins, type BinRegistry, type MyBin } from './bins';
import { defaultLayout } from './defaults';
import { exportJSON, exportText, parseLayout } from './io';
import type { LibraryEntry } from './library';
import { setLink, syncLinks } from './links';
import { addBin, changeOrTakeOff, clearTops, markNoTop, moveToHolding, restoreTops } from './ops';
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

/** Two sizes of one's own that take the same lid: a large box with a flat top, a small one with an open top. */
const TOTE: MyBin = { id: 'mb-tote', code: 'TOTE', name: 'Tote', w: 15, d: 12, h: 8, overlap: 0, color: '#475569', flatTop: true, lid: 'own-1' };
const SMALL: MyBin = { id: 'mb-small', code: 'SMALL', name: 'Small box', w: 10, d: 8, h: 5, overlap: 0, color: '#64748b', lid: 'own-1' };

/** A saved item whose copies stack, and the copies of it as they are on a shelf. */
const REAM: LibraryEntry = { id: 't-ream', label: 'Paper ream', w: 11, d: 8.5, h: 3, color: '#2563eb', stacks: true };
const ream = () => item({ label: REAM.label, w: REAM.w, d: REAM.d, h: REAM.h, color: REAM.color, link: REAM.id, stacks: true });
/** A copy of a saved item whose copies stack and that carries nothing else (as if the saved item said so). */
const lamp = (): CustomItem => ({ ...ream(), label: 'Lamp', noTop: true });

describe('"Nothing goes on top of it" on a copy of a saved item', () => {
  it('only this one: what stands on it goes to the holding area, and the copy stays where it is', () => {
    const lower = ream();
    const mid = ream();
    const pen = item({ label: 'Pen box', w: 6, d: 4, h: 2 });
    const l = room([[0, [lower, mid, pen]]]);
    expect(errors(l)).toEqual([]);
    // what the app does: no longer a copy, marked, then kept where it may still stand
    const from = setLink(l, mid.id, null);
    const marked = markNoTop(from, mid.id, true);
    expect(marked.moved).toBe(1);
    const r = must(changeOrTakeOff(marked.layout, mid.id, { noTop: true }));
    expect(r.moved).toBeUndefined();
    expect(ids(col(r.layout, 'c1'))).toEqual([lower.id, mid.id]);
    expect(r.layout.holding.map(ids)).toEqual([[pen.id]]);
    expect(errors(r.layout)).toEqual([]);
  });

  it('every copy: copies of it still stack on each other; anything else on a copy goes to the holding area', () => {
    const a = ream();
    const b = ream();
    const pen = item({ label: 'Pen box', w: 6, d: 4, h: 2 });
    const l = room([[0, [a, b, pen]]]);
    const synced = syncLinks(l, [{ ...REAM, noTop: true }]);
    expect(errors(synced)).toHaveLength(1); // what other layouts are left with: a listed problem
    const r = clearTops(synced, new Set([a.id, b.id]));
    expect(r.moved).toBe(1);
    expect(ids(col(r.layout, 'c1'))).toEqual([a.id, b.id]);
    expect(r.layout.holding.map(ids)).toEqual([[pen.id]]);
    expect(errors(r.layout)).toEqual([]);
    // taken back (the saved item as it was): the pen box goes back on the copy it stood on
    const back = restoreTops(r.layout, r.taken);
    expect([back.restored, back.left]).toEqual([1, 0]);
    expect(ids(col(back.layout, 'c1'))).toEqual([a.id, b.id, pen.id]);
    expect(back.layout.holding).toEqual([]);
  });

  it('taking it back puts back only what nothing has been done to since', () => {
    const [a, b, c] = [ream(), ream(), ream()];
    const pen = item({ label: 'Pen box', w: 6, d: 4, h: 2 });
    const cup = item({ label: 'Cup', w: 3, d: 3, h: 4 });
    const tray = item({ label: 'Tray', w: 7, d: 5, h: 1 });
    // two stacks of copies, each carrying something; the tray on the pen box comes off with it, as one stack
    const l = syncLinks(room([[0, [a, pen, tray]], [30, [b, c, cup]]]), [{ ...REAM, noTop: true }]);
    const r = clearTops(l, new Set([a.id, b.id, c.id]));
    expect(r.layout.holding.map(ids)).toEqual([[pen.id, tray.id], [cup.id]]);
    // the cup is moved on from Holding; the pen box and its tray are left alone
    const cupCol = r.layout.holding[1].id;
    const moved = { ...r.layout, holding: r.layout.holding.filter((h) => h.id !== cupCol) };
    moved.units[0].shelves[1].columns.push({ id: cupCol, x: 50, z: 0, things: [cup] });
    const back = restoreTops(moved, r.taken);
    expect([back.restored, back.left]).toEqual([2, 1]);
    expect(ids(col(back.layout, 'c1'))).toEqual([a.id, pen.id, tray.id]);
    expect(ids(col(back.layout, 'c2'))).toEqual([b.id, c.id]);
    // what it stood on has something else on it now: nothing goes back
    const covered = clearTops(l, new Set([a.id]));
    const other = structuredClone(covered.layout);
    col(other, 'c1').things.push(item({ label: 'Lid', w: 8, d: 6, h: 1 }));
    expect(restoreTops(other, covered.taken)).toMatchObject({ restored: 0, left: 2 });
  });

  it('a copy taken off a stack never leaves what was on it standing on something that cannot carry it', () => {
    // copies of a saved item that carries nothing, three high: only copies stand on them
    const [low, mid, top] = [lamp(), lamp(), lamp()];
    const l = room([[0, [low, mid, top]]]);
    expect(errors(l)).toEqual([]);
    // the middle one changed on its own: no longer a copy, it may not stand on the one below, and is taken off; the top one is still a copy on a copy
    const r = must(changeOrTakeOff(setLink(l, mid.id, null), mid.id, { w: 10 }));
    expect(r.moved).toBe('beside');
    expect(ids(col(r.layout, 'c1'))).toEqual([low.id, top.id]);
    expect(errors(r.layout)).toEqual([]);
    // where what is above could not stand on what is below, nothing is taken out from between them:
    // a large box on a small one that shares its lid, and a tray on the large one that is too big for the small one
    const reg: BinRegistry = { ...emptyBins(), mine: [SMALL, TOTE] };
    const lid = room([[0, [bin(SMALL.id), bin(TOTE.id), item({ label: 'Tray', w: 14, d: 11, h: 1 })]]], { stacking: 'lid' }, reg);
    expect(errors(lid)).toEqual([]);
    const out = moveToHolding(lid, { kind: 'bin', binId: col(lid, 'c1').things[1].id });
    expect(out.ok).toBe(false);
    expect(out.reason).toMatch(/^Take the "Tray" off it first: without this between them, it would stand on the SMALL bin\./);
  });
});
