/**
 * ShelfVis data model. All measurements are in inches.
 *
 * Conventions
 *  - w = width across the front (left → right)
 *  - d = depth (front → back). Things are put down at the shelf's front edge, and can be
 *    moved back from it afterwards (Column.z).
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
  /**
   * It has a flat top that carries things: smaller things may stand on it, in a layout that
   * allows that (Settings.freeStack). The catalog says so for its lidded lines; the owner says so
   * for one of their own ("Flat top"). Absent for an open bin, which takes only its own size.
   */
  flatTop?: boolean;
}

/**
 * What a thing on a shelf has whatever it is: whether it stands turned a quarter (its depth
 * across the front and its width front to back). Each thing of a column has its own turn: one
 * that stands on a larger one may be turned where the one below is not.
 */
interface Standing {
  /** Turned 90° on the shelf. Absent for a thing that stands as its size is listed. */
  turned?: boolean;
}

export interface Bin extends Standing {
  kind: 'bin';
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
  /**
   * "Nothing goes on top of it", for this one bin: a fragile tote, one full of books. Nothing at
   * all may stand on it, not even a bin of its own size. Absent for a bin that carries what its
   * size allows. It is this bin's own: other bins of its size are not changed by it.
   */
  noTop?: boolean;
}

export interface CustomItem extends Standing {
  kind: 'item';
  id: string;
  /** Permanent ID, as for bins: "I-001", "I-002"… */
  ref: string;
  label: string;
  /** Its size as it is listed, not as it stands (see `turned`). */
  w: number;
  d: number;
  h: number;
  contents: string;
  notes: string;
  color: string;
  /**
   * The saved item (an entry of the Custom library, by its id) this one is a copy of. A copy
   * follows its saved item: its label, size, colour, `stacks` and `noTop` are the saved item's,
   * and are rewritten here whenever that changes (links.ts). Contents, notes, the ID and where it
   * stands are its own. Absent for an item that stands alone.
   */
  link?: string;
  /** Copies of its saved item may be stacked on each other ("Copies stack"). Only ever set on a copy (see `link`). */
  stacks?: boolean;
  /**
   * "Nothing goes on top of it": a backpack, a lamp. Absent for an item with a flat top, which is
   * what an item is taken to have: smaller things may stand on it where the layout allows that.
   */
  noTop?: boolean;
}

/** One thing on a shelf: a bin or a custom item. */
export type Thing = Bin | CustomItem;

/**
 * One column on a shelf (or in the holding area): the things that stand on each other at one
 * spot, bottom → top. Never empty. Bins and items may be mixed; what may stand on what is in
 * rules.ts (pairRule). The column is as wide and as deep as its largest thing, as the things stand.
 */
export interface Column {
  id: string;
  /** Left edge, inches from the shelf's left side. 0 in the holding area. */
  x: number;
  /**
   * How far back it stands: inches from the shelf's front edge to the column's front face. 0 is
   * at the front, which is where everything is put down. 0 in the holding area.
   */
  z: number;
  things: Thing[];
}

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
  /** Which bins of different sizes may be stacked on each other. */
  stacking: StackingRule;
  /**
   * "Smaller things on larger ones": anything may stand on a thing with a flat top (a lidded box,
   * a custom item, a Custom bin marked so) that is at least as wide and as deep as it is.
   */
  freeStack: boolean;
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
 * A layout as it is saved: the shelves and what is on them. It holds no bin sizes: a bin names
 * its size by id, and the sizes live in one place for every layout (bins.ts).
 */
export interface Layout {
  schema: 'shelfvis';
  /** Version of this shape. Older files are brought up to date by migrate.ts. */
  version: 6;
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
  /** One item of a column of several things. (An item that stands alone is selected as its column.) */
  | { kind: 'item'; itemId: string }
  | { kind: 'column'; columnId: string }
  | { kind: 'shelf'; shelfId: string }
  | null;
