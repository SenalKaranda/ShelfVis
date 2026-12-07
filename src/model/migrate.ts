/**
 * Layout file versions, and bringing an older file up to date.
 *
 *  1  The first format.
 *  2  Every bin and custom item has a permanent ID (`ref`: B-001, I-001…),
 *     the layout records the highest number it has given out (`lastRef`), and
 *     `settings.codes` says whether IDs are shown.
 *
 * migrate() takes the parsed JSON of any version this build knows and returns
 * it in the newest shape. It runs before the file has been checked, so it
 * leaves alone anything missing or malformed: parseLayout (io.ts) reports those.
 */
import { binRef, itemRef } from './defaults';

/** The version this build writes. */
export const LAYOUT_VERSION = 2;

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
 * Bring a parsed layout file up to LAYOUT_VERSION, one version at a time.
 * The input is not changed. Throws ImportError for a version this build does not know.
 */
export function migrate(raw: Json): Json {
  let out = raw;
  if (out.version === 1) out = v1to2(out);
  if (out.version === LAYOUT_VERSION) return out;
  const v = raw.version;
  throw new ImportError(
    typeof v === 'number' && v > LAYOUT_VERSION
      ? `This layout was saved by a newer version of ShelfVis (layout version ${v}; this one reads up to version ${LAYOUT_VERSION}). Reload the page to update, then try again.`
      : `Unsupported layout version ${String(v)}.`,
  );
}
