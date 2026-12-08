/**
 * Making a layout from scratch: what the first-run setup asks for, the checks on it, and the
 * layouts that come out. Also the shortcut beside it: a new layout with the same shelves as
 * an existing one.
 *
 * The setup also asks for the owner's own bin sizes. Those do not go into the layout: they are
 * added to Custom bins (bins.ts), where every layout finds them.
 */
import { catalogTwin, codeKey, sameSize, type MyBin } from './bins';
import { catalogLinesWithCode, groupLabel } from './catalog';
import { DEFAULT_LAYOUT_NAME, DEFAULT_SETTINGS, layoutName, makeShelf, makeUnit, uid } from './defaults';
import { defaultSnap, fromUnits, getUnits, len, sizes, unitSymbol } from './units';
import type { Layout } from './types';

/** The most the setup accepts. Generous, but enough to catch a slipped decimal point or feet typed as inches. */
export const SETUP_LIMITS = { units: 20, tiers: 12, w: 240, d: 96, h: 120 } as const;
/** The same for someone who measures in centimetres: round numbers there too (6 m, 2.4 m, 3 m) instead of 609.6 cm. */
const SETUP_LIMITS_CM = { w: 600, d: 240, h: 300 } as const;

/** The largest width, depth or height the setup accepts, in inches like every length: round in the unit in force. */
export const setupLimit = (side: 'w' | 'd' | 'h'): number => (getUnits() === 'cm' ? fromUnits(SETUP_LIMITS_CM[side]) : SETUP_LIMITS[side]);

/**
 * The shelving as described so far. A measurement is null until it has been typed in: the setup
 * never invents one, least of all the clear height, which no maker publishes.
 * Every unit is the same here; differences are edited afterwards in Rack & shelves.
 */
export interface RoomDraft {
  units: number;
  w: number | null;
  d: number | null;
  tiers: number;
  /** One clear height for every tier, unless `perTier`. */
  clearH: number | null;
  /** The tiers are not evenly spaced: each has its own clear height in `tierH`. */
  perTier: boolean;
  /** Clear height of each tier, from Tier 1 (the bottom) up. */
  tierH: Array<number | null>;
  /** Things are kept on top of the unit, with nothing above them. */
  openTop: boolean;
  /** How high they may be stacked there. */
  topH: number | null;
}

export function blankDraft(): RoomDraft {
  return { units: 1, w: null, d: null, tiers: 3, clearH: null, perTier: false, tierH: [null, null, null], openTop: true, topH: null };
}

/** Change the number of tiers, keeping the heights already typed and giving new tiers the common one. */
export function withTiers(draft: RoomDraft, tiers: number): RoomDraft {
  const tierH = Array.from({ length: tiers }, (_, i) => (i < draft.tierH.length ? draft.tierH[i] : draft.clearH));
  return { ...draft, tiers, tierH };
}

/** Switch between one spacing for all tiers and one per tier. Going per-tier starts every tier at the common height. */
export function withPerTier(draft: RoomDraft, perTier: boolean): RoomDraft {
  if (perTier === draft.perTier) return draft;
  return { ...draft, perTier, tierH: perTier ? Array.from({ length: draft.tiers }, (_, i) => draft.tierH[i] ?? draft.clearH) : draft.tierH };
}

/** The clear height of each tier as the draft stands, from Tier 1 up. */
export const tierHeights = (draft: RoomDraft): Array<number | null> =>
  Array.from({ length: draft.tiers }, (_, i) => (draft.perTier ? (draft.tierH[i] ?? null) : draft.clearH));

/** A field of the shelving step: `tier1` is the clear height of Tier 1, and so on. */
export type ShelvingField = 'units' | 'w' | 'd' | 'tiers' | 'clearH' | 'topH' | `tier${number}`;

const whole = (n: number, max: number) => (Number.isInteger(n) && n >= 1 && n <= max ? undefined : `A whole number from 1 to ${max}`);
function length(n: number | null, side: 'w' | 'd' | 'h', missing: string): string | undefined {
  if (n === null) return missing;
  if (!(n > 0)) return 'Must be more than 0';
  const max = setupLimit(side);
  // A hair of slack: 600 cm is stored as 600 / 2.54 in, and must pass its own limit.
  return n > max + 1e-9 ? `At most ${len(max)}` : undefined;
}

/** What is still wrong with the shelving, by field. Empty when a room can be made from it. */
export function shelvingProblems(draft: RoomDraft): Partial<Record<ShelvingField, string>> {
  const out: Partial<Record<ShelvingField, string>> = {};
  const put = (field: ShelvingField, msg: string | undefined) => {
    if (msg) out[field] = msg;
  };
  put('units', whole(draft.units, SETUP_LIMITS.units));
  put('w', length(draft.w, 'w', 'Enter the width'));
  put('d', length(draft.d, 'd', 'Enter the depth'));
  put('tiers', whole(draft.tiers, SETUP_LIMITS.tiers));
  if (draft.perTier) tierHeights(draft).forEach((h, i) => put(`tier${i + 1}`, length(h, 'h', 'Measure and enter it')));
  else put('clearH', length(draft.clearH, 'h', 'Measure and enter it'));
  if (draft.openTop) put('topH', length(draft.topH, 'h', 'Enter a height'));
  return out;
}

export interface BinRowProblem {
  /** What is wrong with the code, to say under it. */
  code?: string;
  /** A width, depth or height is not there yet (0), or is not a size. */
  sizes: boolean;
  /**
   * The row is only unfinished: nothing in it is wrong, some of it is not typed yet. That is
   * worth pointing out when the owner tries to go on, not while they are still typing.
   */
  unfinished: boolean;
}

