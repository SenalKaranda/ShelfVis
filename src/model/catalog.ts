/**
 * The built-in catalog: two lines of front-opening stacking bins whose sizes every layout can use
 * without anyone typing them in. Nothing here can be edited in the app; a bin that differs from
 * its listing is copied to Custom bins and corrected there (bins.ts).
 *
 * Sizes are the makers' published OUTSIDE dimensions, in inches. w = across the front opening,
 * d = front to back (what Akro-Mils calls "length"), h = height. Both lines stack only on bins
 * of the same size, and neither maker publishes how far a bin sinks into the one below, so the
 * stack overlap is 0.
 *
 * Every entry has an id that never changes ("rs-xl", "akro-30210"): layouts and files refer to a
 * catalog size by it.
 */
import type { BinGroup } from './types';

export interface CatalogBin {
  id: string;
  code: string;
  name: string;
  w: number;
  d: number;
  h: number;
  color: string;
  /** The code this size had before, if it changed: data saved with it still means this size. */
  oldCode?: string;
}

export interface CatalogLine {
  id: Exclude<BinGroup, 'mine'>;
  /** The name of the line, as its maker writes it. */
  label: string;
  bins: readonly CatalogBin[];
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
const READYSPACE: CatalogLine = {
  id: 'readyspace',
  label: 'ReadySpace',
  bins: [
    { id: 'rs-xl', code: 'XL', name: 'ReadySpace Extra-Large', w: 16.5, d: 14.75, h: 7, color: '#2563eb' },
    { id: 'rs-l', code: 'L', name: 'ReadySpace Large', w: 8.25, d: 14.75, h: 7, color: '#0891b2' },
    { id: 'rs-mw', code: 'MW', name: 'ReadySpace Medium-Wide', w: 11, d: 11, h: 5, color: '#7c3aed' },
    { id: 'rs-mt', code: 'MT', name: 'ReadySpace Medium-Tall', w: 8.25, d: 11, h: 7, color: '#db2777' },
    { id: 'rs-m', code: 'M', name: 'ReadySpace Medium', w: 5.5, d: 11, h: 5, color: '#16a34a' },
    { id: 'rs-s', code: 'S', name: 'ReadySpace Small', w: 4.125, d: 7.375, h: 3, color: '#ea580c' },
    { id: 'rs-xs', code: 'XS', name: 'ReadySpace Extra-Small', w: 4.125, d: 5.375, h: 3, color: '#ca8a04' },
  ],
};

/**
 * Akro-Mils AkroBins, by model number. The code is the whole model number (30210), as it is
 * printed on the bin and in every catalog. Until it was, the code was the number without its
 * "30" (210): `oldCode` keeps that, so a size saved with it is still known as this one.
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
const AKROBINS: CatalogLine = {
  id: 'akrobins',
  label: 'AkroBins',
  bins: [
    { id: 'akro-30210', code: '30210', oldCode: '210', name: 'AkroBin 30210', w: 4.125, d: 5.375, h: 3, color: '#ca8a04' },
    { id: 'akro-30220', code: '30220', oldCode: '220', name: 'AkroBin 30220', w: 4.125, d: 7.375, h: 3, color: '#ea580c' },
    { id: 'akro-30224', code: '30224', oldCode: '224', name: 'AkroBin 30224', w: 4.125, d: 10.875, h: 4, color: '#dc2626' },
    { id: 'akro-30230', code: '30230', oldCode: '230', name: 'AkroBin 30230', w: 5.5, d: 10.875, h: 5, color: '#16a34a' },
    { id: 'akro-30234', code: '30234', oldCode: '234', name: 'AkroBin 30234', w: 5.5, d: 14.75, h: 5, color: '#65a30d' },
    { id: 'akro-30235', code: '30235', oldCode: '235', name: 'AkroBin 30235', w: 11, d: 10.875, h: 5, color: '#7c3aed' },
    { id: 'akro-30239', code: '30239', oldCode: '239', name: 'AkroBin 30239', w: 8.25, d: 10.875, h: 7, color: '#db2777' },
    { id: 'akro-30240', code: '30240', oldCode: '240', name: 'AkroBin 30240', w: 8.25, d: 14.75, h: 7, color: '#0891b2' },
    { id: 'akro-30250', code: '30250', oldCode: '250', name: 'AkroBin 30250', w: 16.5, d: 14.75, h: 7, color: '#2563eb' },
    { id: 'akro-30255', code: '30255', oldCode: '255', name: 'AkroBin 30255', w: 16.5, d: 10.875, h: 5, color: '#0d9488' },
    { id: 'akro-30260', code: '30260', oldCode: '260', name: 'AkroBin 30260', w: 11, d: 18, h: 10, color: '#9333ea' },
    { id: 'akro-30270', code: '30270', oldCode: '270', name: 'AkroBin 30270', w: 16.5, d: 18, h: 11, color: '#475569' },
  ],
};

export const CATALOG: readonly CatalogLine[] = [READYSPACE, AKROBINS];

/** The groups a bin size can be in, in the order they are shown: the catalog lines, then the owner's own sizes. */
export const BIN_GROUPS: ReadonlyArray<{ id: BinGroup; label: string }> = [...CATALOG.map((l) => ({ id: l.id, label: l.label })), { id: 'mine', label: 'Custom bins' }];

export const groupLabel = (group: BinGroup): string => BIN_GROUPS.find((g) => g.id === group)!.label;

/** The same in a word, for a line that is already about a bin: "Custom", "ReadySpace". */
export const groupTag = (group: BinGroup): string => (group === 'mine' ? 'Custom' : groupLabel(group));

const BY_ID = new Map(CATALOG.flatMap((line) => line.bins.map((bin) => [bin.id, { line, bin }] as const)));

/** The catalog entry with this id, and the line it is in; undefined for any other id. */
export const catalogEntry = (id: string): { line: CatalogLine; bin: CatalogBin } | undefined => BY_ID.get(id);

export const isCatalogId = (id: string): boolean => BY_ID.has(id);

/** The lines that have a size with this code ("XL" → ReadySpace). Codes are compared without case or spaces around them. */
export function catalogLinesWithCode(code: string): CatalogLine[] {
  const key = code.trim().toUpperCase();
  return key ? CATALOG.filter((line) => line.bins.some((b) => b.code === key)) : [];
}

/**
 * Before the catalog was built in, every layout carried its own copy of the ReadySpace sizes
 * under these ids. A layout older than version 3 that still has one, under its own code, means
 * the catalog entry (see migrate.ts).
 */
export const LEGACY_READYSPACE: Readonly<Record<string, string>> = {
  'bt-xl': 'rs-xl', 'bt-l': 'rs-l', 'bt-mw': 'rs-mw', 'bt-mt': 'rs-mt', 'bt-m': 'rs-m', 'bt-s': 'rs-s', 'bt-xs': 'rs-xs',
};

/**
 * Who ShelfVis is not: said wherever the makers' names are shown. The names are read from the
 * catalog, so a line added to it is named here too. It says nothing about who owns which name.
 */
export const AFFILIATION =
  'ShelfVis is an independent tool, not affiliated with or endorsed by any of the makers named in it. ' +
  `Brand and product names (${CATALOG.map((line) => line.label).join(', ')}) belong to their owners. ` +
  'Sizes come from the makers’ published specifications; measure before you buy.';
