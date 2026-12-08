/**
 * Making a layout from scratch: what the first-run setup asks for, the checks on it, and the
 * layouts that come out. Also the two shortcuts beside it: the developer's own room, and a new
 * layout with the same shelves and bins as an existing one.
 */
import { DEFAULT_LAYOUT_NAME, DEFAULT_SETTINGS, DEFAULT_UNIT, layoutName, makeShelf, makeUnit, uid } from './defaults';
import { presetBinTypes } from './presets';
import type { BinType, Layout } from './types';

/** The most the setup accepts. Generous, but enough to catch a slipped decimal point or feet typed as inches. */
export const SETUP_LIMITS = { units: 20, tiers: 12, w: 240, d: 96, h: 120 } as const;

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
function inches(n: number | null, max: number, missing: string): string | undefined {
  if (n === null) return missing;
  if (!(n > 0)) return 'Must be more than 0';
  return n > max ? `At most ${max}″` : undefined;
}

/** What is still wrong with the shelving, by field. Empty when a room can be made from it. */
export function shelvingProblems(draft: RoomDraft): Partial<Record<ShelvingField, string>> {
  const out: Partial<Record<ShelvingField, string>> = {};
  const put = (field: ShelvingField, msg: string | undefined) => {
    if (msg) out[field] = msg;
  };
  put('units', whole(draft.units, SETUP_LIMITS.units));
  put('w', inches(draft.w, SETUP_LIMITS.w, 'Enter the width'));
  put('d', inches(draft.d, SETUP_LIMITS.d, 'Enter the depth'));
  put('tiers', whole(draft.tiers, SETUP_LIMITS.tiers));
  if (draft.perTier) tierHeights(draft).forEach((h, i) => put(`tier${i + 1}`, inches(h, SETUP_LIMITS.h, 'Measure and enter it')));
  else put('clearH', inches(draft.clearH, SETUP_LIMITS.h, 'Measure and enter it'));
  if (draft.openTop) put('topH', inches(draft.topH, SETUP_LIMITS.h, 'Enter a height'));
  return out;
}

/** A code as it is compared: codes differ by more than case and spaces. */
const key = (t: BinType) => t.code.trim().toUpperCase();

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

/**
 * What stops each bin size from being used, by type id: no code, a code another size also has
 * (codes are what tell sizes apart on the shelf), or a size that is missing. Rows with nothing
 * wrong are not in the map.
 */
export function binProblems(types: ReadonlyArray<BinType>): Map<string, BinRowProblem> {
  const out = new Map<string, BinRowProblem>();
  const seen = new Map<string, number>();
  for (const t of types) if (key(t)) seen.set(key(t), (seen.get(key(t)) ?? 0) + 1);
  for (const t of types) {
    const twin = (seen.get(key(t)) ?? 0) > 1;
    const code = !key(t) ? 'Give it a code' : twin ? `Another size is also called ${key(t)}` : undefined;
    const sizes = ![t.w, t.d, t.h].every((n) => Number.isFinite(n) && n > 0);
    if (code || sizes) out.set(t.id, { ...(code ? { code } : {}), sizes, unfinished: !twin });
  }
  return out;
}

/**
 * The layout a finished setup describes: `units` identical units and these bin sizes, nothing placed.
 * Call it only for a draft that shelvingProblems has nothing to say about.
 */
export function buildRoom(name: string, draft: RoomDraft, binTypes: BinType[]): Layout {
  const shape = { w: draft.w!, d: draft.d!, tiers: tierHeights(draft).map((h) => h!), top: draft.openTop ? draft.topH! : null };
  return {
    schema: 'shelfvis',
    version: 2,
    id: uid('l-'),
    name: name.trim() || DEFAULT_LAYOUT_NAME,
    settings: { ...DEFAULT_SETTINGS },
    binTypes: binTypes.map((t) => ({ ...t, code: t.code.trim().toUpperCase(), name: t.name.trim() || t.code.trim().toUpperCase() })),
    units: Array.from({ length: draft.units }, (_, i) => makeUnit(`Unit ${i + 1}`, shape)),
    holding: [],
    lastRef: { bin: 0, item: 0 },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * The room this app was first made for, for the developer's shortcut past the setup: four units,
 * each 70 × 22 with three 17" tiers under an open top (24"), and the ReadySpace bin sizes.
 */
export function ownerRoom(name = DEFAULT_LAYOUT_NAME): Layout {
  const draft: RoomDraft = {
    units: 4, w: DEFAULT_UNIT.w, d: DEFAULT_UNIT.d, tiers: 3, clearH: 17, perTier: false, tierH: [17, 17, 17], openTop: true, topH: 24,
  };
  return buildRoom(name, draft, presetBinTypes('readyspace'));
}

/**
 * A new layout with the same room as `layout`: its units and shelves (names, codes, sizes, open
 * tops), its bin sizes (with how many are owned) and its rules. Nothing is placed, the holding
 * area is empty, and bin and item IDs start again from 1.
 */
export function emptyCopy(layout: Layout, name: string): Layout {
  return {
    schema: 'shelfvis',
    version: 2,
    id: uid('l-'),
    name,
    settings: { ...layout.settings },
    binTypes: layout.binTypes.map((t) => ({ ...t })),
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
