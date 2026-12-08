import { describe, expect, it } from 'vitest';
import demoV1 from '../../e2e/fixtures/demo-v1.shelfvis.json' with { type: 'json' };
import demoV2 from '../../e2e/fixtures/demo.shelfvis.json' with { type: 'json' };
import {
  addFromBackup, BACKUP_VERSION, buildBackup, exportBackup, importedName, readImportFile, replaceWithBackup, summarize, type ParsedBackup, type Preferences,
} from './backup';
import { defaultLayout } from './defaults';
import { exportJSON } from './io';
import { mergeLibrary, type LibraryEntry } from './library';
import { ImportError } from './migrate';
import { addBin, addItem, newItem } from './ops';
import { ownerRoom } from './setup';
import type { Store } from './storage';
import type { Layout } from './types';

const DEMO = demoV2 as unknown as Layout;
const LIBRARY: LibraryEntry[] = [
  { id: 't-1', label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#475569' },
  { id: 't-2', label: 'Backpack', w: 12, d: 8, h: 18, color: '#16a34a' },
];
const PREFS: Preferences = { theme: 'dark', view: { shelfId: 's-u2-t3', depth: true } };
const WHEN = new Date('2026-12-08T10:30:00Z');

/** Two layouts, the second one open: a garage with things in it, and the demo room. */
function twoLayouts(): Store {
  let garage = ownerRoom('Garage');
  const tier = garage.units[0].shelves[1].id;
  garage = addBin(garage, 'bt-xl', tier).layout;
  garage = addBin(garage, 'bt-xl', tier).layout;
  garage = addItem(garage, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), null).layout;
  garage.updatedAt = '2026-11-02T08:00:00.000Z';
  return { activeId: DEMO.id, layouts: [garage, structuredClone(DEMO)] };
}

