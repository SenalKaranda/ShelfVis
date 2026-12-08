/** Small per-browser preferences kept beside the layouts: where you were, what is switched on, and which hints you no longer need. */

const VIEW_KEY = 'shelfvis.view';
const HELP_KEY = 'shelfvis.help-seen';
const HINTS_KEY = 'shelfvis.hints';

export interface SavedView {
  shelfId?: string | null;
  /**
   * Whether the depth strip is showing. Off unless it was switched on here: the
   * `mode` that older versions saved for their full-size top-down view is ignored.
   */
  depth?: boolean;
}

function read<T>(key: string, fallback: T): T {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return v && typeof v === 'object' ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

/** The shelf and view options that were open last time. Empty when nothing was saved or storage is unavailable. */
export function readView(): SavedView {
  const v = read<SavedView>(VIEW_KEY, {});
  return { shelfId: typeof v.shelfId === 'string' ? v.shelfId : null, depth: v.depth === true };
}

export function saveView(view: SavedView): void {
  write(VIEW_KEY, view);
}

export function helpSeen(): boolean {
  try {
    return localStorage.getItem(HELP_KEY) === '1';
  } catch {
    return false;
  }
}

export function markHelpSeen(): void {
  write(HELP_KEY, '1');
}

/** One-line hints that go away for good once you have done the thing they describe. */
export type Hint = 'map' | 'tray';

export function hintsSeen(): Partial<Record<Hint, boolean>> {
  return read<Partial<Record<Hint, boolean>>>(HINTS_KEY, {});
}

export function markHintSeen(hint: Hint): void {
  write(HINTS_KEY, { ...hintsSeen(), [hint]: true });
}
