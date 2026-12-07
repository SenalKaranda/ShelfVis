import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { StartDrag } from '../app/useDragController';
import { columnDims, fmt, showsIds, sortedColumns, typeOf, usableHeight, type DropResult } from '../model/rules';
import type { Layout, Selection, Shelf } from '../model/types';
import { fitText } from '../render/geometry';
import { ColumnFront, FONT, HatchDefs, Txt, type ColumnStyle } from '../render/RackDrawing';
import { binColors, type DrawTheme } from '../render/theme';
import { useLatest } from '../state/useLatest';

export type StageHit = { shelfId: string; x: number; y: number } | null;

export interface StageHandle {
  hitTest(clientX: number, clientY: number): StageHit;
  edgeScroll(clientX: number, clientY: number): void;
}

export interface StagePreview {
  result: DropResult;
  label: string;
  d: number;
}

interface Props {
  layout: Layout;
  shelf: Shelf;
  theme: DrawTheme;
  showPlan: boolean;
  selection: Selection;
  errorIds: Set<string>;
  highlightIds: Set<string>;
  fadedIds: Set<string>;
  preview: StagePreview | null;
  onStartDrag: StartDrag;
  onSelect: (s: Selection) => void;
  onOpen: (s: Selection) => void;
  /** 1 = fit the shelf to the available space. */
  zoom?: number;
}

// geometry constants (inches)
const M = 1.6;
const POST = 1.2;
const BOARD = 1.2;
const RULER = 2.4;
const PLAN_LABEL = 2.2;
const GAP = 2.6;

/** Extra margin needed to show something that sticks out `n` inches where `room` inches are already free. */
const extra = (n: number, room: number) => (n > 0 ? Math.max(0, n + 0.6 - room) : 0);

function stageGeo(layout: Layout, shelf: Shelf, showPlan: boolean) {
  // Things that no longer fit (too tall, or past either end) still have to be
  // visible, so the drawing grows to hold them instead of cropping them.
  let over = 0;
  let left = 0;
  let right = 0;
  for (const c of shelf.columns) {
    const d = columnDims(layout, c);
    over = Math.max(over, d.h - shelf.h);
    left = Math.max(left, -c.x);
    right = Math.max(right, c.x + d.w - shelf.w);
  }
  const SIDE = M + POST;
  const x0 = SIDE + extra(left, SIDE);
  const W = x0 + shelf.w + SIDE + extra(right, SIDE);
  const planTop = M + PLAN_LABEL;
  const planBottom = planTop + shelf.d;
  const topY = (showPlan ? planBottom + GAP + (shelf.open ? 0 : BOARD) : M + (shelf.open ? 1.5 : BOARD)) + (over > 0 ? over + 0.6 : 0);
  const floorY = topY + shelf.h;
  const H = floorY + BOARD + RULER + M * 0.6;
  return { x0, W, H, planTop, planBottom, topY, floorY };
}

