/**
 * Layout file versions, and bringing an older file up to date.
 *
 *  1  The first format.
 *  2  Every bin and custom item has a permanent ID (`ref`: B-001, I-001…),
 *     the layout records the highest number it has given out (`lastRef`), and
 *     `settings.codes` says whether IDs are shown.
 *  3  Bin sizes are no longer the layout's own. The ReadySpace sizes every older layout carried
 *     (ids bt-xl … bt-xs) are the built-in catalog entries (rs-xl … rs-xs) with the catalog's
 *     numbers. A layout in browser storage has no `binTypes` at all: its stacks name sizes by id,
 *     and the sizes are in the bin registry (bins.ts). A layout in a file still has `binTypes`,
 *     with the sizes it uses, so that the file opens anywhere; whoever opens it takes them into
 *     the registry (adoptTypes).
 *  4  Every bin names its own size (`typeId` on the bin, no longer on its stack), so that a stack
 *     can hold sizes that share a lid. A stack may be `turned` a quarter on its shelf, and
 *     `settings.stacking` says what may be stacked on what: 'identical' (all there was before) or
 *     'lid'. Nothing else changes: every bin keeps its id, its permanent ID, its place and its
 *     order, and a layout from before this version stacks only identical bins, as it always did.
 *  5  A custom item's column holds a stack of items (`items`, bottom first) where it held one
 *     (`item`), and may be `turned` like a stack of bins. An item may name the saved item it is a
 *     copy of (`link`, the id of an entry of the Custom library) and say that copies of it stack
 *     (`stacks`). Every item of an older layout is alone in its column, with the id, the permanent
 *     ID, the place and the order it had. Which of them are copies of a saved item is not for
 *     this file to say: it has no library. Whoever reads the layout links the ones that match a
 *     saved item exactly (links.ts, linkItems).
 *  6  A column is one list of `things`, bottom first, where it was a stack of `bins` or a stack of
 *     `items`: each thing says what it is (`kind`: 'bin' or 'item'), so bins and items can stand
 *     in one column. A column says how far back from the shelf's front edge it stands (`z`), and
 *     each thing whether it is `turned` (it was said once, for its whole column).
 *     `settings.freeStack` says whether smaller things may stand on larger ones with a flat top.
 *     A custom item may say that nothing goes on top of it (`noTop`), and so may a bin: that
 *     one bin, whatever its size allows (added later, in the same version: absent, a bin
 *     carries what its size allows, so a layout without it reads as it did). In an older layout every
 *     column stands at the front (z = 0) with the things, the order, the ids and the place it
 *     had, every thing is turned as its column was, and smaller things may go on larger ones:
 *     that only ever allows more, so nothing that stood before is wrong now.
 *
 * migrate() takes the parsed JSON of any version this build knows and returns
 * it in the newest shape. It runs before the file has been checked, so it
 * leaves alone anything missing or malformed: parseLayout (io.ts) reports those.
 */
import { catalogEntry, LEGACY_READYSPACE } from './catalog';
import { binRef, itemRef } from './defaults';

/** The version this build writes. */
export const LAYOUT_VERSION = 6;

/** The version from which a placed item names the saved item it is a copy of: the items of an older layout are linked by whoever reads it (links.ts). */
export const LINKS_SINCE = 5;

/** A layout file that cannot be read. The message is written for the person importing it. */
export class ImportError extends Error {}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What a version-1 layout used when a rule was missing from the file. */
const V1_RULES = { gap: 0.25, headroom: 0.5 };

/**
 * 1 → 2. IDs are given out in reading order, so the same file always gets the
 * same IDs: unit by unit, shelves top to bottom, columns left to right, bins
 * bottom to top; then the holding area in its own order. Rules are not touched:
 * a layout keeps the gap and headroom it was made with.
 */
