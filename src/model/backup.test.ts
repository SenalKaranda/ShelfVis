import { describe, expect, it } from 'vitest';
import demoV1 from '../../e2e/fixtures/demo-v1.shelfvis.json' with { type: 'json' };
import demoV2 from '../../e2e/fixtures/demo-v2.shelfvis.json' with { type: 'json' };
import demoV3 from '../../e2e/fixtures/demo.shelfvis.json' with { type: 'json' };
import {
  addFromBackup, ALL_GROUPS, BACKUP_VERSION, buildBackup, exportBackup, importedName, parseAddGroups, readImportFile, replaceWithBackup, summarize, takeLayout,
  type ParsedBackup, type Preferences,
} from './backup';
import { binTypes, emptyBins, usedTypes, type BinRegistry, type MyBin } from './bins';
import { defaultLayout } from './defaults';
import { exportJSON } from './io';
import { mergeLibrary, type LibraryEntry } from './library';
import { ImportError } from './migrate';
import { addBin, addItem, newItem } from './ops';
import { problemKey, validateLayout } from './rules';
import { bare, sized } from './sized';
import { garageRoom } from './testing';
import type { Store } from './storage';
import type { Layout } from './types';

/** The demo room as storage has it: the file without the sizes it carries. */
const demoFile = readImportFile(JSON.stringify(demoV3));
if (demoFile.kind !== 'layout') throw new Error('the demo fixture is not a layout');
/** The demo room as storage has it: the version-3 fixture brought up to date, without the sizes it carries. */
const DEMO: Layout = demoFile.layout;
const TOTE: MyBin = { id: 'mb-tote', code: 'TOTE', name: 'Grey tote', w: 12, d: 15, h: 8, overlap: 0.5, color: '#475569' };
/** The bins of the browser these backups are made in. */
const BINS: BinRegistry = { mine: [TOTE], owned: { 'rs-xl': 6, 'rs-s': 20, 'mb-tote': 3 }, colors: { 'rs-l': '#000000' } };
const LIBRARY: LibraryEntry[] = [
  { id: 't-1', label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#475569' },
  { id: 't-2', label: 'Backpack', w: 12, d: 8, h: 18, color: '#16a34a' },
];
const PREFS: Preferences = { theme: 'dark', view: { shelfId: 's-u2-t3', depth: true }, add: { ...ALL_GROUPS, akrobins: false } };
const WHEN = new Date('2026-12-08T10:30:00Z');

/** Two layouts, the second one open: a garage with things in it (two XL, a tote, a laptop in holding), and the demo room. */
function twoLayouts(): Store {
  let garage = sized(garageRoom(), binTypes(BINS));
  const tier = garage.units[0].shelves[1].id;
  garage = addBin(garage, 'rs-xl', tier).layout;
  garage = addBin(garage, 'rs-xl', tier).layout;
  garage = addBin(garage, TOTE.id, tier).layout;
  garage = addItem(garage, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), null).layout;
  return { activeId: DEMO.id, layouts: [{ ...bare(garage), updatedAt: '2026-11-02T08:00:00.000Z' }, structuredClone(DEMO)] };
}

function backupOf(store: Store, bins = BINS, library = LIBRARY, prefs = PREFS): ParsedBackup {
  const file = readImportFile(exportBackup(store, bins, library, prefs, WHEN));
  if (file.kind !== 'backup') throw new Error('not a backup');
  return file.backup;
}
const read = (file: unknown): ParsedBackup => (readImportFile(JSON.stringify(file)) as { backup: ParsedBackup }).backup;

const failure = (text: string): string => {
  try {
    readImportFile(text);
  } catch (e) {
    if (e instanceof ImportError) return e.message;
    throw e;
  }
  throw new Error('the file was accepted');
};

