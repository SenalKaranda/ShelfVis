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

export interface BinType {
  id: string;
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
  /** How many of this bin you own; null = not tracked. */
  owned: number | null;
  color: string;
}

export interface Bin {
  /** Internal identity, used for selection and drawing. Never shown. */
  id: string;
  /**
   * The ID the owner sees and can write on the bin: "B-001", "B-002"…
   * Issued once, kept wherever the bin moves, and never given to another bin in the same layout.
   */
  ref: string;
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
}

/** A stack of identical bins, bottom → top. Never empty. */
export interface StackColumn {
  id: string;
  kind: 'stack';
  /** Left edge, inches from the shelf's left side. Ignored in the holding area. */
  x: number;
  typeId: string;
  bins: Bin[];
}

/** A custom item sits directly on a shelf; nothing stacks on it. */
export interface ItemColumn {
  id: string;
  kind: 'item';
  x: number;
  item: CustomItem;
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
}

/**
 * 'id+position': the permanent ID (B-012) next to the position code (U2-T1-C3-L2).
 * 'position': the position code only; IDs stay stored but are not shown anywhere.
 */
export type CodeStyle = 'id+position' | 'position';

export interface Layout {
  schema: 'shelfvis';
  /** Version of this shape. Older files are brought up to date by migrate.ts. */
  version: 2;
  id: string;
  name: string;
  settings: Settings;
  binTypes: BinType[];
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
  | { kind: 'column'; columnId: string }
  | { kind: 'shelf'; shelfId: string }
  | null;
