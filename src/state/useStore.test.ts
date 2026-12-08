import { describe, expect, it } from 'vitest';
import { defaultLayout } from '../model/defaults';
import type { Layout } from '../model/types';
import { COALESCE_PAUSE_MS, initialState, reducer, type State } from './useStore';

function start(): State {
  const l = defaultLayout();
  return initialState({ activeId: l.id, layouts: [l] });
}
const cur = (s: State): Layout => s.store.layouts.find((l) => l.id === s.store.activeId)!;
const rename = (s: State, name: string, at: number, key?: string) => reducer(s, { type: 'commit', layout: { ...cur(s), name }, key, at });

describe('undo history', () => {
  it('merges typing in one field into a single undo step', () => {
    let s = start();
    const original = cur(s).name;
    'Garage'.split('').forEach((_, i) => (s = rename(s, 'Garage'.slice(0, i + 1), 1000 + i * 200, 'layout:name')));
    expect(cur(s).name).toBe('Garage');
    expect(s.past).toHaveLength(1);
    s = reducer(s, { type: 'undo' });
    expect(cur(s).name).toBe(original);
    s = reducer(s, { type: 'redo' });
    expect(cur(s).name).toBe('Garage');
  });

  it('starts a new step after a pause, after leaving the field, or in another field', () => {
    let s = start();
    s = rename(s, 'A', 0, 'f1');
    s = rename(s, 'AB', COALESCE_PAUSE_MS - 1, 'f1');
    expect(s.past).toHaveLength(1);
    s = rename(s, 'ABC', COALESCE_PAUSE_MS * 2, 'f1'); // paused
    expect(s.past).toHaveLength(2);
    s = reducer(s, { type: 'seal' }); // blur
    s = rename(s, 'ABCD', COALESCE_PAUSE_MS * 2 + 10, 'f1');
    expect(s.past).toHaveLength(3);
    s = rename(s, 'ABCDE', COALESCE_PAUSE_MS * 2 + 20, 'f2'); // different field
    expect(s.past).toHaveLength(4);
    s = rename(s, 'X', COALESCE_PAUSE_MS * 2 + 30); // unkeyed edits never merge
    s = rename(s, 'Y', COALESCE_PAUSE_MS * 2 + 40);
    expect(s.past).toHaveLength(6);
  });

  it('ignores a commit of the unchanged layout and a seal with nothing open', () => {
    const s = start();
    expect(reducer(s, { type: 'commit', layout: cur(s), at: 5 })).toBe(s);
    expect(reducer(s, { type: 'seal' })).toBe(s);
  });

  it('clears history when switching layouts', () => {
    let s = start();
    s = rename(s, 'Changed', 0);
    const other = defaultLayout('Second');
    s = reducer(s, { type: 'add', layout: other });
    expect(s.store.activeId).toBe(other.id);
    expect(s.past).toHaveLength(0);
    s = reducer(s, { type: 'switch', id: s.store.layouts[0].id });
    expect(cur(s).name).toBe('Changed');
    s = reducer(s, { type: 'delete', id: other.id });
    expect(s.store.layouts).toHaveLength(1);
  });
});

const settle = (l: Layout): Layout => (l.settings.snap === 2 ? l : { ...l, settings: { ...l.settings, snap: 2 } });

describe('a change that is the same in every layout (a saved item changed, and its copies with it)', () => {
  it('reaches every layout and what undo and redo would bring back, and is no undo step itself', () => {
    let s = start();
    s = rename(s, 'One', 0);
    s = rename(s, 'Two', 5000);
    s = reducer(s, { type: 'undo' });
    const other = defaultLayout('Second');
    expect([s.past.length, s.future.length]).toEqual([1, 1]);
    s = reducer(s, { type: 'rewrite', change: settle, quiet: false });
    expect([s.past.length, s.future.length]).toEqual([1, 1]);
    expect(cur(s).settings.snap).toBe(2);
    expect(s.past[0].settings.snap).toBe(2);
    expect(s.future[0].settings.snap).toBe(2);
    // undo and redo bring back the layouts as they were otherwise, with the change still in them
    s = reducer(s, { type: 'undo' });
    expect(cur(s).settings.snap).toBe(2);
    s = reducer(s, { type: 'redo' });
    s = reducer(s, { type: 'redo' });
    expect([cur(s).name, cur(s).settings.snap]).toEqual(['Two', 2]);
    // every layout, not only the one that is open
    s = reducer(s, { type: 'add', layout: other });
    s = reducer(s, { type: 'rewrite', change: (l) => ({ ...l, name: l.name + '!' }), quiet: false });
    expect(s.store.layouts.map((l) => l.name)).toEqual(['Two!', 'Second!']);
  });

  it('with nothing to change, nothing changes: the very same state comes back', () => {
    let s = start();
    s = reducer(s, { type: 'rewrite', change: settle, quiet: false });
    expect(reducer(s, { type: 'rewrite', change: settle, quiet: false })).toBe(s);
  });

  it('repeating what another tab did marks the result as not this tab’s to save', () => {
    const s = reducer(start(), { type: 'rewrite', change: settle, quiet: true });
    expect(s.quiet).toBe(s.store);
    // the next change made here is this tab's again
    const next = rename(s, 'Mine', 0);
    expect(next.quiet).not.toBe(next.store);
  });
});