describe('the full backup file', () => {
  it('holds everything: all layouts, which one is open, the bins, the Custom library and the preferences', () => {
    const store = twoLayouts();
    const file = buildBackup(store, BINS, LIBRARY, PREFS, WHEN);
    expect(file).toEqual({
      schema: 'shelfvis-backup',
      version: 4,
      exportedAt: '2026-12-08T10:30:00.000Z',
      activeId: DEMO.id,
      layouts: store.layouts,
      bins: BINS,
      customLibrary: LIBRARY,
      preferences: PREFS,
    });
    expect(BACKUP_VERSION).toBe(4);
    // nothing but those: no one-time flags, no hints
    expect(Object.keys(JSON.parse(exportBackup(store, BINS, LIBRARY, PREFS, WHEN))).sort()).toEqual(
      ['activeId', 'bins', 'customLibrary', 'exportedAt', 'layouts', 'preferences', 'schema', 'version'],
    );
    // the sizes are in it once, not in each layout
    expect(file.layouts.every((l) => !('binTypes' in l))).toBe(true);
  });

  it('round trip: what is read back is what was written, down to each layout’s time of last change', () => {
    const store = twoLayouts();
    const back = backupOf(store);
    expect(back.exportedAt).toBe('2026-12-08T10:30:00.000Z');
    expect(back.activeId).toBe(DEMO.id);
    expect(back.invalid).toEqual([]);
    expect(back.library).toEqual(LIBRARY);
    expect(back.preferences).toEqual(PREFS);
    expect(back.bins).toEqual(BINS);
    expect(back.resized).toEqual([]);
    expect(back.layouts).toEqual(store.layouts);
    expect(back.layouts.map((l) => l.updatedAt)).toEqual(['2026-11-02T08:00:00.000Z', DEMO.updatedAt]);
    expect(replaceWithBackup(back)).toEqual(store);
  });

  it('tells a full backup from a single layout, and reads both; old single-layout files still import', () => {
    expect(readImportFile(exportBackup(twoLayouts(), BINS, [], PREFS)).kind).toBe('backup');
    const v3 = readImportFile(JSON.stringify(demoV3));
    expect(v3).toMatchObject({ kind: 'layout', layout: { name: 'Demo storage room', version: 5 }, resized: [], library: [] });
    const v2 = readImportFile(JSON.stringify(demoV2));
    expect(v2).toMatchObject({ kind: 'layout', layout: { name: 'Demo storage room', version: 5 }, resized: ['L', 'MT', 'S', 'XS'], library: [] });
    const v1 = readImportFile(JSON.stringify(demoV1));
    expect(v1).toMatchObject({ kind: 'layout', layout: { version: 5 }, resized: ['L', 'MT', 'S', 'XS'], library: [] });
    expect(v1.kind === 'layout' && v1.layout.lastRef.bin).toBeGreaterThan(0);
  });

  it('says plainly what a file is not', () => {
    expect(failure('{oops')).toBe('This file is not valid JSON.');
    expect(failure('[]')).toBe('This is not a ShelfVis file: it is neither a full backup nor a layout.');
    expect(failure('{"schema":"something-else"}')).toBe('This is not a ShelfVis file: it is neither a full backup nor a layout.');
    expect(failure(JSON.stringify({ schema: 'shelfvis', version: 2 }))).toBe('Missing bin types.');
    // a single-layout file has to carry its sizes: a bare layout on its own could mean anything
    expect(failure(JSON.stringify(DEMO))).toBe('Missing bin types.');
  });

  it('version handling: a newer backup is refused with what to do about it; an unknown one is refused', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    expect(failure(JSON.stringify({ ...file, version: 5 }))).toBe(
      'This backup was made by a newer version of ShelfVis (backup version 5; this one reads up to version 4). Reload the page to update, then try again.',
    );
    expect(failure(JSON.stringify({ ...file, version: 0 }))).toBe('Unsupported backup version 0.');
    expect(failure(JSON.stringify({ ...file, version: undefined }))).toBe('Unsupported backup version undefined.');
    expect(failure(JSON.stringify({ ...file, version: '3' }))).toBe('Unsupported backup version 3.');
  });

  it('a backup with no layouts, or none that can be read, is refused whole', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    expect(failure(JSON.stringify({ ...file, layouts: [] }))).toBe('This backup has no layouts in it.');
    expect(failure(JSON.stringify({ ...file, layouts: 'none' }))).toBe('This backup has no layouts in it.');
    expect(failure(JSON.stringify({ ...file, layouts: [{ schema: 'shelfvis', version: 3, name: 'Broken' }, 7] }))).toBe(
      'None of the 2 layouts in this backup can be read: "Broken" (Missing shelving units), "Unnamed layout" (This is not a ShelfVis layout file (missing "schema": "shelfvis")).',
    );
  });

  it('layouts that cannot be read are listed by name, never dropped silently; the rest are there', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    const newer = { ...defaultLayout('From the future'), version: 9 };
    const broken = { ...defaultLayout('No shelves'), units: 'none' };
    const back = read({ ...file, layouts: [newer, ...file.layouts, broken] });
    expect(back.layouts.map((l) => l.name)).toEqual(['Garage', 'Demo storage room']);
    expect(back.invalid).toEqual([
      { name: 'From the future', reason: 'This layout was saved by a newer version of ShelfVis (layout version 9; this one reads up to version 5). Reload the page to update, then try again.' },
      { name: 'No shelves', reason: 'Missing shelving units.' },
    ]);
    expect(back.activeId).toBe(DEMO.id);
  });

  it('a layout whose stacks name a size the file does not have is listed as unreadable, not opened with holes in it', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    const back = read({ ...file, bins: { ...BINS, mine: [] } });
    expect(back.layouts.map((l) => l.name)).toEqual(['Demo storage room']);
    expect(back.invalid).toMatchObject([{ name: 'Garage' }]);
    expect(back.invalid[0].reason).toMatch(/unknown bin type/i);
  });

  it('the layout that was open is forgotten if it is not among the readable ones', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    const back = read({ ...file, activeId: 'l-gone' });
    expect(back.activeId).toBeNull();
    expect(replaceWithBackup(back).activeId).toBe(back.layouts[0].id);
  });

  it('two layouts with the same id in one file: the second gets a new one', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    const twin = { ...structuredClone(DEMO), name: 'Twin' };
    const back = read({ ...file, layouts: [...file.layouts, twin] });
    expect(back.layouts.map((l) => l.name)).toEqual(['Garage', 'Demo storage room', 'Twin']);
    expect(new Set(back.layouts.map((l) => l.id)).size).toBe(3);
    expect(back.activeId).toBe(DEMO.id);
    expect(back.layouts[1].id).toBe(DEMO.id);
  });

  it('preferences: missing ones are simply not there; odd values fall back to the defaults', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    const prefs = (v: unknown) => read({ ...file, preferences: v }).preferences;
    expect(prefs(undefined)).toBeNull();
    expect(prefs('dark')).toBeNull();
    expect(prefs({ theme: 'neon', view: { shelfId: 12, depth: 'yes' } })).toEqual({ theme: 'system', view: { shelfId: null, depth: false }, add: null });
    expect(prefs({ theme: 'light' })).toEqual({ theme: 'light', view: { shelfId: null, depth: false }, add: null });
  });

  it('which built-in lines ADD shows travels with the preferences; a line the choice has not heard of is shown only to someone who never unticked one', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    const add = (v: unknown) => read({ ...file, preferences: { theme: 'light', add: v } }).preferences!.add;
    const all = { readyspace: true, akrobins: true, samla: true, sterilite: true };
    expect(add({ ...all, akrobins: false })).toEqual({ ...all, akrobins: false });
    expect(add('all')).toBeNull();
    // a first-time user, and anything unreadable: every line
    expect(parseAddGroups(undefined)).toEqual(ALL_GROUPS);
    expect(parseAddGroups('all')).toEqual(ALL_GROUPS);
    expect(ALL_GROUPS).toEqual(all);
    // a line the saved choice has never heard of: shown to someone who never unticked anything…
    expect(parseAddGroups({ readyspace: true, akrobins: true })).toEqual(all);
    expect(parseAddGroups({})).toEqual(all);
    // …and left unticked for someone who has made a choice, so their short list stays short
    expect(add({ readyspace: true, akrobins: false })).toEqual({ readyspace: true, akrobins: false, samla: false, sterilite: false });
    expect(add({ readyspace: true, akrobins: false, somethingElse: false })).toEqual({ readyspace: true, akrobins: false, samla: false, sterilite: false });
    expect(parseAddGroups({ readyspace: false, akrobins: true, samla: true })).toEqual({ readyspace: false, akrobins: true, samla: true, sterilite: false });
  });

  it('a `mine` flag from when ADD also listed the owner’s own sizes is read without complaint, and means nothing', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    const add = (v: unknown) => read({ ...file, preferences: { theme: 'light', add: v } }).preferences!.add;
    for (const mine of [true, false, 'no', null]) {
      expect(add({ readyspace: true, akrobins: false, mine })).toEqual({ readyspace: true, akrobins: false, samla: false, sterilite: false });
      expect(parseAddGroups({ readyspace: true, akrobins: true, mine })).toEqual(ALL_GROUPS);
    }
    // everything else in the file is read as ever
    const back = read({ ...file, preferences: { ...PREFS, add: { readyspace: true, akrobins: true, mine: false } } });
    expect(back.layouts).toHaveLength(2);
    expect(back.bins.mine).toEqual([TOTE]);
    // and what is written from now on has no such flag
    expect(Object.keys(JSON.parse(exportBackup(twoLayouts(), BINS, LIBRARY, { ...PREFS, add: back.preferences!.add }, WHEN)).preferences.add)).toEqual(['readyspace', 'akrobins', 'samla', 'sterilite']);
  });

  it('the bins, the Custom library and the export time are optional; a registry that cannot be read is an empty one', () => {
    const { customLibrary: _lib, exportedAt: _at, bins: _bins, ...rest } = buildBackup({ activeId: DEMO.id, layouts: [DEMO] }, BINS, LIBRARY, PREFS, WHEN);
    const back = read(rest);
    expect(back.library).toEqual([]);
    expect(back.exportedAt).toBeNull();
    expect(back.bins).toEqual(emptyBins());
    expect(read({ ...rest, exportedAt: 'yesterday' }).exportedAt).toBeNull();
    expect(read({ ...rest, bins: 'lots' }).bins).toEqual(emptyBins());
  });
});

