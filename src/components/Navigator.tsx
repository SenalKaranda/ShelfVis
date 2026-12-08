import { useLayoutEffect, useState } from 'react';

/** The largest the overview is drawn (px). It keeps the proportions of what it shows. */
const MAX_W = 148;
const MAX_H = 38;

/** A rectangle in the px of the scrolling content. */
export interface NavRect {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

interface Props {
  /** The element that scrolls. Its first child is the content, whose right padding is the strip the inspector covers. */
  scroller: HTMLElement | null;
  /** The shelf and what is on it, simplified, in px of the scrolling content. They change with the zoom. */
  shelf: NavRect;
  floor: NavRect;
  columns: NavRect[];
}

interface Metrics {
  /** Everything that can be scrolled to. */
  w: number;
  h: number;
  /** The part in view now: the scrolling area less what the inspector covers. */
  x: number;
  y: number;
  vw: number;
  vh: number;
  /** Whether the drawing is larger than the area it scrolls in. */
  overflows: boolean;
}

function measure(el: HTMLElement): Metrics {
  // Whole px: the last value seen of a padding that is easing back to 0 can be a hair above it.
  const covered = Math.round(parseFloat(getComputedStyle(el.firstElementChild!).paddingRight) || 0);
  const w = el.scrollWidth - covered;
  const h = el.scrollHeight;
  return {
    w, h, x: el.scrollLeft, y: el.scrollTop, vw: Math.min(w, el.clientWidth - covered), vh: Math.min(h, el.clientHeight),
    overflows: w > el.clientWidth + 1 || h > el.clientHeight + 1,
  };
}

const same = (a: Metrics | null, b: Metrics) =>
  !!a && a.w === b.w && a.h === b.h && a.x === b.x && a.y === b.y && a.vw === b.vw && a.vh === b.vh && a.overflows === b.overflows;

/**
 * A small overview of the whole shelf with a frame around the part in view, shown only while the
 * drawing is larger than the stage. Drag the frame to move around, both ways; press anywhere else
 * on it to jump there (and keep dragging from there).
 *
 * It listens to the scrolling element itself, so scrolling redraws this and nothing else.
 */
export function Navigator({ scroller, shelf, floor, columns }: Props) {
  const [m, setM] = useState<Metrics | null>(null);
  useLayoutEffect(() => {
    if (!scroller) return;
    const read = () => {
      const next = measure(scroller);
      setM((prev) => (same(prev, next) ? prev : next));
    };
    read();
    scroller.addEventListener('scroll', read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(scroller);
    // The content's border box: its padding is the strip the inspector covers, which comes and goes.
    if (scroller.firstElementChild) ro.observe(scroller.firstElementChild, { box: 'border-box' });
    return () => {
      scroller.removeEventListener('scroll', read);
      ro.disconnect();
    };
  }, [scroller]);

  if (!scroller || !m?.overflows) return null;
  /** Overview px per content px. */
  const k = Math.min(MAX_W / m.w, MAX_H / m.h);
  const W = Math.round(m.w * k);
  const H = Math.round(m.h * k);

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || !scroller) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const now = measure(scroller);
    /** The pointer, in px of the scrolling content. */
    const at = (ev: { clientX: number; clientY: number }) => ({ x: (ev.clientX - box.left) / k, y: (ev.clientY - box.top) / k });
    const p = at(e);
    const inFrame = p.x >= now.x && p.x <= now.x + now.vw && p.y >= now.y && p.y <= now.y + now.vh;
    // Inside the frame: it is held where it was pressed. Anywhere else: its middle goes under the pointer.
    const grab = inFrame ? { x: p.x - now.x, y: p.y - now.y } : { x: now.vw / 2, y: now.vh / 2 };
    const go = (ev: { clientX: number; clientY: number }) => {
      const q = at(ev);
      scroller.scrollTo({ left: q.x - grab.x, top: q.y - grab.y, behavior: 'instant' });
    };
    go(e);
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => go(ev);
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      delete target.dataset.dragging;
    };
    target.dataset.dragging = '';
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  return (
    <svg className="navigator" width={W} height={H} viewBox={`0 0 ${m.w} ${m.h}`} preserveAspectRatio="none" onPointerDown={onPointerDown}
      role="img" aria-label="Overview of the shelf: drag the frame to move around, or click where you want to look">
      <title>Where you are on the shelf. Drag the frame, or click where you want to look.</title>
      <rect x={shelf.x} y={shelf.y} width={shelf.w} height={shelf.h} fill={shelf.fill} />
      {columns.map((c) => <rect key={c.key} x={c.x} y={c.y} width={c.w} height={c.h} fill={c.fill} />)}
      <rect x={floor.x} y={floor.y} width={floor.w} height={floor.h} fill={floor.fill} />
      <rect className="navigator-frame" data-nav-frame="" x={m.x} y={m.y} width={m.vw} height={m.vh} rx={2 / k} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
