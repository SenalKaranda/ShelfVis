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
  id: string;
  label: string;
  contents: string;
  notes: string;
  /** Overrides the bin type colour when set. */
  color: string | null;
}

export interface CustomItem {
  id: string;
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
}

export interface Layout {
  schema: 'shelfvis';
  version: 1;
  id: string;
  name: string;
  settings: Settings;
  binTypes: BinType[];
  units: Unit[];
  /** Holding area: things that exist but are not on a shelf yet. */
  holding: Column[];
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
