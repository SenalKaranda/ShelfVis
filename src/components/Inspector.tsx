import { ArrowRightLeft, BookmarkCheck, BookmarkPlus, Copy, Inbox, Layers, RotateCw, Trash2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { BinRegistry, MyBin } from '../model/bins';
import { groupTag } from '../model/catalog';
import { duplicate, moveToHolding, rotate, updateBin, updateItem, type OpResult } from '../model/ops';
import { binType, columnDims, findBin, findColumn, isMixed, locationCode, showsIds, stackCode, stackDims, typeOf, usableHeight, type DragPayload } from '../model/rules';
import { fmt, len, unitSymbol } from '../model/units';
import type { SizedLayout, Selection, StackColumn } from '../model/types';
import type { Library } from '../state/useLibrary';
import { BinGlyph, ChipsInput, LengthField, Swatches } from './ui';

export interface Api {
  layout: SizedLayout;
  commit: (l: SizedLayout, key?: string) => void;
  /** Commit after checking the change still fits; `key` merges typing in one field into one undo step. */
  commitChecked: (l: SizedLayout, what: string, key?: string) => void;
  /** Commit a change that takes things away, and say so with an Undo button. */
  commitUndoable: (l: SizedLayout, msg: string) => void;
  run: (r: OpResult, okMsg?: string) => void;
  /** Send something to another shelf. The view stays; a message says where it went and offers to go there. */
  moveTo: (payload: DragPayload, shelfId: string) => void;
  /** Delete a bin, stack or item, and say so with an Undo button. */
  remove: (sel: Selection) => void;
  select: (s: Selection) => void;
  toast: (msg: string, kind?: 'info' | 'error') => void;
  /** The Custom library: custom items saved to place again, shared by every layout. */
  custom: Library;
  /** The bin sizes: the same for every layout. */
  bins: BinsApi;
}

/** Changing the bin registry from a dialog. None of it is part of a layout's undo history. */
export interface BinsApi {
  registry: BinRegistry;
  /** Apply a change that cannot stop anything from fitting: a name, a code, a colour, a count, a new size. */
  set: (next: BinRegistry) => void;
  /** Apply a change to a size. Every layout that uses it is checked first, and the change is asked about if things stop fitting. */
  resize: (next: BinRegistry, what: string) => void;
  /** Add a size the owner typed in whole. Returns it, or null when it was not added. */
  add: (size: Pick<MyBin, 'code' | 'name' | 'w' | 'd' | 'h'>) => MyBin | null;
  /** Delete one of the Custom bins. Refused, with the reason, while bins of that size are in any layout. */
  remove: (id: string) => void;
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

/** Rotate: turn the selected stack or item a quarter where it stands. */
function RotateButton({ api, selection, what }: { api: Api; selection: Selection; what: string }) {
  return (
    <button className="btn" onClick={() => api.run(rotate(api.layout, selection))} title={`Turn ${what} a quarter, so its depth is across the front (R)`}>
      <RotateCw size={15} /> Rotate
    </button>
  );
}

/** Under a turned stack: how it stands now, and where an open front has gone. */
function TurnedNote({ layout, col }: { layout: SizedLayout; col: StackColumn }) {
  if (!col.turned) return null;
  const d = columnDims(layout, col);
  const open = col.bins.some((b) => binType(layout, b).frontOpening);
  return (
    <p className="turned-note" data-turned-note="">
      <RotateCw size={13} /> Turned: {len(d.w)} across the front, {len(d.d)} deep.
      {open && <> Its opening faces the side, not the front.</>}
    </p>
  );
}

/** Whether the inspector has anything to show: it only ever shows a bin, a stack or an item. */
export function inspects(layout: SizedLayout, selection: Selection): boolean {
  return selection?.kind === 'bin' ? !!findBin(layout, selection.binId) : selection?.kind === 'column' ? !!findColumn(layout, selection.columnId) : false;
}

/** Everything about the selected bin, stack or item. Nothing is drawn when nothing is selected. */
export function Inspector({ api, selection, focusLabel }: { api: Api; selection: Selection; focusLabel: number }) {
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
      const b = f.bin;
      const t = binType(layout, b);
      const turned = !!col.turned;
      // The bin as it stands: turned with its stack, its depth is across the front.
      const as = stackDims([t], turned);
      const stackH = columnDims(layout, col).h;
      const max = f.ref.shelf ? usableHeight(layout, f.ref.shelf) : null;
      const set = (patch: Parameters<typeof updateBin>[2], key: string) => api.commit(updateBin(layout, b.id, patch), `${b.id}:${key}`);
      // Keyed by what is selected: a half-typed field never carries over to the next bin.
      return (
        <div className="panel" key={`bin:${b.id}`}>
          <Head glyph={<BinGlyph color={b.color ?? t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />} eyebrow={`${t.code} bin · ${groupTag(t.group)} · ${fmt(as.w)}×${fmt(as.d)}×${fmt(as.h)} ${unitSymbol()}${turned ? ' · turned' : ''}`} id={ids ? b.ref : undefined} code={locationCode(layout, col.id, f.binIndex + 1)} onClose={close} />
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
            <RotateButton api={api} selection={selection} what={col.bins.length > 1 ? 'the whole stack' : 'this bin'} />
            {f.ref.shelf && <button className="btn" onClick={() => api.run(moveToHolding(layout, { kind: 'bin', binId: b.id }), 'Moved to holding.')} title="Take off the shelf"><Inbox size={15} /> Holding</button>}
            <button className="btn btn-danger" onClick={() => api.remove(selection)} title="Delete (Del)"><Trash2 size={15} /> Delete</button>
          </div>
          <TurnedNote layout={layout} col={col} />
          <MoveTo api={api} payload={{ kind: 'bin', binId: b.id }} here={f.ref.shelf?.id ?? null} />
          {col.bins.length > 1 && (
            <section className="sub">
              <div className="sub-head">
                <span><Layers size={14} /> Stack of {col.bins.length}</span>
                <span className="muted">{len(stackH)}{max !== null && ` / ${len(max)} max`}</span>
              </div>
              <ol className="levels">
                {[...col.bins].reverse().map((x, i) => (
                  <li key={x.id}>
                    <button className={'level' + (x.id === b.id ? ' on' : '')} onClick={() => api.select({ kind: 'bin', binId: x.id })}>
                      <span className="level-no">L{col.bins.length - i}</span>
                      <span className="level-size" title={binType(layout, x).name}>{binType(layout, x).code}</span>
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
              <LengthField label="Width" value={it.w} onCommit={(w) => setDim({ w })} />
              <LengthField label="Depth" value={it.d} onCommit={(d) => setDim({ d })} />
              <LengthField label="Height" value={it.h} onCommit={(h) => setDim({ h })} />
            </div>
            <div className="actions">
              <button className="btn btn-sm" onClick={() => api.run(rotate(layout, selection))} title="Turn it a quarter: swap width and depth (R)"><RotateCw size={14} /> Rotate</button>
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
            <div className="actions">
              {api.custom.has(it) ? (
                <span className="in-custom" title="An item with this label, size and colour is saved under Custom in the left rail."><BookmarkCheck size={15} /> Saved in Custom</span>
              ) : (
                <button
                  className="btn"
                  onClick={() => {
                    api.custom.add(it);
                    api.toast(`Saved "${it.label.trim() || 'Custom item'}" to Custom.`);
                  }}
                  title="Keep its label, size and colour under Custom in the left rail, to place more of them in any layout. This item itself stays as it is."
                >
                  <BookmarkPlus size={15} /> Save to Custom
                </button>
              )}
            </div>
            <MoveTo api={api} payload={{ kind: 'column', columnId: c.id }} here={here} />
          </div>
        );
      }
      const t = typeOf(layout, c);
      const h = columnDims(layout, c).h;
      return (
        <div className="panel" key={`stack:${c.id}`}>
          <Head glyph={<BinGlyph color={t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />} eyebrow={`${stackCode(layout, c)} stack · ${c.bins.length} bin${c.bins.length === 1 ? '' : 's'} · ${len(h)} tall${c.turned ? ' · turned' : ''}`} code={locationCode(layout, c.id)} onClose={close} />
          <ol className="levels">
            {[...c.bins].reverse().map((x, i) => (
              <li key={x.id}>
                <button className="level" onClick={() => api.select({ kind: 'bin', binId: x.id })}>
                  <span className="level-no">L{c.bins.length - i}</span>
                  <span className="level-size" title={binType(layout, x).name}>{binType(layout, x).code}</span>
                  <span className="level-label">{x.label || <span className="muted">no label</span>}</span>
                  {ids && <span className="level-id">{x.ref}</span>}
                </button>
              </li>
            ))}
          </ol>
          {isMixed(c) && <p className="tip" data-mixed-note="">A mixed stack: each level is the size named beside it. It is as wide and as deep as its largest box.</p>}
          <div className="actions">
            <RotateButton api={api} selection={selection} what="the whole stack" />
            {ref.shelf && <button className="btn" onClick={() => api.run(moveToHolding(layout, { kind: 'column', columnId: c.id }), 'Stack moved to holding.')}><Inbox size={15} /> Holding</button>}
            <button className="btn btn-danger" onClick={() => api.remove(selection)}><Trash2 size={15} /> Delete stack</button>
          </div>
          <TurnedNote layout={layout} col={c} />
          <MoveTo api={api} payload={{ kind: 'column', columnId: c.id }} here={here} />
          <p className="tip">Shift+drag any bin to move its whole stack.</p>
        </div>
      );
    }
  }

  return null;
}
