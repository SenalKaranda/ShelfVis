/**
 * Pure SVG drawing pieces (front elevation). No hooks or DOM access, so
 * they also render to static markup for exports. Interactive elements carry
 * data-* attributes; the canvas handles events.
 */
import { columnDims, fmt, freeWidth, showsIds, typeOf, usableHeight } from '../model/rules';
import type { Column, Layout, Selection } from '../model/types';
import { fitText, G, type Geo } from './geometry';
import { binColors, LIGHT, mix, type DrawTheme } from './theme';

export const FONT = '"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export function Txt(p: {
  x: number; y: number; s: string; size: number; minIn?: number;
  anchor?: 'start' | 'middle' | 'end'; weight?: number; fill: string; opacity?: number;
}) {
  if (!p.s || p.size < (p.minIn ?? 0)) return null;
  return (
    <text x={p.x} y={p.y} fontSize={p.size} fontFamily={FONT} fontWeight={p.weight ?? 500} fill={p.fill}
      textAnchor={p.anchor ?? 'start'} opacity={p.opacity} dominantBaseline="central" style={{ pointerEvents: 'none' }}>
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
  /** Smallest font size (inches) worth drawing. */
  minIn?: number;
  /** Draw each bin's and item's permanent ID under its label, where it fits at a readable size. */
  ids?: boolean;
}

/** IDs are drawn this much smaller than the label above them… */
const ID_SCALE = 0.62;
/** …and never smaller than this (inches in the drawing): below it they are left out, not shrunk. */
const ID_MIN = 0.45;

/** Font size for an ID under a label of size `font`, or 0 if it would be too small to read or too wide for `w`. */
function idSize(ref: string, font: number, w: number, st: ColumnStyle): number {
  const size = font * ID_SCALE;
  if (!st.ids || !ref || size < Math.max(st.minIn ?? 0, ID_MIN) || ref.length * size * 0.62 > w - 0.6) return 0;
  return size;
}

export function HatchDefs({ theme, id = 'hatch' }: { theme: DrawTheme; id?: string }) {
  return (
    <pattern id={id} width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="1.2" stroke={theme.dark ? '#ffffff' : '#0f172a'} strokeWidth="0.12" opacity={theme.dark ? 0.12 : 0.14} />
    </pattern>
  );
}

/** One column (bin stack or custom item) drawn in front view, bottom at floorY. */
export function ColumnFront({ layout, c, x, floorY, st }: { layout: Layout; c: Column; x: number; floorY: number; st: ColumnStyle }) {
  const th = st.theme;
  const sel = st.selection;
  const minIn = st.minIn ?? 0;
  const err = st.errorIds?.has(c.id);
  if (c.kind === 'item') {
    const it = c.item;
    const y = floorY - it.h;
    const isSel = sel?.kind === 'column' && sel.columnId === c.id;
    const hl = st.highlightIds?.has(c.id);
    const font = Math.min(1.4, Math.max(0.5, Math.min(it.h * 0.42, it.w * 0.13)));
    const k = binColors(it.color, th);
    // Label, then the ID, then the size: as many of them as the height takes.
    const idFont = it.h > font * 2.4 ? idSize(it.ref, font, it.w, st) : 0;
    const showDims = it.h > font * (idFont ? 3.6 : 3);
    const mid = y + it.h / 2;
    return (
      <g data-col-id={c.id} style={{ cursor: 'grab' }} opacity={st.fadedIds?.has(c.id) ? 0.3 : 1}>
        <title>{`${st.ids ? `${it.ref} · ` : ''}${it.label} — custom item ${fmt(it.w)}×${fmt(it.d)}×${fmt(it.h)} in`}</title>
        <rect x={x} y={y} width={it.w} height={it.h} rx={0.45} fill={k.body} stroke={k.stroke} strokeWidth={0.1} />
        <rect x={x} y={y} width={it.w} height={it.h} rx={0.45} fill="url(#hatch)" />
        <rect x={x} y={y} width={Math.min(0.5, it.w / 6)} height={it.h} rx={0.2} fill={it.color} opacity={0.9} />
        <Txt x={x + it.w / 2} y={mid - font * (idFont ? (showDims ? 0.95 : 0.45) : showDims ? 0.5 : 0)} s={fitText(it.label || 'Custom item', it.w - 1, font, true)} size={font} minIn={minIn} anchor="middle" weight={650} fill={k.text} />
        {idFont > 0 && <Txt x={x + it.w / 2} y={mid + font * (showDims ? 0.05 : 0.6)} s={it.ref} size={idFont} anchor="middle" weight={600} fill={k.textDim} />}
        {showDims && <Txt x={x + it.w / 2} y={mid + font * (idFont ? 0.95 : 0.75)} s={fitText(`${fmt(it.w)} × ${fmt(it.d)} × ${fmt(it.h)}`, it.w - 1, font * 0.68)} size={font * 0.68} minIn={minIn} anchor="middle" fill={k.textDim} />}
        {(isSel || hl || err) && (
          <rect x={x - 0.25} y={y - 0.25} width={it.w + 0.5} height={it.h + 0.5} rx={0.6} fill="none"
            stroke={err && !isSel ? th.error : isSel ? th.select : th.highlight} strokeWidth={isSel ? 0.32 : 0.26} strokeDasharray={err && !isSel ? '0.8 0.4' : undefined} />
        )}
      </g>
    );
  }
  const t = typeOf(layout, c);
  const pitch = Math.max(0.1, t.h - Math.max(0, t.overlap));
  const stackSel = sel?.kind === 'column' && sel.columnId === c.id;
  const totalH = columnDims(layout, c).h;
  return (
    <g data-col-id={c.id} opacity={st.fadedIds?.has(c.id) ? 0.3 : 1}>
      {c.bins.map((b, i) => {
        const y = floorY - i * pitch - t.h;
        const k = binColors(b.color ?? t.color, th);
        const isSel = sel?.kind === 'bin' && sel.binId === b.id;
        const hl = st.highlightIds?.has(b.id);
        const mouth = Math.min(t.h * 0.3, 2);
        const inset = Math.min(0.45, t.w * 0.08);
        const font = Math.min(1.5, Math.max(0.45, Math.min((t.h - mouth) * 0.4, t.w * 0.15)));
        const firstContent = b.contents.split('\n').find((l) => l.trim()) ?? '';
        const body = t.h - mouth;
        const bodyMid = y + mouth + body / 2;
        // Under the label: the ID if it can be read at this size, then the first line of contents if there is still room.
        const idFont = body > font * 2.1 ? idSize(b.ref, font, t.w, st) : 0;
        const twoLines = !!firstContent && body > font * (idFont ? 3 : 2.7);
        return (
          <g key={b.id} data-bin-id={b.id} style={{ cursor: 'grab' }} opacity={st.fadedIds?.has(b.id) ? 0.3 : 1}>
            <title>{`${st.ids ? `${b.ref} · ` : ''}${b.label || '(no label)'} — ${t.name}${b.contents ? '\n' + b.contents : ''}`}</title>
            <rect x={x} y={y} width={t.w} height={t.h} rx={0.4} fill={k.body} stroke={k.stroke} strokeWidth={0.1} />
            {/* the front opening */}
            <path
              d={`M ${x + inset} ${y + 0.3} H ${x + t.w - inset} V ${y + mouth * 0.5} Q ${x + t.w - inset} ${y + mouth} ${x + t.w - inset - mouth * 0.45} ${y + mouth} H ${x + inset + mouth * 0.45} Q ${x + inset} ${y + mouth} ${x + inset} ${y + mouth * 0.5} Z`}
              fill={k.mouth} opacity={th.dark ? 0.95 : 0.9} />
            {b.label ? (
              <Txt x={x + t.w / 2} y={bodyMid - font * (idFont ? (twoLines ? 0.95 : 0.45) : twoLines ? 0.55 : 0)} s={fitText(b.label, t.w - 0.6, font, true)} size={font} minIn={minIn} anchor="middle" weight={650} fill={k.text} />
            ) : (
              <Txt x={x + t.w / 2} y={bodyMid - font * (idFont ? 0.45 : 0)} s={t.code} size={font * 0.85} minIn={minIn} anchor="middle" weight={600} fill={k.textDim} opacity={0.9} />
            )}
            {idFont > 0 && <Txt x={x + t.w / 2} y={bodyMid + font * (twoLines && b.label ? 0.05 : 0.6)} s={b.ref} size={idFont} anchor="middle" weight={600} fill={k.textDim} />}
            {twoLines && <Txt x={x + t.w / 2} y={bodyMid + font * (idFont ? 0.95 : 0.78)} s={fitText(firstContent, t.w - 0.6, font * 0.7)} size={font * 0.7} minIn={minIn} anchor="middle" fill={k.textDim} />}
            {(isSel || hl) && (
              <rect x={x - 0.2} y={y - 0.2} width={t.w + 0.4} height={t.h + 0.4} rx={0.55} fill="none" stroke={isSel ? th.select : th.highlight} strokeWidth={isSel ? 0.34 : 0.28} />
            )}
          </g>
        );
      })}
      {(stackSel || err) && (
        <rect x={x - 0.35} y={floorY - totalH - 0.35} width={t.w + 0.7} height={totalH + 0.35} rx={0.6} fill="none"
          stroke={err && !stackSel ? th.error : th.select} strokeWidth={0.3} strokeDasharray={stackSel ? undefined : '0.8 0.4'} style={{ pointerEvents: 'none' }} />
      )}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Whole-rack drawing (exports & print)
// ---------------------------------------------------------------------------

export interface DrawingProps {
  layout: Layout;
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
  const st: ColumnStyle = { theme: th, errorIds: p.errorIds, ids: showsIds(layout) };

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
                  <Txt x={u.x + (G.GUTTER - 0.4) / 2} y={mid - 0.4} s={fitText(s.code || '?', G.GUTTER - 0.6, 1.6, true)} size={1.6} anchor="middle" weight={750} fill={th.ink} />
                  <Txt x={u.x + (G.GUTTER - 0.4) / 2} y={mid + 1.2} s={fitText(s.name, G.GUTTER - 0.4, 0.75)} size={0.75} anchor="middle" fill={th.inkDim} />
                  <rect x={sg.x0} y={sg.topY} width={s.w} height={s.h} fill={s.open ? th.shelfOpen : th.shelf}
                    stroke={s.open ? th.shelfOpenStroke : 'none'} strokeWidth={0.12} strokeDasharray={s.open ? '0.8 0.5' : undefined} />
                  {s.open && <Txt x={sg.x0 + 0.6} y={sg.topY + 1} s={`open top · max ${fmt(usable)}" stack`} size={0.8} fill={th.inkDim} />}
                  {layout.settings.headroom > 0 && !s.open && (
                    <line x1={sg.x0} x2={sg.x0 + s.w} y1={sg.floorY - usable} y2={sg.floorY - usable} stroke={th.guide} strokeWidth={0.06} strokeDasharray="0.5 0.5" />
                  )}
                  <rect x={u.frameX} y={sg.floorY} width={fw} height={G.BOARD} fill={th.board} />
                  <Txt x={sg.x0 + 0.4} y={sg.floorY + G.BOARD / 2} s={`${fmt(s.w)} × ${fmt(s.d)} × ${fmt(s.h)} in`} size={0.8} fill={th.boardTextDim} />
                  <Txt x={sg.x0 + s.w - 0.4} y={sg.floorY + G.BOARD / 2} s={`${fmt(free)}" free`} size={0.85} anchor="end" weight={700} fill={th.boardText} />
                  {s.columns.map((c) => <ColumnFront key={c.id} layout={layout} c={c} x={sg.x0 + c.x} floorY={sg.floorY} st={st} />)}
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
