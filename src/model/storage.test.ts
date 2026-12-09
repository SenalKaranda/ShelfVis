import { beforeEach, describe, expect, it } from 'vitest';
import demoV1 from '../../e2e/fixtures/demo-v1.shelfvis.json' with { type: 'json' };
import demoV2 from '../../e2e/fixtures/demo-v2.shelfvis.json' with { type: 'json' };
import demoV3 from '../../e2e/fixtures/demo.shelfvis.json' with { type: 'json' };
import { BINS_KEY, binTypes, emptyBins, saveBins, usedTypes, type BinRegistry, type MyBin } from './bins';
import { readImportFile } from './backup';
import { defaultLayout } from './defaults';
import { LIBRARY_KEY } from './library';
import { binsOf, problemKey, validateLayout } from './rules';
import { sized } from './sized';
import { clearNotice, clearSkipped, loadEverything, originalAsBackup, readNotice, readSkipped, saveStore, sizeChanges, STORE_KEY, type Store } from './storage';
import { fakeStorage, inColumn, isStack } from './testing';
import type { Layout } from './types';

function twoLayouts(): Store {
  const a = defaultLayout('Precious layout');
  const b = defaultLayout('Other');
  return { activeId: b.id, layouts: [a, b] };
}
const TOTE: MyBin = { id: 'mb-tote', code: 'TOTE', name: 'Grey tote', w: 12, d: 15, h: 8, overlap: 0.5, color: '#475569' };
const stored = (data: Map<string, string>) => JSON.parse(data.get(STORE_KEY)!) as { activeId: string; layouts: Array<Layout & { binTypes?: unknown }> };
const storedBins = (data: Map<string, string>) => JSON.parse(data.get(BINS_KEY)!) as BinRegistry;

