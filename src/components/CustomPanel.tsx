import { Layers, Pencil, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { StartDrag } from '../app/useDragController';
import type { LibraryEntry } from '../model/library';
import { matchesTerms } from '../model/find';
import { fmt, len, unitWord } from '../model/units';
import type { BinType } from '../model/types';
import { binCard, type BinCount } from './binCard';
import { RailTitle } from './RailTitle';
import { BinGlyph } from './ui';

interface Props {
  /** The owner's own bin sizes, in the order they were added. */
  bins: ReadonlyArray<BinType>;
  /** How many of each bin size the plan uses, by type id. */
  counts: Map<string, BinCount>;
  /** The saved custom items. */
  entries: LibraryEntry[];
  /** How many copies of each saved item this layout has, by the saved item's id. */
  copies: Map<string, number>;
  onStartDrag: StartDrag;
  /** Put a bin of this size on the shelf in view. */
  onAddBin: (typeId: string) => void;
  /** The quick form for a new bin size. */
  onNewBin: () => void;
  /** Open the size where it can be changed (Setup → Bins). */
  onEditBin: (bin: BinType) => void;
  /** Delete a size. Refused, with the reason, while bins of it are in any layout. */
  onDeleteBin: (bin: BinType) => void;
  /** Put a saved item on the shelf in view. */
  onPlace: (entry: LibraryEntry) => void;
  onNewItem: () => void;
  onEdit: (entry: LibraryEntry) => void;
  onDelete: (entry: LibraryEntry) => void;
  /** The whole of CUSTOM is folded under its heading. */
  folded: boolean;
  onFold: (folded: boolean) => void;
  /** What is typed in the search box at the top of ADD, and its words: it narrows this list too. */
  query: string;
  terms: ReadonlyArray<string>;
  onClear: () => void;
}

/** Clicks on the entries are handled by onClick, not by the drag controller. */
const NO_CLICK = () => {};

const COPIES = 'Each one you place is a copy with its own ID, contents and notes. Copies follow the saved item: change it here and they all change.';
const BINS = 'Bin sizes of your own. Bins of one size stack on each other and are counted. A size is the same in every layout.';
const ITEMS = `Things you saved that are not bins. Nothing is stacked on them, except copies of the same item where its "Copies stack" is on. ${COPIES}`;

/** A size as the rows show it, which is what the search looks in. */
const size = (x: { w: number; d: number; h: number }) => `${fmt(x.w)}×${fmt(x.d)}×${fmt(x.h)}`;

/** "3 copies in this layout". */
const copyTally = (n: number) => `${n === 1 ? '1 copy' : `${n} copies`} in this layout`;

/**
 * CUSTOM, in the rail under ADD: everything of the owner's own, whichever layout is open. One
 * list of two kinds. First their bin sizes, which behave like the built-in ones under ADD (they
 * stack on the same size and are counted, planned out of owned). Then the saved custom items:
 * one-offs with nothing on top.
 *
 * Click one to put it on the shelf in view, or drag it onto the shelf, the depth strip, a shelf
 * on the room map, or holding. "New" adds either kind.
 */
export function CustomPanel(p: Props) {
  const { counts, onStartDrag, terms } = p;
  const searching = terms.length > 0;
  const bins = searching ? p.bins.filter((t) => matchesTerms(terms, [t.code, t.name, size(t)])) : p.bins;
  const entries = searching ? p.entries.filter((e) => matchesTerms(terms, [e.label, size(e)])) : p.entries;
  /** Whether there are both kinds at all: the two small headings do not come and go with the search. */
  const both = p.bins.length > 0 && p.entries.length > 0;
  const any = p.bins.length > 0 || p.entries.length > 0;
  const maxW = Math.max(...bins.map((t) => t.w), 1);
  const maxH = Math.max(...bins.map((t) => t.h), 1);
  return (
    <section className={'rail-section rail-custom' + (p.folded ? ' folded' : '')} aria-label="Custom">
      <RailTitle label={<span title="Your own bin sizes and the custom items you saved, in every layout.">Custom</span>} folded={p.folded} onFold={p.onFold}>
        {p.folded && any && <span className="muted">{p.bins.length + p.entries.length}</span>}
        <NewMenu onBin={p.onNewBin} onItem={p.onNewItem} />
      </RailTitle>
      {p.folded ? null : !any ? (
        <p className="custom-empty">Your own bins and saved items.</p>
      ) : (
        <div className="custom-list">
          {/* The search box is at the top of ADD, which may have scrolled away: say that this list is narrowed, and by what. */}
          {searching && (
            <p className="custom-found" role="status">
              {bins.length + entries.length === 0 ? 'Nothing here matches' : `${bins.length + entries.length} of ${p.bins.length + p.entries.length} match`} “{p.query.trim()}”.{' '}
              <button className="linkish" onClick={p.onClear}>Clear</button>
            </p>
          )}
          {bins.length > 0 && (
            <div className="custom-group" role="group" aria-label="Custom bins">
              {both && <h3 className="custom-sub" title={BINS}>Bins <span>stack · counted</span></h3>}
              <ul className="custom-rows">
                {bins.map((t) => {
                  const card = binCard(t, counts, onStartDrag, p.onAddBin);
                  return (
                    <li key={t.id} className="custom-row">
                      <button className={'custom-card custom-bin' + card.state} {...card.props}>
                        <BinGlyph color={t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />
                        <span className="bin-card-code">{t.code}</span>
                        <span className="bin-card-n">{card.count}</span>
                        <span className="bin-card-dims">{card.dims}</span>
                      </button>
                      <button className="btn-icon custom-act" onClick={() => p.onEditBin(t)} aria-label={`Edit bin size ${t.code}`} title="Change this size in Setup → Bins (it changes in every layout)">
                        <Pencil size={13} />
                      </button>
                      <button className="btn-icon custom-act" onClick={() => p.onDeleteBin(t)} aria-label={`Delete bin size ${t.code}`} title="Delete this size (only while no bin of it is in any layout)">
                        <X size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {entries.length > 0 && (
            <div className="custom-group" role="group" aria-label="Saved items">
              {both && <h3 className="custom-sub" title={ITEMS}>Items <span>one of a kind</span></h3>}
              <ul className="custom-rows">
                {entries.map((e) => (
                  <li key={e.id} className="custom-row">
                    <button
                      className="custom-card"
                      onPointerDown={(ev) => {
                        if (ev.button !== 0) return;
                        ev.preventDefault();
                        const { label, w, d, h, color } = e;
                        onStartDrag(ev, { kind: 'new-item', item: { label, w, d, h, color, link: e.id, ...(e.stacks ? { stacks: true } : {}), ...(e.noTop ? { noTop: true } : {}) } }, e.w / 2, NO_CLICK);
                      }}
                      // A real click handler, so mouse, Enter/Space and assistive tech all place it the same way.
                      onClick={() => p.onPlace(e)}
                      aria-label={`Place ${e.label}: ${fmt(e.w)} by ${fmt(e.d)} by ${fmt(e.h)} ${unitWord()}. ${copyTally(p.copies.get(e.id) ?? 0)}`}
                      title={`${e.label}\n${len(e.w)} wide × ${len(e.d)} deep × ${len(e.h)} tall\n${copyTally(p.copies.get(e.id) ?? 0)}${e.stacks ? '\nCopies stack: a copy goes on a stack of them while one has room.' : ''}\nClick to put one on this shelf, or drag it where you want it.\n${COPIES}`}
                    >
                      <span className="dot" style={{ background: e.color }} />
                      <span className="custom-name">{e.label}</span>
                      {e.stacks && <Layers size={12} className="custom-stacks" aria-hidden />}
                      <span className={'bin-card-n custom-n' + ((p.copies.get(e.id) ?? 0) === 0 ? ' none' : '')}>{p.copies.get(e.id) ?? 0}</span>
                      <span className="custom-dims">{fmt(e.w)}×{fmt(e.d)}×{fmt(e.h)}</span>
                    </button>
                    <button className="btn-icon custom-act" onClick={() => p.onEdit(e)} aria-label={`Edit saved item ${e.label}`} title="Change this saved item, and every copy of it">
                      <Pencil size={13} />
                    </button>
                    <button className="btn-icon custom-act" onClick={() => p.onDelete(e)} aria-label={`Delete saved item ${e.label}`} title="Delete from Custom (copies already placed stay, as items of their own)">
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * "New", at the top of CUSTOM: a choice of two, each with a line that says what it is. A bin size
 * stacks and is counted; an item is a one-off. The list is placed on the page when it opens (the
 * rail around it clips what hangs out of it), above the button where there is no room below.
 */
function NewMenu({ onBin, onItem }: { onBin: () => void; onItem: () => void }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<CSSProperties>({});
  const wrap = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  function show() {
    const r = trigger.current!.getBoundingClientRect();
    const rail = trigger.current!.closest('.rail')?.getBoundingClientRect();
    const left = rail ? rail.left + 8 : r.left;
    // Two choices of two lines each: about this tall.
    const below = window.innerHeight - r.bottom > 150;
    setAt({ left, width: 264, ...(below ? { top: r.bottom + 4 } : { bottom: window.innerHeight - r.top + 4 }) });
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('button')?.focus();
    const close = () => setOpen(false);
    const onPointer = (e: PointerEvent) => !(e.target instanceof Node && wrap.current?.contains(e.target)) && close();
    // Before anything around it hears the key.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
        trigger.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...(list.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const i = items.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    // The rail scrolling moves the button away from under a list that stays where it is.
    const was = trigger.current?.getBoundingClientRect().top ?? 0;
    const onScroll = () => Math.abs((trigger.current?.getBoundingClientRect().top ?? was) - was) > 2 && close();
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const choose = (run: () => void) => () => {
    setOpen(false);
    // The list is about to go: focus goes back to the button, for whoever closes what opens next.
    trigger.current?.focus();
    run();
  };

  return (
    <span className="custom-new-wrap" ref={wrap} onBlur={(e) => open && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button ref={trigger} className={'btn btn-sm btn-ghost custom-new' + (open ? ' active' : '')} aria-haspopup="menu" aria-expanded={open}
        title="Add a bin size of your own, or a one-off item such as a monitor or a bag" onClick={() => (open ? setOpen(false) : show())}>
        <Plus size={14} /> New
      </button>
      {open && (
        <div ref={list} className="menu custom-new-menu" role="menu" aria-label="New" style={at}>
          <button role="menuitem" className="menu-item custom-new-item" onClick={choose(onBin)}>
            <b>Bin size</b>
            <span>A bin you have several of. Stacks on bins of the same size, is counted, and is in every layout.</span>
          </button>
          <button role="menuitem" className="menu-item custom-new-item" onClick={choose(onItem)}>
            <b>Item</b>
            <span>A thing that is not a bin: a boxed monitor, a backpack. Copies of it can stack if you say so.</span>
          </button>
        </div>
      )}
    </span>
  );
}