const stack = (id: string, typeId: string) => ({ id, kind: 'stack', x: 0, typeId, bins: [{ id: 'b-' + id, ref: '', label: id, contents: '', notes: '', color: null }] });
const tote = (id: string, owned: number | null) => ({ id, code: 'TOTE', name: 'Grey tote', w: 12, d: 15, h: 8, overlap: 0.5, owned, color: '#475569' });
/** The one item of an item column, in a layout of today (`items`) or of an older version (`item`). */
const only = (c: unknown) => { const o = c as { items?: Array<{ id: string; ref: string }>; item?: { id: string; ref: string } }; return (o.items?.[0] ?? o.item)!; };
/** Where every column is, and the bins (ids and permanent IDs) in each. */
const places = (l: Layout) => l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns.map((c) => [c.id, c.x, c.kind === 'stack' ? c.bins.map((b) => [b.id, b.ref]) : only(c).ref])));
/** What is on the shelves, in order, without where it stands. */
const untouched = (l: Layout) => l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns.map((c) => (c.kind === 'stack' ? [c.bins[0].typeId, c.bins.map((b) => b.ref)] : only(c).ref))));
const errors = (l: Layout, bins: BinRegistry) => validateLayout(sized(l, binTypes(bins))).filter((p) => p.level === 'error');
/** A browser with one empty layout in it. */
const shed = (): Store => ({ activeId: 'l-here', layouts: [{ ...defaultLayout('Shed'), id: 'l-here' }] });
/** The garage of twoLayouts, as it is seen in the browser it was made in. */
const sizedGarage = () => sized(twoLayouts().layouts[0], binTypes(BINS));

