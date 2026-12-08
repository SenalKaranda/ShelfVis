/** Helpers shared by the unit tests. Nothing in the app imports this. */
import { defaultLayout } from './defaults';
import { addUnit } from './ops';
import type { Layout } from './types';

/** An empty room of four identical units (Unit 1 … Unit 4), each three tiers under an open top. */
export function fourUnits(): Layout {
  let layout = defaultLayout();
  while (layout.units.length < 4) layout = addUnit(layout);
  return layout;
}
