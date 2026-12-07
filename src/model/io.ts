/**
 * Import / export: JSON (full backup), plain text and CSV.
 */
import { DEFAULT_SETTINGS, layoutName, uid } from './defaults';
import {
  columnDims, countBins, fmt, freeWidth, getType, inch, largestFree, locationCode, shelfLabel, sortedColumns,
  structuralProblems, typeOf, usableHeight, validateLayout,
} from './rules';
import type { Bin, BinType, Column, CustomItem, Layout, Shelf, Unit } from './types';

// ---------------------------------------------------------------------------
// JSON
// ---------------------------------------------------------------------------

export function exportJSON(layout: Layout): string {
  return JSON.stringify(layout, null, 2);
}

export class ImportError extends Error {}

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
const color = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback);
const id = (v: unknown, prefix: string) => (typeof v === 'string' && v.length > 0 && v.length < 100 ? v : uid(prefix));

/**
 * Parse and sanitise a layout file. Throws ImportError with a readable
 * message if the file is not a ShelfVis layout. IDs are kept so
 * references stay intact; duplicates are re-issued.
 *
 * `lenient` is for data this app saved itself: it skips the cross-field checks
 * (overlap < height, headroom < shortest shelf) that older versions did not
 * enforce, so such a layout still opens and shows up as a problem to fix.
 */
export function parseLayout(text: string, opts: { lenient?: boolean } = {}): Layout {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ImportError('This file is not valid JSON.');
  }
  if (!isObj(raw) || raw.schema !== 'shelfvis') throw new ImportError('This is not a ShelfVis layout file (missing "schema": "shelfvis").');
  if (raw.version !== 1) throw new ImportError(`Unsupported layout version ${String(raw.version)}.`);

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
  };

  if (!Array.isArray(raw.binTypes)) throw new ImportError('Missing bin types.');
  const binTypes: BinType[] = raw.binTypes.map((t, i) => {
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
    };
  });
  const typeIds = new Set(binTypes.map((t) => t.id));

  const parseBin = (b: unknown): Bin => {
    const o = isObj(b) ? b : {};
    return { id: uniq(o.id, 'b-'), label: str(o.label), contents: str(o.contents), notes: str(o.notes), color: o.color ? color(o.color, '#64748b') : null };
  };
  const parseItem = (it: unknown): CustomItem => {
    const o = isObj(it) ? it : {};
    const label = str(o.label, 'Custom item');
    return {
      id: uniq(o.id, 'i-'), label, w: num(o.w, `"${label}" width`), d: num(o.d, `"${label}" depth`), h: num(o.h, `"${label}" height`),
      contents: str(o.contents), notes: str(o.notes), color: color(o.color, '#475569'),
    };
  };
  const parseColumns = (cols: unknown): Column[] => {
    if (!Array.isArray(cols)) return [];
    const out: Column[] = [];
    for (const c of cols) {
      if (!isObj(c)) continue;
      const x = c.x === undefined ? 0 : num(c.x, 'Column position', { allowZero: true, min: -10000 });
      if (c.kind === 'item') out.push({ id: uniq(c.id, 'c-'), kind: 'item', x, item: parseItem(c.item) });
      else if (c.kind === 'stack') {
        const typeId = str(c.typeId);
        if (!typeIds.has(typeId)) throw new ImportError(`A stack refers to unknown bin type "${typeId}".`);
        const bins = Array.isArray(c.bins) ? c.bins.map(parseBin) : [];
        if (bins.length) out.push({ id: uniq(c.id, 'c-'), kind: 'stack', x, typeId, bins });
      }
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
        open: Boolean(o.open), columns: parseColumns(o.columns),
      };
    });
    return { id: uniq(u.id, 'u-'), name, shelves };
  });

  const layout: Layout = {
    schema: 'shelfvis',
    version: 1,
    id: id(raw.id, 'l-'),
    name: str(raw.name, 'Imported layout') || 'Imported layout',
    settings,
    binTypes,
    units,
    holding: parseColumns(raw.holding),
    updatedAt: new Date().toISOString(),
  };
  if (!opts.lenient) {
    const [bad] = structuralProblems(layout);
    if (bad) throw new ImportError(bad);
  }
  return layout;
}

