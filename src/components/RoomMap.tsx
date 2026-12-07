import { memo } from 'react';
import { columnDims, fmt, freeWidth, typeOf } from '../model/rules';
import type { Layout } from '../model/types';
import { FONT } from '../render/RackDrawing';
import type { DrawTheme } from '../render/theme';

const GUT = 15;
const POST = 1.5;
const BOARD = 1.6;
const FOOT = 1.5;

export interface MiniDrop {
  shelfId: string;
  ok: boolean;
}

interface Props {
  layout: Layout;
  theme: DrawTheme;
  currentShelfId: string | null;
  errorShelfIds: Set<string>;
  drop: MiniDrop | null;
  onOpen: (shelfId: string) => void;
}

/** Live mini drawings of every unit. Each shelf is a button (click, Enter or Space opens it) and a drop target ([data-mini-shelf]). */
export const RoomMap = memo(function RoomMap({ layout, theme: th, currentShelfId, errorShelfIds, drop, onOpen }: Props) {
  return (
    <div className="room-grid">
      {layout.units.map((u) => {
        const w = Math.max(20, ...u.shelves.map((s) => s.w));
        const W = GUT + POST * 2 + w;
        const H = u.shelves.reduce((a, s) => a + s.h + BOARD, 0) + FOOT + (u.shelves[0] && !u.shelves[0].open ? BOARD : 0);
        let y = u.shelves[0] && !u.shelves[0].open ? BOARD : 0;
        const isCurrentUnit = u.shelves.some((s) => s.id === currentShelfId);
        return (
          <div key={u.id} className={'room-unit' + (isCurrentUnit ? ' current' : '')}>
            <div className="room-unit-name">{u.name}</div>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', fontFamily: FONT }} role="group" aria-label={u.name}>
              <rect x={GUT} y={0} width={POST} height={H} fill={th.frame} rx={0.4} />
              <rect x={GUT + POST + w} y={0} width={POST} height={H} fill={th.frame} rx={0.4} />
              {u.shelves[0] && !u.shelves[0].open && <rect x={GUT} y={0} width={w + POST * 2} height={BOARD} fill={th.board} />}
              {u.shelves.map((s) => {
                const top = y;
                const floor = y + s.h;
                y = floor + BOARD;
                const cur = s.id === currentShelfId;
                const hot = drop?.shelfId === s.id ? drop : null;
                const free = freeWidth(layout, s);
                const x0 = GUT + POST;
                const n = s.columns.reduce((a, c) => a + (c.kind === 'stack' ? c.bins.length : 1), 0);
                return (
                  <g key={s.id} data-mini-shelf={s.id} style={{ cursor: 'pointer' }}
                    role="button" tabIndex={0} aria-current={cur ? 'true' : undefined}
                    aria-label={`${u.name}, ${s.name}: ${n} thing${n === 1 ? '' : 's'}, ${fmt(free)} inches free${errorShelfIds.has(s.id) ? ', has problems' : ''}`}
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
                    <title>{`${u.name} › ${s.name}: ${n} thing${n === 1 ? '' : 's'}, ${fmt(free)}″ free`}</title>
                    <rect x={0} y={top} width={W} height={s.h + BOARD} fill="transparent" />
                    <rect x={x0} y={top} width={s.w} height={s.h}
                      fill={hot ? (hot.ok ? th.ok : th.error) : cur ? th.select : s.open ? th.shelfOpen : th.shelf}
                      fillOpacity={hot ? 0.25 : cur ? 0.18 : 1} />
                    {s.columns.map((c) => {
                      const d = columnDims(layout, c);
                      if (c.kind === 'item') {
                        return <rect key={c.id} x={x0 + c.x} y={floor - d.h} width={d.w} height={d.h} rx={0.6} fill={c.item.color} opacity={0.55} />;
                      }
                      const t = typeOf(layout, c);
                      const pitch = Math.max(0.1, t.h - Math.max(0, t.overlap));
                      return c.bins.map((b, i) => (
                        <rect key={b.id} x={x0 + c.x + 0.25} y={floor - i * pitch - t.h + 0.35} width={Math.max(0.5, t.w - 0.5)} height={Math.max(0.5, t.h - 0.5)} rx={0.6} fill={b.color ?? t.color} />
                      ));
                    })}
                    <rect x={GUT} y={floor} width={w + POST * 2} height={BOARD} fill={th.board} />
                    <text x={GUT - 1.6} y={top + s.h / 2 + BOARD / 2} fontSize={5.2} fontWeight={cur ? 800 : 600} fill={cur ? th.select : th.inkDim} textAnchor="end" dominantBaseline="central">
                      {s.code}
                    </text>
                    {errorShelfIds.has(s.id) && <circle cx={x0 + s.w - 3} cy={top + 3.2} r={2.2} fill={th.error} />}
                    {(cur || hot) && (
                      <rect x={x0 - 0.6} y={top - 0.6} width={s.w + 1.2} height={s.h + 1.2} rx={1} fill="none"
                        stroke={hot ? (hot.ok ? th.ok : th.error) : th.select} strokeWidth={hot ? 1.6 : 1.3} />
                    )}
                    {/* keyboard focus outline (styled in CSS) */}
                    <rect className="mini-focus" x={1} y={top - 1} width={W - 2} height={s.h + BOARD + 1} rx={1.5} />
                  </g>
                );
              })}
            </svg>
          </div>
        );
      })}
    </div>
  );
});
