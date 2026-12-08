import { useEffect } from 'react';
import { duplicate, nudge, rotate, type OpResult } from '../model/ops';
import { fromUnits } from '../model/units';
import { findBin, findItem } from '../model/rules';
import type { SizedLayout, Selection } from '../model/types';
import { useLatest } from '../state/useLatest';
import { controlOwnsKey, menuOpen, isTyping } from './focus';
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
    return () => window.removeEventListener('keydown', h);
  }, [latest]);
}

/**
 * Three tiers, most global first:
 *  1. Ctrl/⌘ + K, Z, Y work anywhere (undo and redo give way to a field's own while typing).
 *  2. Ctrl/⌘ + D works whenever nobody is typing.
 *  3. Plain keys belong to the shelf drawing, wherever focus is (a button that was just clicked
 *     keeps it), except while typing in a field, and except the arrow keys on a control that moves
 *     by them itself.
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
  if (mod || e.altKey) {
    if (mod && key === 'd' && selection) {
      e.preventDefault();
      s.run(duplicate(layout, selection), 'Duplicated.');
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
  else if ((e.key === 'Delete' || e.key === 'Backspace') && selection && selection.kind !== 'shelf') {
    e.preventDefault();
    s.remove(selection);
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selection && selection.kind !== 'shelf') {
    e.preventDefault();
    const colId = selection.kind === 'column' ? selection.columnId : selection.kind === 'item' ? findItem(layout, selection.itemId)?.column.id : findBin(layout, selection.binId)?.ref.column.id;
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
  } else if (key === 'v') s.toggleView();
  else if (e.key === '+' || e.key === '=') s.zoomBy(1);
  else if (e.key === '-' || e.key === '_') s.zoomBy(-1);
  else if (e.key === '0') s.zoomToFit();
}
