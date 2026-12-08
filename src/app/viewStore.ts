/** Small per-browser preferences kept beside the layouts: where you were, what is switched on, and which hints you no longer need. */
import { parseAddGroups, parseCollapsed, type AddGroups } from '../model/backup';
import type { CatalogLine } from '../model/catalog';
import { localeUnits, parseUnits, type Units } from '../model/units';

const VIEW_KEY = 'shelfvis.view';
const HINTS_KEY = 'shelfvis.hints';
const RAIL_KEY = 'shelfvis.rail';

export interface SavedView {
  shelfId?: string | null;
  /**
   * Whether the depth strip is showing. Off unless it was switched on here: the
   * `mode` that older versions saved for their full-size top-down view is ignored.
   */
  depth?: boolean;
  /** Which groups of bin sizes ADD shows. All of them until one is unticked. */
  add?: AddGroups;
  /** The lines whose heading under ADD is folded away. */
  collapsed?: Array<CatalogLine['id']>;
  /** The unit lengths are shown and typed in. Absent until the app has run once: a first visit takes it from the browser's language. */
  units?: Units;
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
export function readView(): Required<SavedView> {
  const v = read<SavedView>(VIEW_KEY, {});
  return { shelfId: typeof v.shelfId === 'string' ? v.shelfId : null, depth: v.depth === true, add: parseAddGroups(v.add), collapsed: parseCollapsed(v.collapsed), units: parseUnits(v.units) ?? browserUnits() };
}

/** Inches where the browser's language says the United States, Liberia or Myanmar; centimetres anywhere else. */
function browserUnits(): Units {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return localeUnits(nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : []);
}

export function saveView(view: SavedView): void {
  write(VIEW_KEY, view);
}

/** One-line hints that go away for good once you have done the thing they describe, and notices that were dismissed ('phone'). */
export type Hint = 'map' | 'tray' | 'phone';

export function hintsSeen(): Partial<Record<Hint, boolean>> {
  return read<Partial<Record<Hint, boolean>>>(HINTS_KEY, {});
}

export function markHintSeen(hint: Hint): void {
  write(HINTS_KEY, { ...hintsSeen(), [hint]: true });
}

/** The parts of the rail that fold under their heading. */
export type RailSection = 'problems' | 'add' | 'custom';

/** Which parts of the rail are folded away. None until one is folded. */
export function railFolds(): RailSection[] {
  const v = read<{ folded?: unknown }>(RAIL_KEY, {});
  return Array.isArray(v.folded) ? v.folded.filter((x): x is RailSection => x === 'problems' || x === 'add' || x === 'custom') : [];
}

export function saveRailFolds(folded: RailSection[]): void {
  write(RAIL_KEY, { folded });
}
