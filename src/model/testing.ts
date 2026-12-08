/** Helpers shared by the unit tests. Nothing in the app imports this. */
import { defaultLayout } from './defaults';
import { addUnit } from './ops';
import type { Layout } from './types';

/**
 * Bin sizes (w, d, h) in round numbers, so the sums in the rule tests can be done in your head.
 * They are test data: what the app really starts with is in presets.ts, and has its own tests.
 */
const ROUND_SIZES: Record<string, [number, number, number]> = {
  XL: [16.5, 14.75, 7],
  L: [8, 14, 7],
  MW: [11, 11, 5],
  MT: [11, 7, 8],
  M: [5.5, 11, 5],
  S: [4, 7, 3],
  XS: [4, 5, 3],
};

/** A new layout (one unit, 70 × 22: three 17" tiers under an open top) whose seven bin types have the round sizes above. */
export function testRoom(name?: string): Layout {
  const layout = defaultLayout(name);
  return {
    ...layout,
    binTypes: layout.binTypes.map((t) => {
      const [w, d, h] = ROUND_SIZES[t.code];
      return { ...t, w, d, h };
    }),
  };
}

/** An empty room of four identical units (Unit 1 … Unit 4), each three tiers under an open top, with the round bin sizes. */
export function fourUnits(): Layout {
  let layout = testRoom();
  while (layout.units.length < 4) layout = addUnit(layout);
  return layout;
}
