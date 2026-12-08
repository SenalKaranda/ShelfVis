import { useCallback, useEffect, useState } from 'react';
import type { SizedLayout, Selection } from '../model/types';
import { useLatest } from '../state/useLatest';
import { blurActive } from './focus';
import * as policy from './navigation';
import type { Move, View } from './navigation';
import { readView } from './viewStore';

/**
 * Holds the view (current shelf + selection) and changes it only through the
 * policy in navigation.ts.
 *
 * Every function returned here is stable and reads the latest committed view
 * when it is called, so it is safe to call from long-lived callbacks: a drag in
 * progress, a timer, the window key listener.
 */
export function useNavigation(layout: SizedLayout) {
  const [shelfId, setShelfId] = useState<string | null>(() => policy.initialView(layout, readView().shelfId).shelfId);
  const [selection, setSelection] = useState<Selection>(null);
  /** Bumped to ask the inspector to put the cursor in the label field. */
  const [labelFocus, setLabelFocus] = useState(0);
  const latest = useLatest({ layout, view: { shelfId, selection } satisfies View });

  /** Move from the current view to `next`, touching only what differs. */
  const go = useCallback(
    (next: View) => {
      const { view } = latest.current;
      if (next.shelfId !== view.shelfId) setShelfId(next.shelfId);
      if (next.selection !== view.selection) setSelection(next.selection);
    },
    [latest],
  );

  // The layout changed underneath (undo, a shelf or bin deleted, an import…): keep the view valid.
  useEffect(() => {
    const view: View = { shelfId, selection };
    const next = policy.reconcile(layout, view);
    // oxlint-disable-next-line react/set-state-in-effect -- resets a shelf or selection that no longer exists; deriving them instead would change what undo does
    if (next.shelfId !== shelfId) setShelfId(next.shelfId);
    if (next.selection !== selection) setSelection(next.selection);
  }, [layout, shelfId, selection]);
  // oxlint-disable-next-line react/set-state-in-effect -- a different layout was opened: its ids mean nothing to the old selection
  useEffect(() => setSelection(null), [layout.id]);

  /** Open a shelf. A field still being edited is committed first, to the thing it belongs to. */
  const openShelf = useCallback(
    (id: string) => {
      blurActive(true);
      go(policy.openShelf(latest.current.layout, latest.current.view, id));
    },
    [go, latest],
  );

  /** Step to the previous / next shelf. */
  const step = useCallback(
    (dir: -1 | 1) => {
      const { layout: l, view } = latest.current;
      const next = view.shelfId && policy.neighbourShelf(l, view.shelfId, dir);
      if (next) openShelf(next);
    },
    [openShelf, latest],
  );

  /** Step to the same shelf on the previous / next unit. */
  const stepUnit = useCallback(
    (dir: -1 | 1) => {
      const { layout: l, view } = latest.current;
      const next = view.shelfId && policy.neighbourUnitShelf(l, view.shelfId, dir);
      if (next) openShelf(next);
    },
    [openShelf, latest],
  );

  /** Open the shelf a drag is hovering over on the room map. */
  const springOpen = useCallback((id: string) => go(policy.springOpen(latest.current.view, id)), [go, latest]);

  /** Select something (or nothing) without going anywhere. A field still being edited is committed first. */
  const pick = useCallback(
    (sel: Selection) => {
      blurActive(true);
      go(policy.pick(latest.current.view, sel));
    },
    [go, latest],
  );

  /** Deselect, leaving focus where it is. */
  const clear = useCallback(() => go(policy.pick(latest.current.view, null)), [go, latest]);

  /**
   * Select something and go to the shelf it is on. Pass `inLayout` when the
   * thing was created by a change that has not rendered yet.
   */
  const reveal = useCallback(
    (sel: Selection, inLayout?: SizedLayout) => {
      blurActive(true);
      go(policy.reveal(inLayout ?? latest.current.layout, latest.current.view, sel));
    },
    [go, latest],
  );

  /** Settle the view after a drop or a "Move to…". Returns true if the thing was sent to another shelf (and so is no longer in view). */
  const afterMove = useCallback(
    (move: Move): boolean => {
      const { view } = latest.current;
      go(policy.afterMove(view, move));
      return policy.sentAway(view, move);
    },
    [go, latest],
  );

  /** "Go there": open the shelf something was moved to, selecting it if it is still there. */
  const goThere = useCallback(
    (move: Move) => {
      blurActive(true);
      go(policy.goThere(latest.current.layout, latest.current.view, move));
    },
    [go, latest],
  );

  /**
   * Settle the view after an undo or redo that turns `before` into `after`
   * (which has not rendered yet). Returns what to tell the user, if anything.
   */
  const afterHistory = useCallback(
    (before: SizedLayout, after: SizedLayout, verb: 'Undone' | 'Redone'): string | null => {
      const next = policy.afterHistory(before, after, latest.current.view, verb);
      go(next.view);
      return next.message;
    },
    [go, latest],
  );

  /** Ask the inspector to put the cursor in the label of whatever is selected. */
  const focusLabel = useCallback(() => setLabelFocus((n) => n + 1), []);

  return { shelfId, selection, labelFocus, openShelf, step, stepUnit, springOpen, pick, clear, reveal, afterMove, goThere, afterHistory, focusLabel };
}

export type Navigation = ReturnType<typeof useNavigation>;