function backupOf(store: Store, library = LIBRARY, prefs = PREFS): ParsedBackup {
  const file = readImportFile(exportBackup(store, library, prefs, WHEN));
  if (file.kind !== 'backup') throw new Error('not a backup');
  return file.backup;
}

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
  it('holds everything: all layouts, which one is open, the Custom library and the preferences', () => {
    const store = twoLayouts();
    const file = buildBackup(store, LIBRARY, PREFS, WHEN);
    expect(file).toEqual({
      schema: 'shelfvis-backup',
      version: 1,
      exportedAt: '2026-12-08T10:30:00.000Z',
      activeId: DEMO.id,
      layouts: store.layouts,
      customLibrary: LIBRARY,
      preferences: PREFS,
    });
    expect(BACKUP_VERSION).toBe(1);
    // nothing but those: no one-time flags, no hints
    expect(Object.keys(JSON.parse(exportBackup(store, LIBRARY, PREFS, WHEN))).sort()).toEqual(
      ['activeId', 'customLibrary', 'exportedAt', 'layouts', 'preferences', 'schema', 'version'],
    );
  });

  it('round trip: what is read back is what was written, down to each layout’s time of last change', () => {
    const store = twoLayouts();
    const back = backupOf(store);
    expect(back.exportedAt).toBe('2026-12-08T10:30:00.000Z');
    expect(back.activeId).toBe(DEMO.id);
    expect(back.invalid).toEqual([]);
    expect(back.library).toEqual(LIBRARY);
    expect(back.preferences).toEqual(PREFS);
    expect(back.layouts).toEqual(store.layouts);
    expect(back.layouts.map((l) => l.updatedAt)).toEqual(['2026-11-02T08:00:00.000Z', DEMO.updatedAt]);
    expect(replaceWithBackup(back)).toEqual(store);
  });

  it('tells a full backup from a single layout, and reads both; old single-layout files still import', () => {
    expect(readImportFile(exportBackup(twoLayouts(), [], PREFS)).kind).toBe('backup');
    const v2 = readImportFile(exportJSON(DEMO, LIBRARY));
    expect(v2).toMatchObject({ kind: 'layout', layout: { name: 'Demo storage room', version: 2 }, library: LIBRARY });
    const v1 = readImportFile(JSON.stringify(demoV1));
    expect(v1).toMatchObject({ kind: 'layout', layout: { version: 2 }, library: [] });
    expect(v1.kind === 'layout' && v1.layout.lastRef.bin).toBeGreaterThan(0);
  });

  it('layouts inside go through the same migration as any saved layout: a version-1 layout gets its IDs', () => {
    const file = { ...buildBackup(twoLayouts(), [], PREFS, WHEN), layouts: [demoV1], activeId: demoV1.id };
    const back = (readImportFile(JSON.stringify(file)) as { backup: ParsedBackup }).backup;
    expect(back.layouts).toHaveLength(1);
    expect(back.layouts[0].version).toBe(2);
    expect(back.layouts[0].lastRef.bin).toBeGreaterThan(0);
    expect(back.layouts[0].settings).toMatchObject({ gap: 0.25, headroom: 0.5 });
  });

  it('says plainly what a file is not', () => {
    expect(failure('{oops')).toBe('This file is not valid JSON.');
    expect(failure('[]')).toBe('This is not a ShelfVis file: it is neither a full backup nor a layout.');
    expect(failure('{"schema":"something-else"}')).toBe('This is not a ShelfVis file: it is neither a full backup nor a layout.');
    expect(failure(JSON.stringify({ schema: 'shelfvis', version: 2 }))).toBe('Missing bin types.');
  });

  it('version handling: a newer backup is refused with what to do about it; an unknown one is refused', () => {
    const file = buildBackup(twoLayouts(), LIBRARY, PREFS, WHEN);
    expect(failure(JSON.stringify({ ...file, version: 2 }))).toBe(
      'This backup was made by a newer version of ShelfVis (backup version 2; this one reads up to version 1). Reload the page to update, then try again.',
    );
    expect(failure(JSON.stringify({ ...file, version: 0 }))).toBe('Unsupported backup version 0.');
    expect(failure(JSON.stringify({ ...file, version: undefined }))).toBe('Unsupported backup version undefined.');
    expect(failure(JSON.stringify({ ...file, version: '1' }))).toBe('Unsupported backup version 1.');
  });

  it('a backup with no layouts, or none that can be read, is refused whole', () => {
    const file = buildBackup(twoLayouts(), LIBRARY, PREFS, WHEN);
    expect(failure(JSON.stringify({ ...file, layouts: [] }))).toBe('This backup has no layouts in it.');
    expect(failure(JSON.stringify({ ...file, layouts: 'none' }))).toBe('This backup has no layouts in it.');
    expect(failure(JSON.stringify({ ...file, layouts: [{ schema: 'shelfvis', version: 2, name: 'Broken' }, 7] }))).toBe(
      'None of the 2 layouts in this backup can be read: "Broken" (Missing bin types), "Unnamed layout" (This is not a ShelfVis layout file (missing "schema": "shelfvis")).',
    );
  });

  it('layouts that cannot be read are listed by name, never dropped silently; the rest are there', () => {
    const file = buildBackup(twoLayouts(), LIBRARY, PREFS, WHEN);
    const newer = { ...defaultLayout('From the future'), version: 9 };
    const broken = { ...defaultLayout('No shelves'), units: 'none' };
    const back = (readImportFile(JSON.stringify({ ...file, layouts: [newer, ...file.layouts, broken] })) as { backup: ParsedBackup }).backup;
    expect(back.layouts.map((l) => l.name)).toEqual(['Garage', 'Demo storage room']);
    expect(back.invalid).toEqual([
      { name: 'From the future', reason: 'This layout was saved by a newer version of ShelfVis (layout version 9; this one reads up to version 2). Reload the page to update, then try again.' },
      { name: 'No shelves', reason: 'Missing shelving units.' },
    ]);
    expect(back.activeId).toBe(DEMO.id);
  });

  it('the layout that was open is forgotten if it is not among the readable ones', () => {
    const file = buildBackup(twoLayouts(), LIBRARY, PREFS, WHEN);
    const back = (readImportFile(JSON.stringify({ ...file, activeId: 'l-gone' })) as { backup: ParsedBackup }).backup;
    expect(back.activeId).toBeNull();
    expect(replaceWithBackup(back).activeId).toBe(back.layouts[0].id);
  });

  it('two layouts with the same id in one file: the second gets a new one', () => {
    const file = buildBackup(twoLayouts(), LIBRARY, PREFS, WHEN);
    const twin = { ...structuredClone(DEMO), name: 'Twin' };
    const back = (readImportFile(JSON.stringify({ ...file, layouts: [...file.layouts, twin] })) as { backup: ParsedBackup }).backup;
    expect(back.layouts.map((l) => l.name)).toEqual(['Garage', 'Demo storage room', 'Twin']);
    expect(new Set(back.layouts.map((l) => l.id)).size).toBe(3);
    expect(back.activeId).toBe(DEMO.id);
    expect(back.layouts[1].id).toBe(DEMO.id);
  });

  it('preferences: missing ones are simply not there; odd values fall back to the defaults', () => {
    const file = buildBackup(twoLayouts(), LIBRARY, PREFS, WHEN);
    const read = (prefs: unknown) => (readImportFile(JSON.stringify({ ...file, preferences: prefs })) as { backup: ParsedBackup }).backup.preferences;
    expect(read(undefined)).toBeNull();
    expect(read('dark')).toBeNull();
    expect(read({ theme: 'neon', view: { shelfId: 12, depth: 'yes' } })).toEqual({ theme: 'system', view: { shelfId: null, depth: false } });
    expect(read({ theme: 'light' })).toEqual({ theme: 'light', view: { shelfId: null, depth: false } });
  });

  it('the Custom library and the export time are optional', () => {
    const { customLibrary: _lib, exportedAt: _at, ...bare } = buildBackup(twoLayouts(), LIBRARY, PREFS, WHEN);
    const back = (readImportFile(JSON.stringify(bare)) as { backup: ParsedBackup }).backup;
    expect(back.library).toEqual([]);
    expect(back.exportedAt).toBeNull();
    expect((readImportFile(JSON.stringify({ ...bare, exportedAt: 'yesterday' })) as { backup: ParsedBackup }).backup.exportedAt).toBeNull();
  });
});

