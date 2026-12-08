import { ChevronDown, ChevronRight } from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { StartDrag } from '../app/useDragController';
import type { AddGroups } from '../model/backup';
import { CATALOG, type CatalogLine } from '../model/catalog';
import type { BinType } from '../model/types';
import { binCard, type BinCount } from './binCard';
import { BinGlyph } from './ui';

type LineId = CatalogLine['id'];

interface Props {
  /** Every bin size there is. Only the built-in lines are listed here: the owner's own sizes are under CUSTOM. */
  types: ReadonlyArray<BinType>;
  /** How many of each bin size the plan uses, by type id. */
  counts: Map<string, BinCount>;
  /** Which lines are ticked in the checklist. */
  shown: AddGroups;
  onShow: (line: LineId, on: boolean) => void;
  /** The lines whose heading is folded away: the heading stays, its cards are not listed. */
  collapsed: ReadonlyArray<LineId>;
  onFold: (line: LineId, folded: boolean) => void;
  /** Say how the cards work (until a bin has been added once). */
  hint: boolean;
  onStartDrag: StartDrag;
  onAdd: (typeId: string) => void;
}

/** A line's sizes in the runs they are listed in: one run per series, or a single run without a name. */
function bySeries(line: CatalogLine, types: ReadonlyArray<BinType>): Array<{ series: string | null; types: BinType[] }> {
  const runs: Array<{ series: string | null; types: BinType[] }> = [];
  for (const t of types) {
    const series = line.bins.find((b) => b.id === t.id)?.series ?? null;
    const last = runs[runs.length - 1];
    if (last && last.series === series) last.types.push(t);
    else runs.push({ series, types: [t] });
  }
  return runs;
}

/**
 * ADD, in the rail: one card per built-in bin size, a group for each line (ReadySpace, AkroBins,
 * IKEA SAMLA, Sterilite). The checklist at the top says which lines are listed; it only changes
 * what is offered here, never what is on the shelves. A line's heading folds its cards away and
 * brings them back; a line with several series has a small heading for each. Sizes of the owner's
 * own are not here but under CUSTOM.
 *
 * Click a card to add that bin to the shelf in view, or drag it onto the shelf, the depth strip,
 * a shelf on the room map, or holding. Each card also says how many of that size the plan uses,
 * and out of how many owned when that is known ("9/6", in the warning colour when the plan needs
 * more than there are).
 */
export function AddPanel({ types, counts, shown, onShow, collapsed, onFold, hint, onStartDrag, onAdd }: Props) {
  const groups = CATALOG.map((line) => ({ id: line.id, label: line.label, line, types: types.filter((t) => t.group === line.id) }));
  const listed = groups.filter((g) => shown[g.id]);
  const open = listed.filter((g) => !collapsed.includes(g.id));
  // One scale for every card on show, so their pictures compare.
  const maxW = Math.max(...open.flatMap((g) => g.types.map((t) => t.w)), 1);
  const maxH = Math.max(...open.flatMap((g) => g.types.map((t) => t.h)), 1);
  const cards = (list: BinType[]) => (
    <div className="add-grid">
      {list.map((t) => {
        const card = binCard(t, counts, onStartDrag, onAdd);
        return (
          <button key={t.id} className={'bin-card' + card.state} {...card.props}>
            <span className="bin-card-line">
              <BinGlyph color={t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />
              <span className="bin-card-code">{t.code}</span>
              <span className="bin-card-n">{card.count}</span>
            </span>
            {/* A long size ("23.125×16.625×5.875") goes on two lines, broken after a ×, never cut short. */}
            <span className="bin-card-dims">{card.dims.split('×').map((n, i) => <Fragment key={i}>{i > 0 && <>×<wbr /></>}{n}</Fragment>)}</span>
          </button>
        );
      })}
    </div>
  );
  return (
    <section className="rail-section rail-add" aria-label="Add bins">
      <h2 className="rail-title">Add <span className="muted">{hint ? 'click or drag a size' : 'planned / owned'}</span></h2>
      <GroupChecklist groups={groups.map((g) => ({ id: g.id, label: g.label, count: g.types.length }))} shown={shown} onShow={onShow} />
      <div className="add-groups">
        {listed.length === 0 && (
          <p className="custom-empty">
            No built-in line is ticked. Show{' '}
            {groups.map((g, i) => (
              <span key={g.id}>{i > 0 && (i === groups.length - 1 ? ' or ' : ', ')}<button className="linkish" onClick={() => onShow(g.id, true)}>{g.label}</button></span>
            ))}
            .
          </p>
        )}
        {listed.map((g) => {
          const folded = collapsed.includes(g.id);
          const planned = g.types.reduce((n, t) => n + (counts.get(t.id)?.total ?? 0), 0);
          return (
            <div className={'add-group' + (folded ? ' folded' : '')} key={g.id} role="group" aria-label={g.label}>
              <h3 className="add-group-title">
                <button className="add-group-toggle" aria-expanded={!folded} onClick={() => onFold(g.id, !folded)}
                  title={folded ? `Show the ${g.types.length} ${g.label} sizes` : `Fold the ${g.label} sizes away. They stay ticked, and bins on your shelves stay.`}>
                  {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  <span className="add-group-name">{g.label}</span>
                  <span className="add-group-count">{folded ? `${g.types.length} sizes${planned ? ` · ${planned} planned` : ''}` : g.types.length}</span>
                </button>
              </h3>
              {!folded && bySeries(g.line, g.types).map((run) => (
                run.series === null ? <div key="all">{cards(run.types)}</div> : (
                  <div className="add-series" key={run.series} role="group" aria-label={`${g.label} ${run.series}`}>
                    <h4 className="add-series-title">{run.series}</h4>
                    {cards(run.types)}
                  </div>
                )
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * The dropdown at the top of ADD: one checkbox per built-in line, with how many sizes it has. It stays
 * open while boxes are ticked, and closes on a click elsewhere or Esc.
 */
function GroupChecklist({ groups, shown, onShow }: {
  groups: Array<{ id: LineId; label: string; count: number }>;
  shown: AddGroups;
  onShow: (line: LineId, on: boolean) => void;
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
  const summary = ticked.length === 0 ? 'Nothing ticked' : ticked.map((g) => g.label).join(', ');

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
        title="Choose which built-in lines are listed here. Bins already on your shelves stay, whatever is ticked. Sizes of your own are under Custom." onClick={() => (open ? setOpen(false) : show())}>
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
