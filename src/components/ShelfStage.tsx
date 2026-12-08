import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { blurActive } from '../app/focus';
import { DRAG_THRESHOLD, type StartDrag } from '../app/useDragController';
import { columnDims, showsIds, sortedColumns, stackCode, typeOf, usableHeight, type DropResult } from '../model/rules';
import { fmt, len, fromUnits, rulerSteps, toUnits } from '../model/units';
import type { Column, SizedLayout, Selection, Shelf } from '../model/types';
import { ColumnFront, FONT, HatchDefs, Txt, type ColumnStyle } from '../render/RackDrawing';
import { emWidth } from '../render/text';
import { binColors, mix, type DrawTheme } from '../render/theme';
import { useLatest } from '../state/useLatest';
import { Navigator } from './Navigator';

export type StageHit = { shelfId: string; x: number; y: number } | null;

export interface StageHandle {
  hitTest(clientX: number, clientY: number): StageHit;
  edgeScroll(clientX: number, clientY: number): void;
  /**
   * Call just before changing the zoom: notes which point of the shelf is at the centre of the
   * visible stage, so that the zoom can keep it there.
   */
  holdCentre(): void;
}

export interface StagePreview {
  result: DropResult;
  label: string;
  d: number;
}

interface Props {
  layout: SizedLayout;
  shelf: Shelf;
  theme: DrawTheme;
  /** Show the depth strip above the front view. */
  showDepth: boolean;
  /** The inspector is open over the right edge: leave room to scroll things out from under it. */
  panel: boolean;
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
  /** Where the overview goes while the drawing is larger than the stage: an element in the stage header. */
  navSlot?: HTMLElement | null;
}

/** The frame, in inches like the shelf itself. */
const POST = 1.2;
const BOARD = 1.2;
/**
 * Everything around the shelf that is not a physical thing keeps its size on
 * screen whatever the zoom, so it is given in CSS px.
 */
const PX = {
  /** Space around the scrolling drawing. */
  pad: 12,
  side: 6,
  top: 8,
  bottom: 6,
  /** Ruler under the floor board: ticks, then the inch labels. */
  ruler: 28,
  /**
   * Depth strip, above the front view: its caption line, then the bars, then a gap before the shelf.
   * The bars' height stands for the full depth of the shelf.
   */
  stripCaption: 18,
  strip: 48,
  stripGap: 8,
  /** No text on the stage is drawn smaller than this. */
  text: 10,
  /** Labels on small bins are this size where they fit, and shrink towards `text` where they do not. */
  label: 12,
  /** Labels on bins stop growing here (at Fit; they scale up with the zoom). */
  labelMax: 17,
  /** The badge on a turned stack or item. */
  badge: 15,
};
const EPS = 1e-6;

/** Extra room for something that sticks `n` inches out past a post. */
const past = (n: number) => (n > 0 ? Math.max(0, n + 0.6 - POST) : 0);

/** How far things stick out of the shelf (inches): they are still drawn, so the drawing grows to hold them. */
function overflow(layout: SizedLayout, shelf: Shelf) {
  let over = 0;
  let left = 0;
  let right = 0;
  for (const c of shelf.columns) {
    const d = columnDims(layout, c);
    over = Math.max(over, d.h - shelf.h);
    left = Math.max(left, -c.x);
    right = Math.max(right, c.x + d.w - shelf.w);
  }
  return { top: over > 0 ? over + 0.6 : 0, left: past(left), right: past(right) };
}

/** The drawing's size: inches that scale with the zoom, plus px that do not. */
function stageSize(layout: SizedLayout, shelf: Shelf, showDepth: boolean) {
  const o = overflow(layout, shelf);
  return {
    o,
    inW: o.left + POST + shelf.w + POST + o.right,
    inH: o.top + (shelf.open ? 0.6 : BOARD) + shelf.h + BOARD,
    pxW: 2 * PX.side,
    pxH: PX.top + (showDepth ? PX.stripCaption + PX.strip + PX.stripGap : 0) + PX.ruler + PX.bottom,
  };
}

