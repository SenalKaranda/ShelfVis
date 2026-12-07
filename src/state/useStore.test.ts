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
