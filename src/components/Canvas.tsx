import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DragPayload, DropResult } from '../model/rules';
import type { Layout, Selection } from '../model/types';
import { computeGeometry, hitZone } from '../render/geometry';
import { RackDrawing } from '../render/RackDrawing';

export type Hit = { kind: 'shelf'; shelfId: string; x: number; y: number } | { kind: 'holding' } | null;

export interface CanvasHandle {
  /** Hit-test a client point: shelf-relative inches (x from shelf left, y above floor). */
  hitTest(clientX: number, clientY: number): Hit;
  /** Auto-scroll when dragging near the edges. */
  edgeScroll(clientX: number, clientY: number): void;
}

interface Props {
  layout: Layout;
  unitIds: string[] | 'all';
  selection: Selection;
  errorIds: Set<string>;
  highlightIds: Set<string>;
  fadedIds: Set<string>;
  preview: { result: DropResult; label: string } | null;
  zoom: number | 'width' | 'all';
  onZoomResolved: (pxPerInch: number) => void;
  onStartDrag: (e: React.PointerEvent, payload: DragPayload, grabDX: number, click: () => void) => void;
  onSelect: (s: Selection) => void;
  onOpen: (s: Selection) => void;
}

export const Canvas = forwardRef<CanvasHandle, Props>(function Canvas(p, ref) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgHost = useRef<HTMLDivElement>(null);
  const geo = useMemo(() => computeGeometry(p.layout, p.unitIds, true), [p.layout, p.unitIds]);
  const geoRef = useRef(geo);
  geoRef.current = geo;
  const [box, setBox] = useState({ w: 900, h: 700 });

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const pad = 24;
  const fitWidth = Math.max(2, Math.min(18, (box.w - pad) / geo.width));
  const fitAll = Math.max(1.5, Math.min(18, (box.w - pad) / geo.width, (box.h - pad) / geo.height));
  const scale = p.zoom === 'width' ? fitWidth : p.zoom === 'all' ? fitAll : p.zoom;
  const onZoomResolved = p.onZoomResolved;
  useEffect(() => onZoomResolved(scale), [scale, onZoomResolved]);

  // left x (svg inches) of every column, for grab offsets
  const colLeft = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of geo.units) for (const sg of u.shelves) for (const c of sg.shelf.columns) m.set(c.id, sg.x0 + c.x);
    for (const it of geo.holding?.items ?? []) m.set(it.column.id, it.x);
    return m;
  }, [geo]);

  const toSvg = (clientX: number, clientY: number) => {
    const svg = svgHost.current?.querySelector('svg');
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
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
      const z = hitZone(geoRef.current, pt.x, pt.y);
      if (!z) return null;
      if (z.kind === 'holding') return { kind: 'holding' };
      return { kind: 'shelf', shelfId: z.sg.shelf.id, x: pt.x - z.sg.x0, y: z.sg.floorY - pt.y };
    },
    edgeScroll(clientX, clientY) {
      const el = scrollRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const m = 40;
      if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return;
      if (clientY < r.top + m) el.scrollTop -= 14;
      else if (clientY > r.bottom - m) el.scrollTop += 14;
      if (clientX < r.left + m) el.scrollLeft -= 14;
      else if (clientX > r.right - m) el.scrollLeft += 14;
    },
  }));

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    const t = e.target as Element;
    const binEl = t.closest('[data-bin-id]');
    const colEl = t.closest('[data-col-id]');
    const pt = toSvg(e.clientX, e.clientY);
    if (binEl && colEl && pt) {
      const binId = binEl.getAttribute('data-bin-id')!;
      const columnId = colEl.getAttribute('data-col-id')!;
      const grab = pt.x - (colLeft.get(columnId) ?? pt.x);
      const payload: DragPayload = e.shiftKey ? { kind: 'column', columnId } : { kind: 'bin', binId };
      const sel: Selection = e.shiftKey ? { kind: 'column', columnId } : { kind: 'bin', binId };
      e.preventDefault();
      p.onStartDrag(e, payload, grab, () => p.onSelect(sel));
      return;
    }
    if (colEl && pt) {
      const columnId = colEl.getAttribute('data-col-id')!;
      const grab = pt.x - (colLeft.get(columnId) ?? pt.x);
      e.preventDefault();
      p.onStartDrag(e, { kind: 'column', columnId }, grab, () => p.onSelect({ kind: 'column', columnId }));
      return;
    }
    const zone = t.closest('[data-shelf-zone]');
    if (zone) {
      p.onSelect({ kind: 'shelf', shelfId: zone.getAttribute('data-shelf-zone')! });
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

  return (
    <div className="canvas-scroll" ref={scrollRef}>
      <div
        className="canvas-host"
        ref={svgHost}
        style={{ width: Math.round(geo.width * scale), height: Math.round(geo.height * scale) }}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      >
        <RackDrawing
          layout={p.layout}
          geo={geo}
          pxPerInch={scale}
          minFontPx={5}
          selection={p.selection}
          errorIds={p.errorIds}
          highlightIds={p.highlightIds}
          fadedIds={p.fadedIds}
          preview={p.preview}
        />
      </div>
    </div>
  );
});
