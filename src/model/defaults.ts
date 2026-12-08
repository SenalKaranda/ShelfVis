import { presetBinTypes } from './presets';
import type { BinType, Layout, Settings, Shelf, Unit } from './types';

export function uid(prefix = ''): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return prefix + c.randomUUID().slice(0, 13).replace('-', '');
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** Swatches offered for bins and custom items, with the name read out for each. */
export const PALETTE: ReadonlyArray<{ hex: string; name: string }> = [
  { hex: '#2563eb', name: 'Blue' },
  { hex: '#0891b2', name: 'Cyan' },
  { hex: '#7c3aed', name: 'Violet' },
  { hex: '#db2777', name: 'Pink' },
  { hex: '#16a34a', name: 'Green' },
  { hex: '#ea580c', name: 'Orange' },
  { hex: '#ca8a04', name: 'Mustard' },
  { hex: '#dc2626', name: 'Red' },
  { hex: '#475569', name: 'Slate' },
  { hex: '#0d9488', name: 'Teal' },
  { hex: '#9333ea', name: 'Purple' },
  { hex: '#65a30d', name: 'Lime' },
];

/** What a new room is called until its owner names it. */
export const DEFAULT_LAYOUT_NAME = 'My storage room';

/** What to show for a layout whose name was left blank. */
export function layoutName(l: { name: string }): string {
  return l.name.trim() || 'Untitled layout';
}

/**
 * Rules a new layout starts with: neighbours may touch and stacks may fill the
 * whole clear height. Layouts that already exist keep whatever they were saved with.
 */
export const DEFAULT_SETTINGS: Settings = { gap: 0, headroom: 0, snap: 0.25, codes: 'id+position' };

/** Permanent IDs as shown: B-001 for the first bin, I-001 for the first custom item. */
export const binRef = (n: number) => `B-${String(n).padStart(3, '0')}`;
export const itemRef = (n: number) => `I-${String(n).padStart(3, '0')}`;

/** What a layout starts with unless its owner picks something else: the ReadySpace sizes. Editable in the app. */
const defaultBinTypes = (): BinType[] => presetBinTypes('readyspace');

export function makeShelf(name: string, code: string, w: number, d: number, h: number, open = false): Shelf {
  return { id: uid('s-'), name, code, w, d, h, open, columns: [] };
}

/** The shelves of one unit, as its owner describes them. */
export interface UnitShape {
  w: number;
  d: number;
  /** Clear height of each tier, from Tier 1 (the bottom) up. */
  tiers: number[];
  /** How high things may be stacked on top of the unit; null when nothing is kept up there. */
  top: number | null;
}

/** One unit: its tiers, under an open top if it has one. Shelves are listed top → bottom. */
export function makeUnit(name: string, shape: UnitShape): Unit {
  const shelves: Shelf[] = shape.top === null ? [] : [makeShelf('Top', 'TOP', shape.w, shape.d, shape.top, true)];
  for (let i = shape.tiers.length; i >= 1; i--) shelves.push(makeShelf(`Tier ${i}`, `T${i}`, shape.w, shape.d, shape.tiers[i - 1]));
  return { id: uid('u-'), name, shelves };
}

/** The unit a layout gets when nobody said what theirs is like: 70 × 22, three 17" tiers under an open top. */
export const DEFAULT_UNIT: UnitShape = { w: 70, d: 22, tiers: [17, 17, 17], top: 24 };

/**
 * A layout nobody set up: one unit of three tiers under an open top, the ReadySpace bin sizes,
 * and nothing placed. It is what the app falls back on (saved data that cannot be read, the last
 * layout deleted); a new visitor describes their own room in the setup instead (see setup.ts).
 */
export function defaultLayout(name = DEFAULT_LAYOUT_NAME): Layout {
  return {
    schema: 'shelfvis',
    version: 2,
    id: uid('l-'),
    name,
    settings: { ...DEFAULT_SETTINGS },
    binTypes: defaultBinTypes(),
    units: [makeUnit('Unit 1', DEFAULT_UNIT)],
    holding: [],
    lastRef: { bin: 0, item: 0 },
    updatedAt: new Date().toISOString(),
  };
}
