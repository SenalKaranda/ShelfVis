import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { binTypes, BINS_KEY, loadBins, removeMine, restoreMine, saveBins, type BinRegistry, type MyBin } from '../model/bins';
import type { BinType } from '../model/types';
import { useLatest } from './useLatest';

export interface Bins {
  /** Custom bins, the owned counts and the colours chosen for catalog sizes, as this browser has them. */
  registry: BinRegistry;
  /** Every bin size there is (the catalog, then Custom bins): the list each layout is seen with. */
  types: BinType[];
  /** The registry as it is right now, including a change made earlier in the same event. */
  current: () => BinRegistry;
  /**
   * Make the registry this, and save it. Returns false when it was not applied: another tab
   * changed the registry at the same moment, and what that tab saved is now shown instead.
   */
  put: (next: BinRegistry) => boolean;
  /** Take one of the Custom bins out. Returns false if it was not there, or the change was not applied. */
  remove: (id: string) => boolean;
  /**
   * Put back one of the Custom bins that went away during this visit (deleted here or in another tab),
   * where it was. Returns it, or null if no such size was seen going.
   */
  restore: (id: string) => MyBin | null;
  /** Set while the last change could not be written to browser storage; null when all is saved. */
  saveError: string | null;
}

const SAVE_FAILED = 'Your bin sizes could not be written to browser storage, so the latest change to them is not saved. Download a backup to keep it.';

/**
 * The bin registry of this browser: one for every layout. It is saved as soon as it changes
 * (only then, and never over what another tab saved since this one last looked), and follows
 * changes made in other tabs: a size edited there is the size here too.
 *
 * It has nothing to do with a layout's undo history. `onSaved` is called each time it has been
 * written with different content; `onConflict` when a change was dropped because another tab
 * got there first.
 */
export function useBins(boot: { bins: BinRegistry; binsRaw: string | null | undefined }, onSaved?: () => void, onConflict?: () => void): Bins {
  const [registry, setRegistry] = useState(boot.bins);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saved = useLatest(onSaved);
  const conflict = useLatest(onConflict);
  // Always the newest, so two changes in one event build on each other.
  const latest = useRef(registry);
  /** The text storage is known to hold: what this tab last read or wrote. */
  const savedRaw = useRef(boot.binsRaw);
  /**
   * Custom bins that went away in this visit, by id, as they last were. Undoing a change in a layout
   * can bring back a bin of one, and another tab can delete a size this one was about to use:
   * either way the size can be put back.
   */
  const gone = useRef(new Map<string, { bin: MyBin; index: number; owned: number | null }>());

  const show = useCallback((next: BinRegistry) => {
    const was = latest.current;
    was.mine.forEach((bin, index) => {
      if (!next.mine.some((m) => m.id === bin.id)) gone.current.set(bin.id, { bin, index, owned: Object.hasOwn(was.owned, bin.id) ? was.owned[bin.id] : null });
    });
    for (const m of next.mine) gone.current.delete(m.id);
    latest.current = next;
    setRegistry(next);
  }, []);

  const put = useCallback(
    (next: BinRegistry): boolean => {
      if (next === latest.current) return true;
      const r = saveBins(next, savedRaw.current);
      if (r.ok) {
        savedRaw.current = r.raw;
        show(next);
        setSaveError(null);
        saved.current?.();
        return true;
      }
      if (r.conflict) {
        const theirs = loadBins();
        savedRaw.current = theirs.raw;
        show(theirs.registry);
        setSaveError(null);
        conflict.current?.();
        return false;
      }
      // It could not be written: the change stays on screen, and the banner says it is not saved.
      show(next);
      setSaveError(SAVE_FAILED);
      return true;
    },
    [show, saved, conflict],
  );

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== BINS_KEY || e.newValue === savedRaw.current) return;
      const theirs = loadBins();
      savedRaw.current = theirs.raw;
      show(theirs.registry);
      // What another tab wrote is what is saved now.
      setSaveError(null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [show]);

  const types = useMemo(() => binTypes(registry), [registry]);
  return useMemo<Bins>(
    () => ({
      registry,
      types,
      current: () => latest.current,
      put,
      remove: (id) => {
        const reg = latest.current;
        return reg.mine.some((m) => m.id === id) && put(removeMine(reg, id)) && !latest.current.mine.some((m) => m.id === id);
      },
      restore: (id) => {
        const was = gone.current.get(id);
        if (!was) return null;
        const next = restoreMine(latest.current, was.bin, was.index, was.owned);
        if (next === latest.current || !put(next)) return null;
        return latest.current.mine.find((m) => m.id === id) ?? null;
      },
      saveError,
    }),
    [registry, types, put, saveError],
  );
}
