/** Helpers shared by the unit tests. Nothing in the app imports this. */
import { defaultLayout } from './defaults';
import { parseLayout } from './io';
import { addUnit } from './ops';
import { buildRoom } from './setup';
import { sized } from './sized';
import type { BinType, Layout, SizedLayout } from './types';

/**
 * Seven bin sizes in round numbers (w, d, h), so the sums in the rule tests can be done in your
 * head. They are test data, with ids of their own: what the app really has is in catalog.ts and
 * bins.ts, which have their own tests.
 */
const ROUND_SIZES: Array<[code: string, w: number, d: number, h: number, color: string]> = [
  ['XL', 16.5, 14.75, 7, '#2563eb'],
  ['L', 8, 14, 7, '#0891b2'],
  ['MW', 11, 11, 5, '#7c3aed'],
  ['MT', 11, 7, 8, '#db2777'],
  ['M', 5.5, 11, 5, '#16a34a'],
  ['S', 4, 7, 3, '#ea580c'],
  ['XS', 4, 5, 3, '#ca8a04'],
];

/** The round sizes as bin types: ids bt-xl … bt-xs, nothing owned, no stack overlap. */
const roundTypes = (): BinType[] =>
  ROUND_SIZES.map(([code, w, d, h, color]) => ({ id: 'bt-' + code.toLowerCase(), group: 'mine', code, name: `${code} Stacking Bin`, w, d, h, overlap: 0, owned: null, color }));

/** A new layout (one unit, 70 × 22: three 17" tiers under an open top) seen with the seven round sizes above. */
export function testRoom(name?: string): SizedLayout {
  return sized(defaultLayout(name), roundTypes());
}

/** An empty room of four identical units (Unit 1 … Unit 4), each three tiers under an open top, with the round bin sizes. */
export function fourUnits(): SizedLayout {
  let layout = testRoom();
  while (layout.units.length < 4) layout = addUnit(layout);
  return layout;
}

/**
 * A room as the setup makes it, for tests that want more than one unit: four units of 70 × 22,
 * each an open top (24") over three 17" tiers, nothing placed, no sizes beside it.
 */
export function garageRoom(name = 'Garage'): Layout {
  return buildRoom(name, { units: 4, w: 70, d: 22, tiers: 3, clearH: 17, perTier: false, tierH: [17, 17, 17], openTop: true, topH: 24 });
}

/**
 * A layout file read back, seen with the sizes the file itself carries (as Custom bins would be):
 * what importing it into an empty browser gives.
 */
export function reopen(text: string, opts?: Parameters<typeof parseLayout>[1]): SizedLayout {
  const { layout, types } = parseLayout(text, opts);
  return sized(layout, types.map(({ was: _was, ...t }) => ({ ...t, group: 'mine' })));
}

/** A minimal in-memory localStorage for a test; returns what it holds. `failWrites` / `failReads` make those calls throw. */
export function fakeStorage(opts: { failWrites?: boolean; failReads?: boolean } = {}): Map<string, string> {
  const data = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => {
      if (opts.failReads) throw new Error('blocked');
      return data.has(k) ? data.get(k)! : null;
    },
    setItem: (k: string, v: string) => {
      if (opts.failWrites) throw new Error('blocked');
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
  return data;
}
