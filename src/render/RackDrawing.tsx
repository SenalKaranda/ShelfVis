/**
 * Pure SVG drawing pieces (front elevation). No hooks or DOM access, so
 * they also render to static markup for exports. Interactive elements carry
 * data-* attributes; the canvas handles events.
 */
import { backNote, columnBoxes, columnDims, columnTurned, freeWidth, hiddenColumns, screensOf, showsIds, usableHeight, type Box } from '../model/rules';
import { fmt, len, unitSymbol } from '../model/units';
import type { Column, SizedLayout, Selection, Shelf } from '../model/types';
import { fitText, G, type Geo } from './geometry';
import { emWidth, fitLabel, MIDDLE, truncate, type LabelLine } from './text';
import { binColors, LIGHT, mix, type DrawTheme } from './theme';

export const FONT = '"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export function Txt(p: {
  x: number; y: number; s: string; size: number;
  anchor?: 'start' | 'middle' | 'end'; weight?: number; fill: string; opacity?: number;
}) {
  if (!p.s) return null;
  return (
    <text x={p.x} y={p.y} fontSize={p.size} fontFamily={FONT} fontWeight={p.weight ?? 500} fill={p.fill}
      textAnchor={p.anchor ?? 'start'} opacity={p.opacity} dy={MIDDLE} style={{ pointerEvents: 'none' }}>
      {p.s}
    </text>
  );
}

export interface ColumnStyle {
  theme: DrawTheme;
  selection?: Selection;
  errorIds?: Set<string>;
  highlightIds?: Set<string>;
  fadedIds?: Set<string>;
  /**
   * Smallest size (inches) any label is drawn at. A label that does not fit at this size is cut
   * with an ellipsis or left to the tooltip, never shrunk further. On screen this is 10 px.
   */
  minFont: number;
  /** Largest label size (inches). */
  maxFont: number;
  /**
   * The size labels are drawn at when a bin is too small to ask for more (inches). A label that
   * does not fit at this size shrinks towards `minFont`. Leave out to go by the bin's size alone.
   */
  baseFont?: number;
  /** Draw each bin's and item's permanent ID under its label, where it fits. */
  ids?: boolean;
  /**
   * Also write a third line where there is room: a bin's first line of contents, an item's size.
   * For the static drawings; on screen those are in the tooltip and the inspector.
   */
  extras?: boolean;
  /** How large the badge on a turned stack or item is drawn (inches): a fixed number of px on screen. */
  badge: number;
}

/** How big the turned badge is in an export, in inches; on screen, zoomed in, it never grows past this. */
export const EXPORT_BADGE = 1.1;
/** Label sizes for the static drawings (exports, print), where a pixel size is not known. */
const EXPORT_TEXT = { minFont: 0.5, maxFont: 1.5, extras: true, badge: EXPORT_BADGE };

export function HatchDefs({ theme, id = 'hatch' }: { theme: DrawTheme; id?: string }) {
  return (
    <pattern id={id} width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="1.2" stroke={theme.dark ? '#ffffff' : '#0f172a'} strokeWidth="0.12" opacity={theme.dark ? 0.12 : 0.14} />
    </pattern>
  );
}

/** A fitted label, centred on (cx, cy). The title is `strong` unless it is only a type code. */
function Label({ lines, cx, cy, ink, dim, plain }: { lines: LabelLine[]; cx: number; cy: number; ink: string; dim: string; plain?: boolean }) {
  return (
    <>
      {lines.map((l, i) => (
        <Txt key={i} x={cx} y={cy + l.dy} s={l.s} size={l.size} anchor="middle"
          weight={l.kind === 'title' ? (plain ? 600 : 650) : l.kind === 'id' ? 600 : 500} fill={l.kind === 'title' && !plain ? ink : dim} />
      ))}
    </>
  );
}

/** What the badge on something turned says when it is pointed at (and what the drawing calls it for a screen reader). */
const TURNED_TIP = 'Turned 90°';

/**
 * The badge on a turned stack or item: a small "rotated" mark on the top box of the column, in
 * its top right corner. It never lies over what is written on the box: where the label reaches
 * that corner, or the box is too small to hold the badge, it sits just above the box instead.
 *
 * `x, y, w, h` are the top box; `label` is what is written on it and where; `callout` is the
 * height taken above the box by a name written there (a thin item).
 */
