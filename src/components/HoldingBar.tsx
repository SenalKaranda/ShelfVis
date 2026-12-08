import { ChevronsUp, Inbox } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { StartDrag } from '../app/useDragController';
import { columnDims, showsIds, stackCode, typeOf } from '../model/rules';
import type { SizedLayout, Selection } from '../model/types';

interface Props {
  layout: SizedLayout;
  selection: Selection;
  holdHot: boolean | null;
  onStartDrag: StartDrag;
  onSelect: (s: Selection) => void;
}

/** Clicks on holding cards are handled by onClick, not by the drag controller. */
const NO_CLICK = () => {};

/**
 * The bar under the stage: the holding area, across its whole width. Things that are off the
 * shelves for now wait here; it is a place to drop things and to drag them back from.
 */
export function HoldingBar({ layout, selection, holdHot, onStartDrag, onSelect }: Props) {
  const ids = showsIds(layout);
  // Holding shows as many cards as fit in the bar; with more, it opens upwards while the pointer (or a drag, or keyboard focus) is on it.
  const slotRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const slot = slotRef.current;
    const row = rowRef.current;
    if (!slot || !row) return;
    // Measured against the slot, which never changes size, not against the box that opens.
    const read = () => setClipped(row.scrollHeight > slot.clientHeight - row.offsetTop + 1);
    const ro = new ResizeObserver(read);
    ro.observe(slot);
    read();
    return () => ro.disconnect();
  }, [layout.holding.length]);
  // What is selected in holding is in sight even when the rest is folded away.
  const selKey = selection?.kind === 'bin' ? selection.binId : selection?.kind === 'item' ? selection.itemId : selection?.kind === 'column' ? selection.columnId : null;
  useLayoutEffect(() => {
    rowRef.current?.querySelector('.hold-card.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selKey, clipped]);
  return (
    <div className="dock">
      <section className={'dock-hold' + (holdHot === true ? ' hot' : '') + (clipped ? ' clipped' : '')} aria-label="Holding area" ref={slotRef}>
        <div className="hold-pop dock-section" data-hold-zone="">
          <div className="dock-title" title="Things that are off the shelves for now. Drag them back onto a shelf, or drop things here.">
            <Inbox size={14} /> Holding{layout.holding.length > 0 && <span className="hold-count">{layout.holding.length}</span>}
            {clipped && <span className="muted hold-more"><ChevronsUp size={13} /> point here to see all</span>}
          </div>
          <div className="hold-row" ref={rowRef}>
            {layout.holding.length === 0 && <span className="hold-empty">Drop here to take off the shelf</span>}
          {layout.holding.map((c) => {
            const d = columnDims(layout, c);
            const isSel =
              (selection?.kind === 'column' && selection.columnId === c.id) ||
              (selection?.kind === 'bin' && c.kind === 'stack' && c.bins.some((b) => b.id === selection.binId)) ||
              (selection?.kind === 'item' && c.kind === 'item' && c.items.some((it) => it.id === selection.itemId));
            const color = c.kind === 'item' ? c.items[0].color : (c.bins[0].color ?? typeOf(layout, c).color);
            const title = c.kind === 'item' ? c.items[0].label : c.bins[0].label || typeOf(layout, c).code;
            const n = c.kind === 'item' ? c.items.length : c.bins.length;
            const sub = `${c.kind === 'item' ? 'item' : stackCode(layout, c)}${n > 1 ? ` ×${n}` : ''}${c.turned ? ', turned' : ''}`;
            // One thing has one ID; a taller stack lists its bins' IDs in the tooltip, bottom first.
            const refs = c.kind === 'item' ? c.items.map((it) => it.ref) : c.bins.map((b) => b.ref);
            const id = ids && n === 1 ? refs[0] : null;
            const stackIds = ids && n > 1 ? ` · ${refs.join(', ')}` : '';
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
                <span className="dot" style={{ background: color }} />
                <b>{title}</b>
                <span className="muted">{id && <span className="hold-card-id">{id} · </span>}{sub}</span>
              </button>
            );
          })}
          </div>
        </div>
      </section>
    </div>
  );
}
