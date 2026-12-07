import { Inbox, Plus } from 'lucide-react';
import { columnDims, fmt, typeOf, type DragPayload } from '../model/rules';
import type { Layout, Selection } from '../model/types';
import { BinGlyph } from './ui';

interface Props {
  layout: Layout;
  counts: Map<string, { total: number }>;
  selection: Selection;
  holdHot: boolean | null;
  onStartDrag: (e: React.PointerEvent, payload: DragPayload, grabDX: number, click: () => void) => void;
  onAdd: (typeId: string) => void;
  onAddItem: () => void;
  onSelect: (s: Selection) => void;
}

export function Dock({ layout, counts, selection, holdHot, onStartDrag, onAdd, onAddItem, onSelect }: Props) {
  const maxW = Math.max(...layout.binTypes.map((t) => t.w), 1);
  const maxH = Math.max(...layout.binTypes.map((t) => t.h), 1);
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
                  onStartDrag(e, { kind: 'new-bin', typeId: t.id }, t.w / 2, () => onAdd(t.id));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onAdd(t.id);
                  }
                }}
                title={`${t.name}\n${fmt(t.w)}″ wide × ${fmt(t.d)}″ deep × ${fmt(t.h)}″ tall\nDrag onto the shelf, or click to add it to this shelf.`}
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
            return (
              <button
                key={c.id}
                className={'hold-card' + (isSel ? ' on' : '')}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  const single = c.kind === 'stack' && c.bins.length === 1 && !e.shiftKey;
                  onStartDrag(e, single ? { kind: 'bin', binId: (c as { bins: { id: string }[] }).bins[0].id } : { kind: 'column', columnId: c.id }, d.w / 2, () =>
                    onSelect(single ? { kind: 'bin', binId: (c as { bins: { id: string }[] }).bins[0].id } : { kind: 'column', columnId: c.id }),
                  );
                }}
                title={`${title} (${sub}) — drag onto a shelf`}
              >
                <BinGlyph color={color} w={d.w} h={Math.min(d.h, 8)} maxW={Math.max(d.w, 16.5)} maxH={8} item={c.kind === 'item'} />
                <span className="hold-card-text">
                  <b>{title}</b>
                  <span className="muted">{sub}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