export const ShelfStage = forwardRef<StageHandle, Props>(function ShelfStage(p, ref) {
  const { layout, shelf, theme: th } = p;
  const scrollRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 900, h: 600 });
  const g = useMemo(() => stageGeo(layout, shelf, p.showPlan), [layout, shelf, p.showPlan]);
  // Read by hitTest during a drag, which must see the shelf as it is now.
  const gRef = useLatest(g);
  const shelfRef = useLatest(shelf);
  const selectionRef = useLatest(p.selection);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const pad = 32;
  const fit = Math.max(4, Math.min(30, (box.w - pad) / g.W, (box.h - pad) / g.H));
  const scale = Math.min(60, fit * (p.zoom ?? 1));

  // new shelf → start at the left; zoom change → keep the selection in view
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ left: 0, top: 0 });
  }, [shelf.id]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || (p.zoom ?? 1) <= 1) return;
    // Only a zoom change scrolls; selecting something must not move the view.
    const sel = selectionRef.current;
    const id = sel?.kind === 'bin' ? `[data-bin-id="${sel.binId}"]` : sel?.kind === 'column' ? `[data-col-id="${sel.columnId}"]` : null;
    const el = id ? host.querySelector(id) : null;
    el?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [p.zoom, selectionRef]);

  const toSvg = (clientX: number, clientY: number) => {
    const svg = hostRef.current?.querySelector('svg');
    const ctm = svg?.getScreenCTM();
    if (!ctm) return null;
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  };

  useImperativeHandle(ref, () => ({
    hitTest(clientX, clientY) {
      const el = scrollRef.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
      const pt = toSvg(clientX, clientY);
      if (!pt) return null;
      const G = gRef.current;
      const s = shelfRef.current;
      if (pt.x < G.x0 - POST - 1 || pt.x > G.x0 + s.w + POST + 1) return null;
      // front view
      if (pt.y >= G.topY - BOARD - 1 && pt.y <= G.floorY + BOARD + RULER)
        return { shelfId: s.id, x: pt.x - G.x0, y: Math.max(0, G.floorY - pt.y) };
      // plan view → floor position (or top of an identical stack)
      if (p.showPlan && pt.y >= G.planTop - 1 && pt.y <= G.planBottom + GAP) return { shelfId: s.id, x: pt.x - G.x0, y: 1e3 };
      return null;
    },
    edgeScroll(clientX, clientY) {
      const el = scrollRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return;
      if (clientY < r.top + 36) el.scrollTop -= 12;
      else if (clientY > r.bottom - 36) el.scrollTop += 12;
      if (clientX < r.left + 48) el.scrollLeft -= 14;
      else if (clientX > r.right - 48) el.scrollLeft += 14;
    },
  }));

  const colLeft = (id: string) => {
    const c = shelf.columns.find((k) => k.id === id);
    return c ? g.x0 + c.x : 0;
  };

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    const t = e.target as Element;
    const binEl = t.closest('[data-bin-id]');
    const colEl = t.closest('[data-col-id]');
    const pt = toSvg(e.clientX, e.clientY);
    if (!pt) return;
    if (binEl && colEl) {
      const binId = binEl.getAttribute('data-bin-id')!;
      const columnId = colEl.getAttribute('data-col-id')!;
      const whole = e.shiftKey;
      e.preventDefault();
      p.onStartDrag(e, whole ? { kind: 'column', columnId } : { kind: 'bin', binId }, pt.x - colLeft(columnId), () =>
        p.onSelect(whole ? { kind: 'column', columnId } : { kind: 'bin', binId }),
      );
      return;
    }
    if (colEl) {
      const columnId = colEl.getAttribute('data-col-id')!;
      e.preventDefault();
      p.onStartDrag(e, { kind: 'column', columnId }, pt.x - colLeft(columnId), () => p.onSelect({ kind: 'column', columnId }));
      return;
    }
    p.onSelect(null);
  }

  function onDoubleClick(e: React.MouseEvent) {
    const t = e.target as Element;
    const binEl = t.closest('[data-bin-id]');
    const colEl = t.closest('[data-col-id]');
    if (binEl) p.onOpen({ kind: 'bin', binId: binEl.getAttribute('data-bin-id')! });
    else if (colEl) p.onOpen({ kind: 'column', columnId: colEl.getAttribute('data-col-id')! });
  }

  const usable = usableHeight(layout, shelf);
  const frameL = g.x0 - POST;
  const frameR = g.x0 + shelf.w;
  const prev = p.preview?.result.shelfId === shelf.id && p.preview.result.mode !== 'holding' ? p.preview : null;
  // Neighbours the drop would push aside: faded where they are, outlined where they would end up.
  const pushed = (prev?.result.ok ? (prev.result.moves ?? []) : []).flatMap((m) => {
    const c = shelf.columns.find((k) => k.id === m.columnId);
    return c ? [{ id: c.id, x: g.x0 + m.x, ...columnDims(layout, c) }] : [];
  });
  const fadedIds = pushed.length ? new Set([...p.fadedIds, ...pushed.map((m) => m.id)]) : p.fadedIds;
  const st: ColumnStyle = {
    theme: th, selection: p.selection, errorIds: p.errorIds, highlightIds: p.highlightIds, fadedIds, minIn: 6 / scale, ids: showsIds(layout),
  };

  // ticks for the ruler
  const ticks: number[] = [];
  for (let i = 0; i <= Math.floor(shelf.w); i++) ticks.push(i);

  const selectedColId =
    p.selection?.kind === 'column'
      ? p.selection.columnId
      : p.selection?.kind === 'bin'
        ? shelf.columns.find((c) => c.kind === 'stack' && c.bins.some((b) => b.id === (p.selection as { binId: string }).binId))?.id
        : undefined;

  return (
    <div className="stage-scroll" ref={scrollRef} data-shortcut-scope="">
      <div className="stage-host" ref={hostRef} style={{ width: Math.round(g.W * scale), height: Math.round(g.H * scale) }}
        onPointerDown={onPointerDown} onDoubleClick={onDoubleClick}>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${g.W} ${g.H}`} width="100%" height="100%" style={{ display: 'block', fontFamily: FONT }}>
          <defs><HatchDefs theme={th} /></defs>

          {/* ---------- top-down plan ---------- */}
          {p.showPlan && (
            <g>
              <Txt x={g.x0} y={M + 0.9} s="TOP-DOWN" size={0.85} weight={700} fill={th.inkDim} />
              <Txt x={g.x0 + 6.2} y={M + 0.9} s={`back of shelf ↑ · ${fmt(shelf.d)} in deep · front ↓`} size={0.8} fill={th.inkDim} />
              <rect x={g.x0} y={g.planTop} width={shelf.w} height={shelf.d} rx={0.3} fill={th.plan} stroke={th.planGrid} strokeWidth={0.1} />
              {Array.from({ length: Math.floor(shelf.d / 5) }, (_, i) => (i + 1) * 5).map((d) => (
                <g key={d}>
                  <line x1={g.x0} x2={g.x0 + shelf.w} y1={g.planBottom - d} y2={g.planBottom - d} stroke={th.planGrid} strokeWidth={0.06} strokeDasharray="0.4 0.4" />
                  <Txt x={g.x0 - 0.35} y={g.planBottom - d} s={`${d}`} size={0.6} anchor="end" fill={th.inkDim} minIn={st.minIn} />
                </g>
              ))}
              {sortedColumns(shelf).map((c) => {
                const d = columnDims(layout, c);
                const color = c.kind === 'item' ? c.item.color : typeOf(layout, c).color;
                const k = binColors(color, th);
                const x = g.x0 + c.x;
                const y = g.planBottom - d.d;
                const label = c.kind === 'item' ? c.item.label : `${typeOf(layout, c).code}${c.bins.length > 1 ? ` ×${c.bins.length}` : ''}`;
                const font = Math.min(1.1, Math.max(0.5, d.w * 0.12));
                const sel = selectedColId === c.id;
                const err = p.errorIds.has(c.id);
                return (
                  <g key={c.id} data-col-id={c.id} style={{ cursor: 'grab' }} opacity={fadedIds.has(c.id) ? 0.3 : 1}>
                    <title>{`${label}: ${fmt(d.w)} wide × ${fmt(d.d)} deep — ${fmt(shelf.d - d.d)} in left behind it`}</title>
                    <rect x={x} y={y} width={d.w} height={d.d} rx={0.35} fill={k.body} stroke={sel ? th.select : err ? th.error : k.stroke}
                      strokeWidth={sel ? 0.3 : 0.1} strokeDasharray={err && !sel ? '0.8 0.4' : undefined} />
                    {c.kind === 'item' && <rect x={x} y={y} width={d.w} height={d.d} rx={0.35} fill="url(#hatch)" />}
                    <rect x={x} y={g.planBottom - 0.45} width={d.w} height={0.45} fill={color} opacity={0.9} />
                    <Txt x={x + d.w / 2} y={y + d.d / 2 - font * 0.45} s={fitText(label, d.w - 0.6, font, true)} size={font} anchor="middle" weight={650} fill={k.text} minIn={st.minIn} />
                    <Txt x={x + d.w / 2} y={y + d.d / 2 + font * 0.75} s={fitText(`${fmt(d.d)}″ deep`, d.w - 0.6, font * 0.72)} size={font * 0.72} anchor="middle" fill={k.textDim} minIn={st.minIn} />
                  </g>
                );
              })}
              {pushed.map((m) => (
                <rect key={m.id} x={m.x} y={g.planBottom - m.d} width={m.w} height={m.d} rx={0.35}
                  fill={th.ink} fillOpacity={0.05} stroke={th.ink} strokeWidth={0.14} strokeDasharray="0.5 0.35" style={{ pointerEvents: 'none' }} />
              ))}
              {prev?.result.previewW && (
                <rect x={g.x0 + (prev.result.previewX ?? 0)} y={g.planBottom - prev.d} width={prev.result.previewW} height={prev.d} rx={0.35}
                  fill={prev.result.ok ? th.ok : th.error} fillOpacity={0.18} stroke={prev.result.ok ? th.ok : th.error} strokeWidth={0.18} strokeDasharray="0.7 0.35" style={{ pointerEvents: 'none' }} />
              )}
              <line x1={g.x0} x2={g.x0 + shelf.w} y1={g.planBottom} y2={g.planBottom} stroke={th.board} strokeWidth={0.3} />
            </g>
          )}

          {/* ---------- front view ---------- */}
          <rect x={frameL} y={g.topY - (shelf.open ? 0 : BOARD)} width={POST} height={g.floorY - g.topY + BOARD * (shelf.open ? 2 : 3)} rx={0.3} fill={th.frame} />
          <rect x={frameR} y={g.topY - (shelf.open ? 0 : BOARD)} width={POST} height={g.floorY - g.topY + BOARD * (shelf.open ? 2 : 3)} rx={0.3} fill={th.frame} />
          {!shelf.open && <rect x={frameL} y={g.topY - BOARD} width={frameR + POST - frameL} height={BOARD} rx={0.2} fill={th.board} />}
          <rect x={g.x0} y={g.topY} width={shelf.w} height={shelf.h}
            fill={shelf.open ? th.shelfOpen : th.shelf} stroke={shelf.open ? th.shelfOpenStroke : 'none'} strokeWidth={0.12} strokeDasharray={shelf.open ? '0.8 0.5' : undefined} />
          {shelf.open && <Txt x={g.x0 + 0.7} y={g.topY + 1.1} s="OPEN TOP" size={0.8} weight={700} fill={th.inkDim} />}
          {layout.settings.headroom > 0 && (
            <g style={{ pointerEvents: 'none' }}>
              <line x1={g.x0} x2={g.x0 + shelf.w} y1={g.floorY - usable} y2={g.floorY - usable} stroke={th.guide} strokeWidth={0.07} strokeDasharray="0.5 0.45" />
              <Txt x={g.x0 + shelf.w - 0.5} y={g.floorY - usable - 0.75} s={`max stack ${fmt(usable)}″`} size={0.75} anchor="end" fill={th.inkDim} minIn={st.minIn} />
            </g>
          )}
          {shelf.columns.length === 0 && !prev && (
            <Txt x={g.x0 + shelf.w / 2} y={g.floorY - shelf.h / 2} s="Empty shelf — drag a bin here from the tray below" size={1.2} anchor="middle" fill={th.inkDim} weight={500} />
          )}
          {shelf.columns.map((c) => <ColumnFront key={c.id} layout={layout} c={c} x={g.x0 + c.x} floorY={g.floorY} st={st} />)}
          <rect x={frameL} y={g.floorY} width={frameR + POST - frameL} height={BOARD} rx={0.2} fill={th.board} />

          {/* ruler */}
          <g style={{ pointerEvents: 'none' }}>
            {ticks.map((i) => {
              const major = i % 10 === 0;
              const mid = i % 5 === 0;
              if (!major && !mid && scale < 7) return null;
              const len = major ? 0.9 : mid ? 0.6 : 0.3;
              return <line key={i} x1={g.x0 + i} x2={g.x0 + i} y1={g.floorY + BOARD + 0.15} y2={g.floorY + BOARD + 0.15 + len} stroke={th.inkDim} strokeWidth={major ? 0.07 : 0.04} opacity={major ? 0.9 : 0.6} />;
            })}
            {ticks.filter((i) => i % 10 === 0 || i === Math.floor(shelf.w)).map((i) => (
              <Txt key={i} x={g.x0 + i} y={g.floorY + BOARD + 1.7} s={`${i}″`} size={0.7} anchor="middle" fill={th.inkDim} minIn={st.minIn} />
            ))}
          </g>

          {pushed.map((m) => (
            <rect key={m.id} data-pushed={m.id} x={m.x} y={g.floorY - m.h} width={m.w} height={m.h} rx={0.4}
              fill={th.ink} fillOpacity={0.05} stroke={th.ink} strokeWidth={0.16} strokeDasharray="0.5 0.35" style={{ pointerEvents: 'none' }} />
          ))}
          {prev?.result.previewW && (
            <g style={{ pointerEvents: 'none' }}>
              <rect x={g.x0 + (prev.result.previewX ?? 0)} y={g.floorY - (prev.result.previewH ?? 1)} width={prev.result.previewW} height={prev.result.previewH} rx={0.4}
                fill={prev.result.ok ? th.ok : th.error} fillOpacity={0.16} stroke={prev.result.ok ? th.ok : th.error} strokeWidth={0.2} strokeDasharray="0.7 0.35" />
              {/* position guides */}
              {prev.result.ok && prev.result.mode === 'floor' && (
                <>
                  <line x1={g.x0} x2={g.x0 + (prev.result.previewX ?? 0)} y1={g.floorY + BOARD + 0.4} y2={g.floorY + BOARD + 0.4} stroke={th.ok} strokeWidth={0.14} />
                  <Txt x={g.x0 + (prev.result.previewX ?? 0) / 2} y={g.floorY + BOARD / 2} s={(prev.result.previewX ?? 0) > 3 ? `${fmt(prev.result.previewX ?? 0)}″ from left` : ''} size={0.75} anchor="middle" weight={700} fill={th.boardText} />
                </>
              )}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
});