const sizesOf = (t: Pick<MyBin, 'w' | 'd' | 'h'>) => `${sizes([t.w, t.d, t.h])}${unitSymbol() === 'in' ? '″' : ' cm'}`;

/**
 * What stops each row of the setup's bins step from being used, by row id: no code, a code
 * another row has, a code one of the Custom bins has for a different size (codes are what tell Custom bins
 * apart), or a size that is missing. Rows with nothing wrong are not in the map.
 *
 * A row that is exactly one of the Custom bins is fine: it is that one, and is not added again.
 */
export function binProblems(rows: ReadonlyArray<MyBin>, mine: ReadonlyArray<MyBin> = []): Map<string, BinRowProblem> {
  const out = new Map<string, BinRowProblem>();
  const seen = new Map<string, number>();
  for (const t of rows) if (codeKey(t.code)) seen.set(codeKey(t.code), (seen.get(codeKey(t.code)) ?? 0) + 1);
  for (const t of rows) {
    const key = codeKey(t.code);
    const twin = (seen.get(key) ?? 0) > 1;
    const sizes = ![t.w, t.d, t.h].every((n) => Number.isFinite(n) && n > 0);
    const taken = sizes ? undefined : mine.find((m) => codeKey(m.code) === key && !sameSize(m, t));
    const code = !key ? 'Give it a code' : twin ? `Another size is also called ${key}` : taken ? `You already have a ${key} (${sizesOf(taken)}). Give this one another code.` : undefined;
    if (code || sizes) out.set(t.id, { ...(code ? { code } : {}), sizes, unfinished: !twin && !taken });
  }
  return out;
}

/**
 * Something worth knowing about a row, though nothing is wrong with it: it is a size the app
 * has already (so it will not be added again), or its code is also a catalog code.
 */
export function binRowNote(row: MyBin, mine: ReadonlyArray<MyBin> = []): string | undefined {
  if (!codeKey(row.code)) return undefined;
  // The code alone already says this much, while the sizes are still being typed.
  if (![row.w, row.d, row.h].every((n) => n > 0)) return catalogCodeNote(row.code);
  const builtIn = catalogTwin(row);
  if (builtIn) return `This is the built-in ${groupLabel(builtIn.group)} ${builtIn.code}. It is under Add already, so it is not added again.`;
  if (mine.some((m) => sameSize(m, row))) return `You have this size already, under Custom. It is not added again.`;
  return catalogCodeNote(row.code);
}

/** Whether a finished row is a size the app does not have yet. One that is built in, or in Custom bins already, is not added again. */
export const isNewSize = (row: MyBin, mine: ReadonlyArray<MyBin> = []): boolean => !catalogTwin(row) && !mine.some((m) => sameSize(m, row));

/** What to say about a code of one's own that a catalog size has too; undefined when none has it. */
export function catalogCodeNote(code: string): string | undefined {
  const lines = catalogLinesWithCode(code);
  return lines.length ? `${lines.map((l) => l.label).join(' and ')} also ${lines.length === 1 ? 'uses' : 'use'} the code ${codeKey(code)}. Yours is listed under Custom.` : undefined;
}

/** The rows of the setup's bins step as Custom bins take them: codes in capitals, and a name for each. */
export const tidyRows = (rows: ReadonlyArray<MyBin>): MyBin[] => rows.map((t) => ({ ...t, code: codeKey(t.code), name: t.name.trim() || codeKey(t.code) }));

/**
 * The layout a finished setup describes: `units` identical units, nothing placed.
 * Call it only for a draft that shelvingProblems has nothing to say about.
 */
export function buildRoom(name: string, draft: RoomDraft): Layout {
  const shape = { w: draft.w!, d: draft.d!, tiers: tierHeights(draft).map((h) => h!), top: draft.openTop ? draft.topH! : null };
  return {
    schema: 'shelfvis',
    version: 3,
    id: uid('l-'),
    name: name.trim() || DEFAULT_LAYOUT_NAME,
    // Dragging snaps to a round step of the unit the room was described in.
    settings: { ...DEFAULT_SETTINGS, snap: defaultSnap() },
    units: Array.from({ length: draft.units }, (_, i) => makeUnit(`Unit ${i + 1}`, shape)),
    holding: [],
    lastRef: { bin: 0, item: 0 },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * A new layout with the same room as `layout`: its units and shelves (names, codes, sizes, open
 * tops) and its rules. Nothing is placed, the holding area is empty, and bin and item IDs start
 * again from 1. (Bin sizes are not a layout's to copy: every layout has them all.)
 */
export function emptyCopy(layout: Layout, name: string): Layout {
  return {
    schema: 'shelfvis',
    version: 3,
    id: uid('l-'),
    name,
    settings: { ...layout.settings },
    units: layout.units.map((u) => ({ id: uid('u-'), name: u.name, shelves: u.shelves.map((s) => makeShelf(s.name, s.code, s.w, s.d, s.h, s.open)) })),
    holding: [],
    lastRef: { bin: 0, item: 0 },
    updatedAt: new Date().toISOString(),
  };
}

/** `name`, or `name 2`, `name 3`… if layouts by that name exist already. */
export function freeName(name: string, layouts: ReadonlyArray<{ name: string }>): string {
  const taken = new Set(layouts.map((l) => layoutName(l).toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
}