/**
 * A version-1 backup, as the app wrote it before sizes were shared: every layout has its own bin
 * types. Two layouts with the old ReadySpace numbers; both also have the same tote (under different
 * ids, with different owned counts), and the second has a size of its own under a code the first uses.
 */
function oldBackup() {
  type Old = { id: string; name: string; binTypes: Array<Record<string, unknown>>; holding: unknown[] };
  const first = structuredClone(demoV2) as unknown as Old;
  first.binTypes = [...first.binTypes, tote('bt-box', 5)];
  first.holding = [...first.holding, stack('c-first-tote', 'bt-box')];
  const second = structuredClone(demoV2) as unknown as Old;
  Object.assign(second, { id: 'l-second', name: 'Second room' });
  second.binTypes = second.binTypes.map((t) => (t.id === 'bt-xl' ? { ...t, owned: 9, color: '#000000' } : t.id === 'bt-s' ? { ...t, owned: 4 } : t));
  second.binTypes.push(tote('bt-tote', 2), { ...tote('bt-tote-big', null), w: 20 }, { id: 'bt-239', code: '239', name: 'AkroBin 30239', w: 8.25, d: 10.875, h: 7, overlap: 0, owned: 12, color: '#db2777' });
  second.holding = [...second.holding, stack('c-second-tote', 'bt-tote'), stack('c-second-big', 'bt-tote-big'), stack('c-second-akro', 'bt-239')];
  return { schema: 'shelfvis-backup', version: 1, exportedAt: WHEN.toISOString(), activeId: 'l-second', layouts: [first, second], customLibrary: LIBRARY, preferences: { theme: 'dark', view: { shelfId: null, depth: true } } };
}
const heldTypes = (l: Layout) => Object.fromEntries(l.holding.map((c) => [c.id, c.kind === 'stack' && c.bins[0].typeId]));

