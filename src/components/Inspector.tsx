import { useEffect, useRef } from 'react';
import {
  addBin, clearShelf, compactShelf, duplicate, moveToHolding, moveToShelf, newBin, removeSelection, updateBin, updateItem, updateShelf,
  type OpResult,
} from '../model/ops';
import {
  columnDims, countBins, findBin, findColumn, findShelf, fmt, freeIntervals, largestFree, locationCode, shelfLabel, sortedColumns, typeOf,
  usableHeight, usedWidth, type DragPayload, type Problem,
} from '../model/rules';
import type { Layout, Selection, StackColumn } from '../model/types';
import { InchField, MiniBin, Swatches, TextField } from './ui';

export interface Api {
  layout: Layout;
  commit: (l: Layout, key?: string) => void;
  commitChecked: (l: Layout, what: string) => void;
  run: (r: OpResult, okMsg?: string) => void;
  select: (s: Selection) => void;
  toast: (msg: string, kind?: 'info' | 'error') => void;
}

function MoveTo({ api, payload, here }: { api: Api; payload: DragPayload; here: string | null }) {
  const { layout } = api;
  return (
    <label className="field">
      <span className="field-label">Move to…</span>
      <select
        value=""
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          if (v === 'hold') api.run(moveToHolding(layout, payload), 'Moved to the holding area.');
          else api.run(moveToShelf(layout, payload, v), 'Moved.');
        }}
      >
        <option value="">Choose a shelf…</option>
        {layout.units.map((u) => (
          <optgroup key={u.id} label={u.name}>
            {u.shelves.map((s) => (
              <option key={s.id} value={s.id} disabled={s.id === here}>
                {u.name} › {s.name}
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

export function Inspector({ api, selection, problems, focusLabel }: { api: Api; selection: Selection; problems: Problem[]; focusLabel: number }) {
  const { layout } = api;
  const labelRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusLabel) {
      labelRef.current?.focus();
      labelRef.current?.select();
    }
  }, [focusLabel]);

  if (selection?.kind === 'bin') {
    const f = findBin(layout, selection.binId);
    if (f) {
      const col = f.ref.column as StackColumn;
      const t = typeOf(layout, col);
      const b = f.bin;
      const stackH = columnDims(layout, col).h;
      const max = f.ref.shelf ? usableHeight(layout, f.ref.shelf) : null;
      const set = (patch: Parameters<typeof updateBin>[2], key: string) => api.commit(updateBin(layout, b.id, patch), `${b.id}:${key}`);
      return (
        <div className="inspector">
          <div className="insp-head">
            <MiniBin color={b.color ?? t.color} w={t.w} h={t.h} />
            <div>
              <h3>{t.name}</h3>
              <div className="muted mono">{locationCode(layout, col.id, f.binIndex + 1)}</div>
            </div>
          </div>
          <div className="muted small">
            {shelfLabel(f.ref.unit, f.ref.shelf)} · level {f.binIndex + 1} of {col.bins.length} (1 = bottom) · {fmt(t.w)}×{fmt(t.d)}×{fmt(t.h)} in
          </div>
          <TextField label="Label" value={b.label} onChange={(v) => set({ label: v }, 'label')} placeholder="e.g. HDMI cables" inputRef={labelRef} />
          <TextField label="Contents (one per line)" value={b.contents} onChange={(v) => set({ contents: v }, 'contents')} multiline placeholder="e.g. USB-C cables (one item per line)" />
          <TextField label="Notes" value={b.notes} onChange={(v) => set({ notes: v }, 'notes')} multiline rows={2} />
          <div className="field">
            <span className="field-label">Colour</span>
            <Swatches value={b.color} typeColor={t.color} onChange={(c) => api.commit(updateBin(layout, b.id, { color: c }))} />
          </div>
          <div className="btn-row">
            <button onClick={() => api.run(duplicate(layout, selection), 'Duplicated.')} title="Ctrl+D">Duplicate</button>
            {f.ref.shelf && <button onClick={() => api.run(moveToHolding(layout, { kind: 'bin', binId: b.id }), 'Moved to the holding area.')}>To holding</button>}
            <button className="danger" onClick={() => api.run(removeSelection(layout, selection))} title="Delete">Delete bin</button>
          </div>
          <MoveTo api={api} payload={{ kind: 'bin', binId: b.id }} here={f.ref.shelf?.id ?? null} />
          <section className="insp-section">
            <h4>Stack</h4>
            <div className="small">
              {col.bins.length} × {t.code} = {fmt(stackH)}" tall{max !== null && <> · max {fmt(max)}" here</>}
            </div>
            <ol className="stack-list" reversed>
              {[...col.bins].reverse().map((x) => (
                <li key={x.id} className={x.id === b.id ? 'on' : ''}>
                  <button className="linkish" onClick={() => api.select({ kind: 'bin', binId: x.id })}>{x.label || '(no label)'}</button>
                </li>
              ))}
            </ol>
            <div className="btn-row">
              <button onClick={() => api.select({ kind: 'column', columnId: col.id })}>Select whole stack</button>
            </div>
          </section>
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
          <div className="inspector">
            <div className="insp-head">
              <span className="item-chip" style={{ background: it.color }} />
              <div>
                <h3>Custom item</h3>
                <div className="muted mono">{locationCode(layout, c.id)}</div>
              </div>
            </div>
            <div className="muted small">{shelfLabel(ref.unit, ref.shelf)}{ref.shelf && <> · {fmt(c.x)}" from left</>}</div>
            <TextField label="Label" value={it.label} onChange={(v) => api.commit(updateItem(layout, c.id, { label: v }).layout, `${c.id}:label`)} inputRef={labelRef} />
            <div className="dims">
              <InchField label="Width" value={it.w} onCommit={(w) => setDim({ w })} />
              <InchField label="Depth" value={it.d} onCommit={(d) => setDim({ d })} />
              <InchField label="Height" value={it.h} onCommit={(h) => setDim({ h })} />
            </div>
            <div className="btn-row">
              <button onClick={() => setDim({ w: it.d, d: it.w })} title="Swap width and depth">Rotate (W↔D)</button>
              <button onClick={() => setDim({ h: it.d, d: it.h })} title="Swap height and depth">Stand / lay flat (H↔D)</button>
            </div>
            <TextField label="Contents / description" value={it.contents} onChange={(v) => api.commit(updateItem(layout, c.id, { contents: v }).layout, `${c.id}:contents`)} multiline rows={3} />
            <TextField label="Notes" value={it.notes} onChange={(v) => api.commit(updateItem(layout, c.id, { notes: v }).layout, `${c.id}:notes`)} multiline rows={2} />
            <div className="field">
              <span className="field-label">Colour</span>
              <Swatches value={it.color} onChange={(col) => api.commit(updateItem(layout, c.id, { color: col ?? '#475569' }).layout)} />
            </div>
            <div className="btn-row">
              <button onClick={() => api.run(duplicate(layout, selection), 'Duplicated.')}>Duplicate</button>
              {here && <button onClick={() => api.run(moveToHolding(layout, { kind: 'column', columnId: c.id }), 'Moved to the holding area.')}>To holding</button>}
              <button className="danger" onClick={() => api.run(removeSelection(layout, selection))}>Delete item</button>
            </div>
            <MoveTo api={api} payload={{ kind: 'column', columnId: c.id }} here={here} />
            <p className="hint">Custom items sit directly on a shelf. Nothing can be stacked on them.</p>
          </div>
        );
      }
      const t = typeOf(layout, c);
      const h = columnDims(layout, c).h;
      return (
        <div className="inspector">
          <div className="insp-head">
            <MiniBin color={t.color} w={t.w} h={t.h} />
            <div>
              <h3>{t.code} stack × {c.bins.length}</h3>
              <div className="muted mono">{locationCode(layout, c.id)}</div>
            </div>
          </div>
          <div className="muted small">
            {shelfLabel(ref.unit, ref.shelf)} · {fmt(h)}" tall{ref.shelf && <> of {fmt(usableHeight(layout, ref.shelf))}" max · {fmt(c.x)}" from left</>}
          </div>
          <ol className="stack-list" reversed>
            {[...c.bins].reverse().map((x) => (
              <li key={x.id}>
                <button className="linkish" onClick={() => api.select({ kind: 'bin', binId: x.id })}>{x.label || '(no label)'}</button>
              </li>
            ))}
          </ol>
          <div className="btn-row">
            <button
              onClick={() => {
                if (!ref.shelf) {
                  const draft = structuredClone(layout);
                  const col = draft.holding.find((k) => k.id === c.id) as StackColumn;
                  col.bins.push(newBin());
                  api.commit(draft);
                  return;
                }
                api.run(moveToShelf(layout, { kind: 'new-bin', typeId: c.typeId }, ref.shelf.id), 'Added.');
              }}
            >
              Add {t.code} bin
            </button>
            {ref.shelf && <button onClick={() => api.run(moveToHolding(layout, { kind: 'column', columnId: c.id }), 'Stack moved to the holding area.')}>To holding</button>}
            <button className="danger" onClick={() => api.run(removeSelection(layout, selection))}>Delete stack</button>
          </div>
          <MoveTo api={api} payload={{ kind: 'column', columnId: c.id }} here={here} />
          <p className="hint">Tip: Shift+drag any bin to move its whole stack.</p>
        </div>
      );
    }
  }

  if (selection?.kind === 'shelf') {
    const f = findShelf(layout, selection.shelfId);
    if (f) {
      const s = f.shelf;
      const set = (patch: Parameters<typeof updateShelf>[2], what: string) => api.commitChecked(updateShelf(layout, s.id, patch), what);
      const free = freeIntervals(layout, s);
      return (
        <div className="inspector">
          <h3>{shelfLabel(f.unit, s)}</h3>
          <div className="dims">
            <TextField label="Name" value={s.name} onChange={(v) => api.commit(updateShelf(layout, s.id, { name: v }), `${s.id}:name`)} />
            <TextField label="Code" value={s.code} onChange={(v) => api.commit(updateShelf(layout, s.id, { code: v.toUpperCase().replace(/\s+/g, '') }), `${s.id}:code`)} />
          </div>
          <div className="dims">
            <InchField label="Width" value={s.w} onCommit={(w) => set({ w }, 'shelf width')} />
            <InchField label="Depth" value={s.d} onCommit={(d) => set({ d }, 'shelf depth')} />
            <InchField label={s.open ? 'Max height' : 'Clear height'} value={s.h} onCommit={(h) => set({ h }, 'shelf height')} title="Shelf surface to the underside of the shelf above (or ceiling)" />
          </div>
          <label className="check">
            <input type="checkbox" checked={s.open} onChange={(e) => api.commit(updateShelf(layout, s.id, { open: e.target.checked }))} /> Open top (nothing above it)
          </label>
          <dl className="stats">
            <dt>Things on it</dt><dd>{s.columns.length}</dd>
            <dt>Width used</dt><dd>{fmt(usedWidth(layout, s))}" of {fmt(s.w)}"</dd>
            <dt>Largest free gap</dt><dd>{fmt(largestFree(layout, s))}"</dd>
            <dt>Tallest stack allowed</dt><dd>{fmt(usableHeight(layout, s))}"</dd>
          </dl>
          {free.length > 0 && (
            <div className="small muted">Free: {free.map(([a, b]) => `${fmt(a)}–${fmt(b)}"`).join(', ')}</div>
          )}
          <div className="btn-row">
            <button onClick={() => api.commit(compactShelf(layout, s.id))} disabled={!s.columns.length}>Push all left</button>
            <button onClick={() => api.commit(clearShelf(layout, s.id))} disabled={!s.columns.length}>Clear → holding</button>
          </div>
          <section className="insp-section">
            <h4>Add a bin here</h4>
            <div className="quick-add">
              {layout.binTypes.map((t) => (
                <button key={t.id} onClick={() => api.run({ ...addBin(layout, t.id, s.id), select: undefined })} title={`${t.name} ${fmt(t.w)}×${fmt(t.d)}×${fmt(t.h)}`}>
                  <MiniBin color={t.color} w={t.w} h={t.h} /> {t.code}
                </button>
              ))}
            </div>
            <p className="hint">Placed at the first free spot (or on an identical stack with room). Drag to fine-tune.</p>
          </section>
          {s.columns.length > 0 && (
            <section className="insp-section">
              <h4>On this shelf (left → right)</h4>
              <ol className="stack-list">
                {sortedColumns(s).map((c) => (
                  <li key={c.id}>
                    <button className="linkish" onClick={() => api.select({ kind: 'column', columnId: c.id })}>
                      {c.kind === 'item' ? `"${c.item.label}"` : `${typeOf(layout, c).code} × ${c.bins.length}`}
                    </button>{' '}
                    <span className="muted">@ {fmt(c.x)}"</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      );
    }
  }

  // Nothing selected: overview
  const counts = countBins(layout);
  return (
    <div className="inspector">
      <h3>Overview</h3>
      <table className="totals">
        <thead>
          <tr><th>Bin</th><th>Shelves</th><th>Holding</th><th>Owned</th><th></th></tr>
        </thead>
        <tbody>
          {layout.binTypes.map((t) => {
            const n = counts.get(t.id) ?? { placed: 0, holding: 0, total: 0 };
            const short = t.owned !== null && n.total > t.owned ? n.total - t.owned : 0;
            return (
              <tr key={t.id}>
                <td><MiniBin color={t.color} w={t.w} h={t.h} /> {t.code}</td>
                <td>{n.placed}</td>
                <td>{n.holding}</td>
                <td>{t.owned ?? '—'}</td>
                <td>{short ? <span className="warn-text">buy {short}</span> : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <section className="insp-section">
        <h4>Problems {problems.length > 0 && <span className="badge-err">{problems.length}</span>}</h4>
        {problems.length === 0 ? (
          <p className="ok-text">Everything fits.</p>
        ) : (
          <ul className="problems">
            {problems.map((pr, i) => (
              <li key={i} className={pr.level}>
                {pr.columnId ? (
                  <button className="linkish" onClick={() => api.select({ kind: 'column', columnId: pr.columnId! })}>{pr.message}</button>
                ) : (
                  pr.message
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="insp-section hint">
        <h4>How to</h4>
        <ul>
          <li><b>Add:</b> drag a bin from the left onto a shelf, or click a shelf, then click a bin type.</li>
          <li><b>Move:</b> drag a bin. <b>Shift+drag</b> moves its whole stack. Drop on an identical stack to stack it.</li>
          <li><b>Other units:</b> while dragging, hover over a unit tab to switch to it, or use <i>Move to…</i>.</li>
          <li><b>Edit:</b> double-click a bin to label it.</li>
          <li>Green outline = fits. Red = it won’t, and the reason is shown.</li>
        </ul>
      </section>
    </div>
  );
}
