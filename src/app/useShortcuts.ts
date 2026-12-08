import { useEffect } from 'react';
import { duplicate, nudge, rotate, type OpResult } from '../model/ops';
import { fromUnits } from '../model/units';
import { findThing } from '../model/rules';
import type { SizedLayout, Selection } from '../model/types';
import { useLatest } from '../state/useLatest';
import { controlOwnsKey, enterOwned, menuOpen, isTyping, trackFocusWay } from './focus';
import type { Navigation } from './useNavigation';
import type { ShowToast } from './useToasts';

interface Shortcuts {
  /** While a dialog is open or something is being dragged, no shortcut applies. */
  suspended: boolean;
  layout: SizedLayout;
  selection: Selection | null;
  nav: Pick<Navigation, 'clear' | 'step' | 'stepUnit'>;
  /** Apply the result of an operation, or explain why it was refused. */
  run: (r: OpResult, okMsg?: string) => void;
  /** Delete a bin, stack or item (and offer to undo it). */
  remove: (sel: Selection) => void;
  commit: (layout: SizedLayout, key?: string) => void;
  toast: ShowToast;
  undo: () => void;
  redo: () => void;
  focusSearch: () => void;
  /** Put the cursor in the search box over ADD and CUSTOM, in the rail. */
  focusAdd: () => void;
  toggleView: () => void;
  /** Pull the column to the front of its shelf or push it to the back, as far as it goes. */
  slide: (columnId: string, to: 'front' | 'back') => void;
  /** Put the cursor in the name of what is selected, its text selected (Enter). */
  nameSelected: () => void;
  /** Something was moved front to back: the plan shows where it went. */
  movedInDepth: () => void;
  zoomBy: (dir: -1 | 1) => void;
  zoomToFit: () => void;
}

/**
 * The app's keyboard shortcuts, on one window listener.
 *
 * The listener is attached once and reads what it needs at the moment a key is
 * pressed, so it always acts on the current layout, selection and shelf.
 */
export function useShortcuts(shortcuts: Shortcuts) {
  const latest = useLatest(shortcuts);
  useEffect(() => {
    const h = (e: KeyboardEvent) => onKey(e, latest.current);
    window.addEventListener('keydown', h);
    const untrack = trackFocusWay();
    return () => {
      window.removeEventListener('keydown', h);
      untrack();
    };
  }, [latest]);
}

/**
 * Three tiers, most global first:
 *  1. Ctrl/⌘ + K, Z, Y work anywhere (undo and redo give way to a field's own while typing).
 *  2. Ctrl/⌘ + D works whenever nobody is typing.
 *  3. Plain keys belong to the shelf drawing, wherever focus is (a button that was just clicked
 *     keeps it), except while typing in a field, and except the arrow keys on a control that moves
 *     by them itself, and Enter on a control reached with Tab.
 */
function onKey(e: KeyboardEvent, s: Shortcuts) {
  if (s.suspended) return;
  const { layout, selection } = s;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();

  if (mod && key === 'k') {
    e.preventDefault();
    s.focusSearch();
    return;
  }
  if (mod && key === 'z' && !isTyping(e.target)) {
    e.preventDefault();
    if (e.shiftKey) s.redo();
    else s.undo();
    return;
  }
  if (mod && key === 'y' && !isTyping(e.target)) {
    e.preventDefault();
    s.redo();
    return;
  }

  if (isTyping(e.target)) {
    if (e.key === 'Escape') (e.target as HTMLElement).blur();
    return;
  }
  /** The column of what is selected. */
  const columnId = () => (!selection || selection.kind === 'shelf' ? undefined : selection.kind === 'column' ? selection.columnId : findThing(layout, selection.kind === 'item' ? selection.itemId : selection.binId)?.column.id);
  if (mod || e.altKey) {
    if (mod && key === 'd' && selection) {
      e.preventDefault();
      s.run(duplicate(layout, selection), 'Duplicated.');
    } else if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !menuOpen()) {
      // Alt + up and down move the selected thing front to back: up is towards the back, as in the plan.
      const colId = columnId();
      if (!colId) return;
      e.preventDefault();
      const amount = (e.shiftKey ? fromUnits(1) : layout.settings.snap) * (e.key === 'ArrowUp' ? 1 : -1);
      const r = nudge(layout, colId, 0, amount);
      if (r.ok) {
        s.commit(r.layout, `nudge-depth:${colId}`);
        s.movedInDepth();
      } else if (r.reason) s.toast(r.reason, 'error');
    }
    return;
  }

  if (controlOwnsKey(e) || menuOpen()) return;
  if (e.key === '/') {
    e.preventDefault();
    s.focusSearch();
  } else if (key === 'a') {
    // Find a size to add: the search box over ADD and CUSTOM.
    e.preventDefault();
    s.focusAdd();
  } else if (e.key === 'Escape') s.nav.clear();
  else if (e.key === 'Enter' && selection && selection.kind !== 'shelf' && !enterOwned(e.target)) {
    // Enter names what is selected, as in a file manager (a button that was clicked does not take it again).
    e.preventDefault();
    s.nameSelected();
  }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && selection && selection.kind !== 'shelf') {
    e.preventDefault();
    s.remove(selection);
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selection && selection.kind !== 'shelf') {
    e.preventDefault();
    const colId = columnId();
    if (!colId) return;
    // Shift moves a whole inch (or centimetre, when that is the unit shown); otherwise one snap step.
    const amount = (e.shiftKey ? fromUnits(1) : layout.settings.snap) * (e.key === 'ArrowLeft' ? -1 : 1);
    const r = nudge(layout, colId, amount);
    // Keyed, so a run of nudges is one undo step.
    if (r.ok) s.commit(r.layout, `nudge:${colId}`);
    else if (r.reason) s.toast(r.reason, 'error');
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    s.nav.step(e.key === 'ArrowUp' ? -1 : 1);
  } else if (e.key === '[' || e.key === ']') {
    s.nav.stepUnit(e.key === '[' ? -1 : 1);
  } else if (key === 'r' && selection && selection.kind !== 'shelf') {
    // Turn the selected stack or item a quarter where it stands.
    e.preventDefault();
    s.run(rotate(layout, selection));
  } else if ((key === 'b' || key === 'f') && selection && selection.kind !== 'shelf') {
    // Push to the back, pull to the front.
    const colId = columnId();
    if (!colId) return;
    e.preventDefault();
    s.slide(colId, key === 'b' ? 'back' : 'front');
  } else if (key === 'v') s.toggleView();
  else if (e.key === '+' || e.key === '=') s.zoomBy(1);
  else if (e.key === '-' || e.key === '_') s.zoomBy(-1);
  else if (e.key === '0') s.zoomToFit();
}
