import { useUnits } from '../state/useUnits';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { columnBoxes, freeWidth, hiddenColumns, thingColor } from '../model/rules';
import { fmt, len, unitWord } from '../model/units';
import type { SizedLayout } from '../model/types';
import { FONT } from '../render/RackDrawing';
import { truncate } from '../render/text';
import type { DrawTheme } from '../render/theme';

/** The frame, in inches. */
const POST = 1.5;
const BOARD = 1.6;
const FOOT = 1.5;
/** Parts that keep their size however narrow the rail is (px). */
const CODE_W = 28;
const CODE_PX = 10;
const GRID_GAP = 8;
/** Padding plus border on each side of a unit card (see .room-unit). */
const CARD_EDGE = 6;
/** A room of one unit gets the whole width of the rail, but its drawing grows no taller than this (px). */
const ONE_UNIT_MAX_H = 184;

export interface MiniDrop {
  shelfId: string;
  ok: boolean;
}

interface Props {
  layout: SizedLayout;
  theme: DrawTheme;
  currentShelfId: string | null;
  errorShelfIds: Set<string>;
  drop: MiniDrop | null;
  onOpen: (shelfId: string) => void;
}

/**
 * Live mini drawings of every unit. Each shelf is a button (click, Enter or Space opens it) and a drop target ([data-mini-shelf]).
 * The drawings are to scale and shrink with the rail; the shelf codes beside them do not.
 */
