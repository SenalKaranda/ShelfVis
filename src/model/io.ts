/**
 * Import / export: JSON (one layout as a file), plain text and CSV.
 */
import { asFileType, usedTypes, type FileBinType } from './bins';
import { groupLabel } from './catalog';
import { binRef, DEFAULT_SETTINGS, itemRef, layoutName, uid } from './defaults';
import { LIBRARY_FIELD, type LibraryEntry } from './library';
import { ImportError, LAYOUT_VERSION, migrate } from './migrate';
import {
  allThings, backNote, columnBoxes, columnDims, columnTurned, countBins, freeWidth, getType, hasBackRow, isMixed, largestFree, locationCode, shelfLabel, sortedColumns,
  showsIds, stackCode, structuralProblems, usableHeight, validateLayout,
} from './rules';
import { fmt, getUnits, lenText, unitSymbol, unitWord } from './units';
import { bare, sized } from './sized';
import type { Bin, Column, CustomItem, Layout, Shelf, SizedLayout, Thing, Unit } from './types';

// ---------------------------------------------------------------------------
// JSON
// ---------------------------------------------------------------------------

/**
 * One layout as a file. A layout holds no bin sizes of its own, so the file carries the ones it
 * uses under `binTypes` (with how many are owned): it then opens in a browser that has never seen
 * them. The Custom library (saved custom items) rides along under its own field when there is
 * one; parseLayout leaves that alone (see libraryFromFile).
 */
export function exportJSON(layout: SizedLayout, library: LibraryEntry[] = []): string {
  const { schema, version, id, name, settings, units, holding, lastRef, updatedAt } = bare(layout);
  const used = usedTypes(layout);
  const binTypes: FileBinType[] = layout.binTypes.filter((t) => used.has(t.id)).map(asFileType);
  const file = { schema, version, id, name, settings, binTypes, units, holding, lastRef, updatedAt };
  return JSON.stringify(library.length ? { ...file, [LIBRARY_FIELD]: library } : file, null, 2);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v.slice(0, 5000) : fallback);
function num(v: unknown, what: string, opts: { min?: number; allowZero?: boolean } = {}): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ImportError(`${what} must be a number.`);
  const min = opts.min ?? 0;
  if (opts.allowZero ? n < min : n <= min) throw new ImportError(`${what} must be ${opts.allowZero ? 'at least' : 'greater than'} ${min}.`);
  if (n > 10000) throw new ImportError(`${what} is unrealistically large (${n}).`);
  return n;
}
/** What the migration noted about a size whose numbers it replaced (migrate.ts): the numbers it had. */
function sizesBefore(v: unknown): FileBinType['was'] {
  return isObj(v) ? { w: sizeOr0(v.w), d: sizeOr0(v.d), h: sizeOr0(v.h), overlap: sizeOr0(v.overlap) } : undefined;
}
const sizeOr0 = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);
/** The ID counter from a file: never below a number that is in use, whatever the file claims. */
const lastIssued = (v: unknown, used: Set<number>) => Math.max(typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0, ...used);
const color = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback);
const id = (v: unknown, prefix: string) => (typeof v === 'string' && v.length > 0 && v.length < 100 ? v : uid(prefix));

/** A layout that has been read and checked, with what came with it. Nothing in the app has changed yet. */
export interface ParsedLayout {
  /** The layout. Its stacks name bin sizes by the ids of `types`, or of the registry when it came without sizes. */
  layout: Layout;
  /**
   * The bin sizes it came with: all of them for a layout from before version 3, the ones it uses
   * for a file. Empty for a layout saved without sizes (browser storage, a full backup). They
   * are not in the registry yet: adoptTypes (bins.ts) takes them in and says what each id became.
   */
  types: FileBinType[];
  /** The version it was saved as. */
  from: number;
}

/** `turned: true` for a stored thing that says so; nothing for one that does not. */
const turnedOf = (o: Record<string, unknown>) => (o.turned === true ? { turned: true as const } : {});

/**
 * Parse and sanitise a layout of any version this build knows (older ones
 * are migrated first). Throws ImportError with a readable message if it
 * is not a ShelfVis layout. IDs are kept so references stay intact; duplicates
 * are re-issued. Permanent bin and item IDs (B-001, I-001) are kept too; one
 * that is missing or used twice is replaced by the next unused number.
 *
 * `lenient` is for data this app saved itself: it skips the cross-field checks
 * (overlap < height, headroom < shortest shelf) that older versions did not
 * enforce, so such a layout still opens and shows up as a problem to fix.
 *
 * A layout that comes without bin sizes refers to sizes kept elsewhere. `known` says which ids
 * exist there (a full backup's own registry); a stack of any other size makes the layout
 * unreadable. Without `known`, a lenient read keeps every stack as it is: a size that is really
 * missing shows up as a problem in the app instead of costing the whole layout.
 */