function v1to2(raw: Json): Json {
  const last = { bin: 0, item: 0 };
  const left = (c: unknown) => (isObj(c) && typeof c.x === 'number' ? c.x : 0);
  const withRefs = (cols: unknown, leftToRight: boolean): unknown => {
    if (!Array.isArray(cols)) return cols;
    const out = new Map<unknown, unknown>();
    // Array.prototype.sort is stable: columns at the same x keep their file order.
    for (const c of leftToRight ? [...cols].sort((a, b) => left(a) - left(b)) : cols) {
      if (!isObj(c)) continue;
      if (c.kind === 'item' && isObj(c.item)) out.set(c, { ...c, item: { ...c.item, ref: itemRef(++last.item) } });
      else if (c.kind === 'stack' && Array.isArray(c.bins)) out.set(c, { ...c, bins: c.bins.map((b) => (isObj(b) ? { ...b, ref: binRef(++last.bin) } : b)) });
    }
    return cols.map((c) => out.get(c) ?? c);
  };
  const units = !Array.isArray(raw.units)
    ? raw.units
    : raw.units.map((u) =>
        !isObj(u) || !Array.isArray(u.shelves) ? u : { ...u, shelves: u.shelves.map((s) => (isObj(s) ? { ...s, columns: withRefs(s.columns, true) } : s)) },
      );
  const holding = withRefs(raw.holding, false);
  return {
    ...raw,
    version: 2,
    settings: { ...V1_RULES, ...(isObj(raw.settings) ? raw.settings : {}), codes: 'id+position' },
    units,
    holding,
    lastRef: last,
  };
}

/**
 * 2 → 3. A bin type with one of the old built-in ReadySpace ids, still under its own code, becomes
 * the catalog entry: its id, name and numbers are the catalog's, and every stack of it points at
 * the new id. What the numbers were is noted on the type (`was`) when they differ, so whoever
 * opens the layout can say which sizes changed. Nothing is moved: a shelf that no longer fits
 * shows up as a problem.
 *
 * Every other bin type is left as it is, for adoptTypes (bins.ts) to make one of the Custom bins, or to
 * recognise as a catalog size. A type with one of those ids whose code was changed is no longer
 * that ReadySpace bin, and is treated like any other.
 */
function v2to3(raw: Json): Json {
  const ids = new Map<string, string>();
  const binTypes = !Array.isArray(raw.binTypes)
    ? raw.binTypes
    : raw.binTypes.map((t) => {
        const to = isObj(t) && typeof t.id === 'string' && Object.hasOwn(LEGACY_READYSPACE, t.id) ? catalogEntry(LEGACY_READYSPACE[t.id])?.bin : undefined;
        if (!isObj(t) || !to || typeof t.code !== 'string' || t.code.trim().toUpperCase() !== to.code) return t;
        ids.set(t.id as string, to.id);
        const overlap = typeof t.overlap === 'number' ? t.overlap : 0;
        const same = t.w === to.w && t.d === to.d && t.h === to.h && overlap === 0;
        return { ...t, id: to.id, code: to.code, name: to.name, w: to.w, d: to.d, h: to.h, overlap: 0, ...(same ? {} : { was: { w: t.w, d: t.d, h: t.h, overlap } }) };
      });
  const repoint = (cols: unknown): unknown =>
    !Array.isArray(cols) ? cols : cols.map((c) => (isObj(c) && c.kind === 'stack' && typeof c.typeId === 'string' && ids.has(c.typeId) ? { ...c, typeId: ids.get(c.typeId) } : c));
  const units = !Array.isArray(raw.units)
    ? raw.units
    : raw.units.map((u) =>
        !isObj(u) || !Array.isArray(u.shelves) ? u : { ...u, shelves: u.shelves.map((s) => (isObj(s) ? { ...s, columns: repoint(s.columns) } : s)) },
      );
  return { ...raw, version: 3, binTypes, units, holding: repoint(raw.holding) };
}

/**
 * 3 → 4. The size a stack named becomes the size each of its bins names. No stack is turned, and
 * the layout stacks only identical bins: what it did before there was a choice.
 */
