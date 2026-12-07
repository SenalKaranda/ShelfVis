import { AlignStartVertical, ArrowRightLeft, CircleAlert, CircleCheck, Copy, Eraser, Inbox, Layers, RotateCw, Trash2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import {
  clearShelf, compactShelf, duplicate, moveToHolding, updateBin, updateItem, updateShelf,
  type OpResult,
} from '../model/ops';
import {
  columnDims, countBins, findBin, findColumn, findShelf, fmt, freeWidth, gapNote, largestFree, locationCode, shelfLabel, showsIds, typeOf, usableHeight,
  type DragPayload, type Problem,
} from '../model/rules';
import type { Layout, Selection, StackColumn } from '../model/types';
import { BinGlyph, ChipsInput, InchField, Swatches } from './ui';

export interface Api {
  layout: Layout;
  commit: (l: Layout, key?: string) => void;
  /** Commit after checking the change still fits; `key` merges typing in one field into one undo step. */
  commitChecked: (l: Layout, what: string, key?: string) => void;
  /** Commit a change that takes things away, and say so with an Undo button. */
  commitUndoable: (l: Layout, msg: string) => void;
  run: (r: OpResult, okMsg?: string) => void;
  /** Send something to another shelf. The view stays; a message says where it went and offers to go there. */
  moveTo: (payload: DragPayload, shelfId: string) => void;
  /** Delete a bin, stack or item, and say so with an Undo button. */
  remove: (sel: Selection) => void;
  select: (s: Selection) => void;
  toast: (msg: string, kind?: 'info' | 'error') => void;
}

function MoveTo({ api, payload, here }: { api: Api; payload: DragPayload; here: string | null }) {
  const { layout } = api;
  return (
    <label className="move-to" title="Move to another shelf. One bin goes on a matching stack if one has room; anything else goes in the first free spot.">
      <ArrowRightLeft size={15} />
      <select
        value=""
        aria-label="Move to shelf"
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          if (v === 'hold') api.run(moveToHolding(layout, payload), 'Moved to holding.');
          else api.moveTo(payload, v);
        }}
      >
        <option value="">Move to…</option>
        {layout.units.map((u) => (
          <optgroup key={u.id} label={u.name}>
            {u.shelves.map((s) => (
              <option key={s.id} value={s.id} disabled={s.id === here}>
                {u.name} › {s.code} {s.name !== s.code ? `· ${s.name}` : ''}
                {s.id === here ? ' (here)' : ''}
              </option>
            ))}
          </optgroup>
        ))}
        <option value="hold" disabled={here === null}>Holding area</option>
      </select>
    </label>
  );
}