export function parseLayout(text: string, opts: { lenient?: boolean; known?: ReadonlySet<string> } = {}): ParsedLayout {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new ImportError('This file is not valid JSON.');
  }
  if (!isObj(file) || file.schema !== 'shelfvis') throw new ImportError('This is not a ShelfVis layout file (missing "schema": "shelfvis").');
  const raw = migrate(file);

  const seen = new Set<string>();
  const uniq = (v: unknown, prefix: string) => {
    let i = id(v, prefix);
    if (seen.has(i)) i = uid(prefix);
    seen.add(i);
    return i;
  };

  const s = isObj(raw.settings) ? raw.settings : {};
  const settings = {
    gap: s.gap === undefined ? DEFAULT_SETTINGS.gap : num(s.gap, 'Gap', { allowZero: true }),
    headroom: s.headroom === undefined ? DEFAULT_SETTINGS.headroom : num(s.headroom, 'Headroom', { allowZero: true }),
    snap: s.snap === undefined ? DEFAULT_SETTINGS.snap : num(s.snap, 'Snap'),
    codes: s.codes === 'position' ? ('position' as const) : DEFAULT_SETTINGS.codes,
    stacking: s.stacking === 'lid' ? ('lid' as const) : DEFAULT_SETTINGS.stacking,
    // On unless the layout says no: it only ever allows more.
    freeStack: s.freeStack !== false,
  };

  // Permanent IDs: a well-formed one is kept the first time its number is seen; anything else is left blank and issued below.
  const taken = { B: new Set<number>(), I: new Set<number>() };
  const ref = (v: unknown, kind: 'B' | 'I'): string => {
    const n = typeof v === 'string' && v.startsWith(kind) ? refNumber(v) : null;
    if (n === null || taken[kind].has(n)) return '';
    taken[kind].add(n);
    return kind === 'B' ? binRef(n) : itemRef(n);
  };

  const embedded = Array.isArray(raw.binTypes);
  if (!embedded && !opts.known && !opts.lenient) throw new ImportError('Missing bin types.');
  const types: FileBinType[] = (embedded ? (raw.binTypes as unknown[]) : []).map((t, i) => {
    if (!isObj(t)) throw new ImportError(`Bin type #${i + 1} is malformed.`);
    const code = str(t.code).trim() || `B${i + 1}`;
    return {
      id: uniq(t.id, 'bt-'),
      code,
      name: str(t.name, code),
      w: num(t.w, `${code} width`),
      d: num(t.d, `${code} depth`),
      h: num(t.h, `${code} height`),
      overlap: t.overlap === undefined ? 0 : num(t.overlap, `${code} stack overlap`, { allowZero: true }),
      owned: t.owned === null || t.owned === undefined || t.owned === '' ? null : Math.floor(num(t.owned, `${code} owned`, { allowZero: true })),
      color: color(t.color, '#64748b'),
      ...(typeof t.lid === 'string' && t.lid.length > 0 && t.lid.length < 100 ? { lid: t.lid } : {}),
      ...(t.flatTop === true ? { flatTop: true } : {}),
      ...(t.was === undefined ? {} : { was: sizesBefore(t.was) }),
    };
  });
  const typeIds = embedded ? new Set(types.map((t) => t.id)) : opts.known;

  const parseBin = (o: Record<string, unknown>): Bin => {
    const typeId = str(o.typeId);
    if (typeIds ? !typeIds.has(typeId) : !typeId) throw new ImportError(`A stack refers to unknown bin type "${typeId}".`);
    return {
      kind: 'bin', id: uniq(o.id, 'b-'), ref: ref(o.ref, 'B'), typeId, label: str(o.label), contents: str(o.contents), notes: str(o.notes), color: o.color ? color(o.color, '#64748b') : null,
      ...(o.noTop === true ? { noTop: true } : {}),
      ...turnedOf(o),
    };
  };
  const parseItem = (o: Record<string, unknown>): CustomItem => {
    const label = str(o.label, 'Custom item');
    return {
      kind: 'item', id: uniq(o.id, 'i-'), ref: ref(o.ref, 'I'), label, w: num(o.w, `"${label}" width`), d: num(o.d, `"${label}" depth`), h: num(o.h, `"${label}" height`),
      contents: str(o.contents), notes: str(o.notes), color: color(o.color, '#475569'),
      // Which saved item it is a copy of. Whether there is such a saved item is for whoever has the library to say (links.ts).
      ...(typeof o.link === 'string' && o.link.length > 0 && o.link.length < 100 ? { link: o.link } : {}),
      // Kept without a link too: what is left of a stack of copies whose saved item was deleted still says it was stacked as one.
      ...(o.stacks === true ? { stacks: true } : {}),
      ...(o.noTop === true ? { noTop: true } : {}),
      ...turnedOf(o),
    };
  };
  const parseColumns = (cols: unknown, placed: boolean): Column[] => {
    if (!Array.isArray(cols)) return [];
    const out: Column[] = [];
    for (const c of cols) {
      if (!isObj(c)) continue;
      const x = c.x === undefined ? 0 : num(c.x, 'Column position', { allowZero: true, min: -10000 });
      // How far back it stands. Nothing in the holding area stands anywhere.
      const z = !placed || c.z === undefined ? 0 : num(c.z, 'Column depth position', { allowZero: true, min: -10000 });
      const things = (Array.isArray(c.things) ? c.things : []).filter(isObj).map((t): Thing => (t.kind === 'item' ? parseItem(t) : parseBin(t)));
      if (things.length) out.push({ id: uniq(c.id, 'c-'), x, z, things });
    }
    return out;
  };

  if (!Array.isArray(raw.units)) throw new ImportError('Missing shelving units.');
  const units: Unit[] = raw.units.map((u, ui) => {
    if (!isObj(u)) throw new ImportError(`Unit #${ui + 1} is malformed.`);
    const name = str(u.name, `Unit ${ui + 1}`);
    const shelves: Shelf[] = (Array.isArray(u.shelves) ? u.shelves : []).map((sh, si) => {
      const o = isObj(sh) ? sh : {};
      const sname = str(o.name, `Shelf ${si + 1}`);
      return {
        id: uniq(o.id, 's-'), name: sname, code: str(o.code, `S${si + 1}`),
        w: num(o.w, `${name} › ${sname} width`), d: num(o.d, `${name} › ${sname} depth`), h: num(o.h, `${name} › ${sname} height`),
        // Only the top shelf of a unit can be open: anything else has a shelf above it, whatever the file says.
        open: si === 0 && Boolean(o.open), columns: parseColumns(o.columns, true),
      };
    });
    return { id: uniq(u.id, 'u-'), name, shelves };
  });

  const holding = parseColumns(raw.holding, false);
  const counted = isObj(raw.lastRef) ? raw.lastRef : {};
  const layout: Layout = {
    schema: 'shelfvis',
    version: LAYOUT_VERSION,
    id: id(raw.id, 'l-'),
    name: str(raw.name, 'Imported layout') || 'Imported layout',
    settings,
    units,
    holding,
    lastRef: { bin: lastIssued(counted.bin, taken.B), item: lastIssued(counted.item, taken.I) },
    updatedAt: new Date().toISOString(),
  };
  for (const t of allThings(layout)) t.ref ||= t.kind === 'item' ? itemRef(++layout.lastRef.item) : binRef(++layout.lastRef.bin);
  if (!opts.lenient) {
    // The sizes are judged as the file gives them: where they end up is not this function's business.
    const [bad] = structuralProblems(sized(layout, types.map((t) => ({ ...t, group: 'mine' }))));
    if (bad) throw new ImportError(bad);
  }
  return { layout, types, from: typeof file.version === 'number' ? file.version : LAYOUT_VERSION };
}