function TurnedBadge({ x, y, w, h, st, label, callout }: {
  x: number; y: number; w: number; h: number; st: ColumnStyle;
  label: { lines: LabelLine[] | null; cx: number; cy: number } | null; callout: number;
}) {
  const th = st.theme;
  const s = st.badge;
  // Clear of the edge, and zoomed in (where the badge is small beside the box) clear of its rounded corner too.
  const pad = Math.max(s * 0.16, 0.2);
  const left = x + w - s - pad;
  const bottom = y + pad + s;
  const covered = (label?.lines ?? []).some((l) => label!.cx + (emWidth(l.s) * l.size) / 2 > left - pad && label!.cy + l.dy - l.size / 2 < bottom + pad * 0.5);
  const inside = !covered && w >= s + 2 * pad && h >= s + 2 * pad;
  // Outside, it stands on the top edge at the right, clear of a name written above the box.
  const bx = inside ? left : Math.max(x, x + w - s);
  const by = inside ? y + pad : y - s - pad * 0.6 - callout;
  const k = s / 24;
  return (
    <g data-turned-badge="" data-badge-place={inside ? 'inside' : 'above'} transform={`translate(${bx} ${by}) scale(${k})`} role="img" aria-label={TURNED_TIP}>
      <title>{TURNED_TIP}</title>
      <circle cx={12} cy={12} r={12} fill={th.dark ? '#0b0d12' : '#ffffff'} fillOpacity={0.94} stroke={th.ink} strokeOpacity={th.dark ? 0.55 : 0.4} strokeWidth={1} />
      {/* the "rotate clockwise" arrow, drawn in the middle of the disc */}
      <g transform="translate(12 12) scale(0.68) translate(-12 -12)" fill="none" stroke={th.ink} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
        <path d="M21 3v5h-5" />
      </g>
    </g>
  );
}

/** How a column stands front to back, as far as the front view shows it. */
export interface BackMark {
  /**
   * It stands behind another column: drawn pale, under what is in front of it, with its top face
   * saying how far back it is, and its whole outline dashed over everything (HiddenOutline).
   */
  behind: boolean;
  /** How far back it stands, in words, as the drawing writes it ("6″ back"). */
  note: string;
  /** The same for its tooltip, which is plain text ("6\" back"), as tooltips are. */
  tip: string;
  /** What stands in front of it and hides part of it (see screensOf): the shelf's x, width and height of each. */
  screens: Array<{ x: number; w: number; h: number }>;
}

/**
 * The columns of a shelf in the order the front view draws them: the ones farthest back first,
 * so that whatever stands in front lies over them and takes the click. Each comes with how it
 * stands front to back: null at the front edge, else how far back it is and whether it is behind something.
 */
export function frontOrder(layout: SizedLayout, shelf: Shelf): Array<{ c: Column; back: BackMark | null }> {
  const hidden = hiddenColumns(layout, shelf);
  return [...shelf.columns]
    .sort((a, b) => b.z - a.z)
    .map((c) => ({ c, back: c.z > 1e-6 ? { behind: hidden.has(c.id), note: backNote(c, len), tip: backNote(c), screens: hidden.has(c.id) ? screensOf(layout, shelf, c) : [] } : null }));
}

/** The selection outline of something that stands behind another: dashed, as a hidden edge is. */
const SELECTED_DASH = '1 0.5';

/** How much of a column that stands behind another is drawn: pale, so that what is in front reads as in front. */
const BEHIND_OPACITY = 0.5;

/**
 * The outline of a column that stands behind another, drawn over everything in front of it with
 * dashed lines (the way a drawing shows an edge that is out of sight): it shows the whole of what
 * stands back there, down to the floor, so a box that shows above a lower one in front is not taken
 * for one standing on it. The selected one is outlined in full, in front of everything, and dashed too,
 * so that it does not read as the selection of what stands in front. Draw it after every column of
 * the shelf; it takes no clicks.
 */
