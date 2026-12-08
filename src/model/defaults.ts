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

/** One unit: an open top plus `tiers` shelves, listed top → bottom. */
function makeUnit(name: string, tiers = 3, w = 70, d = 22, h = 17, topH = 24): Unit {
  const shelves: Shelf[] = [makeShelf('Top', 'TOP', w, d, topH, true)];
  for (let i = tiers; i >= 1; i--) shelves.push(makeShelf(`Tier ${i}`, `T${i}`, w, d, h));
  return { id: uid('u-'), name, shelves };
}

/**
 * What a new visitor, and "New blank layout", start with: one unit of three tiers
 * under an open top, and nothing on it. More units are added in Rack setup.
 */
export function defaultLayout(name = 'My storage room'): Layout {
  return {
    schema: 'shelfvis',
    version: 2,
    id: uid('l-'),
    name,
    settings: { ...DEFAULT_SETTINGS },
    binTypes: defaultBinTypes(),
    units: [makeUnit('Unit 1')],
    holding: [],
    lastRef: { bin: 0, item: 0 },
    updatedAt: new Date().toISOString(),
  };
}
