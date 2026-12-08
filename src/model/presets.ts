/**
 * Shelving you can start from: common footprints, nominal width × depth only. No maker publishes
 * the clear height between tiers (the shelves adjust), so that is always measured and typed in by
 * the owner. (Bin sizes that are built in are in catalog.ts.)
 */
import type { Units } from './units';

export interface ShelvingPreset {
  id: string;
  kind: 'wire' | 'garage';
  /** The whole name, e.g. "Wire shelving 48 × 24". */
  name: string;
  /** Nominal shelf width and depth, as on the box. */
  w: number;
  d: number;
}

const shelving = (kind: ShelvingPreset['kind'], w: number, d: number): ShelvingPreset => ({
  id: `${kind}-${w}x${d}`,
  kind,
  name: `${kind === 'wire' ? 'Wire shelving' : 'Steel garage shelving'} ${w} × ${d}`,
  w,
  d,
});

/**
 * Common shelving footprints. These are the nominal sizes the units are sold by: the real shelf
 * is a little off (Metro: about 1/4" shorter and 1/4" deeper), and the posts take some of the width.
 *
 *  Wire 36 × 14    https://www.homedepot.com/p/HDX-Chrome-4-Tier-Steel-Wire-Storage-Shelving-Unit-36-in-W-x-54-in-H-x-14-in-D-T14365404001/315119847
 *  Wire 36 × 18    https://www.uline.com/Product/Detail/H-3181C/Wire-Shelving-Additional-Shelves/Additional-Chrome-Wire-Shelves-36-x-18
 *  Wire 48 × 18    https://www.homedepot.com/p/312468432?store=3314
 *  Wire 48 × 24    https://www.uline.com/Product/Detail/H-2946-72/Wire-Shelving/Adjustable-Open-Wire-Shelving-Unit-48-x-24-x-72
 *  Wire 60 × 24, 72 × 24   https://metro.com/content/catalog/2019-Food-Service-Catalog.pdf
 *  Garage 48 × 24  https://www.homedepot.com/p/HDX-5-Tier-Steel-Garage-Storage-Shelving-Unit-in-Black-48-in-W-x-72-in-H-x-24-in-D-MDR482472L5-B/339775480
 *  Garage 42 × 18  https://www.homedepot.com/p/HDX-5-Tier-Steel-Garage-Storage-Shelving-Unit-in-Silver-Vein-42-in-W-x-72-in-H-x-18-in-D-URHD421872L5-SV/330435912
 */
export const SHELVING_PRESETS: readonly ShelvingPreset[] = [
  shelving('wire', 36, 14),
  shelving('wire', 36, 18),
  shelving('wire', 48, 18),
  shelving('wire', 48, 24),
  shelving('wire', 60, 24),
  shelving('wire', 72, 24),
  shelving('garage', 48, 24),
  shelving('garage', 42, 18),
];

/** A preset's size in whole centimetres, "122 × 61": it is a nominal size, so tenths would claim too much. */
export const presetCm = (p: ShelvingPreset): string => `${Math.round(p.w * 2.54)} × ${Math.round(p.d * 2.54)}`;

/**
 * What a preset is called in each unit. The name is the product's, which is sold by its size in
 * inches everywhere; someone who measures in centimetres is told what that comes to:
 * "Wire shelving 48 × 24 in (122 × 61 cm)".
 */
export const presetLabel = (p: ShelvingPreset, units: Units): string => (units === 'cm' ? `${p.name} in (${presetCm(p)} cm)` : p.name);