export function HiddenOutline({ layout, c, x, floorY, st }: { layout: SizedLayout; c: Column; x: number; floorY: number; st: ColumnStyle }) {
  const th = st.theme;
  const sel = st.selection;
  const whole = columnDims(layout, c);
  const colSel = sel?.kind === 'column' && sel.columnId === c.id;
  return (
    <g data-hidden-outline={c.id} style={{ pointerEvents: 'none' }}>
      {columnBoxes(layout, c).map((b) => {
        const on = (sel?.kind === 'bin' && sel.binId === b.thing.id) || (sel?.kind === 'item' && sel.itemId === b.thing.id);
        return (
          <rect key={b.thing.id} x={x + b.dx} y={floorY - b.y - b.h} width={b.w} height={b.h} rx={0.4} fill="none"
            stroke={on ? th.select : th.ink} strokeOpacity={on ? 1 : th.dark ? 0.6 : 0.5} strokeWidth={on ? 0.3 : 0.12} strokeDasharray={on ? SELECTED_DASH : '0.55 0.4'} />
        );
      })}
      {colSel && (
        <rect x={x - 0.35} y={floorY - whole.h - 0.35} width={whole.w + 0.7} height={whole.h + 0.35} rx={0.6} fill="none" stroke={th.select} strokeWidth={0.3} strokeDasharray={SELECTED_DASH} />
      )}
    </g>
  );
}

/**
 * The mark under a column that stands back from the front edge with nothing in front of it: it
 * looks like any other column from the front, so the floor board under it says how far back it is.
 * Drawn over the board. `size` is the text size, `board` the board's height (both in inches); `note`
 * and `tip` are the column's BackMark.
 */
export function DepthMark({ x, w, floorY, board, note, tip, size, theme: th }: { x: number; w: number; floorY: number; board: number; note: string; tip: string; size: number; theme: DrawTheme }) {
  const full = `↑ ${note}`;
  const s = emWidth(full) * size <= w - size * 0.4 ? full : emWidth('↑') * size <= w ? '↑' : '';
  const tw = emWidth(s) * size + size * 0.5;
  return (
    <g data-depth-mark="" style={{ pointerEvents: 'none' }}>
      <title>{`Stands ${tip}`}</title>
      <line x1={x} x2={x + w} y1={floorY + size * 0.06} y2={floorY + size * 0.06} stroke={th.boardText} strokeWidth={size * 0.12} strokeDasharray={`${size * 0.3} ${size * 0.22}`} />
      {s && size <= board * 0.92 && (
        <>
          <rect x={x + w / 2 - tw / 2} y={floorY + size * 0.14} width={tw} height={board - size * 0.18} fill={th.board} />
          <Txt x={x + w / 2} y={floorY + board / 2 + size * 0.06} s={s} size={size} anchor="middle" weight={650} fill={th.boardText} />
        </>
      )}
    </g>
  );
}