describe('storage', () => {
  let data: Map<string, string>;
  beforeEach(() => {
    data = fakeStorage();
  });

  it('starts fresh without writing anything when nothing is saved', () => {
    const r = loadEverything();
    expect(r.raw).toBeNull();
    expect(r.canSave).toBe(true);
    expect(r.warning).toBeUndefined();
    expect(r.store.layouts).toHaveLength(1);
    expect(r.bins).toEqual(emptyBins());
    expect(r.binsRaw).toBeNull();
    expect(data.size).toBe(0);
  });

  it('round-trips a store and reports the saved text; loading what is up to date writes nothing', () => {
    const store = twoLayouts();
    const saved = saveStore(store, null);
    expect(saved.ok).toBe(true);
    saveBins({ ...emptyBins(), mine: [TOTE], owned: { 'rs-xl': 6 } }, null);
    const before = new Map(data);
    const r = loadEverything();
    expect(r.raw).toBe(data.get(STORE_KEY));
    expect(r.binsRaw).toBe(data.get(BINS_KEY));
    expect(r.store.activeId).toBe(store.activeId);
    expect(r.store.layouts.map((l) => l.name)).toEqual(['Precious layout', 'Other']);
    expect(r.bins).toEqual({ mine: [TOTE], owned: { 'rs-xl': 6 }, colors: {} });
    expect(r.skipped).toEqual([]);
    expect(data).toEqual(before);
    expect(readNotice()).toBeNull();
  });

  it('refuses to overwrite data another tab saved in the meantime', () => {
    const store = twoLayouts();
    const first = saveStore(store, null);
    if (!first.ok) throw new Error('expected the first save to work');
    // another tab writes
    const theirs = JSON.stringify({ ...store, layouts: [store.layouts[1]] });
    data.set(STORE_KEY, theirs);
    const stale = saveStore(store, first.raw);
    expect(stale).toEqual({ ok: false, conflict: true });
    expect(data.get(STORE_KEY)).toBe(theirs);
    // a tab that holds the current text may write
    expect(saveStore(store, theirs).ok).toBe(true);
  });

  it('sets unreadable layouts aside instead of dropping them, and names them', () => {
    const store = twoLayouts();
    const broken = structuredClone(store);
    broken.layouts[0].units[0].shelves[1].w = 0; // a shelf 0" wide: cannot be read back
    data.set(STORE_KEY, JSON.stringify(broken));

    const r = loadEverything();
    expect(r.store.layouts.map((l) => l.name)).toEqual(['Other']);
    expect(r.skipped.map((s) => s.name)).toEqual(['Precious layout']);
    expect(r.warning).toMatch(/"Precious layout" \(.*width must be greater than 0\)/);
    expect(r.warning).toMatch(/Nothing was deleted/);
    // loading did not write the layouts back: the unreadable one is still in storage as it was
    expect(data.get(STORE_KEY)).toBe(JSON.stringify(broken));

    // the next save no longer contains it, but the quarantine does
    expect(saveStore(r.store, r.raw).ok).toBe(true);
    expect(stored(data).layouts).toHaveLength(1);
    const kept = readSkipped();
    expect(kept).toHaveLength(1);
    expect((kept[0].data as { name: string }).name).toBe('Precious layout');
    expect(kept[0].reason).toMatch(/width must be greater than 0/);

    // loading the same broken data again does not duplicate the quarantine entry
    data.set(STORE_KEY, JSON.stringify(broken));
    loadEverything();
    expect(readSkipped()).toHaveLength(1);
    clearSkipped();
    expect(readSkipped()).toEqual([]);
  });

  it('still opens layouts saved with sizes that older versions allowed', () => {
    const store = twoLayouts();
    store.layouts[0].settings.headroom = 30; // more than any shelf: refused for imports, kept for saved data
    data.set(STORE_KEY, JSON.stringify(store));
    const r = loadEverything();
    expect(r.skipped).toEqual([]);
    expect(r.store.layouts).toHaveLength(2);
  });

  it('a stack of a size that no longer exists does not cost the layout: it opens, and the stack is a problem to see', () => {
    const layout = defaultLayout('Garage');
    layout.units[0].shelves[1].columns.push({ id: 'c-1', x: 0, z: 0, things: [{ kind: 'bin', id: 'b-1', ref: 'B-001', typeId: 'mb-gone', label: '', contents: '', notes: '', color: null }] });
    data.set(STORE_KEY, JSON.stringify({ activeId: layout.id, layouts: [layout] }));
    const r = loadEverything();
    expect(r.skipped).toEqual([]);
    expect(usedTypes(r.store.layouts[0])).toEqual(new Map([['mb-gone', 1]]));
    const problems = validateLayout(sized(r.store.layouts[0], binTypes(r.bins)));
    expect(problems.map((p) => p.message).join(' ')).toMatch(/bin size that no longer exists/);
  });

  it('sets aside a layout saved by a newer version instead of guessing at it', () => {
    const store = twoLayouts();
    const raw = JSON.parse(JSON.stringify(store));
    raw.layouts[0].version = 7;
    data.set(STORE_KEY, JSON.stringify(raw));
    const r = loadEverything();
    expect(r.store.layouts.map((l) => l.name)).toEqual(['Other']);
    expect(r.skipped.map((s) => s.name)).toEqual(['Precious layout']);
    expect(r.warning).toMatch(/"Precious layout" \(This layout was saved by a newer version of ShelfVis \(layout version 7; this one reads up to version 6/);
    expect(readSkipped()).toHaveLength(1);
  });

  it('keeps a backup and starts fresh when everything is unreadable', () => {
    data.set(STORE_KEY, '{not json');
    const r = loadEverything();
    expect(r.warning).toMatch(/corrupted/);
    expect(data.get(STORE_KEY + '.corrupt-backup')).toBe('{not json');
    expect(r.raw).toBe('{not json');
  });

  it('says so when storage cannot be written or read', () => {
    fakeStorage({ failWrites: true });
    const ro = loadEverything();
    expect(ro.canSave).toBe(false);
    expect(ro.warning).toMatch(/will NOT be saved/);
    expect(saveStore(ro.store, ro.raw)).toMatchObject({ ok: false, conflict: false });

    fakeStorage({ failReads: true });
    const blocked = loadEverything();
    expect(blocked.canSave).toBe(false);
    expect(blocked.raw).toBeUndefined();
    expect(blocked.warning).toMatch(/unavailable/);
  });
});

const tote = (id: string, owned: number | null) => ({ ...TOTE, id, owned });
const stack = (id: string, typeId: string, ref: string) => ({ id, kind: 'stack', x: 0, typeId, bins: [{ id: 'b-' + id, ref, label: id, contents: '', notes: '', color: null }] });

/**
 * What an owner of the version before this one has in storage: two layouts, each with its own
 * copy of the bin sizes. The first is the demo room with the old ReadySpace numbers (MT 11×7×8,
 * L 8×14×7, S and XS 4 wide; 6 XL and 20 S owned). The second is an empty room that says 9 XL are
 * owned, has the same tote as the first (under another id) and a 30239 added from the old menu.
 */
function ownersStore() {
  type Old = { id: string; name: string; binTypes: Array<Record<string, unknown>>; holding: unknown[]; units: Layout['units'] };
  const first = structuredClone(demoV2) as unknown as Old;
  first.binTypes.push(tote('bt-box', 2));
  first.holding.push(stack('c-box', 'bt-box', 'B-049'));
  const second = structuredClone(demoV2) as unknown as Old;
  Object.assign(second, { id: 'l-plan-b', name: 'Plan B', holding: [stack('c-tote', 'bt-tote', 'B-001'), stack('c-akro', 'bt-239', 'B-002')] });
  for (const u of second.units) for (const s of u.shelves) s.columns = [];
  second.binTypes = [
    ...second.binTypes.map((t) => (t.id === 'bt-xl' ? { ...t, owned: 9 } : t.id === 'bt-s' ? { ...t, owned: 5 } : t)),
    tote('bt-tote', 7),
    { id: 'bt-239', code: '239', name: 'AkroBin 30239', w: 8.25, d: 10.875, h: 7, overlap: 0, owned: null, color: '#db2777' },
  ];
  return { activeId: first.id, layouts: [first, second] };
}
const OLD = demoV2 as unknown as Layout;
/** Where everything is: per shelf, each column's id and position, and each bin's id and permanent ID bottom to top. */
const places = (l: Layout) => [
  ...l.units.map((u) => u.shelves.map((s) => s.columns.map((c) => [c.id, c.x, isStack(c) ? inColumn(c).map((b) => [b.id, b.ref, b.label]) : [inColumn(c)[0].id, inColumn(c)[0].ref]]))),
  l.holding.map((c) => c.id),
];

/** An old layout with each stack's size written on its bins, as the rules read it today; nothing else is touched. */
function asToday(old: unknown): Layout {
  const l = structuredClone(old) as { units: Array<{ shelves: Array<{ columns: unknown[] }> }>; holding: unknown[] };
  type Old = { id: string; x: number; kind: string; typeId?: string; bins?: Array<Record<string, unknown>>; item?: Record<string, unknown> };
  const today = (c: unknown) => {
    const o = c as Old;
    return { id: o.id, x: o.x, z: 0, things: o.kind === 'stack' ? o.bins!.map((b) => ({ kind: 'bin', ...b, typeId: o.typeId })) : [{ kind: 'item', ...o.item }] };
  };
  for (const u of l.units) for (const s of u.shelves) s.columns = s.columns.map(today);
  l.holding = l.holding.map(today);
  return l as unknown as Layout;
}

const errors = (l: Layout, types: Parameters<typeof sized>[1]) => validateLayout(sized(l, types)).filter((p) => p.level === 'error');

describe('opening what an older version saved: bin sizes move out of the layouts', () => {
  let data: Map<string, string>;
  beforeEach(() => {
    data = fakeStorage();
    data.set(STORE_KEY, JSON.stringify(ownersStore()));
  });

  it('the old ReadySpace ids become the catalog sizes, with the catalog’s numbers', () => {
    const r = loadEverything();
    expect(r.skipped).toEqual([]);
    expect(r.warning).toBeUndefined();
    const [demo] = r.store.layouts;
    expect(demo).toMatchObject({ id: OLD.id, name: OLD.name, version: 6 });
    expect('binTypes' in demo).toBe(false);
    expect([...usedTypes(demo).keys()].sort()).toEqual(['bt-box', 'rs-l', 'rs-m', 'rs-mt', 'rs-mw', 'rs-s', 'rs-xl', 'rs-xs']);
    const now = Object.fromEntries(binTypes(r.bins).map((t) => [t.id, [t.w, t.d, t.h]]));
    expect([now['rs-mt'], now['rs-l'], now['rs-s'], now['rs-xs']]).toEqual([[8.25, 10.875, 7], [8.25, 14.75, 7], [4.125, 7.375, 3], [4.125, 5.375, 3]]);
  });

  it('nothing is moved or deleted: every bin keeps its id, its B-number, its place and its order', () => {
    const [demo, planB] = loadEverything().store.layouts;
    const before = ownersStore().layouts as unknown as Layout[];
    expect(places(demo)).toEqual(places(before[0]));
    expect(places(planB)).toEqual(places(before[1]));
    expect(OLD.lastRef).toEqual({ bin: 48, item: 6 });
    expect(demo.lastRef).toEqual({ bin: 49, item: 6 }); // the tote in holding is B-049
    expect(demo.settings).toEqual({ ...OLD.settings, stacking: 'identical', freeStack: true });
  });

  it('what no longer fits with the right numbers is reported by the rules, and counted in the note', () => {
    const r = loadEverything();
    const [demo] = r.store.layouts;
    const oldTypes = (ownersStore().layouts[0].binTypes as unknown as Array<MyBin & { owned: number | null }>).map((t) => ({ ...t, group: 'mine' as const }));
    expect(errors(asToday(ownersStore().layouts[0]), oldTypes)).toEqual([]);
    const now = errors(demo, binTypes(r.bins));
    expect(now.length).toBeGreaterThan(0);
    expect(now.every((p) => p.shelfId)).toBe(true);
    expect(readNotice()!.problems).toEqual([{ layout: 'Demo storage room', count: now.length }]);
  });

  it('other sizes become Custom bins; the same size from two layouts is kept once; an exact catalog size is the catalog’s', () => {
    const r = loadEverything();
    expect(r.bins.mine).toEqual([{ ...TOTE, id: 'bt-box' }]);
    expect(r.store.layouts[1].holding.map((c) => isStack(c) && inColumn(c)[0].typeId)).toEqual(['bt-box', 'akro-30239']);
  });

  it('one owned count per size now: the largest any layout had', () => {
    expect(loadEverything().bins.owned).toEqual({ 'rs-xl': 9, 'rs-s': 20, 'bt-box': 7 });
  });

  it('writes both back at once, so the next visit has nothing to do, and the two always agree', () => {
    const r = loadEverything();
    expect(r.raw).toBe(data.get(STORE_KEY));
    expect(r.binsRaw).toBe(data.get(BINS_KEY));
    expect(stored(data).layouts.map((l) => [l.version, 'binTypes' in l])).toEqual([[6, false], [6, false]]);
    expect(storedBins(data)).toEqual(r.bins);
    const before = new Map(data);
    const again = loadEverything();
    expect(again.store).toEqual(r.store);
    expect(again.bins).toEqual(r.bins);
    expect(data).toEqual(before);
  });

  it('keeps the text saved before, once, and offers it as a backup file that imports to the same layouts', () => {
    const original = data.get(STORE_KEY)!;
    data.set(LIBRARY_KEY, JSON.stringify([{ id: 't-1', label: 'Monitor', w: 25, d: 6, h: 18, color: '#0d9488' }]));
    const r = loadEverything();
    expect(data.get(STORE_KEY + '.before-v3')).toBe(original);
    // one copy, not one per version it passed through on the way
    expect(data.has(STORE_KEY + '.before-v5')).toBe(false);
    // a later upgrade (another old layout put into storage) does not replace the first copy
    data.set(STORE_KEY, original);
    loadEverything();
    expect(data.get(STORE_KEY + '.before-v3')).toBe(original);
    const file = readImportFile(originalAsBackup()!);
    expect(file.kind).toBe('backup');
    if (file.kind !== 'backup') return;
    expect(file.backup.layouts).toEqual(r.store.layouts);
    expect(file.backup.activeId).toBe(r.store.activeId);
    expect(file.backup.library.map((e) => e.label)).toEqual(['Monitor']);
  });

  it('keeps no copy when nothing older was saved', () => {
    data.clear();
    data.set(STORE_KEY, JSON.stringify(twoLayouts()));
    loadEverything();
    expect(originalAsBackup()).toBeNull();
    expect([...data.keys()].filter((k) => k.startsWith(STORE_KEY + '.before-'))).toEqual([]);
  });

  it('leaves a note of what happened, once: it is there until dismissed, and is not written again', () => {
    loadEverything();
    expect(readNotice()).toMatchObject({ resized: ['L', 'MW', 'MT', 'M', 'S', 'XS'], mine: ['TOTE'], renamed: [] });
    // a second look at the same storage (another tab, a reload) does not change it
    loadEverything();
    expect(readNotice()!.resized).toEqual(['L', 'MW', 'MT', 'M', 'S', 'XS']);
    clearNotice();
    loadEverything();
    expect(readNotice()).toBeNull();
  });

  it('sizes edited after that are not overwritten by doing it again', () => {
    const r = loadEverything();
    const edited: BinRegistry = { ...r.bins, mine: [{ ...r.bins.mine[0], w: 13 }], owned: { 'rs-xl': 1 } };
    expect(saveBins(edited, r.binsRaw).ok).toBe(true);
    expect(loadEverything().bins).toEqual(edited);
  });

  it('a version-1 layout goes the same way, and gets its IDs on the way', () => {
    const old = structuredClone(demoV1) as { id: string; name: string };
    data.set(STORE_KEY, JSON.stringify({ activeId: old.id, layouts: [old] }));
    const r = loadEverything();
    expect(r.skipped).toEqual([]);
    const [l] = r.store.layouts;
    expect(l).toMatchObject({ id: old.id, name: old.name, version: 6, lastRef: { bin: 48, item: 6 } });
    expect(l.settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 0.25, codes: 'id+position', stacking: 'identical', freeStack: true });
    const first = l.units[0].shelves[1].columns[0];
    expect(isStack(first) && [inColumn(first)[0].typeId, inColumn(first).map((b) => [b.ref, b.label])]).toEqual(['rs-xl', [['B-004', 'Network gear'], ['B-005', 'Adapters & dongles']]]);
    expect(stored(data).layouts[0].version).toBe(6);
    expect(loadEverything().store.layouts[0].units).toEqual(l.units);
    expect(readNotice()!.resized).toEqual(['L', 'MW', 'MT', 'M', 'S', 'XS']);
  });

  it('when storage cannot be written, the layouts still open up to date; storage is left as it was', () => {
    const blocked = fakeStorage({ failWrites: true });
    blocked.set(STORE_KEY, JSON.stringify(ownersStore()));
    const before = blocked.get(STORE_KEY);
    const r = loadEverything();
    expect(r.canSave).toBe(false);
    expect(r.store.layouts.map((l) => l.version)).toEqual([6, 6]);
    expect(r.bins.mine).toHaveLength(1);
    expect(blocked.get(STORE_KEY)).toBe(before);
    expect(blocked.has(BINS_KEY)).toBe(false);
  });

  it('a layout that cannot be read stops nothing else, and is not lost by the rewrite', () => {
    const store = ownersStore();
    (store.layouts[1] as unknown as { units: unknown }).units = 'none';
    data.set(STORE_KEY, JSON.stringify(store));
    const r = loadEverything();
    expect(r.store.layouts.map((l) => l.name)).toEqual(['Demo storage room']);
    expect(r.skipped.map((s) => s.name)).toEqual(['Plan B']);
    // it was set aside before storage was rewritten without it
    expect((readSkipped()[0].data as { name: string }).name).toBe('Plan B');
    expect(stored(data).layouts.map((l) => l.name)).toEqual(['Demo storage room']);
  });
});

describe('a layout in today’s shape that still carries sizes (a file put straight into storage)', () => {
  it('gives them to the registry and is saved without them; no note, because nothing changed for its owner', () => {
    const data = fakeStorage();
    data.set(STORE_KEY, JSON.stringify({ activeId: demoV3.id, layouts: [demoV3] }));
    const r = loadEverything();
    expect(r.bins).toEqual({ mine: [], owned: { 'rs-xl': 6, 'rs-s': 20 }, colors: {} });
    expect('binTypes' in r.store.layouts[0]).toBe(false);
    expect('binTypes' in stored(data).layouts[0]).toBe(false);
    expect(readNotice()).toBeNull();
    expect(validateLayout(sized(r.store.layouts[0], binTypes(r.bins))).filter((p) => p.level === 'error')).toEqual([]);
  });
});

describe('what changed for one layout whose sizes were taken in', () => {
  it('names the sizes whose numbers changed, and counts only the problems that are new', () => {
    const data = fakeStorage();
    data.set(STORE_KEY, JSON.stringify({ activeId: OLD.id, layouts: [demoV2] }));
    const r = loadEverything();
    const types = binTypes(r.bins);
    const ids = new Map([['rs-l', 'rs-l'], ['rs-mt', 'rs-mt']]);
    const was = { w: 8, d: 14, h: 7, overlap: 0 };
    const file = (id: string, code: string, old?: typeof was) => ({ id, code, name: code, w: 1, d: 1, h: 1, overlap: 0, owned: null, color: '#000000', ...(old ? { was: old } : {}) });
    // nothing changed: nothing to say, whatever is wrong with the layout
    expect(sizeChanges(r.store.layouts[0], [file('rs-xl', 'XL')], ids, types)).toEqual({ resized: [], problems: 0 });
    const c = sizeChanges(r.store.layouts[0], [file('rs-l', 'L', was), file('rs-mt', 'MT', { w: 11, d: 7, h: 8, overlap: 0 })], ids, types);
    expect(c.resized).toEqual(['L', 'MT']);
    expect(c.problems).toBeGreaterThan(0);
    const all = validateLayout(sized(r.store.layouts[0], types)).filter((p) => p.level === 'error');
    expect(c.problems).toBeLessThanOrEqual(new Set(all.map(problemKey)).size);
  });
});

const columnsOf = (l: Layout) => [...l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...l.holding];

describe('opening what version 3 saved: each bin takes the size its stack named', () => {
  const { binTypes: _types, ...v3 } = demoV3;
  const BINS: BinRegistry = { mine: [], owned: { 'rs-xl': 6, 'rs-s': 20 }, colors: {} };
  type OldColumn = { id: string; kind: string; x: number; typeId?: string; bins?: Array<{ id: string; ref: string; label: string }> };
  const oldColumns = (): OldColumn[] => [...v3.units.flatMap((u) => u.shelves.flatMap((s) => s.columns as OldColumn[])), ...(v3.holding as OldColumn[])];
  let data: Map<string, string>;
  beforeEach(() => {
    data = fakeStorage();
    data.set(STORE_KEY, JSON.stringify({ activeId: v3.id, layouts: [v3] }));
    data.set(BINS_KEY, JSON.stringify(BINS));
  });

  it('the fixture is what version 3 wrote: the size on the stack, none on its bins', () => {
    expect(v3.version).toBe(3);
    const stacks = oldColumns().filter((c) => c.kind === 'stack');
    expect(stacks.length).toBeGreaterThan(10);
    expect(stacks.every((c) => typeof c.typeId === 'string' && c.bins!.every((b) => !('typeId' in b)))).toBe(true);
  });

  it('nothing is moved, renamed or renumbered: the same columns, places, bins, IDs and order', () => {
    const r = loadEverything();
    expect(r.skipped).toEqual([]);
    expect(r.warning).toBeUndefined();
    const [now] = r.store.layouts;
    expect(now).toMatchObject({ id: v3.id, name: v3.name, version: 6, lastRef: v3.lastRef, updatedAt: v3.updatedAt });
    const before = oldColumns();
    const after = columnsOf(now);
    expect(after.map((c) => [c.id, isStack(c) ? 'stack' : 'item', c.x, c.z])).toEqual(before.map((c) => [c.id, c.kind, c.x, 0]));
    after.forEach((c, i) => {
      if (!isStack(c)) return;
      expect('typeId' in c).toBe(false);
      expect(JSON.stringify(c)).not.toContain('turned');
      expect(binsOf(c).map((b) => [b.id, b.ref, b.label, b.typeId])).toEqual(before[i].bins!.map((b) => [b.id, b.ref, b.label, before[i].typeId]));
    });
  });

  it('keeps the text saved before, once, under the version it was brought up to; nothing is offered for download', () => {
    const original = data.get(STORE_KEY)!;
    loadEverything();
    expect(data.get(STORE_KEY + '.before-v6')).toBe(original);
    expect(data.has(STORE_KEY + '.before-v3')).toBe(false);
    expect(data.has(STORE_KEY + '.before-v5')).toBe(false);
    expect(originalAsBackup()).toBeNull();
    // a second load has nothing to upgrade and leaves the copy as it was
    loadEverything();
    expect(data.get(STORE_KEY + '.before-v6')).toBe(original);
  });

  it('the layout stacks only identical bins, as it always did; its other rules are as they were', () => {
    const [now] = loadEverything().store.layouts;
    expect(now.settings).toEqual({ ...v3.settings, stacking: 'identical', freeStack: true });
  });

  it('everything still fits, and nothing is said: for its owner nothing changed', () => {
    const r = loadEverything();
    expect(validateLayout(sized(r.store.layouts[0], binTypes(r.bins))).filter((p) => p.level === 'error')).toEqual([]);
    expect(readNotice()).toBeNull();
    expect(r.bins).toEqual(BINS);
  });

  it('is written back once, in today’s shape, and the next visit has nothing to do', () => {
    const r = loadEverything();
    expect(stored(data).layouts[0].version).toBe(6);
    expect(stored(data).layouts[0]).toEqual(r.store.layouts[0]);
    const before = new Map(data);
    expect(loadEverything().store).toEqual(r.store);
    expect(data).toEqual(before);
  });
});

/** A shelf, a bin and an item as version 5 wrote them. */
const shelf5 = (id: string, columns: unknown[]) => ({ id, name: 'Tier 3', code: 'T3', w: 70, d: 22, h: 17, open: false, columns });
const bin5 = (id: string, ref: string, typeId: string, label = '') => ({ id, ref, typeId, label, contents: label ? 'odds and ends' : '', notes: '', color: null });
const item5 = (id: string, ref: string, extra = {}) => ({ id, ref, label: 'Crate', w: 15, d: 11, h: 6, contents: '', notes: 'by the door', color: '#475569', ...extra });
describe('opening what version 5 saved: columns become lists of things, standing at the front', () => {
  /** A version-5 layout as the browser held it: a turned stack, a stack of copies, a lid-mixed stack, and something in holding. */
  const v5 = {
    schema: 'shelfvis',
    version: 5,
    id: 'l-five',
    name: 'Garage',
    settings: { gap: 0.25, headroom: 0.5, snap: 0.25, codes: 'id+position', stacking: 'lid' },
    units: [{ id: 'u-1', name: 'Unit 1', shelves: [shelf5('s-1', [
      { id: 'c-xl', kind: 'stack', x: 0, turned: true, bins: [bin5('b-1', 'B-001', 'rs-xl', 'Cables'), bin5('b-2', 'B-002', 'rs-xl')] },
      { id: 'c-lids', kind: 'stack', x: 16, bins: [bin5('b-3', 'B-003', 'sterilite-4244'), bin5('b-4', 'B-004', 'sterilite-4243', 'Paint')] },
      { id: 'c-crates', kind: 'item', x: 40, items: [item5('i-1', 'I-001', { link: 'lib-crate', stacks: true }), item5('i-2', 'I-002', { link: 'lib-crate', stacks: true })] },
    ])] }],
    holding: [{ id: 'c-hold', kind: 'stack', x: 0, bins: [bin5('b-5', 'B-005', 'samla-22l', 'Winter')] }],
    lastRef: { bin: 5, item: 2 },
    updatedAt: '2026-10-01T00:00:00.000Z',
  };
  let data: Map<string, string>;
  beforeEach(() => {
    data = fakeStorage();
    data.set(STORE_KEY, JSON.stringify({ activeId: v5.id, layouts: [v5] }));
    data.set(BINS_KEY, JSON.stringify(emptyBins()));
    data.set(LIBRARY_KEY, JSON.stringify([{ id: 'lib-crate', label: 'Crate', w: 15, d: 11, h: 6, color: '#475569', stacks: true }]));
  });

  it('nothing is lost: the same columns, places, things, IDs, labels and order, each turned as its column was, all at the front', () => {
    const r = loadEverything();
    expect(r.skipped).toEqual([]);
    expect(r.warning).toBeUndefined();
    const [now] = r.store.layouts;
    expect(now).toMatchObject({ id: v5.id, name: v5.name, version: 6, lastRef: v5.lastRef, updatedAt: v5.updatedAt });
    expect(columnsOf(now).map((c) => [c.id, c.x, c.z, c.things.map((t) => [t.kind, t.id, t.ref, t.label, !!t.turned])])).toEqual([
      ['c-xl', 0, 0, [['bin', 'b-1', 'B-001', 'Cables', true], ['bin', 'b-2', 'B-002', '', true]]],
      ['c-lids', 16, 0, [['bin', 'b-3', 'B-003', '', false], ['bin', 'b-4', 'B-004', 'Paint', false]]],
      ['c-crates', 40, 0, [['item', 'i-1', 'I-001', 'Crate', false], ['item', 'i-2', 'I-002', 'Crate', false]]],
      ['c-hold', 0, 0, [['bin', 'b-5', 'B-005', 'Winter', false]]],
    ]);
    expect(columnsOf(now)[2].things.map((t) => t.kind === 'item' && [t.link, t.stacks, t.notes])).toEqual([['lib-crate', true, 'by the door'], ['lib-crate', true, 'by the door']]);
    // its rules are as they were, and smaller things may now go on larger ones
    expect(now.settings).toEqual({ ...v5.settings, freeStack: true });
    // everything still stands, and nothing is said
    expect(validateLayout(sized(now, binTypes(r.bins))).filter((p) => p.level === 'error')).toEqual([]);
    expect(readNotice()).toBeNull();
  });

  it('keeps the text saved before under the version it was brought up to, once', () => {
    const original = data.get(STORE_KEY)!;
    loadEverything();
    expect(data.get(STORE_KEY + '.before-v6')).toBe(original);
    expect([...data.keys()].filter((k) => k.startsWith(STORE_KEY + '.before-'))).toEqual([STORE_KEY + '.before-v6']);
    expect(stored(data).layouts[0].version).toBe(6);
    // the next visit has nothing to do, and the copy stays as it was
    const after = new Map(data);
    loadEverything();
    expect(data).toEqual(after);
  });
});