function Head({ glyph, eyebrow, id, code, onClose }: { glyph: React.ReactNode; eyebrow: string; id?: string; code?: string; onClose?: () => void }) {
  return (
    <div className="panel-head">
      {glyph}
      <div className="panel-head-text">
        <div className="eyebrow">{eyebrow}</div>
        {(id || code) && (
          <div className="codes">
            {id && <span className="bin-id" title="Permanent ID: it stays with this one wherever it moves, and is never used again">{id}</span>}
            {code && <span className="loc-code" title="Location code: Unit-Shelf-Column-Level (level 1 = bottom). It changes when this moves.">{code}</span>}
          </div>
        )}
      </div>
      {onClose && (
        <button className="btn-icon" onClick={onClose} aria-label="Close" title="Deselect (Esc)">
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function Inspector({ api, selection, problems, focusLabel, currentShelfId }: {
  api: Api;
  selection: Selection;
  problems: Problem[];
  focusLabel: number;
  currentShelfId: string | null;
}) {
  const { layout } = api;
  const labelRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusLabel) {
      labelRef.current?.focus();
      labelRef.current?.select();
    }
  }, [focusLabel]);
  const maxW = Math.max(...layout.binTypes.map((t) => t.w), 1);
  const maxH = Math.max(...layout.binTypes.map((t) => t.h), 1);
  const close = () => api.select(null);
  const ids = showsIds(layout);

  if (selection?.kind === 'bin') {
    const f = findBin(layout, selection.binId);
    if (f) {
      const col = f.ref.column as StackColumn;
      const t = typeOf(layout, col);
      const b = f.bin;
      const stackH = columnDims(layout, col).h;
      const max = f.ref.shelf ? usableHeight(layout, f.ref.shelf) : null;
      const set = (patch: Parameters<typeof updateBin>[2], key: string) => api.commit(updateBin(layout, b.id, patch), `${b.id}:${key}`);
      // Keyed by what is selected: a half-typed field never carries over to the next bin.
      return (
        <div className="panel" key={`bin:${b.id}`}>
          <Head glyph={<BinGlyph color={b.color ?? t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />} eyebrow={`${t.code} bin · ${fmt(t.w)}×${fmt(t.d)}×${fmt(t.h)} in`} id={ids ? b.ref : undefined} code={locationCode(layout, col.id, f.binIndex + 1)} onClose={close} />
          <input ref={labelRef} className="title-input" value={b.label} placeholder="Name this bin…" aria-label="Label"
            onChange={(e) => set({ label: e.target.value }, 'label')}
            onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.closest('.panel')?.querySelector<HTMLInputElement>('.chips input')?.focus())} />
          <div className="field">
            <span className="field-label">Contents</span>
            <ChipsInput value={b.contents} onChange={(v) => set({ contents: v }, 'contents')} placeholder="Type an item, press Enter" />
          </div>
          <div className="field">
            <span className="field-label">Notes</span>
            <textarea className="soft" rows={2} value={b.notes} placeholder="Optional" onChange={(e) => set({ notes: e.target.value }, 'notes')} />
          </div>
          <div className="field">
            <span className="field-label">Colour</span>
            <Swatches value={b.color} typeColor={t.color} onChange={(c) => api.commit(updateBin(layout, b.id, { color: c }))} />
          </div>
          <div className="actions">
            <button className="btn" onClick={() => api.run(duplicate(layout, selection), 'Duplicated.')} title="Duplicate (Ctrl+D)"><Copy size={15} /> Duplicate</button>
            {f.ref.shelf && <button className="btn" onClick={() => api.run(moveToHolding(layout, { kind: 'bin', binId: b.id }), 'Moved to holding.')} title="Take off the shelf"><Inbox size={15} /> Holding</button>}
            <button className="btn btn-danger" onClick={() => api.remove(selection)} title="Delete (Del)"><Trash2 size={15} /> Delete</button>
          </div>
          <MoveTo api={api} payload={{ kind: 'bin', binId: b.id }} here={f.ref.shelf?.id ?? null} />
          {col.bins.length > 1 && (
            <section className="sub">
              <div className="sub-head">
                <span><Layers size={14} /> Stack of {col.bins.length}</span>
                <span className="muted">{fmt(stackH)}″{max !== null && ` / ${fmt(max)}″ max`}</span>
              </div>
              <ol className="levels">
                {[...col.bins].reverse().map((x, i) => (
                  <li key={x.id}>
                    <button className={'level' + (x.id === b.id ? ' on' : '')} onClick={() => api.select({ kind: 'bin', binId: x.id })}>
                      <span className="level-no">L{col.bins.length - i}</span>
                      <span className="level-label">{x.label || <span className="muted">no label</span>}</span>
                      {ids && <span className="level-id">{x.ref}</span>}
                    </button>
                  </li>
                ))}
              </ol>
              <button className="btn btn-ghost btn-sm" onClick={() => api.select({ kind: 'column', columnId: col.id })}>Select whole stack</button>
            </section>
          )}
        </div>
      );
    }
  }

  if (selection?.kind === 'column') {
    const ref = findColumn(layout, selection.columnId);
    if (ref) {
      const c = ref.column;
      const here = ref.shelf?.id ?? null;
      if (c.kind === 'item') {
        const it = c.item;
        const setDim = (patch: Partial<typeof it>) => {
          const r = updateItem(layout, c.id, patch);
          if (r.ok) api.commit(r.layout);
          else api.toast(r.reason ?? 'That size does not fit here.', 'error');
        };
        return (
          <div className="panel" key={`item:${c.id}`}>
            <Head glyph={<BinGlyph color={it.color} w={it.w} h={it.h} maxW={Math.max(it.w, maxW)} maxH={Math.max(it.h, maxH)} item />} eyebrow="Custom item" id={ids ? it.ref : undefined} code={locationCode(layout, c.id)} onClose={close} />
            <input ref={labelRef} className="title-input" value={it.label} placeholder="Name this item…" aria-label="Label"
              onChange={(e) => api.commit(updateItem(layout, c.id, { label: e.target.value }).layout, `${c.id}:label`)} />
            <div className="dims">
              <InchField label="Width" value={it.w} onCommit={(w) => setDim({ w })} />
              <InchField label="Depth" value={it.d} onCommit={(d) => setDim({ d })} />
              <InchField label="Height" value={it.h} onCommit={(h) => setDim({ h })} />
            </div>
            <div className="actions">
              <button className="btn btn-sm" onClick={() => setDim({ w: it.d, d: it.w })} title="Swap width and depth"><RotateCw size={14} /> Turn</button>
              <button className="btn btn-sm" onClick={() => setDim({ h: it.d, d: it.h })} title="Swap height and depth">Stand / lay flat</button>
            </div>
            <div className="field">
              <span className="field-label">Contents</span>
              <ChipsInput value={it.contents} onChange={(v) => api.commit(updateItem(layout, c.id, { contents: v }).layout, `${c.id}:contents`)} placeholder="Type an item, press Enter" />
            </div>
            <div className="field">
              <span className="field-label">Notes</span>
              <textarea className="soft" rows={2} value={it.notes} placeholder="Optional" onChange={(e) => api.commit(updateItem(layout, c.id, { notes: e.target.value }).layout, `${c.id}:notes`)} />
            </div>
            <div className="field">
              <span className="field-label">Colour</span>
              <Swatches value={it.color} onChange={(col) => api.commit(updateItem(layout, c.id, { color: col ?? '#475569' }).layout)} />
            </div>
            <div className="actions">
              <button className="btn" onClick={() => api.run(duplicate(layout, selection), 'Duplicated.')}><Copy size={15} /> Duplicate</button>
              {here && <button className="btn" onClick={() => api.run(moveToHolding(layout, { kind: 'column', columnId: c.id }), 'Moved to holding.')}><Inbox size={15} /> Holding</button>}
              <button className="btn btn-danger" onClick={() => api.remove(selection)}><Trash2 size={15} /> Delete</button>
            </div>
            <MoveTo api={api} payload={{ kind: 'column', columnId: c.id }} here={here} />
          </div>
        );
      }
      const t = typeOf(layout, c);
      const h = columnDims(layout, c).h;
      return (
        <div className="panel" key={`stack:${c.id}`}>
          <Head glyph={<BinGlyph color={t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />} eyebrow={`${t.code} stack · ${c.bins.length} bin${c.bins.length === 1 ? '' : 's'} · ${fmt(h)}″ tall`} code={locationCode(layout, c.id)} onClose={close} />
          <ol className="levels">
            {[...c.bins].reverse().map((x, i) => (
              <li key={x.id}>
                <button className="level" onClick={() => api.select({ kind: 'bin', binId: x.id })}>
                  <span className="level-no">L{c.bins.length - i}</span>
                  <span className="level-label">{x.label || <span className="muted">no label</span>}</span>
                  {ids && <span className="level-id">{x.ref}</span>}
                </button>
              </li>
            ))}
          </ol>
          <div className="actions">
            {ref.shelf && <button className="btn" onClick={() => api.run(moveToHolding(layout, { kind: 'column', columnId: c.id }), 'Stack moved to holding.')}><Inbox size={15} /> Holding</button>}
            <button className="btn btn-danger" onClick={() => api.remove(selection)}><Trash2 size={15} /> Delete stack</button>
          </div>
          <MoveTo api={api} payload={{ kind: 'column', columnId: c.id }} here={here} />
          <p className="tip">Shift+drag any bin to move its whole stack.</p>
        </div>
      );
    }
  }

  // ---------------------------------------------------------------- shelf
  const f = currentShelfId ? findShelf(layout, currentShelfId) : null;
  const counts = countBins(layout);
  const errors = problems.filter((p) => p.level === 'error');
  const warnings = problems.filter((p) => p.level === 'warning');
  return (
    <div className="panel" key={`shelf:${f?.shelf.id ?? ''}`}>
      {f && (() => {
        const s = f.shelf;
        const free = freeWidth(layout, s);
        const pct = Math.max(0, Math.min(100, (1 - free / s.w) * 100));
        const bins = s.columns.reduce((a, c) => a + (c.kind === 'stack' ? c.bins.length : 0), 0);
        const items = s.columns.filter((c) => c.kind === 'item').length;
        const set = (patch: Parameters<typeof updateShelf>[2], what: string) => api.commitChecked(updateShelf(layout, s.id, patch), what);
        return (
          <>
            <div className="eyebrow">{shelfLabel(f.unit, s)}</div>
            <div className="shelf-title-row">
              <input className="title-input" value={s.name} aria-label="Shelf name" onChange={(e) => api.commit(updateShelf(layout, s.id, { name: e.target.value }), `${s.id}:name`)} />
              <input className="code-input" value={s.code} aria-label="Shelf code" title="Short code used in location labels"
                onChange={(e) => api.commit(updateShelf(layout, s.id, { code: e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 6) }), `${s.id}:code`)} />
            </div>
            <div className="meter" title={`${fmt(free)}″ of ${fmt(s.w)}″ can still be used${gapNote(layout)}`}>
              <div className="meter-bar"><span style={{ width: `${pct}%` }} /></div>
              <div className="meter-text"><b>{fmt(free)}″</b> free <span className="muted">· largest space {fmt(largestFree(layout, s))}″</span></div>
            </div>
            <div className="stat-grid">
              <div><b>{bins}</b><span>bins</span></div>
              <div><b>{items}</b><span>items</span></div>
              <div><b>{fmt(usableHeight(layout, s))}″</b><span>max stack</span></div>
            </div>
            <div className="dims">
              <InchField label="Width" value={s.w} onCommit={(w) => set({ w }, 'shelf width')} />
              <InchField label="Depth" value={s.d} onCommit={(d) => set({ d }, 'shelf depth')} />
              <InchField label={s.open ? 'Max height' : 'Clear height'} value={s.h} onCommit={(h) => set({ h }, 'shelf height')} title="Shelf surface to the underside of the shelf above (or how high you'll stack on an open top)" />
            </div>
            <label className="switch">
              <input type="checkbox" checked={s.open} onChange={(e) => api.commit(updateShelf(layout, s.id, { open: e.target.checked }))} />
              <span>Open top (nothing above it)</span>
            </label>
            <div className="actions">
              <button className="btn btn-sm" onClick={() => api.run(compactShelf(layout, s.id))} disabled={!s.columns.length} title="Close the gaps, keeping the order"><AlignStartVertical size={14} /> Push all left</button>
              <button className="btn btn-sm" onClick={() => api.commitUndoable(clearShelf(layout, s.id), `Moved everything on ${s.name} to holding`)} disabled={!s.columns.length} title="Move everything to the holding area"><Eraser size={14} /> Clear to holding</button>
            </div>
          </>
        );
      })()}

      <section className="sub">
        <div className="sub-head"><span>Room totals</span></div>
        <table className="totals">
          <thead>
            <tr><th>Bin</th><th>Planned</th><th>Owned</th><th></th></tr>
          </thead>
          <tbody>
            {layout.binTypes.map((t) => {
              const n = counts.get(t.id) ?? { placed: 0, holding: 0, total: 0 };
              const short = t.owned !== null && n.total > t.owned ? n.total - t.owned : 0;
              return (
                <tr key={t.id}>
                  <td><span className="dot" style={{ background: t.color }} /> {t.code}</td>
                  <td title={`${n.placed} on shelves, ${n.holding} in holding`}>{n.total}</td>
                  <td>{t.owned ?? <span className="muted">—</span>}</td>
                  <td>{short ? <span className="pill pill-warn">buy {short}</span> : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="sub">
        {errors.length === 0 ? (
          <div className="all-good"><CircleCheck size={16} /> Everything fits</div>
        ) : (
          <>
            <div className="sub-head err"><span><CircleAlert size={14} /> {errors.length} problem{errors.length === 1 ? '' : 's'}</span></div>
            <ul className="problems">
              {errors.map((p, i) => (
                <li key={i} className="error">
                  {p.columnId ? <button className="linkish" onClick={() => api.select({ kind: 'column', columnId: p.columnId! })}>{p.message}</button> : p.message}
                </li>
              ))}
            </ul>
          </>
        )}
        {warnings.length > 0 && (
          <ul className="problems">
            {warnings.map((p, i) => <li key={i} className="warning">{p.message}</li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
