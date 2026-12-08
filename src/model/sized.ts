/**
 * Putting the bin sizes beside a layout, and taking them away again.
 *
 * A layout is saved without sizes (types.ts). The rules need them, so the layout that is open is
 * handed around as a SizedLayout: the same layout with `binTypes` pointing at the one shared list
 * (bins.ts). Nothing here copies a size, and what goes back into the store or a file is always
 * the bare layout.
 */
import type { BinType, Layout, SizedLayout } from './types';

/** The bare layout each sized one was made from (or was stripped to), so going back and forth keeps object identity. */
const origin = new WeakMap<object, Layout>();

/** The layout without sizes: what is saved and kept in the undo history. */
export function bare(layout: Layout | SizedLayout): Layout {
  const known = origin.get(layout);
  if (known) return known;
  if (!('binTypes' in layout)) return layout;
  const { binTypes: _sizes, ...rest } = layout;
  origin.set(layout, rest);
  return rest;
}

/** The layout with the bin sizes in force beside it. */
export function sized(layout: Layout | SizedLayout, binTypes: ReadonlyArray<BinType>): SizedLayout {
  const base = bare(layout);
  const out: SizedLayout = { ...base, binTypes };
  origin.set(out, base);
  return out;
}
