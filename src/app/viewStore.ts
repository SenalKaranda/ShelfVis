/** Small per-browser preferences kept beside the layouts: where you were, and whether you have seen the help. */

export type ViewMode = 'front' | 'plan';

const VIEW_KEY = 'shelfvis.view';
const HELP_KEY = 'shelfvis.help-seen';

export interface SavedView {
  shelfId?: string | null;
  mode?: ViewMode;
}

/** The shelf and view mode that were open last time. Empty when nothing was saved or storage is unavailable. */
export function readView(): SavedView {
  try {
    return JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function saveView(view: SavedView): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    /* ignore */
  }
}

export function helpSeen(): boolean {
  try {
    return localStorage.getItem(HELP_KEY) === '1';
  } catch {
    return false;
  }
}

export function markHelpSeen(): void {
  try {
    localStorage.setItem(HELP_KEY, '1');
  } catch {
    /* ignore */
  }
}