describe('a version-1 backup (from before bin sizes were shared)', () => {
  it('still reads: its layouts come out in today’s shape, and their sizes make one registry', () => {
    const back = read(oldBackup());
    expect(back.invalid).toEqual([]);
    expect(back.layouts.map((l) => [l.name, l.version, 'binTypes' in l])).toEqual([['Demo storage room', 5, false], ['Second room', 5, false]]);
    expect(back.activeId).toBe('l-second');
    expect(back.library).toEqual(LIBRARY);
    expect(back.preferences).toEqual({ theme: 'dark', view: { shelfId: null, depth: true }, add: null });
  });

  it('the old ReadySpace sizes are the catalog’s now, and the file says which numbers changed', () => {
    const back = read(oldBackup());
    expect(back.resized).toEqual(['L', 'MT', 'S', 'XS']);
    const used = usedTypes(back.layouts[0]);
    expect([...used.keys()].filter((id) => id.startsWith('bt-') && id !== 'bt-box')).toEqual([]);
    expect(used.get('rs-xl')).toBeGreaterThan(0);
  });

  it('the same size in two layouts is kept once; a different size under the same code is kept beside it', () => {
    const back = read(oldBackup());
    expect(back.bins.mine).toEqual([
      { id: 'bt-box', code: 'TOTE', name: 'Grey tote', w: 12, d: 15, h: 8, overlap: 0.5, color: '#475569' },
      { id: 'bt-tote-big', code: 'TOTE-2', name: 'Grey tote', w: 20, d: 15, h: 8, overlap: 0.5, color: '#475569' },
    ]);
    // the second layout's stacks now mean the first one's tote, and an exact AkroBin is the catalog's
    expect(heldTypes(back.layouts[0])['c-first-tote']).toBe('bt-box');
    expect(heldTypes(back.layouts[1])).toMatchObject({ 'c-second-tote': 'bt-box', 'c-second-big': 'bt-tote-big', 'c-second-akro': 'akro-30239' });
  });

  it('owned counts become one per size: the largest any layout had', () => {
    expect(read(oldBackup()).bins.owned).toEqual({ 'rs-xl': 9, 'rs-s': 20, 'bt-box': 5, 'akro-30239': 12 });
  });

  it('a colour the owner had given a ReadySpace size is kept as their choice for it', () => {
    expect(read(oldBackup()).bins.colors).toEqual({ 'rs-xl': '#000000' });
  });

  it('nothing is moved or deleted: every bin is where it was, and what no longer fits is a problem to see', () => {
    const before = demoV2 as unknown as Layout;
    const [after] = read(oldBackup()).layouts;
    expect(places(after)).toEqual(places(before));
    const now = errors(after, read(oldBackup()).bins);
    expect(now.length).toBeGreaterThan(0);
    // e.g. the two L stacks on Unit 1 › Tier 3 are a quarter inch wider each, so they now sit too close
    expect(now.some((p) => /Unit 1 › Tier 3/.test(p.message))).toBe(true);
    expect(new Set(now.map(problemKey)).size).toBe(now.length);
  });

  it('written out again it is a backup of today’s version that reads back the same', () => {
    const back = read(oldBackup());
    const again = backupOf({ activeId: back.activeId!, layouts: back.layouts }, back.bins, back.library, { ...back.preferences!, add: ALL_GROUPS });
    expect(again.layouts).toEqual(back.layouts);
    expect(again.bins).toEqual(back.bins);
    expect(again.resized).toEqual([]);
  });
});

describe('what a backup holds, before anything is done with it', () => {
  it('summarises each layout: units, shelves, bins, items, last change', () => {
    const [garage, demo] = twoLayouts().layouts;
    expect(summarize(garage)).toEqual({ name: 'Garage', units: 4, shelves: 16, bins: 3, items: 1, updatedAt: '2026-11-02T08:00:00.000Z' });
    expect(summarize(demo)).toMatchObject({ name: 'Demo storage room', units: 4, shelves: 16 });
    expect(summarize(demo).bins).toBeGreaterThan(20);
    expect(summarize(demo).items).toBeGreaterThan(0);
    expect(summarize({ ...garage, name: '  ' }).name).toBe('Untitled layout');
  });
});

describe('Replace everything', () => {
  it('the store becomes the backup: its layouts with their own ids, the one that was open is open; the bins are the backup’s', () => {
    const store = twoLayouts();
    const backup = backupOf(store);
    const next = replaceWithBackup(backup);
    expect(next).toEqual(store);
    expect(next.activeId).toBe(DEMO.id);
    // Custom bins, owned counts and colours are taken as they are in the file: nothing of what was here is mixed in
    expect(backup.bins).toEqual(BINS);
  });
});