// ---------------------------------------------------------------------------
// Rows (shared by text + CSV)
// ---------------------------------------------------------------------------

export interface Row {
  location: string;
  unit: string;
  shelf: string;
  column: number | '';
  level: number | '';
  kind: 'bin' | 'item';
  type: string;
  label: string;
  contents: string;
  notes: string;
  w: number;
  d: number;
  h: number;
  x: number | '';
}

function rows(layout: Layout): Row[] {
  const out: Row[] = [];
  const emit = (unit: Unit | null, shelf: Shelf | null, cols: Column[], colNo: (c: Column, i: number) => number) => {
    cols.forEach((c, i) => {
      if (c.kind === 'item') {
        out.push({
          location: locationCode(layout, c.id), unit: unit?.name ?? '', shelf: shelf?.name ?? 'Holding area', column: colNo(c, i), level: '',
          kind: 'item', type: 'Custom', label: c.item.label, contents: c.item.contents, notes: c.item.notes,
          w: c.item.w, d: c.item.d, h: c.item.h, x: shelf ? c.x : '',
        });
      } else {
        const t = typeOf(layout, c);
        c.bins.forEach((b, bi) => {
          out.push({
            location: locationCode(layout, c.id, bi + 1), unit: unit?.name ?? '', shelf: shelf?.name ?? 'Holding area', column: colNo(c, i), level: bi + 1,
            kind: 'bin', type: t.code, label: b.label, contents: b.contents, notes: b.notes, w: t.w, d: t.d, h: t.h, x: shelf ? c.x : '',
          });
        });
      }
    });
  };
  for (const unit of layout.units) for (const shelf of unit.shelves) emit(unit, shelf, sortedColumns(shelf), (_c, i) => i + 1);
  emit(null, null, layout.holding, (_c, i) => i + 1);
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

export function exportCSV(layout: Layout): string {
  const head = ['Location', 'Unit', 'Shelf', 'Column', 'Level (1=bottom)', 'Kind', 'Type', 'Label', 'Contents', 'Notes', 'Width (in)', 'Depth (in)', 'Height (in)', 'From left (in)'];
  const body = rows(layout).map((r) =>
    [r.location, r.unit, r.shelf, r.column, r.level, r.kind, r.type, r.label, r.contents, r.notes, r.w, r.d, r.h, r.x].map(csvCell).join(','),
  );
  // The byte-order mark makes Excel read the file as UTF-8 (accents, ″, × …).
  return '\uFEFF' + [head.map(csvCell).join(','), ...body].join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------------
// Plain text
// ---------------------------------------------------------------------------

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, '; ').trim();

function columnText(layout: Layout, c: Column, code: (level?: number) => string, indent: string, prefix: string): string[] {
  const lines: string[] = [];
  const dims = columnDims(layout, c);
  if (c.kind === 'item') {
    lines.push(`${indent}${prefix}[${code()}] Custom item "${c.item.label}"  ${fmt(c.item.w)} W × ${fmt(c.item.d)} D × ${fmt(c.item.h)} H`);
    if (c.item.contents.trim()) lines.push(`${indent}    contents: ${oneLine(c.item.contents)}`);
    if (c.item.notes.trim()) lines.push(`${indent}    notes: ${oneLine(c.item.notes)}`);
    return lines;
  }
  const t = typeOf(layout, c);
  lines.push(`${indent}${prefix}${t.code} stack × ${c.bins.length}  (${fmt(t.w)} W × ${fmt(t.d)} D, ${fmt(dims.h)} tall)`);
  for (let i = c.bins.length - 1; i >= 0; i--) {
    const b = c.bins[i];
    lines.push(`${indent}    L${i + 1} [${code(i + 1)}] ${b.label ? `"${b.label}"` : '(no label)'}`);
    if (b.contents.trim()) lines.push(`${indent}       contents: ${oneLine(b.contents)}`);
    if (b.notes.trim()) lines.push(`${indent}       notes: ${oneLine(b.notes)}`);
  }
  return lines;
}

export function exportText(layout: Layout): string {
  const L: string[] = [];
  const date = new Date().toLocaleString();
  L.push(`SHELFVIS LAYOUT: ${layoutName(layout)}`);
  L.push(`Exported ${date}. All sizes in inches. Columns numbered left → right, levels (L) bottom → top.`);
  const { gap, headroom } = layout.settings;
  L.push(`Rules: ${gap > 0 ? `${inch(gap)} gap between columns` : 'columns may touch'}, ${headroom > 0 ? `${inch(headroom)} headroom above stacks` : 'no headroom above stacks'}.`);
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
        L.push(...columnText(layout, c, (lvl) => locationCode(layout, c.id, lvl), '    ', `C${i + 1} @ ${fmt(c.x)}" from left: `));
      });
      L.push(`    free width: ${fmt(freeWidth(layout, shelf))}" (largest space ${fmt(largestFree(layout, shelf))}")`);
    });
    L.push('');
  });

  L.push(`==== HOLDING AREA (not on a shelf) ${'='.repeat(30)}`);
  if (!layout.holding.length) L.push('  (empty)');
  layout.holding.forEach((c, i) => L.push(...columnText(layout, c, (lvl) => locationCode(layout, c.id, lvl), '  ', `#${i + 1}: `)));
  L.push('');

  L.push(`==== BIN TOTALS ${'='.repeat(48)}`);
  for (const [typeId, n] of countBins(layout)) {
    const t = getType(layout, typeId);
    if (!t) continue;
    const owned = t.owned === null ? '' : `  | owned ${t.owned}${n.total > t.owned ? `  → BUY ${n.total - t.owned} MORE` : ''}`;
    L.push(`  ${t.code.padEnd(4)} ${t.name.padEnd(22)} ${String(n.total).padStart(3)} used (${n.placed} on shelves, ${n.holding} holding)${owned}`);
  }
  const items = layout.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)).filter((c) => c.kind === 'item').length +
    layout.holding.filter((c) => c.kind === 'item').length;
  L.push(`  Custom items: ${items}`);
  L.push('');

  const problems = validateLayout(layout);
  L.push(`==== PROBLEMS ${'='.repeat(50)}`);
  if (!problems.length) L.push('  None — everything fits.');
  for (const p of problems) L.push(`  ${p.level === 'error' ? 'ERROR' : 'WARN '} ${p.message}`);
  return L.join('\n') + '\n';
}