/**
 * Read a layout this app saved itself: one from browser storage, or one inside a full backup.
 * Checked like any other, but leniently (see parseLayout), and it keeps the time it was last
 * changed instead of counting as changed now. Throws ImportError if it cannot be read.
 */
export function parseSavedLayout(value: unknown, known?: ReadonlySet<string>): ParsedLayout {
  const parsed = parseLayout(JSON.stringify(value), { lenient: true, known });
  const at = isObj(value) ? value.updatedAt : null;
  if (typeof at === 'string' && !Number.isNaN(Date.parse(at))) parsed.layout.updatedAt = at;
  return parsed;
}

/** The number in a permanent ID: 12 for "B-012" (also "b012" and "B-12"); null for anything else. */
export function refNumber(text: string): number | null {
  const m = /^[bi]-?(\d{1,9})$/i.exec(text.trim());
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : null;
}

// ---------------------------------------------------------------------------
// Rows (shared by text + CSV)
// ---------------------------------------------------------------------------

export interface Row {
  /** Permanent ID (B-012, I-003). */
  id: string;
  location: string;
  unit: string;
  shelf: string;
  column: number | '';
  level: number | '';
  kind: 'bin' | 'item';
  type: string;
  /** Turned a quarter on the shelf: the width and depth given are as it stands, not as its size is listed. */
  turned: boolean;
  label: string;
  contents: string;
  notes: string;
  w: number;
  d: number;
  h: number;
  x: number | '';
  /** How far back from the shelf's front edge its column stands; empty in the holding area. */
  z: number | '';
}

