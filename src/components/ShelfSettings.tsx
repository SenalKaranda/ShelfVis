import { AlignStartVertical, Eraser, Settings2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clearShelf, compactShelf, isTopShelf, updateShelf } from '../model/ops';
import { fmt } from '../model/rules';
import type { Shelf } from '../model/types';
import type { Api } from './Inspector';
import { InchField } from './ui';

/**
 * This shelf's size, shown once in the stage header; press it to change the shelf
 * (name, code, size, open top) or to tidy it. Setup → Rack & shelves edits the whole rack.
 */
export function ShelfSettings({ api, shelf }: { api: Api; shelf: Shelf }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { layout } = api;
  const s = shelf;

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Element;
      // A dialog raised from in here (a size that creates problems asks first) is part of the conversation.
      if (wrapRef.current && !wrapRef.current.contains(t) && !t.closest('.modal-backdrop')) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      // A size field that used Esc to undo its own edit has already handled it.
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.modal-backdrop')) return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  // oxlint-disable-next-line react/set-state-in-effect -- the popover belongs to one shelf: going to another closes it
  useEffect(() => setOpen(false), [s.id]);

  const set = (patch: Parameters<typeof updateShelf>[2], what: string) => api.commitChecked(updateShelf(layout, s.id, patch), what);
  return (
    <div className="shelf-settings" ref={wrapRef}>
      <button ref={buttonRef} className={'chip-stat chip-btn' + (open ? ' on' : '')} onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog" aria-expanded={open} aria-label={`Shelf settings: ${fmt(s.w)} by ${fmt(s.d)} by ${fmt(s.h)} inches`}
        title="Width × depth × clear height. Click to change this shelf.">
        <Settings2 size={13} /> {fmt(s.w)} × {fmt(s.d)} × {fmt(s.h)} in
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Shelf settings">
          <div className="shelf-title-row">
            <label className="field">
              <span className="field-label">Name</span>
              <input value={s.name} aria-label="Shelf name" onChange={(e) => api.commit(updateShelf(layout, s.id, { name: e.target.value }), `${s.id}:name`)} />
            </label>
            <label className="field" title="Short code used in location labels">
              <span className="field-label">Code</span>
              <input className="code-input" value={s.code} aria-label="Shelf code"
                onChange={(e) => api.commit(updateShelf(layout, s.id, { code: e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 6) }), `${s.id}:code`)} />
            </label>
          </div>
          <div className="dims">
            <InchField label="Width" value={s.w} onCommit={(w) => set({ w }, 'shelf width')} />
            <InchField label="Depth" value={s.d} onCommit={(d) => set({ d }, 'shelf depth')} />
            <InchField label={s.open ? 'Max height' : 'Clear height'} value={s.h} onCommit={(h) => set({ h }, 'shelf height')} title="Shelf surface to the underside of the shelf above (or how high you'll stack on an open top)" />
          </div>
          {/* Offered only where it can be true: every other shelf has a shelf above it. */}
          {isTopShelf(layout, s.id) && (
            <label className="switch">
              <input type="checkbox" checked={s.open} onChange={(e) => api.commit(updateShelf(layout, s.id, { open: e.target.checked }))} />
              <span>Open top (nothing above it)</span>
            </label>
          )}
          <div className="actions">
            <button className="btn btn-sm" onClick={() => api.run(compactShelf(layout, s.id))} disabled={!s.columns.length} title="Close the gaps, keeping the order"><AlignStartVertical size={14} /> Push all left</button>
            <button className="btn btn-sm" onClick={() => api.commitUndoable(clearShelf(layout, s.id), `Moved everything on ${s.name} to holding`)} disabled={!s.columns.length} title="Move everything to the holding area"><Eraser size={14} /> Clear to holding</button>
          </div>
        </div>
      )}
    </div>
  );
}
