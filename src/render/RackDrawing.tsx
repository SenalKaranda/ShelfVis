/**
 * Pure SVG drawing of shelving units, bins and items (front elevation).
 * No hooks or DOM access, so it also renders to static markup for exports.
 * Interactive elements carry data-* attributes; the canvas handles events.
 */
import type { ReactNode } from 'react';
import { columnDims, fmt, freeIntervals, typeOf, usableHeight, type DropResult } from '../model/rules';
import type { Column, Layout, Selection } from '../model/types';
import { fitText, G, shade, tint, type Geo } from './geometry';

export interface DrawingProps {
  layout: Layout;
  geo: Geo;
  /** px per inch; when set, width/height attributes are fixed (exports). */
  scale?: number;
  selection?: Selection;
  errorIds?: Set<string>;
  /** bin ids or column ids to highlight (search). */
  highlightIds?: Set<string>;
  /** ids (bin or column) being dragged – drawn faded. */
  fadedIds?: Set<string>;
  preview?: { result: DropResult; label: string } | null;
  title?: string;
  /** Font sizes below this many px are hidden (keeps tiny zoom levels clean). */
  minFontPx?: number;
  pxPerInch?: number;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const INK = '#0f172a';
const FRAME = '#475569';
const BOARD = '#334155';

export function RackDrawing(p: DrawingProps) {
  const { layout, geo } = p;
  const pxPerIn = p.scale ?? p.pxPerInch ?? 10;
  const minIn = (p.minFontPx ?? 5) / pxPerIn; // smallest font (inches) we bother drawing
  const titleH = p.title ? 4 : 0;
  const W = geo.width;
  const H = geo.height + titleH;
  const sel = p.selection;

  const selectedCol = sel?.kind === 'column' ? sel.columnId : null;
  const selectedBin = sel?.kind === 'bin' ? sel.binId : null;
  const selectedShelf = sel?.kind === 'shelf' ? sel.shelfId : null;

  const text = (x: number, y: number, s: string, size: number, opts: { anchor?: 'start' | 'middle' | 'end'; weight?: number; fill?: string; opacity?: number } = {}) =>
    size < minIn || !s ? null : (
      <text x={x} y={y} fontSize={size} fontFamily={FONT} fontWeight={opts.weight ?? 400} fill={opts.fill ?? INK}
        textAnchor={opts.anchor ?? 'start'} opacity={opts.opacity} dominantBaseline="middle" style={{ pointerEvents: 'none' }}>
        {s}
      </text>
    );

  function drawColumn(c: Column, x: number, floorY: number, shelfId: string | null): ReactNode {
    const err = p.errorIds?.has(c.id);
    if (c.kind === 'item') {
      const it = c.item;
      const y = floorY - it.h;
      const faded = p.fadedIds?.has(c.id);
      const isSel = selectedCol === c.id;
      const hl = p.highlightIds?.has(c.id);
      const font = Math.min(1.5, Math.max(0.5, Math.min(it.h * 0.4, it.w * 0.14)));
      return (
        <g key={c.id} data-col-id={c.id} data-shelf-id={shelfId ?? undefined} style={{ cursor: 'grab' }} opacity={faded ? 0.3 : 1}>
          <title>{`${it.label} — custom item ${fmt(it.w)}×${fmt(it.d)}×${fmt(it.h)}"`}</title>
          <rect x={x} y={y} width={it.w} height={it.h} rx={0.3} fill={tint(it.color, 0.78)} stroke={shade(it.color, 0.15)} strokeWidth={0.12} />
          <rect x={x} y={y} width={it.w} height={it.h} rx={0.3} fill="url(#hatch)" />
          {text(x + it.w / 2, y + it.h / 2 - (it.h > 2.6 ? font * 0.45 : 0), fitText(it.label || 'Custom item', it.w - 0.6, font, true), font, { anchor: 'middle', weight: 700 })}
          {it.h > 2.6 && text(x + it.w / 2, y + it.h / 2 + font * 0.75, fitText(`${fmt(it.w)}×${fmt(it.d)}×${fmt(it.h)}`, it.w - 0.6, font * 0.7), font * 0.7, { anchor: 'middle', opacity: 0.7 })}
          {(isSel || hl || err) && (
            <rect x={x - 0.2} y={y - 0.2} width={it.w + 0.4} height={it.h + 0.4} rx={0.4} fill="none"
              stroke={err ? '#dc2626' : isSel ? '#111827' : '#f59e0b'} strokeWidth={isSel ? 0.35 : 0.3} strokeDasharray={err && !isSel ? '0.8 0.4' : undefined} />
          )}
        </g>
      );
    }
    const t = typeOf(layout, c);
    const pitch = Math.max(0.1, t.h - Math.max(0, t.overlap));
    const colFaded = p.fadedIds?.has(c.id);
    const stackSel = selectedCol === c.id;
    const totalH = columnDims(layout, c).h;
    return (
      <g key={c.id} data-col-id={c.id} data-shelf-id={shelfId ?? undefined} opacity={colFaded ? 0.3 : 1}>
        {c.bins.map((b, i) => {
          const y = floorY - i * pitch - t.h;
          const col = b.color ?? t.color;
          const faded = p.fadedIds?.has(b.id);
          const isSel = selectedBin === b.id;
          const hl = p.highlightIds?.has(b.id);
          const mouth = Math.min(t.h * 0.34, 2.2);
          const font = Math.min(1.5, Math.max(0.45, Math.min((t.h - mouth) * 0.42, t.w * 0.16)));
          const label = b.label || '';
          const firstContent = b.contents.split('\n').find((l) => l.trim()) ?? '';
          const bodyMid = y + mouth + (t.h - mouth) / 2;
          const twoLines = !!firstContent && t.h - mouth > font * 2.6;
          return (
            <g key={b.id} data-bin-id={b.id} style={{ cursor: 'grab' }} opacity={faded ? 0.3 : 1}>
              <title>{`${label || '(no label)'} — ${t.name}${b.contents ? '\n' + b.contents : ''}`}</title>
              <rect x={x} y={y} width={t.w} height={t.h} rx={0.3} fill={tint(col, 0.82)} stroke={shade(col, 0.1)} strokeWidth={0.12} />
              {/* front opening */}
              <path d={`M ${x + 0.35} ${y + 0.25} H ${x + t.w - 0.35} V ${y + mouth * 0.55} Q ${x + t.w - 0.35} ${y + mouth} ${x + t.w - 0.35 - mouth * 0.5} ${y + mouth} H ${x + 0.35 + mouth * 0.5} Q ${x + 0.35} ${y + mouth} ${x + 0.35} ${y + mouth * 0.55} Z`}
                fill={col} opacity={0.85} />
              {label
                ? text(x + t.w / 2, twoLines ? bodyMid - font * 0.55 : bodyMid, fitText(label, t.w - 0.5, font, true), font, { anchor: 'middle', weight: 700 })
                : text(x + t.w / 2, bodyMid, t.code, font * 0.9, { anchor: 'middle', opacity: 0.35, weight: 700 })}
              {twoLines && text(x + t.w / 2, bodyMid + font * 0.75, fitText(firstContent, t.w - 0.5, font * 0.72), font * 0.72, { anchor: 'middle', opacity: 0.7 })}
              {label && t.w >= 5 && text(x + t.w - 0.3, y + mouth * 0.45 + 0.1, t.code, Math.min(0.75, mouth * 0.5), { anchor: 'end', fill: '#fff', weight: 700, opacity: 0.9 })}
              {(isSel || hl) && (
                <rect x={x - 0.15} y={y - 0.15} width={t.w + 0.3} height={t.h + 0.3} rx={0.4} fill="none"
                  stroke={isSel ? '#111827' : '#f59e0b'} strokeWidth={isSel ? 0.35 : 0.3} />
              )}
            </g>
          );
        })}
        {(stackSel || err) && (
          <rect x={x - 0.3} y={floorY - totalH - 0.3} width={t.w + 0.6} height={totalH + 0.3} rx={0.5} fill="none"
            stroke={err ? '#dc2626' : '#111827'} strokeWidth={0.3} strokeDasharray={stackSel ? undefined : '0.8 0.4'} style={{ pointerEvents: 'none' }} />
        )}
      </g>
    );
  }

  const prev = p.preview;
  let previewNode: ReactNode = null;
  if (prev && prev.result.mode !== 'holding' && prev.result.shelfId && prev.result.previewW) {
    for (const u of geo.units) {
      const sg = u.shelves.find((s) => s.shelf.id === prev.result.shelfId);
      if (!sg) continue;
      const r = prev.result;
      const x = sg.x0 + (r.previewX ?? 0);
      const h = r.previewH ?? 1;
      const ok = r.ok;
      previewNode = (
        <g style={{ pointerEvents: 'none' }}>
          <rect x={x} y={sg.floorY - h} width={r.previewW} height={h} rx={0.3}
            fill={ok ? '#22c55e' : '#ef4444'} fillOpacity={0.22} stroke={ok ? '#16a34a' : '#dc2626'} strokeWidth={0.22} strokeDasharray="0.7 0.35" />
          {text(x + (r.previewW ?? 0) / 2, sg.floorY - h - 1, ok ? (r.mode === 'stack' ? `stack ${prev.label}` : `${fmt(r.previewX ?? 0)}" from left`) : 'won’t fit', 0.9, { anchor: 'middle', weight: 700, fill: ok ? '#15803d' : '#b91c1c' })}
        </g>
      );
    }
  }
  const holdHot = prev?.result.mode === 'holding';

  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 ${-titleH} ${W} ${H}`}
      width={p.scale ? Math.round(W * p.scale) : undefined} height={p.scale ? Math.round(H * p.scale) : undefined}
      style={{ display: 'block', fontFamily: FONT }} data-drawing-root="">
      <defs>
        <pattern id="hatch" width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="1.2" stroke="#0f172a" strokeWidth="0.12" opacity="0.18" />
        </pattern>
      </defs>
      <rect x={0} y={-titleH} width={W} height={H} fill="#ffffff" data-bg="" />
      {p.title && text(G.MARGIN, -titleH + 2.2, p.title, 1.6, { weight: 700 })}

      {geo.units.map((u) => {
        const fw = u.w - G.GUTTER; // frame width
        return (
          <g key={u.unit.id}>
            {text(u.frameX + fw / 2, u.y - 1.8, u.unit.name, 1.6, { anchor: 'middle', weight: 700 })}
            {/* posts */}
            <rect x={u.frameX} y={u.y} width={G.POST} height={u.h} fill={FRAME} />
            <rect x={u.frameX + fw - G.POST} y={u.y} width={G.POST} height={u.h} fill={FRAME} />
            {u.capped && <rect x={u.frameX} y={u.y} width={fw} height={G.CAP} fill={BOARD} />}
            {u.shelves.map((sg) => {
              const s = sg.shelf;
              const usable = usableHeight(layout, s);
              const free = freeIntervals(layout, s).reduce((a, [l, r]) => a + (r - l), 0);
              const isSel = selectedShelf === s.id;
              const mid = (sg.topY + sg.floorY) / 2;
              return (
                <g key={s.id}>
                  {/* gutter label */}
                  <g data-shelf-zone={s.id} style={{ cursor: 'pointer' }}>
                    <rect x={u.x} y={sg.topY} width={G.GUTTER - 0.4} height={s.h + G.BOARD} fill={isSel ? '#dbeafe' : 'transparent'} rx={0.4} />
                    {text(u.x + (G.GUTTER - 0.4) / 2, mid - 0.4, fitText(s.code || '?', G.GUTTER - 0.6, 1.6, true), 1.6, { anchor: 'middle', weight: 800, fill: isSel ? '#1d4ed8' : '#334155' })}
                    {text(u.x + (G.GUTTER - 0.4) / 2, mid + 1.2, fitText(s.name, G.GUTTER - 0.4, 0.75), 0.75, { anchor: 'middle', opacity: 0.65 })}
                  </g>
                  {/* clear space (click target) */}
                  <rect x={sg.x0} y={sg.topY} width={s.w} height={s.h} data-shelf-zone={s.id}
                    fill={isSel ? '#dbeafe' : s.open ? '#f8fafc' : '#f1f5f9'} stroke={isSel ? '#2563eb' : s.open ? '#94a3b8' : 'none'}
                    strokeWidth={isSel ? 0.2 : 0.12} strokeDasharray={s.open && !isSel ? '0.8 0.5' : undefined} />
                  {s.open && text(sg.x0 + 0.6, sg.topY + 1, `open top · max ${fmt(usable)}" stack`, 0.8, { opacity: 0.5 })}
                  {/* max stack height guide */}
                  {layout.settings.headroom > 0 && !s.open && (
                    <line x1={sg.x0} x2={sg.x0 + s.w} y1={sg.floorY - usable} y2={sg.floorY - usable} stroke="#94a3b8" strokeWidth={0.06} strokeDasharray="0.5 0.5" style={{ pointerEvents: 'none' }} />
                  )}
                  {/* board */}
                  <rect x={u.frameX} y={sg.floorY} width={fw} height={G.BOARD} fill={BOARD} data-shelf-zone={s.id} />
                  {text(sg.x0 + 0.4, sg.floorY + G.BOARD / 2, `${fmt(s.w)} × ${fmt(s.d)} × ${fmt(s.h)} in`, 0.8, { fill: '#cbd5e1' })}
                  {text(sg.x0 + s.w - 0.4, sg.floorY + G.BOARD / 2, `${fmt(free)}" free`, 0.85, { fill: '#fff', anchor: 'end', weight: 700 })}
                  {s.columns.map((c) => drawColumn(c, sg.x0 + c.x, sg.floorY, s.id))}
                </g>
              );
            })}
            {/* feet */}
            <rect x={u.frameX} y={u.y + u.h - G.FOOT} width={G.POST} height={G.FOOT} fill={shade(FRAME, 0.2)} />
            <rect x={u.frameX + fw - G.POST} y={u.y + u.h - G.FOOT} width={G.POST} height={G.FOOT} fill={shade(FRAME, 0.2)} />
          </g>
        );
      })}

      {geo.holding && (
        <g>
          <rect x={geo.holding.x} y={geo.holding.y} width={geo.holding.w} height={geo.holding.h} rx={0.8} data-hold-zone=""
            fill={holdHot ? '#dcfce7' : '#fafaf9'} stroke={holdHot ? '#16a34a' : '#a8a29e'} strokeWidth={holdHot ? 0.25 : 0.12} strokeDasharray="1 0.6" />
          {text(geo.holding.x + 1, geo.holding.y + 1.7, `Holding area — not on a shelf (${layout.holding.length})`, 1, { weight: 700, opacity: 0.75 })}
          {!layout.holding.length && text(geo.holding.x + geo.holding.w / 2, geo.holding.y + geo.holding.h / 2 + 1, 'Drag bins or items here to take them off a shelf', 0.9, { anchor: 'middle', opacity: 0.45 })}
          {geo.holding.items.map((it) => drawColumn(it.column, it.x, it.floorY, null))}
        </g>
      )}
      {previewNode}
    </svg>
  );
}
