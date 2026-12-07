import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { defaultLayout, uid } from '../model/defaults';
import { loadStore, saveStore, type Store } from '../model/storage';
import type { Layout } from '../model/types';

interface State {
  store: Store;
  past: Layout[];
  future: Layout[];
  coalesceKey: string | null;
  coalesceAt: number;
}

type Action =
  | { type: 'commit'; layout: Layout; key?: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'switch'; id: string }
  | { type: 'add'; layout: Layout }
  | { type: 'delete'; id: string }
  | { type: 'rename'; name: string };

const HISTORY = 150;

function active(s: Store): Layout {
  return s.layouts.find((l) => l.id === s.activeId) ?? s.layouts[0];
}

function replaceActive(s: Store, layout: Layout): Store {
  return { ...s, layouts: s.layouts.map((l) => (l.id === s.activeId ? { ...layout, id: s.activeId } : l)) };
}

function reducer(st: State, a: Action): State {
  const cur = active(st.store);
  switch (a.type) {
    case 'commit': {
      if (a.layout === cur) return st;
      const now = Date.now();
      const coalesce = a.key && a.key === st.coalesceKey && now - st.coalesceAt < 1500;
      return {
        store: replaceActive(st.store, a.layout),
        past: coalesce ? st.past : [...st.past, cur].slice(-HISTORY),
        future: [],
        coalesceKey: a.key ?? null,
        coalesceAt: now,
      };
    }
    case 'undo': {
      if (!st.past.length) return st;
      const prev = st.past[st.past.length - 1];
      return { store: replaceActive(st.store, prev), past: st.past.slice(0, -1), future: [cur, ...st.future], coalesceKey: null, coalesceAt: 0 };
    }
    case 'redo': {
      if (!st.future.length) return st;
      const [next, ...rest] = st.future;
      return { store: replaceActive(st.store, next), past: [...st.past, cur], future: rest, coalesceKey: null, coalesceAt: 0 };
    }
    case 'switch':
      if (!st.store.layouts.some((l) => l.id === a.id)) return st;
      return { store: { ...st.store, activeId: a.id }, past: [], future: [], coalesceKey: null, coalesceAt: 0 };
    case 'add': {
      const layout = st.store.layouts.some((l) => l.id === a.layout.id) ? { ...a.layout, id: uid('l-') } : a.layout;
      return { store: { activeId: layout.id, layouts: [...st.store.layouts, layout] }, past: [], future: [], coalesceKey: null, coalesceAt: 0 };
    }
    case 'delete': {
      const layouts = st.store.layouts.filter((l) => l.id !== a.id);
      if (!layouts.length) layouts.push(defaultLayout());
      const activeId = layouts.some((l) => l.id === st.store.activeId) ? st.store.activeId : layouts[0].id;
      return { store: { activeId, layouts }, past: activeId === st.store.activeId ? st.past : [], future: activeId === st.store.activeId ? st.future : [], coalesceKey: null, coalesceAt: 0 };
    }
    case 'rename':
      return { ...st, store: replaceActive(st.store, { ...cur, name: a.name }) };
  }
}

export function useStore() {
  const [boot] = useState(loadStore);
  const [st, dispatch] = useReducer(reducer, { store: boot.store, past: [], future: [], coalesceKey: null, coalesceAt: 0 });
  const [saveError, setSaveError] = useState<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => setSaveError(saveStore(st.store)), 250);
    return () => clearTimeout(t);
  }, [st.store]);

  // Flush on tab close.
  const latest = useRef(st.store);
  latest.current = st.store;
  useEffect(() => {
    const flush = () => saveStore(latest.current);
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, []);

  const layout = active(st.store);
  return {
    layout,
    layouts: st.store.layouts,
    canUndo: st.past.length > 0,
    canRedo: st.future.length > 0,
    bootWarning: boot.warning ?? null,
    saveError,
    commit: useCallback((l: Layout, key?: string) => dispatch({ type: 'commit', layout: l, key }), []),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
    switchTo: useCallback((id: string) => dispatch({ type: 'switch', id }), []),
    addLayout: useCallback((l: Layout) => dispatch({ type: 'add', layout: l }), []),
    deleteLayout: useCallback((id: string) => dispatch({ type: 'delete', id }), []),
    rename: useCallback((name: string) => dispatch({ type: 'rename', name }), []),
  };
}