function v3to4(raw: Json): Json {
  const perBin = (cols: unknown): unknown =>
    !Array.isArray(cols)
      ? cols
      : cols.map((c) => {
          if (!isObj(c) || c.kind !== 'stack' || !Array.isArray(c.bins)) return c;
          const { typeId, ...rest } = c;
          return { ...rest, bins: c.bins.map((b) => ({ ...(isObj(b) ? b : {}), typeId })) };
        });
  const units = !Array.isArray(raw.units)
    ? raw.units
    : raw.units.map((u) =>
        !isObj(u) || !Array.isArray(u.shelves) ? u : { ...u, shelves: u.shelves.map((s) => (isObj(s) ? { ...s, columns: perBin(s.columns) } : s)) },
      );
  return { ...raw, version: 4, settings: { ...(isObj(raw.settings) ? raw.settings : {}), stacking: 'identical' }, units, holding: perBin(raw.holding) };
}

/** The columns given, each item's column holding its one item as a stack of one. */
const stacked = (cols: unknown): unknown =>
  !Array.isArray(cols)
    ? cols
    : cols.map((c) => {
        if (!isObj(c) || c.kind !== 'item' || Array.isArray(c.items)) return c;
        const { item, ...rest } = c;
        return { ...rest, items: [item] };
      });

/** 4 → 5. The one item of an item's column becomes its stack of one. Nothing is linked and nothing is turned. */
function v4to5(raw: Json): Json {
  const units = !Array.isArray(raw.units)
    ? raw.units
    : raw.units.map((u) =>
        !isObj(u) || !Array.isArray(u.shelves) ? u : { ...u, shelves: u.shelves.map((s) => (isObj(s) ? { ...s, columns: stacked(s.columns) } : s)) },
      );
  return { ...raw, version: 5, units, holding: stacked(raw.holding) };
}

/**
 * 5 → 6. Each column becomes a list of things: its bins, or its items, in the order they were,
 * each marked as what it is and turned as its column was. It stands at the front. The layout
 * lets smaller things stand on larger ones. Nothing else changes: ids, permanent IDs, labels and
 * `x` are as they were.
 */
function v5to6(raw: Json): Json {
  const things = (cols: unknown): unknown =>
    !Array.isArray(cols)
      ? cols
      : cols.map((c) => {
          if (!isObj(c) || Array.isArray(c.things)) return c;
          const list = c.kind === 'item' ? c.items : c.kind === 'stack' ? c.bins : undefined;
          if (!Array.isArray(list)) return c;
          const { kind, bins: _bins, items: _items, turned, ...rest } = c;
          const as = kind === 'item' ? 'item' : 'bin';
          return { ...rest, z: 0, things: list.map((t) => ({ kind: as, ...(isObj(t) ? t : {}), ...(turned === true ? { turned: true } : {}) })) };
        });
  const units = !Array.isArray(raw.units)
    ? raw.units
    : raw.units.map((u) =>
        !isObj(u) || !Array.isArray(u.shelves) ? u : { ...u, shelves: u.shelves.map((s) => (isObj(s) ? { ...s, columns: things(s.columns) } : s)) },
      );
  return { ...raw, version: 6, settings: { ...(isObj(raw.settings) ? raw.settings : {}), freeStack: true }, units, holding: things(raw.holding) };
}

/**
 * Bring a parsed layout file up to LAYOUT_VERSION, one version at a time.
 * The input is not changed. Throws ImportError for a version this build does not know.
 */
export function migrate(raw: Json): Json {
  let out = raw;
  if (out.version === 1) out = v1to2(out);
  if (out.version === 2) out = v2to3(out);
  if (out.version === 3) out = v3to4(out);
  if (out.version === 4) out = v4to5(out);
  if (out.version === 5) out = v5to6(out);
  if (out.version === LAYOUT_VERSION) return out;
  const v = raw.version;
  throw new ImportError(
    typeof v === 'number' && v > LAYOUT_VERSION
      ? `This layout was saved by a newer version of ShelfVis (layout version ${v}; this one reads up to version ${LAYOUT_VERSION}). Reload the page to update, then try again.`
      : `Unsupported layout version ${String(v)}.`,
  );
}