export const RoomMap = memo(function RoomMap({ layout, theme: th, currentShelfId, errorShelfIds, drop, onOpen }: Props) {
  // Memoised, so it asks for itself: the free widths it reads out are in the unit shown.
  useUnits();
  const gridRef = useRef<HTMLDivElement>(null);
  const [gridW, setGridW] = useState(196);
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const read = () => setGridW(el.clientWidth);
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);
  /** One unit alone is one card across the rail; more are two cards to a row. */
  const alone = layout.units.length === 1;
  /** Room for one unit's drawing inside its card. */
  const cardW = Math.max(60, (alone ? gridW : Math.floor((gridW - GRID_GAP) / 2)) - 2 * CARD_EDGE);

  return (
    <div className={'room-grid' + (alone ? ' alone' : '')} ref={gridRef} style={{ gap: GRID_GAP }}>
      {layout.units.map((u) => {
        const w = Math.max(20, ...u.shelves.map((s) => s.w));
        const capped = !!u.shelves[0] && !u.shelves[0].open;
        const inH = u.shelves.reduce((a, s) => a + s.h + BOARD, 0) + FOOT + (capped ? BOARD : 0);
        /** Width of the drawing: the card's, or less for a lone unit that would otherwise be drawn very tall. */
        const W = alone ? Math.max(60, Math.min(cardW, Math.floor(CODE_W + (ONE_UNIT_MAX_H / inH) * (w + POST * 2)))) : cardW;
        /** px per inch */
        const k = (W - CODE_W) / (w + POST * 2);
        const H = Math.ceil(inH * k);
        let y = capped ? BOARD : 0;
        const isCurrentUnit = u.shelves.some((s) => s.id === currentShelfId);
        return (
          <div key={u.id} className={'room-unit' + (isCurrentUnit ? ' current' : '')}>
            <div className="room-unit-name">{u.name}</div>
            <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: 'block', fontFamily: FONT }} role="group" aria-label={u.name}>
              <g transform={`translate(${CODE_W} 0) scale(${k})`}>
                <rect x={0} y={0} width={POST} height={inH} fill={th.frame} rx={0.4} />
                <rect x={POST + w} y={0} width={POST} height={inH} fill={th.frame} rx={0.4} />
                {capped && <rect x={0} y={0} width={w + POST * 2} height={BOARD} fill={th.board} />}
              </g>
              {u.shelves.map((s) => {
                const top = y;
                const floor = y + s.h;
                y = floor + BOARD;
                const cur = s.id === currentShelfId;
                const hot = drop?.shelfId === s.id ? drop : null;
                const free = freeWidth(layout, s);
                const n = s.columns.reduce((a, c) => a + c.things.length, 0);
                const hidden = hiddenColumns(layout, s);
                const behind = hidden.size ? `, ${hidden.size} behind others` : '';
                return (
                  <g key={s.id} data-mini-shelf={s.id} style={{ cursor: 'pointer' }}
                    role="button" tabIndex={0} aria-current={cur ? 'true' : undefined}
                    aria-label={`${u.name}, ${s.name}: ${n} thing${n === 1 ? '' : 's'}, ${fmt(free)} ${unitWord()} free${behind}${errorShelfIds.has(s.id) ? ', has problems' : ''}`}
                    onClick={(e) => {
                      // A mouse click should not leave focus parked here: the shelf shortcuts stay live.
                      if (e.detail > 0) e.currentTarget.blur();
                      onOpen(s.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpen(s.id);
                      }
                    }}>
                    <title>{`${u.name} › ${s.name}: ${n} thing${n === 1 ? '' : 's'}, ${len(free)} free${behind}`}</title>
                    <rect x={0} y={top * k} width={W} height={(s.h + BOARD) * k} fill="transparent" />
                    <g transform={`translate(${CODE_W} 0) scale(${k})`}>
                      <rect x={POST} y={top} width={s.w} height={s.h}
                        fill={hot ? (hot.ok ? th.ok : th.error) : cur ? th.select : s.open ? th.shelfOpen : th.shelf}
                        fillOpacity={hot ? 0.25 : cur ? 0.18 : 1} />
                      {/* Farthest back first, so the front row lies over it; what stands behind something is paler. */}
                      {[...s.columns].sort((a, b) => b.z - a.z).map((c) => (
                        <g key={c.id} opacity={hidden.has(c.id) ? 0.4 : 1}>
                          {columnBoxes(layout, c).map((box) =>
                            box.thing.kind === 'item' ? (
                              <rect key={box.thing.id} x={POST + c.x + box.dx} y={floor - box.y - box.h} width={box.w} height={box.h} rx={0.6} fill={box.thing.color} opacity={0.55} />
                            ) : (
                              <rect key={box.thing.id} x={POST + c.x + box.dx + 0.25} y={floor - box.y - box.h + 0.35} width={Math.max(0.5, box.w - 0.5)} height={Math.max(0.5, box.h - 0.5)} rx={0.6} fill={thingColor(layout, box.thing)} />
                            ),
                          )}
                        </g>
                      ))}
                      <rect x={0} y={floor} width={w + POST * 2} height={BOARD} fill={th.board} />
                      {(cur || hot) && (
                        <rect x={POST} y={top} width={s.w} height={s.h} rx={0.8} fill="none"
                          stroke={hot ? (hot.ok ? th.ok : th.error) : th.select} strokeWidth={hot ? 2 : 1.5} vectorEffect="non-scaling-stroke" />
                      )}
                    </g>
                    <text x={CODE_W - 5} y={(top + s.h / 2) * k + 0.5} fontSize={CODE_PX} fontWeight={cur ? 800 : 600} fill={cur ? th.select : th.inkDim} textAnchor="end" dominantBaseline="central">
                      {truncate(s.code, (CODE_W - 5) / CODE_PX)}
                    </text>
                    {errorShelfIds.has(s.id) && <circle cx={CODE_W + (POST + s.w) * k - 4.5} cy={top * k + 4.5} r={3} fill={th.error} />}
                    {/* keyboard focus outline (styled in CSS) */}
                    <rect className="mini-focus" x={1} y={top * k} width={W - 2} height={(s.h + BOARD) * k} rx={2} />
                  </g>
                );
              })}
              <g transform={`translate(${CODE_W} 0) scale(${k})`}>
                <rect x={0} y={inH - FOOT} width={POST} height={FOOT} fill={th.frame} />
                <rect x={POST + w} y={inH - FOOT} width={POST} height={FOOT} fill={th.frame} />
              </g>
            </svg>
          </div>
        );
      })}
    </div>
  );
});
