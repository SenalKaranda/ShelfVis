import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addEntry, findEntry, LIBRARY_KEY, loadLibrary, mergeLibrary, removeEntry, restoreEntry, sameTemplate, saveLibrary, updateEntry,
  type LibraryEntry, type Template,
} from '../model/library';
import { useLatest } from './useLatest';

export interface Library {
  entries: LibraryEntry[];
  /** Whether an item just like this one (label, size, colour) is saved already. */
  has(t: Template): boolean;
  /** Save an item. Returns false if it was there already. */
  add(t: Template): boolean;
  /** Remove an entry. Returns where it was, for `restore`; -1 if it was not there. */
  remove(id: string): number;
  restore(entry: LibraryEntry, index: number): void;
  /** Change an entry. Returns false if that would make it the twin of another one. */
  update(id: string, t: Template): boolean;
  /** Add the entries of a backup; returns how many were not here yet. */
  merge(incoming: Template[]): number;
  /** Make the library exactly this (a full backup replacing everything). */
  replace(entries: LibraryEntry[]): void;
  /** Set while the last change could not be written to browser storage; null when all is saved. */
  saveError: string | null;
}

const SAVE_FAILED = 'Your saved custom items could not be written to browser storage, so the latest change to them is not saved. Download a backup to keep it.';

/**
 * The Custom library of this browser: one list, whichever layout is open. It is saved as soon as
 * it changes, and follows changes made in other tabs. It has nothing to do with a layout's undo
 * history: saving or deleting an entry is not a change to any layout.
 *
 * `onSaved` is called each time the list has been written with different content.
 */
export function useLibrary(onSaved?: () => void): Library {
  const [entries, setEntries] = useState(loadLibrary);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saved = useLatest(onSaved);
  // Always the newest list, so two changes in one event build on each other and each can say what it did.
  const latest = useRef(entries);

  const put = useCallback((next: LibraryEntry[]) => {
    if (next === latest.current) return;
    latest.current = next;
    setEntries(next);
    const ok = saveLibrary(next);
    setSaveError(ok ? null : SAVE_FAILED);
    if (ok) saved.current?.();
  }, [saved]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== LIBRARY_KEY) return;
      latest.current = loadLibrary();
      setEntries(latest.current);
      // What another tab wrote is what is saved now.
      setSaveError(null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return useMemo<Library>(
    () => ({
      entries,
      has: (t) => findEntry(entries, t) !== null,
      add(t) {
        const r = addEntry(latest.current, t);
        put(r.library);
        return r.added;
      },
      remove(id) {
        const at = latest.current.findIndex((e) => e.id === id);
        put(removeEntry(latest.current, id));
        return at;
      },
      restore: (entry, index) => put(restoreEntry(latest.current, entry, index)),
      update(id, t) {
        const next = updateEntry(latest.current, id, t);
        const changed = next !== latest.current;
        put(next);
        return changed;
      },
      merge(incoming) {
        const r = mergeLibrary(latest.current, incoming);
        put(r.library);
        return r.added;
      },
      replace(next) {
        const same = next.length === latest.current.length && next.every((e, i) => e.id === latest.current[i].id && sameTemplate(e, latest.current[i]));
        if (!same) put(next);
      },
      saveError,
    }),
    [entries, put, saveError],
  );
}
