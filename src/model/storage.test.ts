import { beforeEach, describe, expect, it } from 'vitest';
import demoV1 from '../../e2e/fixtures/demo-v1.shelfvis.json' with { type: 'json' };
import { defaultLayout } from './defaults';
import { clearSkipped, loadStore, readSkipped, saveStore, STORE_KEY, type Store } from './storage';

/** Minimal in-memory localStorage; `failWrites` makes every setItem throw. */
function fakeStorage(opts: { failWrites?: boolean; failReads?: boolean } = {}) {
  const data = new Map<string, string>();
  const ls = {
    getItem: (k: string) => {
      if (opts.failReads) throw new Error('blocked');
      return data.has(k) ? data.get(k)! : null;
    },
    setItem: (k: string, v: string) => {
      if (opts.failWrites) throw new Error('blocked');
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
  (globalThis as { localStorage?: unknown }).localStorage = ls;
  return data;
}

function twoLayouts(): Store {
  const a = defaultLayout('Precious layout');
  const b = defaultLayout('Other');
  return { activeId: b.id, layouts: [a, b] };
}

describe('storage', () => {
  let data: Map<string, string>;
  beforeEach(() => {
    data = fakeStorage();
  });

  it('starts fresh without writing anything when nothing is saved', () => {
    const r = loadStore();
    expect(r.raw).toBeNull();
    expect(r.canSave).toBe(true);
    expect(r.warning).toBeUndefined();
    expect(r.store.layouts).toHaveLength(1);
    expect(data.has(STORE_KEY)).toBe(false);
  });

  it('round-trips a store and reports the saved text', () => {
    const store = twoLayouts();
    const saved = saveStore(store, null);
    expect(saved.ok).toBe(true);
    const r = loadStore();
    expect(r.raw).toBe(data.get(STORE_KEY));
    expect(r.store.activeId).toBe(store.activeId);
    expect(r.store.layouts.map((l) => l.name)).toEqual(['Precious layout', 'Other']);
    expect(r.skipped).toEqual([]);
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
    broken.layouts[0].binTypes[0].w = 0; // XL width 0: cannot be read back
    data.set(STORE_KEY, JSON.stringify(broken));

    const r = loadStore();
    expect(r.store.layouts.map((l) => l.name)).toEqual(['Other']);
    expect(r.skipped.map((s) => s.name)).toEqual(['Precious layout']);
    expect(r.warning).toMatch(/"Precious layout" \(XL width must be greater than 0\)/);
    expect(r.warning).toMatch(/Nothing was deleted/);

    // the next save no longer contains it, but the quarantine does
    expect(saveStore(r.store, r.raw).ok).toBe(true);
    expect(JSON.parse(data.get(STORE_KEY)!).layouts).toHaveLength(1);
    const kept = readSkipped();
    expect(kept).toHaveLength(1);
    expect((kept[0].data as { name: string }).name).toBe('Precious layout');
    expect(kept[0].reason).toMatch(/XL width/);

    // loading the same broken data again does not duplicate the quarantine entry
    data.set(STORE_KEY, JSON.stringify(broken));
    loadStore();
    expect(readSkipped()).toHaveLength(1);
    clearSkipped();
    expect(readSkipped()).toEqual([]);
  });

  it('still opens layouts saved with sizes that older versions allowed', () => {
    const store = twoLayouts();
    store.layouts[0].settings.headroom = 30; // more than any shelf: refused for imports, kept for saved data
    data.set(STORE_KEY, JSON.stringify(store));
    const r = loadStore();
    expect(r.skipped).toEqual([]);
    expect(r.store.layouts).toHaveLength(2);
  });

  it('opens layouts saved by version 1 and gives their bins IDs, the same ones on every load', () => {
    const old = structuredClone(demoV1) as { id: string; name: string };
    data.set(STORE_KEY, JSON.stringify({ activeId: old.id, layouts: [old] }));
    const r = loadStore();
    expect(r.skipped).toEqual([]);
    expect(r.warning).toBeUndefined();
    const [l] = r.store.layouts;
    expect(l).toMatchObject({ id: old.id, name: old.name, version: 2, lastRef: { bin: 48, item: 6 } });
    expect(l.settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 0.25, codes: 'id+position' });
    const first = l.units[0].shelves[1].columns[0];
    expect(first.kind === 'stack' && first.bins.map((b) => [b.ref, b.label])).toEqual([['B-004', 'Network gear'], ['B-005', 'Adapters & dongles']]);
    // nothing is written just for loading; until the first change, another load migrates to the same IDs
    expect(JSON.parse(data.get(STORE_KEY)!).layouts[0].version).toBe(1);
    expect(loadStore().store.layouts[0].units).toEqual(l.units);
    // once saved it is version 2, and loads as it was saved
    expect(saveStore(r.store, r.raw).ok).toBe(true);
    expect(JSON.parse(data.get(STORE_KEY)!).layouts[0].version).toBe(2);
    expect(loadStore().store.layouts[0].units).toEqual(l.units);
  });

  it('sets aside a layout saved by a newer version instead of guessing at it', () => {
    const store = twoLayouts();
    const raw = JSON.parse(JSON.stringify(store));
    raw.layouts[0].version = 3;
    data.set(STORE_KEY, JSON.stringify(raw));
    const r = loadStore();
    expect(r.store.layouts.map((l) => l.name)).toEqual(['Other']);
    expect(r.skipped.map((s) => s.name)).toEqual(['Precious layout']);
    expect(r.warning).toMatch(/"Precious layout" \(This layout was saved by a newer version of ShelfVis \(layout version 3/);
    expect(readSkipped()).toHaveLength(1);
  });

  it('keeps a backup and starts fresh when everything is unreadable', () => {
    data.set(STORE_KEY, '{not json');
    const r = loadStore();
    expect(r.warning).toMatch(/corrupted/);
    expect(data.get(STORE_KEY + '.corrupt-backup')).toBe('{not json');
    expect(r.raw).toBe('{not json');
  });

  it('says so when storage cannot be written or read', () => {
    fakeStorage({ failWrites: true });
    const ro = loadStore();
    expect(ro.canSave).toBe(false);
    expect(ro.warning).toMatch(/will NOT be saved/);
    expect(saveStore(ro.store, ro.raw)).toMatchObject({ ok: false, conflict: false });

    fakeStorage({ failReads: true });
    const blocked = loadStore();
    expect(blocked.canSave).toBe(false);
    expect(blocked.raw).toBeUndefined();
    expect(blocked.warning).toMatch(/unavailable/);
  });
});
