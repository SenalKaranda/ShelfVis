import { Pencil, Plus, X } from 'lucide-react';
import type { StartDrag } from '../app/useDragController';
import type { LibraryEntry } from '../model/library';
import { fmt } from '../model/rules';

interface Props {
  entries: LibraryEntry[];
  onStartDrag: StartDrag;
  /** Put one on the shelf in view. */
  onPlace: (entry: LibraryEntry) => void;
  onNew: () => void;
  onEdit: (entry: LibraryEntry) => void;
  onDelete: (entry: LibraryEntry) => void;
}

/** Clicks on the entries are handled by onClick, not by the drag controller. */
const NO_CLICK = () => {};

const COPIES = 'Each one you place is its own item, with its own ID: changing or deleting this saved one later does not change those.';

/**
 * CUSTOM, in the rail under ADD: the custom items saved in this browser, whichever layout is open.
 * Click one to put it on the shelf in view, or drag it onto the shelf, the depth strip, a shelf on
 * the room map, or holding.
 */
export function CustomPanel({ entries, onStartDrag, onPlace, onNew, onEdit, onDelete }: Props) {
  return (
    <section className={'rail-section rail-custom' + (entries.length ? ' has-list' : '')} aria-label="Custom items">
      <h2 className="rail-title" title={`Custom items you saved to use again, in any layout. ${COPIES}`}>
        Custom
        <button className="btn btn-sm btn-ghost custom-new" onClick={onNew} title="Add a laptop, monitor, bag or anything else with your own dimensions">
          <Plus size={14} /> New item
        </button>
      </h2>
      {entries.length === 0 ? (
        <p className="custom-empty">Items you save appear here.</p>
      ) : (
        <ul className="custom-list">
          {entries.map((e) => {
            const dims = `${fmt(e.w)}×${fmt(e.d)}×${fmt(e.h)}`;
            return (
              <li key={e.id} className="custom-row">
                <button
                  className="custom-card"
                  onPointerDown={(ev) => {
                    if (ev.button !== 0) return;
                    ev.preventDefault();
                    const { label, w, d, h, color } = e;
                    onStartDrag(ev, { kind: 'new-item', item: { label, w, d, h, color } }, e.w / 2, NO_CLICK);
                  }}
                  // A real click handler, so mouse, Enter/Space and assistive tech all place it the same way.
                  onClick={() => onPlace(e)}
                  aria-label={`Place ${e.label}: ${fmt(e.w)} by ${fmt(e.d)} by ${fmt(e.h)} inches`}
                  title={`${e.label}\n${fmt(e.w)}″ wide × ${fmt(e.d)}″ deep × ${fmt(e.h)}″ tall\nClick to put one on this shelf, or drag it where you want it.\n${COPIES}`}
                >
                  <span className="dot" style={{ background: e.color }} />
                  <span className="custom-name">{e.label}</span>
                  <span className="custom-dims">{dims}</span>
                </button>
                <button className="btn-icon custom-act" onClick={() => onEdit(e)} aria-label={`Edit saved item ${e.label}`} title="Change this saved item (not the ones already placed)">
                  <Pencil size={13} />
                </button>
                <button className="btn-icon custom-act" onClick={() => onDelete(e)} aria-label={`Delete saved item ${e.label}`} title="Delete from Custom (the ones already placed stay)">
                  <X size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
