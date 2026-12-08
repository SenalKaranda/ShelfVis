import { Plus } from 'lucide-react';
import type { StartDrag } from '../app/useDragController';
import { fmt } from '../model/rules';
import type { Layout } from '../model/types';
import { BinGlyph } from './ui';

interface Props {
  layout: Layout;
  /** How many of each bin type the plan uses, by type id. */
  counts: Map<string, { placed: number; holding: number; total: number }>;
  /** Say how the cards work (until a bin has been added once). */
  hint: boolean;
  onStartDrag: StartDrag;
  onAdd: (typeId: string) => void;
  onAddItem: () => void;
}

/** Clicks on the cards are handled by onClick, not by the drag controller. */
const NO_CLICK = () => {};

/**
 * ADD, in the rail: one card per bin size. Click a card to add that bin to the shelf in view, or
 * drag it onto the shelf, the depth strip, a shelf on the room map, or holding.
 *
 * Each card also says how many of that size the plan uses, and out of how many owned when that is
 * known ("9/6", in the warning colour when the plan needs more than there are).
 */
export function AddPanel({ layout, counts, hint, onStartDrag, onAdd, onAddItem }: Props) {
  const maxW = Math.max(...layout.binTypes.map((t) => t.w), 1);
  const maxH = Math.max(...layout.binTypes.map((t) => t.h), 1);
  return (
    <section className="rail-section rail-add" aria-label="Add bins">
      <h2 className="rail-title">Add <span className="muted">{hint ? 'click or drag a size' : 'planned / owned'}</span></h2>
      <div className="add-grid">
        {layout.binTypes.map((t) => {
          const n = counts.get(t.id) ?? { placed: 0, holding: 0, total: 0 };
          const over = t.owned !== null && n.total > t.owned;
          const tally = `${n.total} in the plan (${n.placed} on shelves, ${n.holding} in holding)${t.owned === null ? '' : `, ${t.owned} owned`}${over ? `: ${n.total - t.owned!} more needed` : ''}`;
          return (
            <button
              key={t.id}
              className={'bin-card' + (over ? ' over' : n.total === 0 ? ' none' : '')}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                onStartDrag(e, { kind: 'new-bin', typeId: t.id }, t.w / 2, NO_CLICK);
              }}
              // A real click handler, so mouse, Enter/Space and assistive tech all add the same way.
              onClick={() => onAdd(t.id)}
              aria-label={`Add ${t.code} bin, ${fmt(t.w)} by ${fmt(t.d)} by ${fmt(t.h)} inches. ${tally}`}
              title={`${t.name}\n${fmt(t.w)}″ wide × ${fmt(t.d)}″ deep × ${fmt(t.h)}″ tall\n${tally}\nDrag onto the shelf, or click to add it to this shelf: on a matching stack while one has room, else in a new column.`}
            >
              <span className="bin-card-line">
                <BinGlyph color={t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />
                <span className="bin-card-code">{t.code}</span>
                <span className="bin-card-n">{n.total}{t.owned !== null && `/${t.owned}`}</span>
              </span>
              <span className="bin-card-dims">{fmt(t.w)}×{fmt(t.d)}×{fmt(t.h)}</span>
            </button>
          );
        })}
        <button className="bin-card bin-card-item" onClick={onAddItem} title="Add a laptop, monitor, bag or anything else with your own dimensions">
          <span className="bin-card-line">
            <span className="item-plus"><Plus size={16} /></span>
            <span className="bin-card-code">Item</span>
          </span>
          <span className="bin-card-dims">custom size</span>
        </button>
      </div>
    </section>
  );
}
