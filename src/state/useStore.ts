import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { defaultLayout, uid } from '../model/defaults';
import { bare, sized } from '../model/sized';
import { saveStore, STORE_KEY, type Boot, type Store } from '../model/storage';
import type { BinType, Layout, SizedLayout } from '../model/types';
import { useLatest } from './useLatest';

/**
 * The layouts are kept here as they are saved: without bin sizes. The undo history too, so an
 * undo never brings an old size back; it brings back what was on the shelves.
 */
export interface State {
  store: Store;
  past: Layout[];
  future: Layout[];
  /** Field whose edits are currently being merged into one undo step. */
  coalesceKey: string | null;
  coalesceAt: number;
  /**
   * A store that differs from what is saved only by a change another tab made first and saves
   * itself (see 'rewrite', quiet): this tab does not write it.
   */
  quiet?: Store;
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
  | { type: 'replace'; store: Store }
  /**
   * A change that is not made to one layout but to all of them, and to what undo and redo would
   * bring back: a saved custom item changed, and its copies with it. It is no undo step.
   */
  | { type: 'rewrite'; change: (l: Layout) => Layout; quiet: boolean };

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
  return { ...s, layouts: s.layouts.map((l) => (l.id !== s.activeId ? l : layout.id === s.activeId ? layout : { ...layout, id: s.activeId })) };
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
    case 'rewrite': {
      const each = (list: Layout[]) => {
        const next = list.map(a.change);
        return next.every((l, i) => l === list[i]) ? list : next;
      };
      const layouts = each(st.store.layouts);
      const past = each(st.past);
      const future = each(st.future);
      if (layouts === st.store.layouts && past === st.past && future === st.future) return st;
      const store = layouts === st.store.layouts ? st.store : { ...st.store, layouts };
      return { ...st, store, past, future, quiet: a.quiet && store !== st.store ? store : st.quiet };
    }
  }
}

/**
 * `boot` is what was read from storage when the app started. `binTypes` is the list of bin sizes
 * in force: the layout that is open is handed out with it beside it (a SizedLayout), and so are
 * the layouts undo and redo would bring back. What comes back in through `commit` is stored
 * without it.
 *
 * `onContentSaved` is called each time layouts have been written to storage with different
 * content (not for a change of which layout is open): the backup reminder listens to it.
 */
export function useStore(boot: Boot, binTypes: ReadonlyArray<BinType>, onContentSaved?: () => void) {
  const [st, dispatch] = useReducer(reducer, boot.store, initialState);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Another tab saved after this one loaded: this tab has stopped saving. */
  const [stale, setStale] = useState(false);

  // What storage is known to hold: the store object last read or written, and its text.
  const saved = useRef(boot.store);
  const savedRaw = useRef(boot.raw);
  const latest = useLatest(st.store);
  const quiet = useLatest(st.quiet);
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
    if (staleRef.current || store === saved.current || store === quiet.current) return;
    const r = saveStore(store, savedRaw.current);
    if (r.ok) {
      const changed = store.layouts !== saved.current.layouts && store !== restored.current;
      saved.current = store;
      savedRaw.current = r.raw;
      setSaveError(null);
      if (changed) contentSaved.current?.();
    } else if (r.conflict) markStale();
    else setSaveError(r.error);
  }, [markStale, latest, quiet, contentSaved]);

  useEffect(() => {
    if (st.store === saved.current || st.store === st.quiet) return;
    const t = setTimeout(persist, 250);
    return () => clearTimeout(t);
  }, [st.store, st.quiet, persist]);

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

  const open = active(st.store);
  const layout = useMemo(() => sized(open, binTypes), [open, binTypes]);
  const undoStep = st.past.at(-1) ?? null;
  const redoStep = st.future[0] ?? null;
  const undoTarget = useMemo(() => undoStep && sized(undoStep, binTypes), [undoStep, binTypes]);
  const redoTarget = useMemo(() => redoStep && sized(redoStep, binTypes), [redoStep, binTypes]);
  return {
    /** The layout that is open, with the bin sizes beside it. */
    layout,
    /** Every layout, as saved (without sizes). */
    layouts: st.store.layouts,
    /** Everything this tab holds, as it would be saved. */
    store: st.store,
    /** Nothing has ever been saved in this browser: a first visit. The layout in memory is a placeholder until the setup replaces it. */
    firstRun: !boot.raw,
    canUndo: st.past.length > 0,
    canRedo: st.future.length > 0,
    /** The layout undo would bring back, and the one redo would; null when there is nothing to undo / redo. */
    undoTarget,
    redoTarget,
    bootWarning: boot.warning ?? null,
    skipped: boot.skipped,
    /** False when nothing this tab does is reaching storage. */
    saving: boot.canSave && !stale && !saveError,
    saveError,
    stale,
    commit: useCallback((l: SizedLayout, key?: string) => dispatch({ type: 'commit', layout: bare(l), key, at: Date.now() }), []),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
    switchTo: useCallback((id: string) => dispatch({ type: 'switch', id }), []),
    addLayout: useCallback((l: Layout) => dispatch({ type: 'add', layout: bare(l) }), []),
    deleteLayout: useCallback((id: string) => dispatch({ type: 'delete', id }), []),
    /**
     * Replace every layout at once. Undo history starts over. `fromBackup` says the store is
     * exactly what a backup file holds, so saving it leaves nothing that is not backed up.
     */
    replaceStore: useCallback((store: Store, opts: { fromBackup?: boolean } = {}) => {
      restored.current = opts.fromBackup ? store : null;
      dispatch({ type: 'replace', store });
    }, []),
    /**
     * Change every layout at once, and the layouts undo and redo would bring back, without making
     * an undo step: for what is the same in all of them (the copies of a saved custom item).
     * `change` returns the layout it was given where it has nothing to do. `quiet`: the change
     * repeats what another tab did and is saving, so this tab does not save it too.
     */
    rewrite: useCallback((change: (l: Layout) => Layout, silent = false) => dispatch({ type: 'rewrite', change, quiet: silent }), []),
  };
}