/** Where everything is, in inches, at `scale` px per inch. */
function stageGeo(shelf: Shelf, size: ReturnType<typeof stageSize>, scale: number, showDepth: boolean) {
  const u = 1 / scale;
  const x0 = PX.side * u + size.o.left + POST;
  const W = size.inW + size.pxW * u;
  // Top to bottom: the depth strip (if shown), anything that sticks out above the shelf, the shelf, the ruler.
  const stripTop = (PX.top + PX.stripCaption) * u;
  const stripBottom = stripTop + PX.strip * u;
  const frontTop = showDepth ? stripBottom + PX.stripGap * u : PX.top * u;
  const topY = frontTop + size.o.top + (shelf.open ? 0.6 : BOARD);
  const floorY = topY + shelf.h;
  const rulerY = floorY + BOARD;
  const H = size.inH + size.pxH * u;
  return { u, x0, W, H, topY, floorY, rulerY, stripTop, stripBottom, showDepth };
}

/** The part of the scrolling area that can be seen: all of it, less the strip the inspector lies over. */
function visible(el: HTMLElement) {
  const covered = parseFloat(getComputedStyle(el.firstElementChild!).paddingRight) || 0;
  return { w: el.clientWidth - covered, h: el.clientHeight };
}

/** What can be picked on the stage. */
type Picked = { kind: 'bin'; binId: string } | { kind: 'item'; itemId: string } | { kind: 'column'; columnId: string };

const selector = (sel: Selection) =>
  sel?.kind === 'bin' ? `[data-bin-id="${sel.binId}"]` : sel?.kind === 'item' ? `[data-item-id="${sel.itemId}"]` : sel?.kind === 'column' ? `[data-col-id="${sel.columnId}"]` : null;

/** What a press at this element means: a bin, one item of a stack of items, a whole column (Shift, or an item that stands alone), or nothing. */
function targetOf(t: Element, whole: boolean): { sel: Picked; columnId: string } | null {
  const columnId = t.closest('[data-col-id]')?.getAttribute('data-col-id');
  if (!columnId) return null;
  const binId = t.closest('[data-bin-id]')?.getAttribute('data-bin-id');
  // Only the items of a stack carry an id of their own: one that stands alone is its column.
  const itemId = t.closest('[data-item-id]')?.getAttribute('data-item-id');
  return { sel: binId && !whole ? { kind: 'bin', binId } : itemId && !whole ? { kind: 'item', itemId } : { kind: 'column', columnId }, columnId };
}

/** Is this column what is selected, or the stack that holds it? */
function holds(c: Column, sel: Selection): boolean {
  if (sel?.kind === 'column') return c.id === sel.columnId;
  if (sel?.kind === 'bin') return c.kind === 'stack' && c.bins.some((b) => b.id === sel.binId);
  if (sel?.kind === 'item') return c.kind === 'item' && c.items.some((it) => it.id === sel.itemId);
  return false;
}

