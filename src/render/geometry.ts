/**
 * Drawing geometry, in inches (SVG user units = inches).
 * Shared by the interactive canvas and the exports so they always match.
 */
import { columnDims } from '../model/rules';
import type { Column, Layout, Shelf, Unit } from '../model/types';

export const G = {
  /** Left gutter per unit holding the big shelf codes. */
  GUTTER: 5,
  POST: 1.5,
  BOARD: 1.25,
  CAP: 1.25,
  FOOT: 2,
  UNIT_GAP: 10,
  MARGIN: 2.5,
  TITLE: 4,
  HOLD_GAP: 5,
  HOLD_TITLE: 3.5,
  HOLD_PAD: 1.5,
  HOLD_SPACING: 1.5,
  HOLD_MIN_H: 8,
};

export interface ShelfGeo {
  shelf: Shelf;
  unit: Unit;
  unitIndex: number;
  /** Interior left edge (x = 0 on the shelf). */
  x0: number;
  floorY: number;
  topY: number;
}

export interface UnitGeo {
  unit: Unit;
  unitIndex: number;
  /** Outer left edge (start of the label gutter). */
  x: number;
  /** Left edge of the frame (first post). */
  frameX: number;
  y: number;
  /** Total width including the gutter. */
  w: number;
  h: number;
  capped: boolean;
  shelves: ShelfGeo[];
}

export interface HoldItemGeo {
  column: Column;
  x: number;
  floorY: number;
}

export interface HoldGeo {
  x: number;
  y: number;
  w: number;
  h: number;
  items: HoldItemGeo[];
}

export interface Geo {
  width: number;
  height: number;
  units: UnitGeo[];
  holding: HoldGeo | null;
}

export function computeGeometry(layout: Layout, unitIds: string[] | 'all', showHolding: boolean): Geo {
  const units = layout.units
    .map((unit, unitIndex) => ({ unit, unitIndex }))
    .filter(({ unit }) => unitIds === 'all' || unitIds.includes(unit.id));

  const heightOf = (u: Unit) =>
    (u.shelves[0] && !u.shelves[0].open ? G.CAP : 0) + u.shelves.reduce((s, sh) => s + sh.h + G.BOARD, 0) + G.FOOT;
  const maxH = Math.max(20, ...units.map(({ unit }) => heightOf(unit)));
  const floor = G.MARGIN + G.TITLE + maxH;

  const out: UnitGeo[] = [];
  let x = G.MARGIN;
  for (const { unit, unitIndex } of units) {
    const innerW = Math.max(20, ...unit.shelves.map((s) => s.w));
    const frameX = x + G.GUTTER;
    const w = G.GUTTER + innerW + 2 * G.POST;
    const h = heightOf(unit);
    const y = floor - h;
    const capped = !!unit.shelves[0] && !unit.shelves[0].open;
    let cursor = y + (capped ? G.CAP : 0);
    const shelves: ShelfGeo[] = unit.shelves.map((shelf) => {
      const topY = cursor;
      const floorY = cursor + shelf.h;
      cursor = floorY + G.BOARD;
      return { shelf, unit, unitIndex, x0: frameX + G.POST, floorY, topY };
    });
    out.push({ unit, unitIndex, x, frameX, y, w, h, capped, shelves });
    x += w + G.UNIT_GAP;
  }
  let width = Math.max(x - G.UNIT_GAP + G.MARGIN, 60);
  let height = floor + G.MARGIN;

  let holding: HoldGeo | null = null;
  if (showHolding) {
    const hx = G.MARGIN;
    const hw = width - 2 * G.MARGIN;
    const hy = floor + G.HOLD_GAP;
    const items: HoldItemGeo[] = [];
    // flow layout with wrapping
    const rows: Array<{ cols: Array<{ column: Column; x: number; w: number }>; h: number }> = [];
    let row = { cols: [] as Array<{ column: Column; x: number; w: number }>, h: 0 };
    let cx = hx + G.HOLD_PAD;
    for (const c of layout.holding) {
      const d = columnDims(layout, c);
      if (row.cols.length && cx + d.w > hx + hw - G.HOLD_PAD) {
        rows.push(row);
        row = { cols: [], h: 0 };
        cx = hx + G.HOLD_PAD;
      }
      row.cols.push({ column: c, x: cx, w: d.w });
      row.h = Math.max(row.h, d.h);
      cx += d.w + G.HOLD_SPACING;
    }
    if (row.cols.length) rows.push(row);
    let cy = hy + G.HOLD_TITLE;
    for (const r of rows) {
      const floorY = cy + r.h;
      for (const c of r.cols) items.push({ column: c.column, x: c.x, floorY });
      cy = floorY + G.HOLD_SPACING;
    }
    const hh = Math.max(G.HOLD_MIN_H, cy - hy + G.HOLD_PAD);
    holding = { x: hx, y: hy, w: hw, h: hh, items };
    height = hy + hh + G.MARGIN;
    // a very wide holding row could exceed width – never happens because we wrap, but guard anyway
    width = Math.max(width, hw + 2 * G.MARGIN);
  }
  return { width, height, units: out, holding };
}

/** Which shelf / holding zone contains an SVG point (inches)? */
export function hitZone(geo: Geo, x: number, y: number): { kind: 'shelf'; sg: ShelfGeo } | { kind: 'holding' } | null {
  for (const u of geo.units) {
    if (x < u.x - 0.5 || x > u.x + u.w + 0.5) continue;
    for (const sg of u.shelves) {
      if (y >= sg.topY - 0.25 && y <= sg.floorY + G.BOARD && x >= sg.x0 - G.POST && x <= sg.x0 + sg.shelf.w + G.POST) return { kind: 'shelf', sg };
    }
  }
  const h = geo.holding;
  if (h && x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return { kind: 'holding' };
  return null;
}

/** Lighten a #rrggbb colour towards white by `amount` (0..1). */
export function tint(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  const c = [1, 2, 3].map((i) => parseInt(m[i], 16));
  const mix = c.map((v) => Math.round(v + (255 - v) * amount));
  return '#' + mix.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Darken a #rrggbb colour towards black by `amount`. */
export function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  const c = [1, 2, 3].map((i) => Math.round(parseInt(m[i], 16) * (1 - amount)));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Truncate text to roughly fit a width (inches) at a font size (inches). */
export function fitText(text: string, maxW: number, font: number, bold = false): string {
  const per = font * (bold ? 0.6 : 0.54);
  const max = Math.floor(maxW / per);
  if (max <= 0) return '';
  if (text.length <= max) return text;
  if (max <= 1) return '…';
  return text.slice(0, max - 1).trimEnd() + '…';
}
