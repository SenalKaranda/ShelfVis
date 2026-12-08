import { Check, ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { blankBinType, emptyBinType, hasPreset, presetRows } from '../model/binSizes';
import { BIN_PRESETS, type BinPreset } from '../model/presets';
import { fmt } from '../model/rules';
import type { BinType } from '../model/types';
import { MiniBin } from './ui';

const ITEMS = '[role="menuitem"]';
const WIDTH = 420;
const size = (b: BinPreset) => `${fmt(b.w)} × ${fmt(b.d)} × ${fmt(b.h)}″`;

/**
 * "Add a bin": the button under a list of bin sizes, and the menu it opens. A size of one's own
 * comes first, then the sizes of each maker in presets.ts, one at a time or a whole line at once.
 *
 * The menu only makes the rows; the caller appends them. It stays open after a known size is
 * picked, so several can be picked in a row: each one turns to "Added" as it goes into the list.
 * A size that is in the list cannot be added again until its row is deleted.
 *
 * Keys: ↑ ↓ Home End move, Enter or Space picks, Esc closes.
 */
export function AddBinMenu(p: {
  /** The list as it is now: what is in it already, and which codes and colours are taken. */
  types: BinType[];
  onAdd: (rows: BinType[]) => void;
  /**
   * What "Custom size…" makes. In a list that is still being written (the setup) it is a row with
   * nothing in it; in a layout in use, where every size has to be a real one, it has placeholders.
   */
  blank?: boolean;
}) {
  const [open, setOpen] = useState(false);
  /** Where the menu is on the page. It is placed once, when it opens, and stays put while rows are added under it. */
  const [at, setAt] = useState<CSSProperties>({});
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  function show() {
    const r = trigger.current!.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 14;
    const above = r.top - 14;
    // Below the button unless there is too little room there and more above.
    const up = below < 280 && above > below;
    setAt({
      left: Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8)),
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      maxHeight: Math.max(160, Math.min(up ? above : below, 470)),
    });
    setOpen(true);
  }
  function hide(focusBack = true) {
    setOpen(false);
    if (focusBack) trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>(ITEMS)?.focus();
    const outside = (e: Event) => !(e.target instanceof Node && wrap.current?.contains(e.target));
    const onPointer = (e: PointerEvent) => outside(e) && setOpen(false);
    // The page moving under a menu that stays where it is: close it. (Scrolling inside the menu is fine.)
    const onScroll = (e: Event) => outside(e) && setOpen(false);
    const onResize = () => setOpen(false);
    // Before the dialog or the setup around it hears Esc and closes itself.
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

  function onMenuKey(e: ReactKeyboardEvent) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? (i + 1) % items.length
      : e.key === 'ArrowUp' ? (i - 1 + items.length) % items.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? items.length - 1
      : -1;
    if (to < 0) return;
    e.preventDefault();
    items[to]?.focus();
  }

  function addCustom() {
    const row = p.blank ? emptyBinType(p.types) : blankBinType(p.types);
    p.onAdd([row]);
    hide(false);
    // The new row is on the page after this click has been handled: start typing in its code.
    requestAnimationFrame(() => {
      const code = document.querySelector<HTMLInputElement>(`[data-bin-row="${CSS.escape(row.id)}"] input`);
      code?.focus();
      code?.select();
    });
  }
  function addPresets(presets: ReadonlyArray<BinPreset>) {
    const rows = presetRows(p.types, presets);
    if (rows.length) p.onAdd(rows);
  }

  return (
    <div className="menu-wrap add-bin" ref={wrap} onBlur={(e) => open && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button ref={trigger} className={'btn' + (open ? ' active' : '')} aria-haspopup="menu" aria-expanded={open} onClick={() => (open ? hide() : show())}>
        <Plus size={15} /> Add a bin <ChevronDown size={14} />
      </button>
      {open && (
        <div ref={menu} className="menu add-bin-menu" role="menu" aria-label="Add a bin" style={{ ...at, width: WIDTH }} onKeyDown={onMenuKey}>
          <button role="menuitem" className="menu-item add-bin-custom" onClick={addCustom}>
            <span className="menu-icon"><Plus size={15} /></span>
            <span className="menu-label">Custom size…</span>
            <span className="add-bin-note">type your own</span>
          </button>
          {BIN_PRESETS.map((set) => {
            const left = set.bins.filter((b) => !hasPreset(p.types, b));
            return (
              <div key={set.id} role="group" aria-label={set.label} className="menu-group">
                <div className="menu-group-head">
                  <span className="menu-group-name">{set.label}</span>
                  <span className="add-bin-note">width × depth × height</span>
                  <button role="menuitem" className="menu-group-all" aria-disabled={left.length === 0} onClick={() => addPresets(left)}>
                    {left.length === 0 ? 'All added' : left.length === set.bins.length ? `Add all ${left.length}` : `Add the other ${left.length}`}
                  </button>
                </div>
                {set.bins.map((b) => {
                  const added = !left.includes(b);
                  return (
                    <button key={b.code} role="menuitem" className="menu-item add-bin-item" aria-disabled={added} onClick={() => !added && addPresets([b])}>
                      <MiniBin color={b.color} w={b.w} h={b.h} />
                      <span className="add-bin-code">{b.code}</span>
                      <span className="menu-label">{b.name}</span>
                      {added ? <span className="add-bin-added"><Check size={13} /> Added</span> : <span className="add-bin-size">{size(b)}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