describe('what a backup holds, before anything is done with it', () => {
  it('summarises each layout: units, shelves, bins, items, last change', () => {
    const [garage, demo] = twoLayouts().layouts;
    expect(summarize(garage)).toEqual({ name: 'Garage', units: 4, shelves: 16, bins: 2, items: 1, updatedAt: '2026-11-02T08:00:00.000Z' });
    expect(summarize(demo)).toMatchObject({ name: 'Demo storage room', units: 4, shelves: 16 });
    expect(summarize(demo).bins).toBeGreaterThan(20);
    expect(summarize(demo).items).toBeGreaterThan(0);
    expect(summarize({ ...garage, name: '  ' }).name).toBe('Untitled layout');
  });
});

describe('Replace everything', () => {
  it('the store becomes the backup: its layouts with their own ids, the one that was open is open', () => {
    const store = twoLayouts();
    const next = replaceWithBackup(backupOf(store));
    expect(next).toEqual(store);
    expect(next.activeId).toBe(DEMO.id);
  });
});

describe('Add to what I have', () => {
  it('adds every layout as a new one, with a new id, and opens the one that was open in the backup', () => {
    const here: Store = { activeId: 'l-here', layouts: [{ ...defaultLayout('Shed'), id: 'l-here' }] };
    const backup = backupOf(twoLayouts());
    const { store, added } = addFromBackup(here, backup);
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

  it('a name that is taken says it was imported; taken twice, it gets a number', () => {
    const store = twoLayouts();
    const backup = backupOf(store);
    const once = addFromBackup(store, backup).store;
    expect(once.layouts.map((l) => l.name)).toEqual(['Garage', 'Demo storage room', 'Garage (imported)', 'Demo storage room (imported)']);
    const twice = addFromBackup(once, backup).store;
    expect(twice.layouts.map((l) => l.name).slice(4)).toEqual(['Garage (imported 2)', 'Demo storage room (imported 2)']);
    expect(new Set(twice.layouts.map((l) => l.id)).size).toBe(6);
  });

  it('two layouts with the same name inside one backup do not end up with the same name', () => {
    const a = { ...defaultLayout('Plan'), id: 'l-a' };
    const b = { ...defaultLayout('plan'), id: 'l-b' };
    const { store } = addFromBackup({ activeId: 'x', layouts: [{ ...defaultLayout('Other'), id: 'x' }] }, backupOf({ activeId: 'l-b', layouts: [a, b] }));
    expect(store.layouts.map((l) => l.name)).toEqual(['Other', 'Plan', 'plan (imported)']);
    expect(store.activeId).toBe(store.layouts[2].id);
  });

  it('with no open layout recorded, the first one added is opened', () => {
    const backup = { ...backupOf(twoLayouts()), activeId: null };
    const { store, added } = addFromBackup({ activeId: 'x', layouts: [{ ...defaultLayout(), id: 'x' }] }, backup);
    expect(store.activeId).toBe(added[0].id);
  });

  it('saved custom items are merged, the ones already here left out', () => {
    const here: LibraryEntry[] = [{ id: 't-9', label: 'Backpack', w: 12, d: 8, h: 18, color: '#16a34a' }];
    const merged = mergeLibrary(here, backupOf(twoLayouts()).library);
    expect(merged.added).toBe(1);
    expect(merged.library.map((e) => e.label)).toEqual(['Backpack', 'Dell 27in monitor']);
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