describe('Add to what I have', () => {
  it('adds every layout as a new one, with a new id, and opens the one that was open in the backup', () => {
    const here = shed();
    const backup = backupOf(twoLayouts());
    const { store, added } = addFromBackup(here, emptyBins(), backup);
    expect(store.layouts.map((l) => l.name)).toEqual(['Shed', 'Garage', 'Demo storage room']);
    expect(store.layouts[0]).toBe(here.layouts[0]);
    expect(added).toEqual(store.layouts.slice(1));
    expect(new Set(store.layouts.map((l) => l.id)).size).toBe(3);
    for (const l of added) expect(backup.layouts.map((b) => b.id)).not.toContain(l.id);
    expect(store.activeId).toBe(added[1].id);
    // the contents are untouched
    expect({ ...added[1], id: DEMO.id }).toEqual(backup.layouts[1]);
    // and what was here is not changed
    expect(here.layouts).toHaveLength(1);
  });

  it('Custom bins in the file join the ones here; into an empty browser they arrive as they are', () => {
    const { bins, newBins } = addFromBackup(shed(), emptyBins(), backupOf(twoLayouts()));
    expect(bins.mine).toEqual([TOTE]);
    expect(newBins).toEqual([TOTE]);
    expect(bins.owned).toEqual(BINS.owned);
    // colours chosen for built-in sizes are a choice of the browser the backup was made in: not taken over
    expect(bins.colors).toEqual({});
  });

  it('a size that is here already is not added again, and the added layouts use the one here', () => {
    const here: BinRegistry = { mine: [{ ...TOTE, id: 'mine-here', name: 'My totes', color: '#ffffff' }], owned: {}, colors: { 'rs-xl': '#123456' } };
    const { store, bins, newBins } = addFromBackup(shed(), here, backupOf(twoLayouts()));
    expect(newBins).toEqual([]);
    expect(bins.mine).toEqual(here.mine);
    expect(bins.colors).toEqual({ 'rs-xl': '#123456' });
    expect(usedTypes(store.layouts[1])).toEqual(new Map([['rs-xl', 2], ['mine-here', 1]]));
    expect(validateLayout(sized(store.layouts[1], binTypes(bins)))).toEqual([]);
  });

  it('a different size under a code that is taken here comes in under another code', () => {
    const here: BinRegistry = { ...emptyBins(), mine: [{ ...TOTE, id: 'mine-here', w: 30 }] };
    const { store, bins, newBins } = addFromBackup(shed(), here, backupOf(twoLayouts()));
    expect(bins.mine.map((m) => [m.id, m.code, m.w])).toEqual([['mine-here', 'TOTE', 30], ['mb-tote', 'TOTE-2', 12]]);
    expect(newBins.map((m) => m.code)).toEqual(['TOTE-2']);
    expect(usedTypes(store.layouts[1]).get('mb-tote')).toBe(1);
  });

  it('owned counts: where both the file and this browser have one for a size, the larger is kept', () => {
    const here: BinRegistry = { mine: [], owned: { 'rs-xl': 10, 'rs-s': 2, 'rs-m': 7 }, colors: {} };
    const { bins } = addFromBackup(shed(), here, backupOf(twoLayouts()));
    expect(bins.owned).toEqual({ 'rs-xl': 10, 'rs-s': 20, 'rs-m': 7, 'mb-tote': 3 });
  });

  it('a name that is taken says it was imported; taken twice, it gets a number', () => {
    const store = twoLayouts();
    const backup = backupOf(store);
    const once = addFromBackup(store, BINS, backup);
    expect(once.store.layouts.map((l) => l.name)).toEqual(['Garage', 'Demo storage room', 'Garage (imported)', 'Demo storage room (imported)']);
    // the very same bins: nothing about them changes
    expect(once.bins).toBe(BINS);
    const twice = addFromBackup(once.store, BINS, backup).store;
    expect(twice.layouts.map((l) => l.name).slice(4)).toEqual(['Garage (imported 2)', 'Demo storage room (imported 2)']);
    expect(new Set(twice.layouts.map((l) => l.id)).size).toBe(6);
  });

  it('two layouts with the same name inside one backup do not end up with the same name', () => {
    const a = { ...defaultLayout('Plan'), id: 'l-a' };
    const b = { ...defaultLayout('plan'), id: 'l-b' };
    const { store } = addFromBackup({ activeId: 'x', layouts: [{ ...defaultLayout('Other'), id: 'x' }] }, emptyBins(), backupOf({ activeId: 'l-b', layouts: [a, b] }));
    expect(store.layouts.map((l) => l.name)).toEqual(['Other', 'Plan', 'plan (imported)']);
    expect(store.activeId).toBe(store.layouts[2].id);
  });

  it('with no open layout recorded, the first one added is opened', () => {
    const backup = { ...backupOf(twoLayouts()), activeId: null };
    const { store, added } = addFromBackup({ activeId: 'x', layouts: [{ ...defaultLayout(), id: 'x' }] }, emptyBins(), backup);
    expect(store.activeId).toBe(added[0].id);
  });

  it('saved custom items are merged, the ones already here left out', () => {
    const here: LibraryEntry[] = [{ id: 't-9', label: 'Backpack', w: 12, d: 8, h: 18, color: '#16a34a' }];
    const merged = mergeLibrary(here, backupOf(twoLayouts()).library);
    expect(merged.added).toBe(1);
    expect(merged.library.map((e) => e.label)).toEqual(['Backpack', 'Dell 27in monitor']);
  });
});

