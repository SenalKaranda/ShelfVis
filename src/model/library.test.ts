import { beforeEach, describe, expect, it } from 'vitest';
import demo from '../../e2e/fixtures/demo.shelfvis.json' with { type: 'json' };
import { exportJSON, parseLayout } from './io';
import {
  addEntry, libraryFromFile, LIBRARY_FIELD, LIBRARY_KEY, loadLibrary, mergeLibrary, parseLibrary, removeEntry, restoreEntry, sameTemplate, saveLibrary, updateEntry,
  type LibraryEntry, type Template,
} from './library';
import { addItem, applyDrop, newItem } from './ops';
import { autoPlace, resolveDrop } from './rules';
import { STORE_KEY } from './storage';
import { testRoom } from './testing';
import type { ItemColumn } from './types';

const MONITOR: Template = { label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#0d9488' };
const LAPTOP: Template = { label: 'Work laptop', w: 14, d: 10, h: 1, color: '#475569' };
const BAG: Template = { label: 'Backpack', w: 12, d: 9, h: 18, color: '#9333ea' };

/** A library of these, in order. */
function libraryOf(...items: Template[]): LibraryEntry[] {
  return items.reduce<LibraryEntry[]>((lib, t) => addEntry(lib, t).library, []);
}
const labels = (lib: LibraryEntry[]) => lib.map((e) => e.label);

/** Minimal in-memory localStorage; `failing` makes every call throw. */
function fakeStorage(failing = false) {
  const data = new Map<string, string>();
  const refuse = () => {
    if (failing) throw new Error('blocked');
  };
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (refuse(), data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => (refuse(), void data.set(k, v)),
    removeItem: (k: string) => void data.delete(k),
  };
  return data;
}

describe('the Custom library', () => {
  it('saves an item once: the same label, size and colour is not saved twice', () => {
    const first = addEntry([], MONITOR);
    expect(first.added).toBe(true);
    expect(first.library).toEqual([{ ...MONITOR, id: first.entry.id }]);
    const again = addEntry(first.library, { ...MONITOR, label: '  Dell 27in monitor ', color: '#0D9488' });
    expect(again.added).toBe(false);
    expect(again.library).toBe(first.library);
    expect(again.entry).toBe(first.entry);
  });

  it('keeps apart items that differ in label, in any one size, or in colour', () => {
    expect(sameTemplate(MONITOR, { ...MONITOR })).toBe(true);
    expect(sameTemplate(MONITOR, { ...MONITOR, label: 'Dell 27in Monitor' })).toBe(false);
    expect(sameTemplate(MONITOR, { ...MONITOR, w: 24.5 })).toBe(false);
    expect(sameTemplate(MONITOR, { ...MONITOR, d: 9 })).toBe(false);
    expect(sameTemplate(MONITOR, { ...MONITOR, h: 15 })).toBe(false);
    expect(sameTemplate(MONITOR, { ...MONITOR, color: '#dc2626' })).toBe(false);
    const lib = libraryOf(MONITOR, { ...MONITOR, h: 15 }, { ...MONITOR, color: '#dc2626' });
    expect(lib).toHaveLength(3);
    expect(new Set(lib.map((e) => e.id)).size).toBe(3);
  });

  it('an item saved without a label is called "Custom item"', () => {
    expect(addEntry([], { ...LAPTOP, label: '  ' }).entry.label).toBe('Custom item');
  });

  it('a deleted entry comes back where it was, and only once', () => {
    const lib = libraryOf(MONITOR, LAPTOP, BAG);
    const laptop = lib[1];
    const without = removeEntry(lib, laptop.id);
    expect(labels(without)).toEqual(['Dell 27in monitor', 'Backpack']);
    const back = restoreEntry(without, laptop, 1);
    expect(back).toEqual(lib);
    expect(restoreEntry(back, laptop, 1)).toBe(back);
    // saved again by hand in the meantime: undoing the delete does not make a twin
    const resaved = addEntry(without, LAPTOP).library;
    expect(restoreEntry(resaved, laptop, 1)).toBe(resaved);
    // an index from a longer list still lands inside this one
    expect(labels(restoreEntry([], laptop, 7))).toEqual(['Work laptop']);
  });

  it('an entry can be changed, but not into the twin of another one', () => {
    const lib = libraryOf(MONITOR, LAPTOP);
    const changed = updateEntry(lib, lib[1].id, { ...LAPTOP, label: 'Old laptop', h: 1.5 });
    expect(changed[1]).toEqual({ ...LAPTOP, label: 'Old laptop', h: 1.5, id: lib[1].id });
    expect(changed[0]).toBe(lib[0]);
    expect(updateEntry(lib, lib[1].id, MONITOR)).toBe(lib);
    expect(updateEntry(lib, 'gone', BAG)).toBe(lib);
  });

  describe('merging an imported library', () => {
    it('adds what is not here yet, after what is, and says how many', () => {
      const mine = libraryOf(MONITOR, LAPTOP);
      const r = mergeLibrary(mine, [BAG, { ...LAPTOP }, { ...MONITOR, h: 20 }]);
      expect(r.added).toBe(2);
      expect(labels(r.library)).toEqual(['Dell 27in monitor', 'Work laptop', 'Backpack', 'Dell 27in monitor']);
      // the ones that were here are the same objects, ids and all
      expect(r.library.slice(0, 2)).toEqual(mine);
    });

    it('changes nothing when everything is here already, or nothing comes in', () => {
      const mine = libraryOf(MONITOR, LAPTOP);
      expect(mergeLibrary(mine, [LAPTOP, MONITOR])).toEqual({ ids: new Map(), library: mine, added: 0 });
      expect(mergeLibrary(mine, []).library).toBe(mine);
    });

    it('twins inside the incoming library are added once', () => {
      expect(mergeLibrary([], [BAG, BAG, { ...BAG }]).added).toBe(1);
    });

    it('gives incoming entries ids of their own: one from another browser cannot collide with one here', () => {
      const mine = libraryOf(MONITOR);
      const theirs: LibraryEntry[] = [{ ...BAG, id: mine[0].id }];
      const r = mergeLibrary(mine, theirs);
      expect(new Set(r.library.map((e) => e.id)).size).toBe(2);
    });
  });

  describe('reading a library', () => {
    it('never throws: what is not a usable entry is left out', () => {
      expect(parseLibrary(undefined)).toEqual([]);
      expect(parseLibrary('nope')).toEqual([]);
      expect(parseLibrary({ 0: MONITOR })).toEqual([]);
      const lib = parseLibrary([
        { ...MONITOR, id: 'a' },
        null,
        'x',
        { ...LAPTOP, w: 0, id: 'b' },
        { ...LAPTOP, d: 'wide', id: 'c' },
        { ...LAPTOP, h: Infinity, id: 'd' },
        { ...BAG, id: 'a' },
        { ...MONITOR, id: 'e' },
        { label: 7, w: 3, d: 3, h: 3, color: 'red' },
      ]);
      expect(labels(lib)).toEqual(['Dell 27in monitor', 'Backpack', 'Custom item']);
      expect(lib[0].id).toBe('a');
      // an id used twice is given out once
      expect(lib[1].id).not.toBe('a');
      expect(lib[2].color).toBe('#475569');
    });

    it('is saved under its own key and read back as it was', () => {
      const data = fakeStorage();
      expect(loadLibrary()).toEqual([]);
      const lib = libraryOf(MONITOR, LAPTOP);
      expect(saveLibrary(lib)).toBe(true);
      expect([...data.keys()]).toEqual([LIBRARY_KEY]);
      expect(LIBRARY_KEY).not.toBe(STORE_KEY);
      expect(loadLibrary()).toEqual(lib);
    });

    it('is empty, without an error, when storage is blocked or holds something else', () => {
      const data = fakeStorage();
      data.set(LIBRARY_KEY, '{not json');
      expect(loadLibrary()).toEqual([]);
      fakeStorage(true);
      expect(loadLibrary()).toEqual([]);
      expect(saveLibrary(libraryOf(MONITOR))).toBe(false);
    });
  });

  describe('in a backup file', () => {
    let layout = testRoom('Garage');
    beforeEach(() => {
      layout = testRoom('Garage');
    });

    it('rides along with the layout and comes back out of the file', () => {
      const lib = libraryOf(MONITOR, LAPTOP);
      const text = exportJSON(layout, lib);
      expect((JSON.parse(text) as Record<string, unknown>)[LIBRARY_FIELD]).toEqual(lib);
      expect(libraryFromFile(text)).toEqual(lib);
    });

    it('does not get in the way of the layout: the file still reads as the same layout, without the library in it', () => {
      const text = exportJSON(layout, libraryOf(MONITOR));
      const back = parseLayout(text).layout;
      // (reading a file stamps it with the time it was read)
      expect({ ...back, updatedAt: '' }).toEqual({ ...parseLayout(exportJSON(layout)).layout, updatedAt: '' });
      expect(back.units).toEqual(layout.units);
      expect(back.version).toBe(5);
      expect(LIBRARY_FIELD in back).toBe(false);
    });

    it('a backup made without saved items has no library field, and reads as an empty library', () => {
      const text = exportJSON(layout);
      expect(LIBRARY_FIELD in (JSON.parse(text) as object)).toBe(false);
      expect(libraryFromFile(text)).toEqual([]);
      // every backup made before the library existed
      expect(libraryFromFile(JSON.stringify(demo))).toEqual([]);
      expect(parseLayout(JSON.stringify(demo)).layout.units).toHaveLength(4);
    });

    it('a library that cannot be read does not stop the layout from importing', () => {
      const text = JSON.stringify({ ...layout, [LIBRARY_FIELD]: { broken: true } });
      expect(libraryFromFile(text)).toEqual([]);
      expect(parseLayout(text).layout.name).toBe('Garage');
      expect(libraryFromFile('not json at all')).toEqual([]);
    });

    it('export, then import into a browser that has some of them: only the new ones are added', () => {
      const text = exportJSON(layout, libraryOf(MONITOR, LAPTOP, BAG));
      const here = libraryOf(LAPTOP);
      const r = mergeLibrary(here, libraryFromFile(text));
      expect(r.added).toBe(2);
      expect(labels(r.library)).toEqual(['Work laptop', 'Dell 27in monitor', 'Backpack']);
    });
  });

  describe('placing a saved item', () => {
    it('makes a new item each time, with its own ID, on the floor of the shelf', () => {
      let layout = testRoom();
      const shelf = layout.units[0].shelves[1];
      const [entry] = libraryOf(LAPTOP);
      for (let i = 0; i < 2; i++) {
        const r = addItem(layout, newItem(entry), shelf.id);
        expect(r.ok).toBe(true);
        layout = r.layout;
      }
      const cols = layout.units[0].shelves[1].columns as ItemColumn[];
      expect(cols.map((c) => c.kind)).toEqual(['item', 'item']);
      expect(cols.map((c) => c.items[0].ref)).toEqual(['I-001', 'I-002']);
      expect(cols.map((c) => c.items[0].label)).toEqual(['Work laptop', 'Work laptop']);
      expect(new Set(cols.map((c) => c.items[0].id)).size).toBe(2);
      // side by side, not on top of each other
      expect(cols[1].x).toBeGreaterThanOrEqual(cols[0].x + LAPTOP.w);
      // nothing of the library entry is in the layout
      expect(JSON.stringify(layout)).not.toContain(entry.id);
    });

    it('can be dragged from the library: onto a shelf, onto a shelf on the map, or into holding', () => {
      const layout = testRoom();
      const shelf = layout.units[0].shelves[1];
      const payload = { kind: 'new-item' as const, item: MONITOR };

      const spot = resolveDrop(layout, payload, { area: 'shelf', shelfId: shelf.id, x: 30, y: 0 });
      expect(spot).toMatchObject({ ok: true, mode: 'floor', x: 30 });
      const dropped = applyDrop(layout, payload, spot);
      const col = dropped.layout.units[0].shelves[1].columns[0] as ItemColumn;
      expect(col.items[0]).toMatchObject({ ...MONITOR, ref: 'I-001', contents: '', notes: '' });
      expect(dropped.select).toEqual({ kind: 'column', columnId: col.id });

      const sent = applyDrop(dropped.layout, payload, autoPlace(dropped.layout, payload, layout.units[0].shelves[2].id));
      expect((sent.layout.units[0].shelves[2].columns[0] as ItemColumn).items[0].ref).toBe('I-002');

      const held = applyDrop(sent.layout, payload, { ok: true, mode: 'holding' });
      expect((held.layout.holding[0] as ItemColumn).items[0].ref).toBe('I-003');
      expect(layout.units[0].shelves[1].columns).toHaveLength(0);
    });

    it('is refused like any item that does not fit', () => {
      const layout = testRoom();
      const shelf = layout.units[0].shelves[1];
      const tall = { kind: 'new-item' as const, item: { ...MONITOR, h: shelf.h + 1 } };
      const r = resolveDrop(layout, tall, { area: 'shelf', shelfId: shelf.id, x: 0, y: 0 });
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/Too tall/);
    });

    it('changing or deleting the saved item afterwards leaves the placed ones alone', () => {
      const lib = libraryOf(LAPTOP);
      const placed = addItem(testRoom(), newItem(lib[0]), null).layout;
      const before = JSON.stringify(placed.holding);
      updateEntry(lib, lib[0].id, { ...LAPTOP, label: 'Renamed', w: 99 });
      removeEntry(lib, lib[0].id);
      expect(JSON.stringify(placed.holding)).toBe(before);
    });
  });
});
