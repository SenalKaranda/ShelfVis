import { Inbox, Plus } from 'lucide-react';
import type { StartDrag } from '../app/useDragController';
import { columnDims, fmt, showsIds, typeOf } from '../model/rules';
import type { Layout, Selection } from '../model/types';
import { BinGlyph } from './ui';

interface Props {
  layout: Layout;
  counts: Map<string, { total: number }>;
  selection: Selection;
  holdHot: boolean | null;
  onStartDrag: StartDrag;
  onAdd: (typeId: string) => void;
  onAddItem: () => void;
  onSelect: (s: Selection) => void;
}

/** Clicks on tray cards are handled by onClick, not by the drag controller. */
const NO_CLICK = () => {};

export function Dock({ layout, counts, selection, holdHot, onStartDrag, onAdd, onAddItem, onSelect }: Props) {
  const maxW = Math.max(...layout.binTypes.map((t) => t.w), 1);
  const maxH = Math.max(...layout.binTypes.map((t) => t.h), 1);
  const ids = showsIds(layout);
  return (
    <div className="dock">
      <section className="dock-section dock-bins" aria-label="Add bins">
        <div className="dock-title">Add <span className="muted">· drag onto the shelf, or click</span></div>
        <div className="dock-row">
          {layout.binTypes.map((t) => {
            const n = counts.get(t.id)?.total ?? 0;
            const over = t.owned !== null && n > t.owned;
            return (
              <button
                key={t.id}
                className="bin-card"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  onStartDrag(e, { kind: 'new-bin', typeId: t.id }, t.w / 2, NO_CLICK);
                }}
                // A real click handler, so mouse, Enter/Space and assistive tech all add the same way.
                onClick={() => onAdd(t.id)}
                aria-label={`Add ${t.code} bin, ${fmt(t.w)} by ${fmt(t.d)} by ${fmt(t.h)} inches`}
                title={`${t.name}\n${fmt(t.w)}″ wide × ${fmt(t.d)}″ deep × ${fmt(t.h)}″ tall\nDrag onto the shelf, or click to add it to this shelf: on a matching stack while one has room, else in a new column.`}
              >
                <BinGlyph color={t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />
                <span className="bin-card-code">{t.code}</span>
                <span className="bin-card-dims">{fmt(t.w)}×{fmt(t.d)}×{fmt(t.h)}</span>
                {n > 0 && (
                  <span className={'bin-card-count' + (over ? ' over' : '')} title={t.owned !== null ? `${n} planned, ${t.owned} owned` : `${n} planned`}>
                    {n}{t.owned !== null ? `/${t.owned}` : ''}
                  </span>
                )}
              </button>
            );
          })}
          <button className="bin-card bin-card-item" onClick={onAddItem} title="Add a laptop, monitor, bag or anything else with your own dimensions">
            <span className="item-plus"><Plus size={18} /></span>
            <span className="bin-card-code">Item</span>
            <span className="bin-card-dims">custom size</span>
          </button>
        </div>
      </section>

      <section className={'dock-section dock-hold' + (holdHot === true ? ' hot' : '')} data-hold-zone="" aria-label="Holding area">
        <div className="dock-title">
          <Inbox size={14} /> Holding <span className="muted">· {layout.holding.length ? `${layout.holding.length} off-shelf` : 'drop here to take off a shelf'}</span>
        </div>
        <div className="dock-row hold-row">
          {layout.holding.map((c) => {
            const d = columnDims(layout, c);
            const isSel =
              (selection?.kind === 'column' && selection.columnId === c.id) ||
              (selection?.kind === 'bin' && c.kind === 'stack' && c.bins.some((b) => b.id === selection.binId));
            const color = c.kind === 'item' ? c.item.color : (c.bins[0].color ?? typeOf(layout, c).color);
            const title = c.kind === 'item' ? c.item.label : c.bins[0].label || typeOf(layout, c).code;
            const sub = c.kind === 'item' ? 'item' : `${typeOf(layout, c).code}${c.bins.length > 1 ? ` ×${c.bins.length}` : ''}`;
            // One thing has one ID; a taller stack lists its bins' IDs in the tooltip, bottom first.
            const id = !ids ? null : c.kind === 'item' ? c.item.ref : c.bins.length === 1 ? c.bins[0].ref : null;
            const stackIds = ids && c.kind === 'stack' && c.bins.length > 1 ? ` · ${c.bins.map((b) => b.ref).join(', ')}` : '';
            // A lone bin is picked as a bin; Shift (or a taller stack / an item) picks the whole column.
            const target = (shift: boolean) =>
              c.kind === 'stack' && c.bins.length === 1 && !shift ? ({ kind: 'bin', binId: c.bins[0].id } as const) : ({ kind: 'column', columnId: c.id } as const);
            return (
              <button
                key={c.id}
                className={'hold-card' + (isSel ? ' on' : '')}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  onStartDrag(e, target(e.shiftKey), d.w / 2, NO_CLICK);
                }}
                onClick={(e) => onSelect(target(e.shiftKey))}
                aria-pressed={isSel}
                title={`${id ? `${id} · ` : ''}${title} (${sub}${stackIds}) — drag onto a shelf`}
              >
                <BinGlyph color={color} w={d.w} h={Math.min(d.h, 8)} maxW={Math.max(d.w, 16.5)} maxH={8} item={c.kind === 'item'} />
                <span className="hold-card-text">
                  <b>{title}</b>
                  <span className="muted">{id && <span className="hold-card-id">{id} · </span>}{sub}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
