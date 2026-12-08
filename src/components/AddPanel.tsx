import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { StartDrag } from '../app/useDragController';
import type { AddGroups } from '../model/backup';
import { BIN_GROUPS } from '../model/catalog';
import { fmt } from '../model/rules';
import type { BinGroup, BinType } from '../model/types';
import { BinGlyph } from './ui';

interface Props {
  /** Every bin size there is: the catalog lines and My bins. */
  types: ReadonlyArray<BinType>;
  /** How many of each bin size the plan uses, by type id. */
  counts: Map<string, { placed: number; holding: number; total: number }>;
  /** Which groups are ticked in the checklist. */
  shown: AddGroups;
  onShow: (group: BinGroup, on: boolean) => void;
  /** Say how the cards work (until a bin has been added once). */
  hint: boolean;
  onStartDrag: StartDrag;
  onAdd: (typeId: string) => void;
  /** Open Setup → Bins, where My bins are added and changed. */
  onManage: () => void;
}

/** Clicks on the cards are handled by onClick, not by the drag controller. */
const NO_CLICK = () => {};

/**
 * ADD, in the rail: one card per bin size, in groups: the built-in lines (ReadySpace, AkroBins)
 * and My bins. The checklist at the top says which groups are listed; it only changes what is
 * offered here, never what is on the shelves.
 *
 * Click a card to add that bin to the shelf in view, or drag it onto the shelf, the depth strip,
 * a shelf on the room map, or holding. Each card also says how many of that size the plan uses,
 * and out of how many owned when that is known ("9/6", in the warning colour when the plan needs
 * more than there are).
 */
export function AddPanel({ types, counts, shown, onShow, hint, onStartDrag, onAdd, onManage }: Props) {
  const groups = BIN_GROUPS.map((g) => ({ ...g, types: types.filter((t) => t.group === g.id) }));
  const listed = groups.filter((g) => shown[g.id]);
  // One scale for every card on show, so their pictures compare.
  const maxW = Math.max(...listed.flatMap((g) => g.types.map((t) => t.w)), 1);
  const maxH = Math.max(...listed.flatMap((g) => g.types.map((t) => t.h)), 1);
  return (
    <section className="rail-section rail-add" aria-label="Add bins">
      <h2 className="rail-title">Add <span className="muted">{hint ? 'click or drag a size' : 'planned / owned'}</span></h2>
      <GroupChecklist groups={groups.map((g) => ({ id: g.id, label: g.label, count: g.types.length }))} shown={shown} onShow={onShow} />
      <div className="add-groups">
        {listed.length === 0 && <p className="custom-empty">Nothing is ticked. Tick a group above to see its sizes.</p>}
        {listed.map((g) => (
          <div className="add-group" key={g.id} role="group" aria-label={g.label}>
            <h3 className="add-group-title">{g.label}</h3>
            {g.types.length === 0 ? (
              <p className="custom-empty">
                Sizes of your own appear here. <button className="linkish" onClick={onManage}>Add one in Setup → Bins</button>.
              </p>
            ) : (
              <div className="add-grid">
                {g.types.map((t) => {
                  const n = counts.get(t.id) ?? { placed: 0, holding: 0, total: 0 };
                  const over = t.owned !== null && n.total > t.owned;
                  const tally = `${n.total} in the plan (${n.placed} on shelves, ${n.holding} in holding)${t.owned === null ? '' : `, ${t.owned} owned`}${over ? `: ${n.total - t.owned!} more needed` : ''}`;
                  return (
                    <button
                      key={t.id}
                      className={'bin-card' + (over ? ' over' : n.total === 0 ? ' none' : '')}
                      data-bin-type={t.id}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        onStartDrag(e, { kind: 'new-bin', typeId: t.id }, t.w / 2, NO_CLICK);
                      }}
                      // A real click handler, so mouse, Enter/Space and assistive tech all add the same way.
                      onClick={() => onAdd(t.id)}
                      aria-label={`Add ${t.code} bin (${g.label}), ${fmt(t.w)} by ${fmt(t.d)} by ${fmt(t.h)} inches. ${tally}`}
                      title={`${t.name} · ${g.label}\n${fmt(t.w)}″ wide × ${fmt(t.d)}″ deep × ${fmt(t.h)}″ tall\n${tally}\nDrag onto the shelf, or click to add it to this shelf: on a matching stack while one has room, else in a new column.`}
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
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * The dropdown at the top of ADD: one checkbox per group, with how many sizes it has. It stays
 * open while boxes are ticked, and closes on a click elsewhere or Esc.
 */
function GroupChecklist({ groups, shown, onShow }: {
  groups: Array<{ id: BinGroup; label: string; count: number }>;
  shown: AddGroups;
  onShow: (group: BinGroup, on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  /** Where the list is on the page. It is placed when it opens: the rail around it clips what hangs out of it. */
  const [at, setAt] = useState<CSSProperties>({});
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** Where the button was when the list opened. */
  const opened = useRef({ left: 0, bottom: 0 });
  const ticked = groups.filter((g) => shown[g.id]);
  const summary = ticked.length === groups.length ? 'All bins' : ticked.length === 0 ? 'Nothing ticked' : ticked.map((g) => g.label).join(', ');

  function show() {
    const r = trigger.current!.getBoundingClientRect();
    opened.current = { left: r.left, bottom: r.bottom };
    setAt({ left: r.left, top: r.bottom + 4, width: r.width });
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('input')?.focus();
    const outside = (e: Event) => !(e.target instanceof Node && wrap.current?.contains(e.target));
    const onPointer = (e: PointerEvent) => outside(e) && setOpen(false);
    // The button moving away under a list that stays where it is: close it. (The cards below scrolling, as they do
    // when a group is unticked and the list of them gets shorter, moves nothing that matters.)
    const onScroll = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (r && (Math.abs(r.left - opened.current.left) > 2 || Math.abs(r.bottom - opened.current.bottom) > 2)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    // Before anything around it hears Esc.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div className="add-filter" ref={wrap} onBlur={(e) => open && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button ref={trigger} className={'add-filter-btn' + (open ? ' active' : '')} aria-haspopup="true" aria-expanded={open} aria-label={`Bins shown under Add: ${summary}`}
        title="Choose which bins are listed here. Bins already on your shelves stay, whatever is ticked." onClick={() => (open ? setOpen(false) : show())}>
        <span className="add-filter-text">{summary}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div ref={list} className="menu add-filter-menu" role="group" aria-label="Bins shown under Add" style={at}>
          {groups.map((g) => (
            <label key={g.id} className="menu-item add-filter-item">
              <input type="checkbox" checked={shown[g.id]} onChange={(e) => onShow(g.id, e.target.checked)} />
              <span className="menu-label">{g.label} ({g.count})</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