describe('a single layout as a file', () => {
  it('carries the sizes it uses, with how many are owned, and no others', () => {
    const file = JSON.parse(exportJSON(sizedGarage())) as { version: number; binTypes: Array<{ id: string; owned: number | null }> };
    expect(file.version).toBe(5);
    expect(file.binTypes.map((t) => [t.id, t.owned])).toEqual([['rs-xl', 6], ['mb-tote', 3]]);
    expect(file.binTypes.every((t) => !('group' in t))).toBe(true);
  });

  it('opens in a browser that has never seen its sizes: catalog sizes are the catalog’s, the rest join Custom bins', () => {
    const file = readImportFile(exportJSON(sizedGarage()));
    if (file.kind !== 'layout') throw new Error('not a layout');
    const taken = takeLayout(emptyBins(), file.layout, file.types);
    expect(taken.newBins).toEqual([TOTE]);
    expect(taken.bins).toEqual({ mine: [TOTE], owned: { 'rs-xl': 6, 'mb-tote': 3 }, colors: {} });
    expect(usedTypes(taken.layout)).toEqual(new Map([['rs-xl', 2], ['mb-tote', 1]]));
    expect(validateLayout(sized(taken.layout, binTypes(taken.bins)))).toEqual([]);
  });

  it('opens in a browser that has them: nothing is added twice, and the larger owned count stays', () => {
    const here: BinRegistry = { mine: [{ ...TOTE, id: 'mine-here' }], owned: { 'rs-xl': 2, 'mine-here': 8 }, colors: {} };
    const file = readImportFile(exportJSON(sizedGarage()));
    if (file.kind !== 'layout') throw new Error('not a layout');
    const taken = takeLayout(here, file.layout, file.types);
    expect(taken.newBins).toEqual([]);
    expect(taken.bins).toEqual({ mine: here.mine, owned: { 'rs-xl': 6, 'mine-here': 8 }, colors: {} });
    expect(usedTypes(taken.layout)).toEqual(new Map([['rs-xl', 2], ['mine-here', 1]]));
  });

  it('an older single-layout file: its ReadySpace bins become the catalog’s, in place', () => {
    const file = readImportFile(JSON.stringify(demoV2));
    if (file.kind !== 'layout') throw new Error('not a layout');
    const taken = takeLayout(emptyBins(), file.layout, file.types);
    expect(taken.newBins).toEqual([]);
    expect(taken.bins).toEqual({ mine: [], owned: { 'rs-xl': 6, 'rs-s': 20 }, colors: {} });
    expect([...usedTypes(taken.layout).keys()].every((id) => id.startsWith('rs-'))).toBe(true);
    // exactly the demo room of today's fixture, apart from where things stand (nothing is moved by opening a file)
    expect(untouched(taken.layout)).toEqual(untouched(DEMO));
  });
});

