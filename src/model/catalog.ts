/**
 * The built-in catalog: lines of bins and boxes whose sizes every layout can use without anyone
 * typing them in. Nothing here can be edited in the app; a bin that differs from its listing is
 * copied to Custom bins and corrected there (bins.ts).
 *
 * Sizes are the makers' published OUTSIDE dimensions, in inches, with the lid on where there is
 * one. No maker publishes how far a bin sinks into the one below, so the stack overlap is 0.
 *
 *  - Front-opening bins (ReadySpace, AkroBins): w = across the front opening, d = front to back
 *    (what Akro-Mils calls "length"), h = height. They stack only on bins of the same size.
 *  - Lidded boxes (IKEA SAMLA, Sterilite): w = the long side, which goes across the front unless
 *    the box is turned on the shelf; d = the short side; h = height including the lid. Sizes the
 *    maker says take the same lid are in one lid group (`lid`), and may be stacked on each other
 *    in a layout that allows it.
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
  /**
   * Its lid group: the sizes with the same value take the same lid, in the maker's own words (see
   * the comment on the line). Absent where the maker says nothing of the kind.
   */
  lid?: string;
  /** The series it belongs to within its line, where the line has several ("Storage Box"). */
  series?: string;
}

export interface CatalogLine {
  id: Exclude<BinGroup, 'mine'>;
  /** The name of the line, as its maker writes it. */
  label: string;
  /** The bins open at the front: turned on the shelf, the opening faces the side. */
  frontOpening: boolean;
  /** Boxes with a lid on top (and sizes that include it). */
  lidded: boolean;
  bins: readonly CatalogBin[];
}

/**
 * ReadySpace stacking bins (the retail line of Akro-Mils), largest first. Akro-Mils publishes no
 * sizes of its own for ReadySpace (its site has no ReadySpace page), so each size is the maker's
 * published outside size for the AkroBin it matches, read on akro-mils.com (see AKROBINS below):
 *
 *  XL = 30250   L = 30240   MW = 30235   MT = 30239   M = 30230   S = 30220   XS = 30210
 *
 * The retail listings round: they give 11" deep for the M, MW and MT, which Akro-Mils makes
 * 10-7/8" (and 14.8 × 8 × 7 for the L, which is 14-3/4 × 8-1/4 × 7). Their titles are in
 * H × D × W order.
 *
 *  XS  https://www.amazon.com/ReadySpace-Extra-Small-Stackable-Plastic-Storage/dp/B0GZ6JJF54
 *  S   https://www.amazon.com/ReadySpace-Containers-Organizing-Organization-Stackable/dp/B0GZ7C4Z6R
 *  M   https://www.amazon.com/ReadySpace-Plastic-Containers-Storage-Organization/dp/B0CBQSPV4C
 *  MW  https://www.amazon.com/ReadySpace-Medium-Wide-Stackable-Plastic-Storage/dp/B0GZ71NFSR
 *  MT  https://www.amazon.com/ReadySpace-Containers-Organizing-Organization-Medium-Tall/dp/B0GZ78Y4H8
 *  L   https://www.amazon.com/ReadySpace-Plastic-Containers-Storage-Organization/dp/B0CBQQVXFD
 *      https://www.amazon.com/Akro-Mils-ReadySpace-Stackable-Plastic-Storage/dp/B0CBQSTZSL (14.8 × 8 × 7)
 *  XL  https://www.amazon.com/ReadySpace-Stackable-Plastic-Storage-4-Pack/dp/B0CBQQMKZH
 *      https://www.target.com/p/readyspace-extra-large-plastic-storage-bins-stackable-organizer-black-4-pack/-/A-1010325229
 */