export const ShelfStage = forwardRef<StageHandle, Props>(function ShelfStage(p, ref) {
  const { layout, shelf, theme: th } = p;
  const zoom = p.zoom ?? 1;
  const scrollRef = useRef<HTMLDivElement>(null);
  /** The same element, as state: the overview needs to know when it exists. */
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  // The whole scrolling area, whether or not the inspector covers part of it (it has no scrollbars
  // to make room for): selecting something must never change the size of the drawing.
  const [box, setBox] = useState({ w: 900, h: 600 });
  const size = useMemo(() => stageSize(layout, shelf, p.showDepth), [layout, shelf, p.showDepth]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const read = () => setBox((b) => (b.w === el.offsetWidth && b.h === el.offsetHeight ? b : { w: el.offsetWidth, h: el.offsetHeight }));
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    setScroller(el);
    return () => ro.disconnect();
  }, []);

  const fit = Math.max(4, Math.min(30, (box.w - 2 * PX.pad - size.pxW) / size.inW, (box.h - 2 * PX.pad - size.pxH) / size.inH));
  const scale = Math.min(60, fit * zoom);
  const g = useMemo(() => stageGeo(shelf, size, scale, p.showDepth), [shelf, size, scale, p.showDepth]);
  const u = g.u;
  const hostW = Math.round(g.W * scale);
  const hostH = Math.round(g.H * scale);
  const left = Math.max(PX.pad, Math.floor((box.w - hostW) / 2));
  const top = Math.max(PX.pad, Math.floor((box.h - hostH) / 2));
  /** The drawing is larger than the stage (zoomed in): there is somewhere to pan to, and the overview shows. */
  const overflowing = left + hostW + PX.pad > box.w || top + hostH + PX.pad > box.h;
  // Read by hitTest during a drag, which must see the shelf as it is now.
  const gRef = useLatest(g);
  const shelfRef = useLatest(shelf);

  // new shelf → start at the left
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ left: 0, top: 0 });
  }, [shelf.id]);

  const selKey = selector(p.selection);

  // Zooming keeps its place. What stays put is the selected bin or item, brought to the middle of
  // the visible stage, or with nothing selected on this shelf, whatever point of the shelf was in
  // the middle before (noted by holdCentre, in inches from the shelf's left end and its floor).
  const held = useRef<{ x: number; y: number } | null>(null);
  const zoomed = useRef(zoom);
  useLayoutEffect(() => {
    if (zoomed.current === zoom) return;
    zoomed.current = zoom;
    const el = scrollRef.current;
    const host = hostRef.current;
    const anchor = held.current;
    held.current = null;
    if (!el || !host) return;
    const view = el.getBoundingClientRect();
    const drawing = host.getBoundingClientRect();
    const selected = selKey ? host.querySelector(selKey)?.getBoundingClientRect() : null;
    // The point to put in the middle, in px from the drawing's top-left corner.
    const at = selected
      ? { x: selected.left + selected.width / 2 - drawing.left, y: selected.top + selected.height / 2 - drawing.top }
      : anchor && { x: (g.x0 + anchor.x) * scale, y: (g.floorY + anchor.y) * scale };
    if (!at) return;
    const { w, h } = visible(el);
    // Where the drawing's corner is inside the scrolling content, whatever the scroll is now.
    el.scrollTo({ left: drawing.left - view.left + el.scrollLeft + at.x - w / 2, top: drawing.top - view.top + el.scrollTop + at.y - h / 2, behavior: 'instant' });
  }, [zoom, selKey, g, scale]);

  // Whatever is selected stays in sight: scroll only if it is under the inspector or outside the
  // window (after a zoom, a search hit, a drop near the edge). A click on something in plain view moves nothing.
  const selX = p.selection && shelf.columns.find((c) => holds(c, p.selection))?.x;
  useEffect(() => {
    const el = scrollRef.current;
    const target = selKey ? hostRef.current?.querySelector(selKey) : null;
    if (!el || !target) return;
    const view = el.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    const { w, h } = visible(el);
    const delta = (lo: number, hi: number, a: number, b: number) => (b > hi ? Math.min(b - hi, a - lo) : a < lo ? Math.max(a - lo, b - hi) : 0);
    const dx = delta(view.left + 8, view.left + w - 12, r.left, r.right);
    const dy = delta(view.top + 8, view.top + h - 8, r.top, r.bottom);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dx, top: dy, behavior: calm ? 'auto' : 'smooth' });
  }, [selKey, selX, p.panel, zoom, shelf.id]);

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
      // depth strip (caption included, and half the gap under it) → the floor at that x, or the top of an identical stack there
      const stripEnd = G.showDepth ? G.stripBottom + (PX.stripGap / 2) * G.u : -Infinity;
      if (G.showDepth && pt.y >= G.stripTop - PX.stripCaption * G.u && pt.y <= stripEnd) return { shelfId: s.id, x: pt.x - G.x0, y: 1e3 };
      // front view, down to the end of the ruler
      if (pt.y > stripEnd && pt.y >= G.topY - BOARD - 1 && pt.y <= G.rulerY + PX.ruler * G.u) return { shelfId: s.id, x: pt.x - G.x0, y: Math.max(0, G.floorY - pt.y) };
      return null;
    },
    holdCentre() {
      const el = scrollRef.current;
      if (!el) return;
      const view = el.getBoundingClientRect();
      const { w, h } = visible(el);
      const pt = toSvg(view.left + w / 2, view.top + h / 2);
      const G = gRef.current;
      held.current = pt && { x: pt.x - G.x0, y: pt.y - G.floorY };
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

  // The last thing pressed. Selecting can scroll the drawing (out from under the inspector), so the
  // second press of a double-click may land on a neighbour: it still means the thing pressed first.
  const lastPress = useRef<{ sel: Picked; columnId: string; x: number; y: number; t: number } | null>(null);

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    const t = e.target as Element;
    const pt = toSvg(e.clientX, e.clientY);
    if (!pt) return;
    const prev = lastPress.current;
    const again = prev && e.timeStamp - prev.t < 500 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 6;
    const hit = again ? prev : targetOf(t, e.shiftKey);
    if (hit) {
      lastPress.current = { ...hit, x: e.clientX, y: e.clientY, t: e.timeStamp };
      e.preventDefault();
      p.onStartDrag(e, hit.sel, pt.x - colLeft(hit.columnId), () => p.onSelect(hit.sel));
      return;
    }
    lastPress.current = null;
    // A bar in the depth strip selects its column; it is not something to drag.
    const depthCol = t.closest('[data-depth-col]')?.getAttribute('data-depth-col');
    if (depthCol) return p.onSelect({ kind: 'column', columnId: depthCol });
    panOrDeselect(e);
  }

  /**
   * A press on empty space. Dragged, it pans the drawing (as far as there is anything to scroll);
   * released where it was pressed, it deselects.
   */
  function panOrDeselect(e: React.PointerEvent) {
    const el = scrollRef.current;
    if (!el) return;
    e.preventDefault();
    // The stage never takes focus, so a press on it clears focus from anything: a field being edited commits now.
    blurActive();
    const from = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    let panning = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - from.x;
      const dy = ev.clientY - from.y;
      if (!panning) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        panning = true;
        document.body.classList.add('is-panning');
      }
      el.scrollTo({ left: from.left - dx, top: from.top - dy, behavior: 'instant' });
    };
    const end = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      document.body.classList.remove('is-panning');
      if (!panning && ev.type === 'pointerup') p.onSelect(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function onDoubleClick(e: React.MouseEvent) {
    const hit = lastPress.current ?? targetOf(e.target as Element, false);
    if (hit) p.onOpen(hit.sel);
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
  /** Text sizes: a fixed number of px, whatever the zoom. The tiny margin keeps rounding from landing under the floor. */
  const text = (PX.text + 0.01) * u;
  const st: ColumnStyle = {
    theme: th, selection: p.selection, errorIds: p.errorIds, highlightIds: p.highlightIds, fadedIds, ids: showsIds(layout),
    minFont: text, baseFont: PX.label * u, maxFont: Math.max(PX.label * u, Math.min(1.5, PX.labelMax * zoom * u)),
    badge: PX.badge * u,
  };

  // ticks for the ruler
  // The ruler counts in the unit in force: `one` is that unit in inches, which is what the drawing is in.
  const one = fromUnits(1);
  const ruler = rulerSteps(scale * one);
  const end = Math.floor(toUnits(shelf.w) + 1e-6);
  const ticks: number[] = [];
  for (let i = 0; i <= end; i += ruler.tick) ticks.push(i);
  if (ticks[ticks.length - 1] !== end) ticks.push(end);
  /** Half-way marks, where half a step is a whole number of small marks (5 in 10, 25 in 50; not in 5 or 25). */
  const half = ruler.label % 2 === 0 && (ruler.label / 2) % ruler.tick === 0 ? ruler.label / 2 : 0;
  // "0 cm" would be wide enough to be cut off at the left edge of the drawing: there the number is enough.
  const rulerLabel = (i: number) => (one === 1 ? `${i}″` : i === 0 ? '0' : `${i} cm`);

  const selectedColId = p.selection ? shelf.columns.find((c) => holds(c, p.selection))?.id : undefined;

  const boardPx = BOARD * scale;
  const headroomPx = (shelf.h - usable) * scale;
  const stripH = g.stripBottom - g.stripTop;
  /** Height of a bar in the depth strip for something `d` inches deep. */
  const barH = (d: number) => Math.max(2 * u, Math.min(1, d / shelf.d) * stripH);

  /** The overview's picture of the shelf: px of the scrolling content, like the scroll position it is drawn against. */
  const nav = (x: number, y: number, w: number, h: number) => ({ x: left + x * scale, y: top + y * scale, w: w * scale, h: h * scale });
  const overview = overflowing && p.navSlot && (
    <Navigator
      scroller={scroller}
      shelf={{ key: 'shelf', ...nav(g.x0, g.topY, shelf.w, shelf.h), fill: shelf.open ? th.shelfOpen : th.shelf }}
      floor={{ key: 'floor', ...nav(frameL, g.floorY, frameR + POST - frameL, BOARD), fill: th.board }}
      columns={shelf.columns.map((c) => {
        const d = columnDims(layout, c);
        return { key: c.id, ...nav(g.x0 + c.x, g.floorY - d.h, d.w, d.h), fill: c.kind === 'item' ? c.items[0].color : typeOf(layout, c).color };
      })}
    />
  );

  return (
    <div className={'stage-scroll' + (p.panel ? ' with-panel' : '') + (overflowing || p.panel ? ' can-pan' : '')} ref={scrollRef}>
      {overview && createPortal(overview, p.navSlot!)}
      {/* Presses are taken here, not on the drawing alone: empty space around it deselects too, and a
          double-click whose second press lands beside the drawing (it slid) is still heard. */}
      <div className="stage-canvas" style={{ width: left + hostW + PX.pad, height: top + hostH + PX.pad }} onPointerDown={onPointerDown} onDoubleClick={onDoubleClick}>
        <div className="stage-host" ref={hostRef} style={{ width: hostW, height: hostH, marginLeft: left, marginTop: top }}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${g.W} ${g.H}`} width="100%" height="100%" style={{ display: 'block', fontFamily: FONT }}>
            <defs><HatchDefs theme={th} /></defs>

            {/* ---------- front view ---------- */}
            <rect x={frameL} y={g.topY - (shelf.open ? 0 : BOARD)} width={POST} height={g.floorY - g.topY + BOARD * (shelf.open ? 1 : 2)} rx={0.3} fill={th.frame} />
            <rect x={frameR} y={g.topY - (shelf.open ? 0 : BOARD)} width={POST} height={g.floorY - g.topY + BOARD * (shelf.open ? 1 : 2)} rx={0.3} fill={th.frame} />
            {!shelf.open && <rect x={frameL} y={g.topY - BOARD} width={frameR + POST - frameL} height={BOARD} rx={0.2} fill={th.board} />}
            <rect data-front="" x={g.x0} y={g.topY} width={shelf.w} height={shelf.h}
              fill={shelf.open ? th.shelfOpen : th.shelf} stroke={shelf.open ? th.shelfOpenStroke : 'none'} strokeWidth={0.12} strokeDasharray={shelf.open ? '0.8 0.5' : undefined} />
            {shelf.open && <Txt x={g.x0 + 7 * u} y={g.topY + 10 * u} s="OPEN TOP" size={text} weight={700} fill={th.inkDim} />}
            {layout.settings.headroom > 0 && (
              <g style={{ pointerEvents: 'none' }} data-max-stack="">
                <line x1={g.x0} x2={g.x0 + shelf.w} y1={g.floorY - usable} y2={g.floorY - usable} stroke={th.guide} strokeWidth={1 * u} strokeDasharray={`${5 * u} ${4 * u}`} />
                {/* Written once: on the board above when the line sits right under it, else just over the line. */}
                {!shelf.open && headroomPx < 15 ? (
                  boardPx >= 13 && <Txt x={g.x0 + shelf.w - 6 * u} y={g.topY - BOARD / 2} s={`max stack ${len(usable)}`} size={text} anchor="end" fill={th.boardTextDim} />
                ) : (
                  <Txt x={g.x0 + shelf.w - 6 * u} y={g.floorY - usable - 8 * u} s={`max stack ${len(usable)}`} size={text} anchor="end" fill={th.inkDim} />
                )}
              </g>
            )}
            {shelf.columns.length === 0 && !prev && (
              <Txt x={g.x0 + shelf.w / 2} y={g.floorY - shelf.h / 2} s="Empty — drag a bin here" size={13 * u} anchor="middle" fill={th.inkDim} weight={500} />
            )}
            {shelf.columns.map((c) => <ColumnFront key={c.id} layout={layout} c={c} x={g.x0 + c.x} floorY={g.floorY} st={st} />)}
            <rect x={frameL} y={g.floorY} width={frameR + POST - frameL} height={BOARD} rx={0.2} fill={th.board} />

            {/* ruler */}
            <g style={{ pointerEvents: 'none' }} data-ruler="">
              {ticks.map((i) => {
                const major = i % ruler.label === 0;
                const mid = half > 0 && i % half === 0;
                if (!major && !mid && scale * one * ruler.tick < 7 && one === 1) return null;
                const tall = (major ? 8 : mid ? 6 : 3.5) * u;
                return <line key={i} x1={g.x0 + i * one} x2={g.x0 + i * one} y1={g.rulerY + 2 * u} y2={g.rulerY + 2 * u + tall} stroke={th.inkDim} strokeWidth={(major ? 1 : 0.75) * u} opacity={major ? 0.9 : 0.6} />;
              })}
              {ticks.filter((i) => i === end || (i % ruler.label === 0 && (end - i) * one * scale > (one === 1 ? 30 : 48))).map((i) => (
                <Txt key={i} x={g.x0 + i * one} y={g.rulerY + 19 * u} s={rulerLabel(i)} size={text} anchor="middle" fill={th.inkDim} />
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
                {/* position guide: how far from the left end it would land */}
                {prev.result.ok && prev.result.mode === 'floor' && (
                  <line x1={g.x0} x2={g.x0 + (prev.result.previewX ?? 0)} y1={g.rulerY + 1.5 * u} y2={g.rulerY + 1.5 * u} stroke={th.ok} strokeWidth={2.5 * u} />
                )}
              </g>
            )}

            {/* ---------- depth strip: the shelf seen from above, squeezed to a fixed height ---------- */}
            {p.showDepth && (
              <g data-depth-strip="">
                <Txt x={g.x0} y={g.stripTop - (PX.stripCaption / 2 + 1) * u} s="DEPTH" size={text} weight={700} fill={th.inkDim} />
                <Txt x={g.x0 + (emWidth('DEPTH') * PX.text + 7) * u} y={g.stripTop - (PX.stripCaption / 2 + 1) * u}
                  s={`↑ back of the shelf, ${len(shelf.d)} deep`} size={text} fill={th.inkDim} />
                <rect x={g.x0} y={g.stripTop} width={shelf.w} height={stripH} fill={th.plan} />
                <line x1={g.x0} x2={g.x0 + shelf.w} y1={g.stripTop} y2={g.stripTop} stroke={th.frame} strokeWidth={2 * u} />
                {sortedColumns(shelf).map((c) => {
                  const d = columnDims(layout, c);
                  const k = binColors(c.kind === 'item' ? c.items[0].color : typeOf(layout, c).color, th);
                  const x = g.x0 + c.x;
                  const h = barH(d.d);
                  const y = g.stripBottom - h;
                  const deep = d.d > shelf.d + EPS;
                  const sel = selectedColId === c.id;
                  const name = `${c.kind === 'item' ? c.items[0].label || 'Custom item' : stackCode(layout, c)}${(c.kind === 'item' ? c.items : c.bins).length > 1 ? ` ×${(c.kind === 'item' ? c.items : c.bins).length}` : ''}${c.turned ? ', turned' : ''}`;
                  // The number sits above the bar, in the room left behind it, or inside when the bar reaches the back.
                  const inside = (stripH - h) * scale < PX.text + 4;
                  const full = len(d.d);
                  const fits = (s: string) => emWidth(s) * text <= d.w - 4 * u;
                  const number = fits(full) ? full : fits(fmt(d.d)) ? fmt(d.d) : '';
                  return (
                    <g key={c.id} data-depth-col={c.id} data-too-deep={deep ? '' : undefined} opacity={fadedIds.has(c.id) ? 0.3 : 1}>
                      <title>{deep
                        ? `${name}: ${len(d.d)} deep — ${len(d.d - shelf.d)} too deep for this shelf`
                        : `${name}: ${len(d.d)} deep — ${len(shelf.d - d.d)} left behind it`}</title>
                      <rect x={x} y={y} width={d.w} height={h} rx={Math.min(2 * u, h / 2)} fill={deep ? mix(th.error, th.plan, 0.72) : k.body}
                        stroke={sel ? th.select : deep ? th.error : k.stroke} strokeWidth={(sel ? 2 : deep ? 1.5 : 1) * u} />
                      {!deep && <rect x={x} y={g.stripBottom - 2.5 * u} width={d.w} height={2.5 * u} fill={k.mouth} opacity={0.9} />}
                      <Txt x={x + d.w / 2} y={inside ? y + (PX.text / 2 + 3) * u : y - (PX.text / 2 + 2) * u} s={number} size={text} anchor="middle"
                        weight={deep ? 700 : 550} fill={deep ? th.error : inside ? k.text : th.inkDim} />
                    </g>
                  );
                })}
                {pushed.map((m) => (
                  <rect key={m.id} x={m.x} y={g.stripBottom - barH(m.d)} width={m.w} height={barH(m.d)}
                    fill={th.ink} fillOpacity={0.05} stroke={th.ink} strokeWidth={1.2 * u} strokeDasharray={`${4 * u} ${3 * u}`} style={{ pointerEvents: 'none' }} />
                ))}
                {prev?.result.previewW && (
                  <rect x={g.x0 + (prev.result.previewX ?? 0)} y={g.stripBottom - barH(prev.d)} width={prev.result.previewW} height={barH(prev.d)}
                    fill={prev.result.ok ? th.ok : th.error} fillOpacity={0.18} stroke={prev.result.ok ? th.ok : th.error} strokeWidth={1.5 * u}
                    strokeDasharray={`${5 * u} ${3 * u}`} style={{ pointerEvents: 'none' }} />
                )}
                <line x1={g.x0} x2={g.x0 + shelf.w} y1={g.stripBottom} y2={g.stripBottom} stroke={th.board} strokeWidth={2 * u} />
              </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
});