describe('files from before a bin carried its own size (layout version 3, backup version 2)', () => {
  const { binTypes: _types, ...v3 } = demoV3;
  /** A full backup as the version before this one wrote it: version 2, its layouts version 3, two lines to choose from. */
  const v2Backup = (add: Record<string, boolean> = { readyspace: true, akrobins: false }) => ({
    schema: 'shelfvis-backup', version: 2, exportedAt: WHEN.toISOString(), activeId: v3.id, layouts: [v3],
    bins: { mine: [], owned: { 'rs-xl': 6, 'rs-s': 20 }, colors: {} }, customLibrary: LIBRARY,
    preferences: { theme: 'dark', view: { shelfId: null, depth: true }, add, units: 'in' },
  });

  it('a version-2 backup reads: its layouts come out in today’s shape, with every bin, ID and place as it was', () => {
    const back = read(v2Backup());
    expect(back.invalid).toEqual([]);
    expect(back.resized).toEqual([]);
    // (a layout in a backup keeps its time of last change; DEMO was read from a file, which stamps it)
    expect(back.layouts.map((l) => ({ ...l, updatedAt: '' }))).toEqual([{ ...DEMO, updatedAt: '' }]);
    expect(back.layouts[0].updatedAt).toBe(v3.updatedAt);
    expect(back.layouts[0].version).toBe(5);
    expect(back.layouts[0].settings.stacking).toBe('identical');
    expect(places(back.layouts[0])).toEqual(places(v3 as unknown as Layout));
    expect(untouched(back.layouts[0]).map((c) => (Array.isArray(c) ? c[0] : c))).toEqual(
      (v3.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)) as Array<{ kind: string; typeId?: string; item?: { ref: string } }>).map((c) => (c.kind === 'stack' ? c.typeId : c.item!.ref)),
    );
    expect(back.bins.owned).toEqual({ 'rs-xl': 6, 'rs-s': 20 });
    expect(errors(back.layouts[0], back.bins)).toEqual([]);
  });

  it('its checklist choice is kept, and the lines it had not heard of stay unticked; with no choice made, every line shows', () => {
    expect(read(v2Backup()).preferences).toEqual({ theme: 'dark', view: { shelfId: null, depth: true }, add: { readyspace: true, akrobins: false, samla: false, sterilite: false }, units: 'in' });
    expect(read(v2Backup({ readyspace: true, akrobins: true })).preferences!.add).toEqual(ALL_GROUPS);
    // nothing was folded then: the file says nothing about it, and importing it leaves the headings as they are
    expect('collapsed' in read(v2Backup()).preferences!).toBe(false);
  });

  it('a version-3 single-layout file imports the same way', () => {
    const file = readImportFile(JSON.stringify(demoV3));
    if (file.kind !== 'layout') throw new Error('not a layout');
    expect(file.resized).toEqual([]);
    expect({ ...file.layout, updatedAt: DEMO.updatedAt }).toEqual(DEMO);
    const taken = takeLayout(emptyBins(), file.layout, file.types);
    expect(taken.newBins).toEqual([]);
    expect(errors(taken.layout, taken.bins)).toEqual([]);
  });

  it('which headings are folded travels in today’s backup, and only lines there are', () => {
    const back = backupOf(twoLayouts(), BINS, LIBRARY, { ...PREFS, collapsed: ['sterilite', 'akrobins'] });
    expect(back.preferences!.collapsed).toEqual(['akrobins', 'sterilite']);
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    expect(read({ ...file, preferences: { ...PREFS, collapsed: ['sterilite', 'nonsense', 'sterilite', 7] } }).preferences!.collapsed).toEqual(['sterilite']);
    expect(read({ ...file, preferences: { ...PREFS, collapsed: 'all' } }).preferences!.collapsed).toBeUndefined();
  });

  it('a layout of a newer version inside a backup is listed as unreadable; a newer backup is refused whole', () => {
    const file = buildBackup(twoLayouts(), BINS, LIBRARY, PREFS, WHEN);
    const back = read({ ...file, layouts: [{ ...file.layouts[0], version: 6 }, file.layouts[1]] });
    expect(back.layouts.map((l) => l.name)).toEqual(['Demo storage room']);
    expect(back.invalid[0].reason).toBe('This layout was saved by a newer version of ShelfVis (layout version 6; this one reads up to version 5). Reload the page to update, then try again.');
    expect(failure(JSON.stringify({ ...DEMO, binTypes: demoV3.binTypes, version: 6 }))).toBe('This layout was saved by a newer version of ShelfVis (layout version 6; this one reads up to version 5). Reload the page to update, then try again.');
  });
});

describe('names for imported layouts', () => {
  it('keeps a free name, and marks a taken one', () => {
    const taken = new Set(['garage', 'garage (imported)']);
    expect(importedName('Shed', taken)).toBe('Shed');
    expect(importedName('Garage', taken)).toBe('Garage (imported 2)');
    expect(importedName('GARAGE', new Set(['garage']))).toBe('GARAGE (imported)');
  });
});
