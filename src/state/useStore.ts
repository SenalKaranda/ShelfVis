import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { defaultLayout, uid } from '../model/defaults';
import { loadStore, saveStore, STORE_KEY, type Store } from '../model/storage';
import type { Layout } from '../model/types';
import { useLatest } from './useLatest';

export interface State {
  store: Store;
  past: Layout[];
  future: Layout[];
  /** Field whose edits are currently being merged into one undo step. */
  coalesceKey: string | null;
  coalesceAt: number;
}

type Action =
  | { type: 'commit'; layout: Layout; key?: string; at: number }
  /** The field lost focus: its next edit starts a new undo step. */
  | { type: 'seal' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'switch'; id: string }
  | { type: 'add'; layout: Layout }
  | { type: 'delete'; id: string }
  /** Everything at once: the end of the first-run setup, or a full backup being imported. */
  | { type: 'replace'; store: Store };

const HISTORY = 150;
/**
 * Undo policy for text and other keyed edits: everything typed into one field
 * is one undo step, until the field loses focus or you pause this long.
 */
export const COALESCE_PAUSE_MS = 1500;

export function initialState(store: Store): State {
  return { store, past: [], future: [], coalesceKey: null, coalesceAt: 0 };
}

function active(s: Store): Layout {
  return s.layouts.find((l) => l.id === s.activeId) ?? s.layouts[0];
}

function replaceActive(s: Store, layout: Layout): Store {
  return { ...s, layouts: s.layouts.map((l) => (l.id === s.activeId ? { ...layout, id: s.activeId } : l)) };
}

export function reducer(st: State, a: Action): State {
  const cur = active(st.store);
  switch (a.type) {
    case 'commit': {
      if (a.layout === cur) return st;
      const coalesce = !!a.key && a.key === st.coalesceKey && a.at - st.coalesceAt < COALESCE_PAUSE_MS;
      return {
        store: replaceActive(st.store, a.layout),
        past: coalesce ? st.past : [...st.past, cur].slice(-HISTORY),
        future: [],
        coalesceKey: a.key ?? null,
        coalesceAt: a.at,
      };
    }
    case 'seal':
      return st.coalesceKey === null ? st : { ...st, coalesceKey: null, coalesceAt: 0 };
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
      return initialState({ ...st.store, activeId: a.id });
    case 'add': {
      const layout = st.store.layouts.some((l) => l.id === a.layout.id) ? { ...a.layout, id: uid('l-') } : a.layout;
      return initialState({ activeId: layout.id, layouts: [...st.store.layouts, layout] });
    }
    case 'delete': {
      const layouts = st.store.layouts.filter((l) => l.id !== a.id);
      if (!layouts.length) layouts.push(defaultLayout());
      const activeId = layouts.some((l) => l.id === st.store.activeId) ? st.store.activeId : layouts[0].id;
      return { store: { activeId, layouts }, past: activeId === st.store.activeId ? st.past : [], future: activeId === st.store.activeId ? st.future : [], coalesceKey: null, coalesceAt: 0 };
    }
    case 'replace':
      // A store without a layout, or whose open layout is not in it, is not one: nothing changes.
      if (!a.store.layouts.some((l) => l.id === a.store.activeId)) return st;
      return initialState(a.store);
  }
}

/**
 * `onContentSaved` is called each time layouts have been written to storage with different
 * content (not for a change of which layout is open): the backup reminder listens to it.
 */
export function useStore(onContentSaved?: () => void) {
  const [boot] = useState(loadStore);
  const [st, dispatch] = useReducer(reducer, boot.store, initialState);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Another tab saved after this one loaded: this tab has stopped saving. */
  const [stale, setStale] = useState(false);

  // What storage is known to hold: the store object last read or written, and its text.
  const saved = useRef(boot.store);
  const savedRaw = useRef(boot.raw);
  const latest = useLatest(st.store);
  const staleRef = useRef(false);
  const contentSaved = useLatest(onContentSaved);
  /** A store that came straight out of a backup file: saving it is not a change the reminder should count. */
  const restored = useRef<Store | null>(null);

  const markStale = useCallback(() => {
    staleRef.current = true;
    setStale(true);
  }, []);

  /** Write only when this tab changed something, and never over another tab's newer data. */
  const persist = useCallback(() => {
    const store = latest.current;
    if (staleRef.current || store === saved.current) return;
    const r = saveStore(store, savedRaw.current);
    if (r.ok) {
      const changed = store.layouts !== saved.current.layouts && store !== restored.current;
      saved.current = store;
      savedRaw.current = r.raw;
      setSaveError(null);
      if (changed) contentSaved.current?.();
    } else if (r.conflict) markStale();
    else setSaveError(r.error);
  }, [markStale, latest, contentSaved]);

  useEffect(() => {
    if (st.store === saved.current) return;
    const t = setTimeout(persist, 250);
    return () => clearTimeout(t);
  }, [st.store, persist]);

  useEffect(() => {
    // Flush a pending save when the tab closes (a no-op if nothing changed).
    window.addEventListener('beforeunload', persist);
    // Fires in every other tab when one tab saves.
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORE_KEY && e.newValue !== savedRaw.current) markStale();
    };
    window.addEventListener('storage', onStorage);
    // Leaving a field ends its undo step.
    const seal = () => dispatch({ type: 'seal' });
    window.addEventListener('focusout', seal);
    return () => {
      window.removeEventListener('beforeunload', persist);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focusout', seal);
    };
  }, [persist, markStale]);

  const layout = active(st.store);
  return {
    layout,
    layouts: st.store.layouts,
    /** Everything this tab holds, as it would be saved. */
    store: st.store,
    /** Nothing has ever been saved in this browser: a first visit. The layout in memory is a placeholder until the setup replaces it. */
    firstRun: !boot.raw,
    canUndo: st.past.length > 0,
    canRedo: st.future.length > 0,
    /** The layout undo would bring back, and the one redo would; null when there is nothing to undo / redo. */
    undoTarget: st.past.at(-1) ?? null,
    redoTarget: st.future[0] ?? null,
    bootWarning: boot.warning ?? null,
    skipped: boot.skipped,
    /** False when nothing this tab does is reaching storage. */
    saving: boot.canSave && !stale && !saveError,
    saveError,
    stale,
    commit: useCallback((l: Layout, key?: string) => dispatch({ type: 'commit', layout: l, key, at: Date.now() }), []),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
    switchTo: useCallback((id: string) => dispatch({ type: 'switch', id }), []),
    addLayout: useCallback((l: Layout) => dispatch({ type: 'add', layout: l }), []),
    deleteLayout: useCallback((id: string) => dispatch({ type: 'delete', id }), []),
    /**
     * Replace every layout at once. Undo history starts over. `fromBackup` says the store is
     * exactly what a backup file holds, so saving it leaves nothing that is not backed up.
     */
    replaceStore: useCallback((store: Store, opts: { fromBackup?: boolean } = {}) => {
      restored.current = opts.fromBackup ? store : null;
      dispatch({ type: 'replace', store });
    }, []),
  };
}