/** A thing has a level of its own unless it is a custom item that stands alone: that one is its column. */
const levelOf = (c: Column, i: number): number | undefined => (c.things.length === 1 && c.things[0].kind === 'item' ? undefined : i + 1);

function rows(layout: SizedLayout): Row[] {
  const out: Row[] = [];
  const emit = (unit: Unit | null, shelf: Shelf | null, cols: Column[]) => {
    cols.forEach((c, i) => {
      // Each thing with its own size, as it stands: turned, its depth is across the front.
      columnBoxes(layout, c).forEach(({ thing: t, type, w, d, h }, ti) => {
        const level = levelOf(c, ti);
        out.push({
          id: t.ref, location: locationCode(layout, c.id, level), unit: unit?.name ?? '', shelf: shelf?.name ?? 'Holding area', column: i + 1, level: level ?? '',
          kind: t.kind, type: type ? type.code : 'Custom', turned: !!t.turned, label: t.label, contents: t.contents, notes: t.notes, w, d, h, x: shelf ? c.x : '', z: shelf ? c.z : '',
        });
      });
    });
  };
  for (const unit of layout.units) for (const shelf of unit.shelves) emit(unit, shelf, sortedColumns(shelf));
  emit(null, null, layout.holding);
  return out;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function csvCell(v: string | number): string {
  let s = String(v);
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A length as a CSV cell: inches as they are stored; centimetres as the app shows them, to a tenth. */
const csvSize = (n: number | '') => (n === '' || getUnits() === 'in' ? n : fmt(n));

/**
 * One row per bin and item. The first column is the permanent ID, unless the layout shows position codes only.
 * "From front" is how far back the thing's column stands from the front edge of its shelf: 0 at the front.
 */
export function exportCSV(layout: SizedLayout): string {
  const ids = showsIds(layout);
  // The unit is in the headings.
  const u = unitSymbol();
  const head = [...(ids ? ['ID'] : []), 'Location', 'Unit', 'Shelf', 'Column', 'Level (1=bottom)', 'Kind', 'Type', 'Label', 'Contents', 'Notes', `Width (${u})`, `Depth (${u})`, `Height (${u})`, `From left (${u})`, 'Turned', `From front (${u})`];
  const body = rows(layout).map((r) =>
    [...(ids ? [r.id] : []), r.location, r.unit, r.shelf, r.column, r.level, r.kind, r.type, r.label, r.contents, r.notes, csvSize(r.w), csvSize(r.d), csvSize(r.h), csvSize(r.x), r.turned ? 'yes' : '', csvSize(r.z)].map(csvCell).join(','),
  );
  // The byte-order mark makes Excel read the file as UTF-8 (accents, ″, × …).
  return '﻿' + [head.map(csvCell).join(','), ...body].join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------------
// Plain text
// ---------------------------------------------------------------------------

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, '; ').trim();

function columnText(layout: SizedLayout, c: Column, code: (level?: number) => string, indent: string, prefix: string): string[] {
  const lines: string[] = [];
  const dims = columnDims(layout, c);
  // The permanent ID comes first, as its own column, when the layout shows IDs.
  const idCol = (ref: string) => (showsIds(layout) ? `${ref} ` : '');
  const [only] = c.things;
  if (c.things.length === 1 && only.kind === 'item') {
    lines.push(`${indent}${prefix}${idCol(only.ref)}[${code()}] Custom item "${only.label}"${only.turned ? ', turned' : ''}${only.noTop ? ', nothing on top' : ''}  ${fmt(dims.w)} W × ${fmt(dims.d)} D × ${fmt(dims.h)} H`);
    if (only.contents.trim()) lines.push(`${indent}    contents: ${oneLine(only.contents)}`);
    if (only.notes.trim()) lines.push(`${indent}    notes: ${oneLine(only.notes)}`);
    return lines;
  }
  // The size is as the column stands: turned, its depth is across the front. A mixed one names each thing, and says which of them are turned.
  const mixed = isMixed(c);
  const boxes = columnBoxes(layout, c);
  const allTurned = columnTurned(c);
  const what = !mixed && only.kind === 'item' ? `Custom item "${only.label}"` : stackCode(layout, c);
  // "× 3" is three of one kind; a mixed stack's name already says what it is made of.
  lines.push(`${indent}${prefix}${what} stack${mixed ? '' : ` × ${c.things.length}`}${allTurned ? ', turned' : ''}  (${fmt(dims.w)} W × ${fmt(dims.d)} D, ${fmt(dims.h)} tall)`);
  // Top first, as the stack is seen.
  for (let i = c.things.length - 1; i >= 0; i--) {
    const t = c.things[i];
    const kind = !mixed ? '' : t.kind === 'bin' ? `${boxes[i].type!.code} ` : 'item ';
    const name = t.kind === 'item' || t.label ? `"${t.label}"` : '(no label)';
    // "nothing on top": this one carries nothing (a bin or an item that says so).
    lines.push(`${indent}    L${i + 1} ${kind}${idCol(t.ref)}[${code(i + 1)}] ${name}${t.turned && !allTurned ? ', turned' : ''}${t.noTop ? ', nothing on top' : ''}`);
    if (t.contents.trim()) lines.push(`${indent}       contents: ${oneLine(t.contents)}`);
    if (t.notes.trim()) lines.push(`${indent}       notes: ${oneLine(t.notes)}`);
  }
  return lines;
}

export function exportText(layout: SizedLayout): string {
  const L: string[] = [];
  const date = new Date().toLocaleString();
  L.push(`SHELFVIS LAYOUT: ${layoutName(layout)}`);
  L.push(`Exported ${date}. All sizes in ${unitWord()}. Columns numbered left → right, levels (L) bottom → top.`);
  if (showsIds(layout)) L.push('IDs (B-001 for bins, I-001 for items) are permanent: they stay the same wherever a thing is moved. Codes in [brackets] say where it is now.');
  const { gap, headroom } = layout.settings;
  L.push(`Rules: ${gap > 0 ? `${lenText(gap)} gap between columns` : 'columns may touch'}, ${headroom > 0 ? `${lenText(headroom)} headroom above stacks` : 'no headroom above stacks'}.`);
  if ([...layout.units].some((u) => u.shelves.some(hasBackRow))) L.push('Everything stands at the front edge of its shelf unless it says how far back it is ("6" back").');
  L.push('');

  layout.units.forEach((unit) => {
    L.push(`${'='.repeat(4)} ${unit.name.toUpperCase()} ${'='.repeat(Math.max(4, 60 - unit.name.length))}`);
    unit.shelves.forEach((shelf) => {
      const cols = sortedColumns(shelf);
      L.push('');
      L.push(`  ${shelf.name} (${shelf.code}) — ${fmt(shelf.w)} W × ${fmt(shelf.d)} D × ${fmt(shelf.h)} clear${shelf.open ? ' (open top)' : ''}; max stack ${fmt(usableHeight(layout, shelf))}`);
      if (!cols.length) {
        L.push('    (empty)');
        return;
      }
      cols.forEach((c, i) => {
        const back = backNote(c);
        L.push(...columnText(layout, c, (lvl) => locationCode(layout, c.id, lvl), '    ', `C${i + 1} @ ${lenText(c.x)} from left${back ? `, ${back}` : ''}: `));
      });
      L.push(`    free width: ${lenText(freeWidth(layout, shelf))} (largest space ${lenText(largestFree(layout, shelf))})${hasBackRow(shelf) ? ', clear from front to back' : ''}`);
    });
    L.push('');
  });

  L.push(`==== HOLDING AREA (not on a shelf) ${'='.repeat(30)}`);
  if (!layout.holding.length) L.push('  (empty)');
  layout.holding.forEach((c, i) => L.push(...columnText(layout, c, (lvl) => locationCode(layout, c.id, lvl), '  ', `#${i + 1}: `)));
  L.push('');

  L.push(`==== BIN TOTALS ${'='.repeat(48)}`);
  // Every size is there to use, so only the ones this layout has, or that are counted as owned, are listed.
  let listed = 0;
  for (const [typeId, n] of countBins(layout)) {
    const t = getType(layout, typeId);
    if (!t || (n.total === 0 && t.owned === null)) continue;
    listed++;
    const owned = t.owned === null ? '' : `  | owned ${t.owned}${n.total > t.owned ? `  → BUY ${n.total - t.owned} MORE` : ''}`;
    // Where the size comes from is said for Custom bins: one of them may have the code of a catalog size.
    const name = t.group === 'mine' ? `${t.name} (${groupLabel(t.group)})` : t.name;
    L.push(`  ${t.code.padEnd(4)} ${name.padEnd(24)} ${String(n.total).padStart(3)} used (${n.placed} on shelves, ${n.holding} holding)${owned}`);
  }
  if (!listed) L.push('  No bins.');
  let items = 0;
  for (const t of allThings(layout)) if (t.kind === 'item') items++;
  L.push(`  Custom items: ${items}`);
  L.push('');

  const problems = validateLayout(layout);
  L.push(`==== PROBLEMS ${'='.repeat(50)}`);
  if (!problems.length) L.push('  None — everything fits.');
  for (const p of problems) L.push(`  ${p.level === 'error' ? 'ERROR' : 'WARN '} ${p.message}`);
  return L.join('\n') + '\n';
}

export interface SearchHit {
  key: string;
  select: { kind: 'bin'; binId: string } | { kind: 'item'; itemId: string } | { kind: 'column'; columnId: string };
  title: string;
  /** Permanent ID; null when the layout shows position codes only. */
  id: string | null;
  /** The shelf it is on, and how far back it stands there if it is not at the front. */
  where: string;
  code: string;
  snippet: string;
}

/**
 * Search all bins and items by label, contents, notes and bin type (each bin's own, in a mixed stack); "turned" finds
 * the things that are. Each thing of a column is found on its own.
 * Returns matches with location and a snippet.
 * Something that looks like an ID ("b-042", "B042", "b42") also finds that bin or item, listed first,
 * unless the layout shows position codes only.
 */
export function search(layout: SizedLayout, query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const ids = showsIds(layout);
  const idLike = ids && /^[bi]-?\d+$/.test(q);
  const wanted = idLike ? refNumber(q) : null;
  const compact = q.replace('-', '');
  /** 2 = this very ID, 1 = an ID that starts like this (still being typed), 0 = no. */
  const idMatch = (ref: string): 0 | 1 | 2 => {
    if (!idLike || ref[0]?.toLowerCase() !== q[0]) return 0;
    if (refNumber(ref) === wanted) return 2;
    return ref.toLowerCase().replace('-', '').startsWith(compact) ? 1 : 0;
  };
  const exact: SearchHit[] = [];
  const out: SearchHit[] = [];
  const visit = (unit: Unit | null, shelf: Shelf | null, cols: Column[]) => {
    for (const c of cols) {
      const back = shelf ? backNote(c) : '';
      const where = shelfLabel(unit, shelf) + (back ? ` · ${back}` : '');
      columnBoxes(layout, c).forEach(({ thing: t, type }, i) => {
        const hay = [t.label, t.contents, t.notes, type?.code ?? '', t.turned ? 'turned' : ''].join('\n');
        const byId = idMatch(t.ref);
        if (!byId && !hay.toLowerCase().includes(q)) return;
        const level = levelOf(c, i);
        const turned = t.turned ? ' · turned' : '';
        (byId === 2 ? exact : out).push(
          t.kind === 'bin'
            ? { key: t.id, select: { kind: 'bin', binId: t.id }, title: `${t.label || '(no label)'} · ${type!.code}${turned}`, id: ids ? t.ref : null, where, code: locationCode(layout, c.id, level), snippet: snippet(hay, q) }
            : {
                key: level ? t.id : c.id, select: level ? { kind: 'item', itemId: t.id } : { kind: 'column', columnId: c.id },
                title: `${t.label || 'Custom item'}${turned}`, id: ids ? t.ref : null, where, code: locationCode(layout, c.id, level), snippet: snippet(hay, q),
              },
        );
      });
    }
  };
  for (const u of layout.units) for (const s of u.shelves) visit(u, s, sortedColumns(s));
  visit(null, null, layout.holding);
  return [...exact, ...out];
}

function snippet(hay: string, q: string): string {
  const flat = hay.replace(/\s+/g, ' ');
  const i = flat.toLowerCase().indexOf(q);
  if (i < 0) return '';
  const a = Math.max(0, i - 24);
  return (a > 0 ? '…' : '') + flat.slice(a, i + q.length + 32) + (i + q.length + 32 < flat.length ? '…' : '');
}

