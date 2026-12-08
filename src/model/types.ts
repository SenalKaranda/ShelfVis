/**
 * ShelfVis data model. All measurements are in inches.
 *
 * Conventions
 *  - w = width across the front (left → right)
 *  - d = depth (front → back). Bins are always placed flush with the shelf front.
 *  - h = height
 *  - Shelf.h is the CLEAR height (shelf surface → underside of the shelf above,
 *    or for an open top, the usable height up to the ceiling).
 */

/**
 * Where a bin size comes from: one of the built-in lines (catalog.ts), which nobody edits, or the
 * owner's own sizes ("Custom bins"). Every layout sees all of them.
 */
export type BinGroup = 'readyspace' | 'akrobins' | 'samla' | 'sterilite' | 'mine';

/**
 * A bin size as the rules, the drawing and the exports see it. It is made by bins.ts from the
 * catalog and the bin registry of this browser; no layout holds one.
 */
export interface BinType {
  /** The same in every layout: "rs-xl", "akro-30210", or the id of one of the Custom bins. */
  id: string;
  group: BinGroup;
  /** Short code shown on bins and in location codes, e.g. "XL". */
  code: string;
  name: string;
  w: number;
  d: number;
  h: number;
  /**
   * How much each additional bin sinks into the one below when stacked.
   * Stack height = n·h − (n−1)·overlap. 0 for bins that sit fully on top.
   */
  overlap: number;
  /** How many of this bin you own, in all: one count shared by every layout. null = not tracked. */
  owned: number | null;
  color: string;
  /**
   * The lid group it is in, if any: sizes of one group take the same lid, so they stack on each
   * other where the layout allows that (Settings.stacking). From the catalog for a built-in size;
   * chosen by the owner ("Stacks with") for one of their own.
   */
  lid?: string;
  /** A bin that opens at the front (the catalog says so for a whole line). Turned, its opening faces the side. */
  frontOpening?: boolean;
  /** A box with a lid on top, drawn as one. */
  lidded?: boolean;
}

export interface Bin {
  /** Internal identity, used for selection and drawing. Never shown. */
  id: string;
  /**
   * The ID the owner sees and can write on the bin: "B-001", "B-002"…
   * Issued once, kept wherever the bin moves, and never given to another bin in the same layout.
   */
  ref: string;
  /** The id of its bin size (see BinType). The size itself is not kept here. */
  typeId: string;
  label: string;
  contents: string;
  notes: string;
  /** Overrides the bin type colour when set. */
  color: string | null;
}

export interface CustomItem {
  id: string;
  /** Permanent ID, as for bins: "I-001", "I-002"… */
  ref: string;
  label: string;
  w: number;
  d: number;
  h: number;
  contents: string;
  notes: string;
  color: string;
  /**
   * The saved item (an entry of the Custom library, by its id) this one is a copy of. A copy
   * follows its saved item: its label, size, colour and `stacks` are the saved item's, and are
   * rewritten here whenever that changes (links.ts). Contents, notes, the ID and where it stands
   * are its own. Absent for an item that stands alone.
   */
  link?: string;
  /** Copies of its saved item may be stacked on each other ("Copies stack"). Only ever set on a copy (see `link`). */
  stacks?: boolean;
}

/**
 * A stack of bins, bottom → top. Never empty. Each bin names its own size: the bins of a stack
 * are of one size, or (where the layout allows it) of sizes that share a lid.
 */
export interface StackColumn {
  id: string;
  kind: 'stack';
  /** Left edge, inches from the shelf's left side. Ignored in the holding area. */
  x: number;
  bins: Bin[];
  /**
   * Turned 90° on the shelf: every bin of the stack has its depth across the front and its width
   * front to back. Absent for a stack that stands as its size is listed.
   */
  turned?: boolean;
}

/**
 * A custom item on a shelf, or a stack of them, bottom → top. Never empty. Nothing goes on an
 * item except more copies of the same saved item, and only where that saved item says its copies
 * stack (CustomItem.stacks): every other item column holds one item.
 */
export interface ItemColumn {
  id: string;
  kind: 'item';
  x: number;
  items: CustomItem[];
  /**
   * Turned 90° on the shelf, as for a stack of bins: every item of it has its depth across the
   * front. The sizes kept on the items are as they are listed, not as they stand.
   */
  turned?: boolean;
}

export type Column = StackColumn | ItemColumn;

export interface Shelf {
  id: string;
  name: string;
  /** Short code for location labels, e.g. "T1" or "TOP". */
  code: string;
  w: number;
  d: number;
  h: number;
  /** Open top (no shelf above) – affects drawing only; h still limits height. */
  open: boolean;
  columns: Column[];
}

export interface Unit {
  id: string;
  name: string;
  /** Ordered top → bottom. */
  shelves: Shelf[];
}

export interface Settings {
  /** Minimum side-to-side gap between neighbouring columns. */
  gap: number;
  /** Space that must stay free above the tallest stack (to lift bins out). */
  headroom: number;
  /** Drag snapping increment. */
  snap: number;
  /** What identifies a bin or item on screen and in exports. */
  codes: CodeStyle;
  /** What may be stacked on what. */
  stacking: StackingRule;
}

/**
 * 'identical': a bin goes only on bins of its own size.
 * 'lid': it may also go on bins of another size that takes the same lid (BinType.lid).
 */
export type StackingRule = 'identical' | 'lid';

/**
 * 'id+position': the permanent ID (B-012) next to the position code (U2-T1-C3-L2).
 * 'position': the position code only; IDs stay stored but are not shown anywhere.
 */
export type CodeStyle = 'id+position' | 'position';

/**
 * A layout as it is saved: the shelves and what is on them. It holds no bin sizes: a stack names
 * its size by id, and the sizes live in one place for every layout (bins.ts).
 */
export interface Layout {
  schema: 'shelfvis';
  /** Version of this shape. Older files are brought up to date by migrate.ts. */
  version: 5;
  id: string;
  name: string;
  settings: Settings;
  units: Unit[];
  /** Holding area: things that exist but are not on a shelf yet. */
  holding: Column[];
  /**
   * The highest number given out so far for bin IDs and for item IDs. It only
   * goes up, so the ID of something deleted is never used again in this layout.
   */
  lastRef: { bin: number; item: number };
  updatedAt: string;
}

/**
 * A layout together with the bin sizes in force: what the rules, the drawing and the exports work
 * on. `binTypes` is the one list every layout shares (the catalog and Custom bins), put beside the
 * layout when it is read from the store (sized.ts). It is never saved with a layout and never
 * changed through one.
 */
export interface SizedLayout extends Layout {
  readonly binTypes: ReadonlyArray<BinType>;
}

/** Where a column lives. shelfId null = holding area. */
export interface ColumnRef {
  unit: Unit | null;
  unitIndex: number;
  shelf: Shelf | null;
  shelfIndex: number;
  column: Column;
  columnIndex: number;
}

export type Selection =
  | { kind: 'bin'; binId: string }
  /** One item of a stack of items. (An item that stands alone is selected as its column.) */
  | { kind: 'item'; itemId: string }
  | { kind: 'column'; columnId: string }
  | { kind: 'shelf'; shelfId: string }
  | null;