/** One column (bins, custom items, or both, standing on each other) drawn in front view, bottom at floorY. */
export function ColumnFront({ layout, c, x, floorY, st, back }: { layout: SizedLayout; c: Column; x: number; floorY: number; st: ColumnStyle; back?: BackMark | null }) {
  const th = st.theme;
  const sel = st.selection;
  const min = st.minFont;
  const err = st.errorIds?.has(c.id);
  const colSel = sel?.kind === 'column' && sel.columnId === c.id;
  const whole = columnDims(layout, c);
  const boxes = columnBoxes(layout, c);
  /** A custom item that stands alone is its column: it has no id of its own in the drawing, and the column's outline is its own. */
  const loneItem = boxes.length === 1 && boxes[0].thing.kind === 'item';
  const where = back ? ` · ${back.tip}${back.behind ? ', behind something' : ''}` : '';
  const behind = !!back?.behind;
  /**
   * On the top face of a column that stands behind another, where nothing in front hides any of
   * that face, a line that says how far back it is. (Half hidden, the line would be cut in two.)
   */
  const topBox = boxes[boxes.length - 1];
  const topClear = behind && !back.screens.some((k) => k.x < c.x + topBox.dx + topBox.w - 1e-6 && c.x + topBox.dx < k.x + k.w - 1e-6 && topBox.y < k.h - 1e-6);
  const depthLine = (top: boolean): string | null => (topClear && top ? `↑ ${back.note}` : null);

  const face = ({ thing, type: t, w, d, h, y: up, dx }: Box, i: number) => {
    const bx = x + dx;
    const y = floorY - up - h;
    const turned = !!thing.turned;
    // The badge goes on the top one of the things that stand turned together.
    const badge = turned && !boxes[i + 1]?.thing.turned;
    const top = i === boxes.length - 1;
    if (thing.kind === 'item') {
      const it = thing;
      // One item of a stack is selected (and found by search) on its own; an item alone is its column.
      const isSel = (loneItem && colSel) || (sel?.kind === 'item' && sel.itemId === it.id);
      const hl = st.highlightIds?.has(it.id) || (loneItem && st.highlightIds?.has(c.id));
      const k = binColors(it.color, th);
      const strip = Math.min(0.5, w / 6);
      const name = it.label || 'Custom item';
      const lines = fitLabel(name, st.ids ? it.ref : null, depthLine(top) ?? (st.extras ? `${fmt(w)} × ${fmt(d)} × ${fmt(h)}` : null), w - strip - 0.6, h - 0.15, {
        min, max: Math.min(st.maxFont, 1.4), ideal: Math.max(st.baseFont ?? 0, Math.min(h * 0.42, w * 0.13)),
      });
      // Too thin to write on (a laptop lying flat): the name goes just above it, tied to it by a short leader.
      // Only the top of a stack has room above it for that.
      const above = lines || !top ? '' : truncate(name, (w - 0.2) / min);
      const cx = bx + strip / 2 + w / 2;
      const cy = y + h / 2;
      const outline = loneItem ? isSel || hl || err : isSel || hl;
      return (
        <g key={it.id} data-item-id={loneItem ? undefined : it.id} opacity={!loneItem && st.fadedIds?.has(it.id) ? 0.3 : 1}>
          <title>{`${st.ids ? `${it.ref} · ` : ''}${it.label} — custom item ${fmt(w)}×${fmt(d)}×${fmt(h)} ${unitSymbol()}${turned ? ' (turned)' : ''}${where}`}</title>
          <rect x={bx} y={y} width={w} height={h} rx={Math.min(0.45, h / 3)} fill={k.body} stroke={k.stroke} strokeWidth={0.1} />
          <rect x={bx} y={y} width={w} height={h} rx={Math.min(0.45, h / 3)} fill="url(#hatch)" />
          <rect x={bx} y={y} width={strip} height={h} rx={0.2} fill={it.color} opacity={0.9} />
          {lines && <Label lines={lines} cx={cx} cy={cy} ink={k.text} dim={k.textDim} />}
          {above && (
            <g data-callout="">
              {/* an unseen box under the name, so it can be grabbed and hovered like the item itself */}
              <rect x={bx} y={y - min * 1.5} width={w} height={min * 1.5} fill="transparent" />
              <line x1={bx + w / 2} x2={bx + w / 2} y1={y - min * 0.32} y2={y} stroke={th.inkDim} strokeWidth={min * 0.08} />
              <Txt x={bx + w / 2} y={y - min * 0.9} s={above} size={min} anchor="middle" weight={650} fill={th.ink} />
            </g>
          )}
          {badge && <TurnedBadge x={bx} y={y} w={w} h={h} st={st} label={above ? null : { lines, cx, cy }} callout={above ? min * 1.5 : 0} />}
          {outline && (
            <rect x={bx - 0.25} y={y - 0.25} width={w + 0.5} height={h + 0.5} rx={0.6} fill="none"
              stroke={err && !isSel ? th.error : isSel ? th.select : th.highlight} strokeWidth={isSel ? 0.32 : 0.26} strokeDasharray={err && !isSel ? '0.8 0.4' : undefined} />
          )}
        </g>
      );
    }
    const b = thing;
    const type = t!;
    const k = binColors(b.color ?? type.color, th);
    const isSel = sel?.kind === 'bin' && sel.binId === b.id;
    const hl = st.highlightIds?.has(b.id);
    const firstContent = b.contents.split('\n').find((l) => l.trim()) ?? '';
    // What is at the top of the bin's face: a lid (boxes that have one), or the opening. An open-fronted
    // bin turned a quarter shows its side: the opening is a sliver down one edge. The band gives way when
    // the bin is so small on screen that the label would not fit under it.
    const side = turned && !!type.frontOpening;
    const band = side ? 0 : type.lidded ? Math.min(h * 0.14, 0.9, Math.max(0.25, h - min * 1.3)) : Math.max(Math.min(h * 0.12, 0.5), Math.min(h * 0.3, 2, h - min * 1.3));
    const inset = Math.min(0.45, w * 0.08);
    const body = h - band;
    const fit = { min, max: st.maxFont, ideal: Math.max(st.baseFont ?? 0, Math.min(body * 0.4, w * 0.15)) };
    // The label (or, without one, the type code), then the ID, then (in exports) the first line of contents: as many as fit.
    const lines = fitLabel(b.label || type.code, st.ids ? b.ref : null, depthLine(top) ?? (st.extras && b.label ? firstContent : null), w - 0.6, body - 0.1, fit);
    return (
      <g key={b.id} data-bin-id={b.id} opacity={st.fadedIds?.has(b.id) ? 0.3 : 1}>
        <title>{`${st.ids ? `${b.ref} · ` : ''}${b.label || '(no label)'} — ${type.name}${turned ? ' (turned)' : ''}${where}${b.contents ? '\n' + b.contents : ''}`}</title>
        <rect x={bx} y={y} width={w} height={h} rx={0.4} fill={k.body} stroke={k.stroke} strokeWidth={0.1} />
        {side ? (
          <rect data-side-opening="" x={bx + w - Math.min(0.5, w * 0.1) - 0.15} y={y + 0.3} width={Math.min(0.5, w * 0.1)} height={Math.max(0.1, h - 0.6)} rx={0.15} fill={k.mouth} opacity={th.dark ? 0.95 : 0.9} />
        ) : type.lidded ? (
          <>
            <rect data-lid="" x={bx} y={y} width={w} height={band} rx={Math.min(0.4, band / 2)} fill={k.mouth} opacity={th.dark ? 0.8 : 0.6} />
            <line x1={bx + 0.15} x2={bx + w - 0.15} y1={y + band} y2={y + band} stroke={k.stroke} strokeWidth={0.08} />
          </>
        ) : (
          <path
            d={`M ${bx + inset} ${y + 0.3} H ${bx + w - inset} V ${y + band * 0.5} Q ${bx + w - inset} ${y + band} ${bx + w - inset - band * 0.45} ${y + band} H ${bx + inset + band * 0.45} Q ${bx + inset} ${y + band} ${bx + inset} ${y + band * 0.5} Z`}
            fill={k.mouth} opacity={th.dark ? 0.95 : 0.9} />
        )}
        {lines && <Label lines={lines} cx={bx + w / 2} cy={y + band + body / 2} ink={k.text} dim={k.textDim} plain={!b.label} />}
        {badge && <TurnedBadge x={bx} y={y} w={w} h={h} st={st} label={{ lines, cx: bx + w / 2, cy: y + band + body / 2 }} callout={0} />}
        {(isSel || hl) && (
          <rect x={bx - 0.2} y={y - 0.2} width={w + 0.4} height={h + 0.4} rx={0.55} fill="none" stroke={isSel ? th.select : th.highlight} strokeWidth={isSel ? 0.34 : 0.28} />
        )}
      </g>
    );
  };

  return (
    <g data-col-id={c.id} data-turned={columnTurned(c) ? '' : undefined} data-behind={behind ? '' : undefined} style={{ cursor: 'grab' }}
      opacity={st.fadedIds?.has(c.id) ? 0.3 : behind ? BEHIND_OPACITY : 1}>
      {boxes.map(face)}
      {!loneItem && (colSel || err) && (
        <rect x={x - 0.35} y={floorY - whole.h - 0.35} width={whole.w + 0.7} height={whole.h + 0.35} rx={0.6} fill="none"
          stroke={err && !colSel ? th.error : th.select} strokeWidth={0.3} strokeDasharray={colSel ? undefined : '0.8 0.4'} style={{ pointerEvents: 'none' }} />
      )}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Whole-rack drawing (exports & print)
// ---------------------------------------------------------------------------

export interface DrawingProps {
  layout: SizedLayout;
  geo: Geo;
  /** px per inch; when set, width/height attributes are fixed (exports). */
  scale?: number;
  title?: string;
  theme?: DrawTheme;
  /** Columns with a problem; outlined in red, as on screen. */
  errorIds?: Set<string>;
}

export function RackDrawing(p: DrawingProps) {
  const { layout, geo } = p;
  const th = p.theme ?? LIGHT;
  const titleH = p.title ? 4 : 0;
  const W = geo.width;
  const H = geo.height + titleH;
  const st: ColumnStyle = { theme: th, errorIds: p.errorIds, ids: showsIds(layout), ...EXPORT_TEXT };

  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 ${-titleH} ${W} ${H}`}
      width={p.scale ? Math.round(W * p.scale) : undefined} height={p.scale ? Math.round(H * p.scale) : undefined}
      style={{ display: 'block', fontFamily: FONT }}>
      <defs><HatchDefs theme={th} /></defs>
      <rect x={0} y={-titleH} width={W} height={H} fill={th.bg} />
      {p.title && <Txt x={G.MARGIN} y={-titleH + 2.2} s={p.title} size={1.6} weight={700} fill={th.ink} />}

      {geo.units.map((u) => {
        const fw = u.w - G.GUTTER;
        return (
          <g key={u.unit.id}>
            <Txt x={u.frameX + fw / 2} y={u.y - 1.8} s={u.unit.name} size={1.6} anchor="middle" weight={700} fill={th.ink} />
            <rect x={u.frameX} y={u.y} width={G.POST} height={u.h} rx={0.3} fill={th.frame} />
            <rect x={u.frameX + fw - G.POST} y={u.y} width={G.POST} height={u.h} rx={0.3} fill={th.frame} />
            {u.capped && <rect x={u.frameX} y={u.y} width={fw} height={G.CAP} fill={th.board} />}
            {u.shelves.map((sg) => {
              const s = sg.shelf;
              const usable = usableHeight(layout, s);
              const free = freeWidth(layout, s);
              const mid = (sg.topY + sg.floorY) / 2;
              return (
                <g key={s.id}>
                  <Txt x={u.x + (G.GUTTER - 0.4) / 2} y={mid - 0.4} s={fitText(s.code || '?', G.GUTTER - 0.6, 1.6)} size={1.6} anchor="middle" weight={750} fill={th.ink} />
                  <Txt x={u.x + (G.GUTTER - 0.4) / 2} y={mid + 1.2} s={fitText(s.name, G.GUTTER - 0.4, 0.75)} size={0.75} anchor="middle" fill={th.inkDim} />
                  <rect x={sg.x0} y={sg.topY} width={s.w} height={s.h} fill={s.open ? th.shelfOpen : th.shelf}
                    stroke={s.open ? th.shelfOpenStroke : 'none'} strokeWidth={0.12} strokeDasharray={s.open ? '0.8 0.5' : undefined} />
                  {s.open && <Txt x={sg.x0 + 0.6} y={sg.topY + 1} s={`open top · max ${len(usable)} stack`} size={0.8} fill={th.inkDim} />}
                  {layout.settings.headroom > 0 && !s.open && (
                    <line x1={sg.x0} x2={sg.x0 + s.w} y1={sg.floorY - usable} y2={sg.floorY - usable} stroke={th.guide} strokeWidth={0.06} strokeDasharray="0.5 0.5" />
                  )}
                  <rect x={u.frameX} y={sg.floorY} width={fw} height={G.BOARD} fill={th.board} />
                  <Txt x={sg.x0 + 0.4} y={sg.floorY + G.BOARD / 2} s={`${fmt(s.w)} × ${fmt(s.d)} × ${fmt(s.h)} ${unitSymbol()}`} size={0.8} fill={th.boardTextDim} />
                  <Txt x={sg.x0 + s.w - 0.4} y={sg.floorY + G.BOARD / 2} s={`${len(free)} free`} size={0.85} anchor="end" weight={700} fill={th.boardText} />
                  {frontOrder(layout, s).map(({ c, back }) => <ColumnFront key={c.id} layout={layout} c={c} x={sg.x0 + c.x} floorY={sg.floorY} st={st} back={back} />)}
                  {frontOrder(layout, s).map(({ c, back }) => back?.behind && <HiddenOutline key={c.id} layout={layout} c={c} x={sg.x0 + c.x} floorY={sg.floorY} st={st} />)}
                  {frontOrder(layout, s).map(({ c, back }) => back && !back.behind && (
                    <DepthMark key={c.id} x={sg.x0 + c.x} w={columnDims(layout, c).w} floorY={sg.floorY} board={G.BOARD} note={back.note} tip={back.tip} size={0.8} theme={th} />
                  ))}
                </g>
              );
            })}
            <rect x={u.frameX} y={u.y + u.h - G.FOOT} width={G.POST} height={G.FOOT} fill={mix(th.frame, '#000000', 0.2)} />
            <rect x={u.frameX + fw - G.POST} y={u.y + u.h - G.FOOT} width={G.POST} height={G.FOOT} fill={mix(th.frame, '#000000', 0.2)} />
          </g>
        );
      })}

      {geo.holding && (
        <g>
          <rect x={geo.holding.x} y={geo.holding.y} width={geo.holding.w} height={geo.holding.h} rx={0.8} fill={th.hold} stroke={th.holdStroke} strokeWidth={0.12} strokeDasharray="1 0.6" />
          <Txt x={geo.holding.x + 1} y={geo.holding.y + 1.7} s={`Holding area — not on a shelf (${layout.holding.length})`} size={1} weight={700} fill={th.inkDim} />
          {geo.holding.items.map((it) => <ColumnFront key={it.column.id} layout={layout} c={it.column} x={it.x} floorY={it.floorY} st={st} />)}
        </g>
      )}
    </svg>
  );
}
