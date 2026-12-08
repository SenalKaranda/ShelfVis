/**
 * Sizes you can start from: two lines of front-opening stacking bins, and common shelving footprints.
 *
 * Bins: the makers' published OUTSIDE dimensions, in inches. w = across the front opening,
 * d = front to back (what Akro-Mils calls "length"), h = height. Both lines stack only on bins
 * of the same size, and neither maker publishes how far a bin sinks into the one below, so the
 * stack overlap is 0.
 *
 * Shelving: nominal width × depth only. No maker publishes the clear height between tiers (the
 * shelves adjust), so that is always measured and typed in by the owner.
 */
import type { BinType } from './types';

export interface BinPreset {
  code: string;
  name: string;
  w: number;
  d: number;
  h: number;
  color: string;
}

export interface BinPresetSet {
  id: 'readyspace' | 'akrobins';
  /** The name of the line, as its maker writes it. */
  label: string;
  bins: BinPreset[];
}

/**
 * ReadySpace stacking bins (the retail line of Akro-Mils), largest first.
 * Checked against the product listings, which give the same outside sizes as the AkroBins they
 * are moulded from (HSN210 = 30210 … HSN250 = 30250). Listing titles are in H × D × W order.
 *
 *  XS  https://www.amazon.com/ReadySpace-Extra-Small-Stackable-Plastic-Storage/dp/B0GZ6JJF54
 *  S   https://www.amazon.com/ReadySpace-Containers-Organizing-Organization-Stackable/dp/B0GZ7C4Z6R
 *  M   https://www.amazon.com/ReadySpace-Plastic-Containers-Storage-Organization/dp/B0CBQSPV4C
 *  MW  https://www.amazon.com/ReadySpace-Medium-Wide-Stackable-Plastic-Storage/dp/B0GZ71NFSR
 *  MT  https://www.amazon.com/ReadySpace-Containers-Organizing-Organization-Medium-Tall/dp/B0GZ78Y4H8
 *  L   https://www.amazon.com/ReadySpace-Plastic-Containers-Storage-Organization/dp/B0CBQQVXFD
 *  XL  https://www.amazon.com/ReadySpace-Stackable-Plastic-Storage-4-Pack/dp/B0CBQQMKZH
 *      https://www.target.com/p/readyspace-extra-large-plastic-storage-bins-stackable-organizer-black-4-pack/-/A-1010325229
 */
const READYSPACE: BinPresetSet = {
  id: 'readyspace',
  label: 'ReadySpace',
  bins: [
    { code: 'XL', name: 'ReadySpace Extra-Large', w: 16.5, d: 14.75, h: 7, color: '#2563eb' },
    { code: 'L', name: 'ReadySpace Large', w: 8.25, d: 14.75, h: 7, color: '#0891b2' },
    { code: 'MW', name: 'ReadySpace Medium-Wide', w: 11, d: 11, h: 5, color: '#7c3aed' },
    { code: 'MT', name: 'ReadySpace Medium-Tall', w: 8.25, d: 11, h: 7, color: '#db2777' },
    { code: 'M', name: 'ReadySpace Medium', w: 5.5, d: 11, h: 5, color: '#16a34a' },
    { code: 'S', name: 'ReadySpace Small', w: 4.125, d: 7.375, h: 3, color: '#ea580c' },
    { code: 'XS', name: 'ReadySpace Extra-Small', w: 4.125, d: 5.375, h: 3, color: '#ca8a04' },
  ],
};

/**
 * Akro-Mils AkroBins, by model number. The code is the model number without its "30" prefix
 * (30210 → 210), which is short enough to read on the smallest bin; the name has the whole number.
 *
 *  Line     https://akro-mils.com/products/storage-bins/akrobins-plastic-storage-bins/
 *  Catalog  https://akro-mils.com/wp-content/uploads/dlm_uploads/2024/12/Industrial-Catalog-2022-compressed.pdf
 *  30210    https://akro-mils.com/product/akrobins-plastic-storage-bin-30210/
 *  30220    https://akro-mils.com/product/akrobins-plastic-storage-bin-30220/
 *  30224    https://akro-mils.com/products/types/plastic-storage-containers/akrobins/akrobin-30224
 *  30230    https://akro-mils.com/product/akrobins-plastic-storage-bin-30230/
 *  30234    https://akro-mils.com/product/akrobins-plastic-storage-bin-30234/
 *  30235    https://akro-mils.com/product/akrobins-plastic-storage-bin-30235/
 *  30239    https://akro-mils.com/product/akrobins-plastic-storage-bin-30239/ (the page gives the width as
 *           both 8-1/8 and 8-1/4; the catalog says 8-1/4)
 *  30240    https://akro-mils.com/product/akrobins-plastic-storage-bin-30240/
 *  30250    https://akro-mils.com/product/akrobins-plastic-storage-bin-30250/
 *  30255    https://akro-mils.com/product/akrobins-plastic-storage-bin-30255/
 *  30260    https://akro-mils.com/product/akrobins-plastic-storage-bin-30260/
 *  30270    https://akro-mils.com/product/akrobins-plastic-storage-bin-30270/
 */
const AKROBINS: BinPresetSet = {
  id: 'akrobins',
  label: 'AkroBins',
  bins: [
    { code: '210', name: 'AkroBin 30210', w: 4.125, d: 5.375, h: 3, color: '#ca8a04' },
    { code: '220', name: 'AkroBin 30220', w: 4.125, d: 7.375, h: 3, color: '#ea580c' },
    { code: '224', name: 'AkroBin 30224', w: 4.125, d: 10.875, h: 4, color: '#dc2626' },
    { code: '230', name: 'AkroBin 30230', w: 5.5, d: 10.875, h: 5, color: '#16a34a' },
    { code: '234', name: 'AkroBin 30234', w: 5.5, d: 14.75, h: 5, color: '#65a30d' },
    { code: '235', name: 'AkroBin 30235', w: 11, d: 10.875, h: 5, color: '#7c3aed' },
    { code: '239', name: 'AkroBin 30239', w: 8.25, d: 10.875, h: 7, color: '#db2777' },
    { code: '240', name: 'AkroBin 30240', w: 8.25, d: 14.75, h: 7, color: '#0891b2' },
    { code: '250', name: 'AkroBin 30250', w: 16.5, d: 14.75, h: 7, color: '#2563eb' },
    { code: '255', name: 'AkroBin 30255', w: 16.5, d: 10.875, h: 5, color: '#0d9488' },
    { code: '260', name: 'AkroBin 30260', w: 11, d: 18, h: 10, color: '#9333ea' },
    { code: '270', name: 'AkroBin 30270', w: 16.5, d: 18, h: 11, color: '#475569' },
  ],
};

export const BIN_PRESETS: readonly BinPresetSet[] = [READYSPACE, AKROBINS];

/**
 * The id of the bin type made from a preset. It is the same every time, which is how a list of
 * bin sizes knows the preset is already in it. No two presets share one.
 */
export const presetTypeId = (preset: BinPreset): string => 'bt-' + preset.code.toLowerCase();

/** The bin types of a preset set, ready to go into a layout: nothing owned, no stack overlap. */
export function presetBinTypes(id: BinPresetSet['id']): BinType[] {
  const set = BIN_PRESETS.find((s) => s.id === id)!;
  return set.bins.map((b) => ({ id: presetTypeId(b), ...b, overlap: 0, owned: null }));
}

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