/** Search all bins/items; returns matches with location and a snippet. */
export function search(layout: Layout, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const out: Array<{ key: string; select: { kind: 'bin'; binId: string } | { kind: 'column'; columnId: string }; title: string; where: string; code: string; snippet: string }> = [];
  const visit = (unit: Unit | null, shelf: Shelf | null, cols: Column[]) => {
    for (const c of cols) {
      if (c.kind === 'item') {
        const hay = [c.item.label, c.item.contents, c.item.notes].join('\n');
        if (hay.toLowerCase().includes(q))
          out.push({ key: c.id, select: { kind: 'column', columnId: c.id }, title: c.item.label || 'Custom item', where: shelfLabel(unit, shelf), code: locationCode(layout, c.id), snippet: snippet(hay, q) });
      } else {
        const t = typeOf(layout, c);
        c.bins.forEach((b, i) => {
          const hay = [b.label, b.contents, b.notes, t.code].join('\n');
          if (hay.toLowerCase().includes(q))
            out.push({ key: b.id, select: { kind: 'bin', binId: b.id }, title: `${b.label || '(no label)'} · ${t.code}`, where: shelfLabel(unit, shelf), code: locationCode(layout, c.id, i + 1), snippet: snippet(hay, q) });
        });
      }
    }
  };
  for (const u of layout.units) for (const s of u.shelves) visit(u, s, sortedColumns(s));
  visit(null, null, layout.holding);
  return out;
}

function snippet(hay: string, q: string): string {
  const flat = hay.replace(/\s+/g, ' ');
  const i = flat.toLowerCase().indexOf(q);
  if (i < 0) return '';
  const a = Math.max(0, i - 24);
  return (a > 0 ? '…' : '') + flat.slice(a, i + q.length + 32) + (i + q.length + 32 < flat.length ? '…' : '');
}