const READYSPACE: CatalogLine = {
  id: 'readyspace',
  label: 'ReadySpace',
  frontOpening: true,
  lidded: false,
  bins: [
    { id: 'rs-xl', code: 'XL', name: 'ReadySpace Extra-Large', w: 16.5, d: 14.75, h: 7, color: '#2563eb' },
    { id: 'rs-l', code: 'L', name: 'ReadySpace Large', w: 8.25, d: 14.75, h: 7, color: '#0891b2' },
    { id: 'rs-mw', code: 'MW', name: 'ReadySpace Medium-Wide', w: 11, d: 10.875, h: 5, color: '#7c3aed' },
    { id: 'rs-mt', code: 'MT', name: 'ReadySpace Medium-Tall', w: 8.25, d: 10.875, h: 7, color: '#db2777' },
    { id: 'rs-m', code: 'M', name: 'ReadySpace Medium', w: 5.5, d: 10.875, h: 5, color: '#16a34a' },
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
  frontOpening: true,
  lidded: false,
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

/**
 * IKEA SAMLA, clear box with lid: all eight sizes of the US range, in the order IKEA lists them.
 * Read on ikea.com/us on 8 Dec 2026. The code is the size in litres, which is how IKEA names the
 * boxes outside the US (ikea.com/gb: "SAMLA box with lid, transparent, 39x28x28 cm/22 l"), with an
 * S before it so that it is not taken for another maker's litre size.
 *
 * How the numbers were taken. Each "box with lid" page gives a size under Measurements, and under
 * Packaging the two things it is made of, each with its own size: the box, and the lid. The lid is
 * a little larger than the box it sits on, and is not counted in the height above. So, for the
 * outside size with the lid on:
 *   w, d = the larger of the page's own figure and the lid's, for each side;
 *   h    = the box's height plus the lid's.
 * (The 1 l is the exception: it is sold as one piece, and IKEA gives one size for box and lid.)
 * This is on purpose, and the owner's choice: IKEA's headline height leaves the lid out, but the
 * lid is on when a box stands on a shelf, and what goes on top stands on the lid. Do not change
 * these heights to IKEA's headline figure.
 *
 *  S1L    0.3 gal  5 1/2 x 7 x 4, box with lid, pack of 2
 *         https://www.ikea.com/us/en/p/samla-box-with-lid-clear-80630608/
 *  S5L    1 gal    11 x 7 3/4 x 5 1/2; box 11 x 7 1/2 x 5 1/2, lid 11 x 7 3/4 x 1/2
 *         https://www.ikea.com/us/en/p/samla-box-with-lid-clear-s09440839/
 *  S11L   3 gal    15 1/4 x 11 x 5 1/2; box the same, lid 15 1/2 x 11 1/4 x 1/2
 *         https://www.ikea.com/us/en/p/samla-box-with-lid-clear-s69440836/
 *  S22L   6 gal    15 1/4 x 11 x 11; box the same, lid 15 1/2 x 11 1/4 x 1/2
 *         https://www.ikea.com/us/en/p/samla-box-with-lid-clear-s69440822/
 *  S45L   12 gal   22 1/2 x 15 1/4 x 11; box 22 x 15 1/4 x 11, lid 22 1/4 x 15 1/2 x 3/4
 *         https://www.ikea.com/us/en/p/samla-box-with-lid-clear-s69440761/
 *  S65L   17 gal   22 1/2 x 15 1/4 x 16 1/2; box 22 x 15 1/4 x 16 1/2, lid 22 1/4 x 15 1/2 x 3/4
 *         https://www.ikea.com/us/en/p/samla-box-with-lid-clear-s99440774/
 *  S55L   15 gal   31 x 22 1/2 x 7; box 30 3/4 x 22 x 7, lid 31 x 22 1/4 x 1
 *         https://www.ikea.com/us/en/p/samla-box-with-lid-clear-s39440814/
 *  S130L  34 gal   31 x 22 1/2 x 17; box 30 3/4 x 22 x 17, lid 31 x 22 1/4 x 1
 *         https://www.ikea.com/us/en/p/samla-box-with-lid-clear-s29440819/
 *
 * Lid groups, from the lids' own pages (the 1 l and 5 l lids fit one size each, so they have none):
 *  11 l + 22 l   "Fits all 3 and 6 gallon boxes in the SAMLA series"
 *                https://www.ikea.com/us/en/p/samla-lid-for-box-3-6-gallon-clear-90455086/
 *  45 l + 65 l   "Fits all 12 and 17 gallon boxes in the SAMLA series"
 *                https://www.ikea.com/us/en/p/samla-lid-for-box-12-17-gallon-clear-70455087/
 *  55 l + 130 l  "SAMLA lid for box, 15&34 gallon", the lid both box pages list
 *                https://www.ikea.com/us/en/p/samla-lid-for-box-15-34-gallon-clear-30455089/
 */
const SAMLA: CatalogLine = {
  id: 'samla',
  label: 'IKEA SAMLA',
  frontOpening: false,
  lidded: true,
  bins: [
    { id: 'samla-1l', code: 'S1L', name: 'SAMLA 1 l / 0.3 gal', w: 7, d: 5.5, h: 4, color: '#ca8a04' },
    { id: 'samla-5l', code: 'S5L', name: 'SAMLA 5 l / 1 gal', w: 11, d: 7.75, h: 6, color: '#ea580c' },
    { id: 'samla-11l', code: 'S11L', name: 'SAMLA 11 l / 3 gal', w: 15.5, d: 11.25, h: 6, color: '#16a34a', lid: 'samla-11-22' },
    { id: 'samla-22l', code: 'S22L', name: 'SAMLA 22 l / 6 gal', w: 15.5, d: 11.25, h: 11.5, color: '#0d9488', lid: 'samla-11-22' },
    { id: 'samla-45l', code: 'S45L', name: 'SAMLA 45 l / 12 gal', w: 22.5, d: 15.5, h: 11.75, color: '#2563eb', lid: 'samla-45-65' },
    { id: 'samla-65l', code: 'S65L', name: 'SAMLA 65 l / 17 gal', w: 22.5, d: 15.5, h: 17.25, color: '#7c3aed', lid: 'samla-45-65' },
    { id: 'samla-55l', code: 'S55L', name: 'SAMLA 55 l / 15 gal', w: 31, d: 22.5, h: 8, color: '#db2777', lid: 'samla-55-130' },
    { id: 'samla-130l', code: 'S130L', name: 'SAMLA 130 l / 34 gal', w: 31, d: 22.5, h: 18, color: '#475569', lid: 'samla-55-130' },
  ],
};

/**
 * Sterilite clear boxes: three series, sixteen sizes, each read on its own page of sterilite.com on
 * 8 Dec 2026. The code is the model number, as printed on the label. The size is the page's
 * "Exterior" / "Outside Dimensions" figure for the box as it is sold, with its lid; Sterilite
 * gives the long side first.
 *
 * Storage Box (42xx): clear base, snap-on lid.
 *  4242  6 Qt   13 5/8 x 8 x 4 5/8        https://www.sterilite.com/product/6-qt-storage-box-2/
 *  4243  12 Qt  16 1/2 x 11 1/4 x 5 3/8   https://www.sterilite.com/product/12-qt-storage-box/
 *  4244  20 Qt  16 1/2 x 11 1/4 x 9       https://www.sterilite.com/product/20-qt-storage-box-2/
 *  4246  28 Qt  23 1/8 x 16 5/8 x 5 7/8   https://www.sterilite.com/product/28-qt-storage-box/
 *  4248  58 Qt  23 1/8 x 16 5/8 x 12      https://www.sterilite.com/product/58-qt-storage-box/
 *  4260  41 Qt  29 3/8 x 18 x 6           https://www.sterilite.com/product/41-qt-storage-box/
 *  4265  90 Qt  29 3/8 x 18 x 13 5/8      https://www.sterilite.com/product/90-qt-storage-box/
 *  Lid groups, as each page of the pair says: "The 12 Qt and 20 Qt bins use the same size lid,
 *  allowing both sizes to be stacked in same footprint"; the same sentence for "28 Qt and 58 Qt"
 *  and for "41 Qt and 90 Qt". The 6 Qt page says nothing of the kind.
 *
 * ClearView Latch (17xx): clear base and lid, latches. Chosen over the Latch Box (27xx), which is
 * also on sterilite.com: the 27xx pages call theirs "the Brightroom … Clear Latching Storage Bin"
 * (Brightroom is Target's own brand) and have a 7 Qt where this line has the 6 Qt; the ClearView
 * boxes are sold under Sterilite's own name (homedepot.com lists the 6, 27 and 32 Qt by it).
 *  1751  6 Qt   14 1/8 x 7 3/4 x 4 7/8    https://www.sterilite.com/product/6-qt-clearview-latch-box/
 *  1753  15 Qt  17 x 11 1/8 x 6 1/2       https://www.sterilite.com/product/15-qt-clearview-latch-box/
 *  1763  27 Qt  17 x 11 1/8 x 12 3/4      https://www.sterilite.com/product/27-qt-clearview-latch-box/
 *  1755  32 Qt  23 5/8 x 16 3/8 x 6 1/2   https://www.sterilite.com/product/32-qt-clearview-latch-box/
 *  1757  66 Qt  23 5/8 x 16 3/8 x 13 1/4  https://www.sterilite.com/product/66-qt-clearview-latch-box/
 *  Lid groups, as each page of the pair says: "15 Qt and 27 Qt bins share lids, so shallow and
 *  deep bins stack in the same footprint"; the same for "32 Qt and 66 Qt". Nothing for the 6 Qt.
 *
 * Gasket Box (393x): clear base and lid, gasket, latches. No page of the four names another size
 * that takes its lid, so none has a lid group.
 *  3932  19 Qt  15 x 11 7/8 x 10 5/8      https://www.sterilite.com/product/19-qt-gasket-box/
 *  3933  34 Qt  17 3/4 x 14 3/4 x 11 5/8  https://www.sterilite.com/product/34-qt-gasket-box/
 *  3934  54 Qt  23 1/8 x 15 5/8 x 13      https://www.sterilite.com/product/54-qt-gasket-box/
 *  3938  80 Qt  26 1/8 x 19 3/8 x 13      https://www.sterilite.com/product/80-qt-gasket-box/
 */
const STORAGE_BOX = 'Storage Box';
const CLEARVIEW = 'ClearView Latch';
const GASKET = 'Gasket Box';
const STERILITE: CatalogLine = {
  id: 'sterilite',
  label: 'Sterilite',
  frontOpening: false,
  lidded: true,
  bins: [
    { id: 'sterilite-4242', code: '4242', series: STORAGE_BOX, name: 'Sterilite 6 Qt Storage Box', w: 13.625, d: 8, h: 4.625, color: '#ca8a04' },
    { id: 'sterilite-4243', code: '4243', series: STORAGE_BOX, name: 'Sterilite 12 Qt Storage Box', w: 16.5, d: 11.25, h: 5.375, color: '#16a34a', lid: 'sterilite-4243-4244' },
    { id: 'sterilite-4244', code: '4244', series: STORAGE_BOX, name: 'Sterilite 20 Qt Storage Box', w: 16.5, d: 11.25, h: 9, color: '#0d9488', lid: 'sterilite-4243-4244' },
    { id: 'sterilite-4246', code: '4246', series: STORAGE_BOX, name: 'Sterilite 28 Qt Storage Box', w: 23.125, d: 16.625, h: 5.875, color: '#0891b2', lid: 'sterilite-4246-4248' },
    { id: 'sterilite-4260', code: '4260', series: STORAGE_BOX, name: 'Sterilite 41 Qt Storage Box', w: 29.375, d: 18, h: 6, color: '#db2777', lid: 'sterilite-4260-4265' },
    { id: 'sterilite-4248', code: '4248', series: STORAGE_BOX, name: 'Sterilite 58 Qt Storage Box', w: 23.125, d: 16.625, h: 12, color: '#2563eb', lid: 'sterilite-4246-4248' },
    { id: 'sterilite-4265', code: '4265', series: STORAGE_BOX, name: 'Sterilite 90 Qt Storage Box', w: 29.375, d: 18, h: 13.625, color: '#9333ea', lid: 'sterilite-4260-4265' },
    { id: 'sterilite-1751', code: '1751', series: CLEARVIEW, name: 'Sterilite 6 Qt ClearView Latch Box', w: 14.125, d: 7.75, h: 4.875, color: '#ea580c' },
    { id: 'sterilite-1753', code: '1753', series: CLEARVIEW, name: 'Sterilite 15 Qt ClearView Latch Box', w: 17, d: 11.125, h: 6.5, color: '#65a30d', lid: 'sterilite-1753-1763' },
    { id: 'sterilite-1763', code: '1763', series: CLEARVIEW, name: 'Sterilite 27 Qt ClearView Latch Box', w: 17, d: 11.125, h: 12.75, color: '#7c3aed', lid: 'sterilite-1753-1763' },
    { id: 'sterilite-1755', code: '1755', series: CLEARVIEW, name: 'Sterilite 32 Qt ClearView Latch Box', w: 23.625, d: 16.375, h: 6.5, color: '#0891b2', lid: 'sterilite-1755-1757' },
    { id: 'sterilite-1757', code: '1757', series: CLEARVIEW, name: 'Sterilite 66 Qt ClearView Latch Box', w: 23.625, d: 16.375, h: 13.25, color: '#2563eb', lid: 'sterilite-1755-1757' },
    { id: 'sterilite-3932', code: '3932', series: GASKET, name: 'Sterilite 19 Qt Gasket Box', w: 15, d: 11.875, h: 10.625, color: '#dc2626' },
    { id: 'sterilite-3933', code: '3933', series: GASKET, name: 'Sterilite 34 Qt Gasket Box', w: 17.75, d: 14.75, h: 11.625, color: '#db2777' },
    { id: 'sterilite-3934', code: '3934', series: GASKET, name: 'Sterilite 54 Qt Gasket Box', w: 23.125, d: 15.625, h: 13, color: '#9333ea' },
    { id: 'sterilite-3938', code: '3938', series: GASKET, name: 'Sterilite 80 Qt Gasket Box', w: 26.125, d: 19.375, h: 13, color: '#475569' },
  ],
};

export const CATALOG: readonly CatalogLine[] = [READYSPACE, AKROBINS, SAMLA, STERILITE];

/** The groups a bin size can be in, in the order they are shown: the catalog lines, then the owner's own sizes. */
export const BIN_GROUPS: ReadonlyArray<{ id: BinGroup; label: string }> = [...CATALOG.map((l) => ({ id: l.id, label: l.label })), { id: 'mine', label: 'Custom bins' }];

export const groupLabel = (group: BinGroup): string => BIN_GROUPS.find((g) => g.id === group)!.label;

/** The same in a word, for a line that is already about a bin: "Custom", "ReadySpace". */
export const groupTag = (group: BinGroup): string => (group === 'mine' ? 'Custom' : groupLabel(group));

const BY_ID = new Map(CATALOG.flatMap((line) => line.bins.map((bin) => [bin.id, { line, bin }] as const)));

/** The catalog entry with this id, and the line it is in; undefined for any other id. */
export const catalogEntry = (id: string): { line: CatalogLine; bin: CatalogBin } | undefined => BY_ID.get(id);

export const isCatalogId = (id: string): boolean => BY_ID.has(id);

/**
 * The catalog's lid groups, in catalog order: the sizes that take the same lid, with a name for
 * the list a Custom bin chooses from ("IKEA SAMLA S11L, S22L").
 */
export const LID_GROUPS: ReadonlyArray<{ id: string; label: string; codes: string[] }> = (() => {
  const out: Array<{ id: string; label: string; codes: string[] }> = [];
  for (const line of CATALOG)
    for (const b of line.bins) {
      if (!b.lid) continue;
      let g = out.find((x) => x.id === b.lid);
      if (!g) out.push((g = { id: b.lid, label: line.label, codes: [] }));
      g.codes.push(b.code);
    }
  return out.map((g) => ({ ...g, label: `${g.label} ${g.codes.join(', ')}` }));
})();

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

/** The lines by name, as a phrase: "ReadySpace, AkroBins, IKEA SAMLA and Sterilite". */
export const LINE_NAMES = CATALOG.map((line) => line.label).join(', ').replace(/, ([^,]*)$/, ' and $1');

/**
 * Who ShelfVis is not: said wherever the makers' names are shown. The names are read from the
 * catalog, so a line added to it is named here too. It says nothing about who owns which name.
 */
export const AFFILIATION =
  'ShelfVis is an independent tool, not affiliated with or endorsed by any of the makers named in it. ' +
  `Brand and product names (${CATALOG.map((line) => line.label).join(', ')}) belong to their owners. ` +
  'Sizes come from the makers’ published specifications; measure before you buy.';
