import { ArrowRightLeft, BookmarkPlus, Copy, Inbox, Layers, Link2, RotateCw, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { BinRegistry, MyBin } from '../model/bins';
import { groupTag } from '../model/catalog';
import type { LibraryEntry, Saved } from '../model/library';
import { duplicate, moveToHolding, rotate, updateBin, updateItem, type OpResult } from '../model/ops';
import { binType, columnDims, findBin, findColumn, findItem, isMixed, locationCode, showsIds, stackCode, stackDims, typeOf, usableHeight, type DragPayload } from '../model/rules';
import { fmt, len, unitSymbol } from '../model/units';
import type { Column, CustomItem, SizedLayout, Selection, StackColumn } from '../model/types';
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
  /** Changing saved items and the copies that follow them. */
  saved: SavedApi;
  /** The bin sizes: the same for every layout. */
  bins: BinsApi;
}

/** Saved custom items and their copies. Like bin sizes, none of it is part of a layout's undo history, except where it says so. */
export interface SavedApi {
  /** Change a saved item. With copies in any layout it asks first (how many, where, what would stop fitting). `done` is called once the change is made. */
  change: (entry: LibraryEntry, next: Saved, done?: () => void) => void;
  /**
   * Something a copy takes from its saved item was changed on the copy: ask whether every copy
   * changes (through the saved item), or only this one, which then stops being a copy (an
   * ordinary change to the layout, with its undo step).
   */
  changeCopy: (item: CustomItem, patch: Partial<Saved>) => void;
  /** Make an item that stands alone a copy of the saved item just like it, saving it first if there is none. */
  saveAsCopy: (item: CustomItem) => void;
  /** How many copies of a saved item there are, in all layouts. */
  copies: (link: string) => number;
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

/** Under a turned stack or item: how it stands now, and where an open front has gone. */
function TurnedNote({ layout, col }: { layout: SizedLayout; col: Column }) {
  if (!col.turned) return null;
  const d = columnDims(layout, col);
  const open = col.kind === 'stack' && col.bins.some((b) => binType(layout, b).frontOpening);
  return (
    <p className="turned-note" data-turned-note="">
      <RotateCw size={13} /> Turned: {len(d.w)} across the front, {len(d.d)} deep.
      {open && <> Its opening faces the side, not the front.</>}
    </p>
  );
}

/** Whether the inspector has anything to show: it only ever shows a bin, a stack or an item. */
export function inspects(layout: SizedLayout, selection: Selection): boolean {
  if (selection?.kind === 'item') return !!findItem(layout, selection.itemId);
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

  // One item: an item of a stack, or the column of an item that stands alone.
  const one = selection?.kind === 'item' ? findItem(layout, selection.itemId) : null;
  const lone = selection?.kind === 'column' ? findColumn(layout, selection.columnId) : null;
  const shown = one ?? (lone?.column.kind === 'item' && lone.column.items.length === 1 ? findItem(layout, lone.column.items[0].id) : null);
  if (shown && selection) return <ItemPanel key={`item:${shown.item.id}`} api={api} selection={selection} found={shown} labelRef={labelRef} onClose={close} />;

  if (selection?.kind === 'column') {
    const ref = findColumn(layout, selection.columnId);
    if (ref) {
      const c = ref.column;
      const here = ref.shelf?.id ?? null;
      if (c.kind === 'item') {
        const dims = columnDims(layout, c);
        const max = ref.shelf ? usableHeight(layout, ref.shelf) : null;
        return (
          <div className="panel" key={`items:${c.id}`}>
            <Head glyph={<BinGlyph color={c.items[0].color} w={dims.w} h={dims.h} maxW={Math.max(dims.w, maxW)} maxH={Math.max(dims.h, maxH)} item />}
              eyebrow={`Stack of ${c.items.length} · ${c.items[0].label || 'Custom item'} · ${len(dims.h)} tall${c.turned ? ' · turned' : ''}`} code={locationCode(layout, c.id)} onClose={close} />
            <ItemLevels api={api} col={c} />
            <p className="muted small">{len(dims.h)}{max !== null && ` of ${len(max)} max`} · {fmt(dims.w)}×{fmt(dims.d)} {unitSymbol()} footprint</p>
            <div className="actions">
              <RotateButton api={api} selection={selection} what="the whole stack" />
              {ref.shelf && <button className="btn" onClick={() => api.run(moveToHolding(layout, { kind: 'column', columnId: c.id }), 'Stack moved to holding.')}><Inbox size={15} /> Holding</button>}
              <button className="btn btn-danger" onClick={() => api.remove(selection)}><Trash2 size={15} /> Delete stack</button>
            </div>
            <TurnedNote layout={layout} col={c} />
            <MoveTo api={api} payload={{ kind: 'column', columnId: c.id }} here={here} />
            <p className="tip">Shift+drag any item to move its whole stack.</p>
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

/** The items of a stack of items, top first, each a button that selects it. */
function ItemLevels({ api, col, on }: { api: Api; col: Extract<Column, { kind: 'item' }>; on?: string }) {
  const ids = showsIds(api.layout);
  return (
    <ol className="levels">
      {[...col.items].reverse().map((x, i) => (
        <li key={x.id}>
          <button className={'level' + (x.id === on ? ' on' : '')} onClick={() => api.select({ kind: 'item', itemId: x.id })}>
            <span className="level-no">L{col.items.length - i}</span>
            <span className="level-label">{x.contents.split('\n').find((l) => l.trim()) || x.label || <span className="muted">no label</span>}</span>
            {ids && <span className="level-id">{x.ref}</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * The name of a copy. Typing here does not change anything by itself: what is typed is offered
 * when the field is left (or on Enter), because it is the saved item's name, and the answer may
 * be "every copy" or "only this one".
 */
function CopyLabel({ item, labelRef, onCommit }: { item: CustomItem; labelRef: RefObject<HTMLInputElement | null>; onCommit: (label: string) => void }) {
  const [text, setText] = useState(item.label);
  // The copy's name changed under the field (every copy was renamed): show the new one.
  const [shown, setShown] = useState(item.label);
  if (shown !== item.label) {
    setShown(item.label);
    setText(item.label);
  }
  const commit = () => {
    const label = text.trim();
    // Whatever is decided, the field shows the name the copy really has.
    setText(item.label);
    if (label && label !== item.label) onCommit(label);
  };
  return (
    <input ref={labelRef} className="title-input" value={text} placeholder="Name this item…" aria-label="Label" onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          // Prevented: leaving the field may open a dialog, and the same key press must not then press the button that has the focus in it.
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') setText(item.label);
      }} />
  );
}

/** Everything about one custom item: one that stands alone, or one of a stack of copies. */
function ItemPanel({ api, selection, found, labelRef, onClose }: {
  api: Api; selection: NonNullable<Selection>; found: NonNullable<ReturnType<typeof findItem>>; labelRef: RefObject<HTMLInputElement | null>; onClose: () => void;
}) {
  const { layout } = api;
  const { item: it, column: c, ref } = found;
  const ids = showsIds(layout);
  const here = ref.shelf?.id ?? null;
  const stacked = c.items.length > 1;
  const maxW = Math.max(...layout.binTypes.map((t) => t.w), 1);
  const maxH = Math.max(...layout.binTypes.map((t) => t.h), 1);
  /** The saved item it is a copy of, if it is one. */
  const entry = it.link === undefined ? null : (api.custom.entries.find((e) => e.id === it.link) ?? null);
  const copies = entry ? api.saved.copies(entry.id) : 0;
  const twin = entry ? null : api.custom.find(it);
  const payload: DragPayload = stacked ? { kind: 'item', itemId: it.id } : { kind: 'column', columnId: c.id };
  /** A change to what a copy takes from its saved item is asked about; on an item of its own it is just made. */
  const change = (patch: Partial<Pick<CustomItem, 'label' | 'w' | 'd' | 'h' | 'color'>>, key?: string) => {
    if (entry) return api.saved.changeCopy(it, patch);
    const r = updateItem(layout, it.id, patch);
    if (r.ok) api.commit(r.layout, key);
    else api.toast(r.reason ?? 'That size does not fit here.', 'error');
  };
  const own = (patch: Partial<Pick<CustomItem, 'contents' | 'notes'>>, key: string) => api.commit(updateItem(layout, it.id, patch).layout, `${it.id}:${key}`);
  const stackH = columnDims(layout, c).h;
  const max = ref.shelf ? usableHeight(layout, ref.shelf) : null;
  return (
    <div className="panel">
      <Head glyph={<BinGlyph color={it.color} w={it.w} h={it.h} maxW={Math.max(it.w, maxW)} maxH={Math.max(it.h, maxH)} item />}
        eyebrow={`Custom item${entry ? ' · copy' : ''}${c.turned ? ' · turned' : ''}`} id={ids ? it.ref : undefined} code={locationCode(layout, c.id, stacked ? found.itemIndex + 1 : undefined)} onClose={onClose} />
      {entry
        ? <CopyLabel item={it} labelRef={labelRef} onCommit={(label) => change({ label })} />
        : <input ref={labelRef} className="title-input" value={it.label} placeholder="Name this item…" aria-label="Label" onChange={(e) => change({ label: e.target.value }, `${it.id}:label`)} />}
      {entry && (
        <p className="link-note" data-linked="" title="Its name, size and colour are the saved item’s. Change one here and you are asked whether every copy changes, or only this one.">
          <Link2 size={14} />
          <span>Copy of <b>“{entry.label}”</b> in Custom · {copies === 1 ? 'the only copy' : `${copies} copies`}. Name, size and colour follow the saved item.</span>
        </p>
      )}
      <div className="dims">
        <LengthField label="Width" value={it.w} onCommit={(w) => change({ w })} />
        <LengthField label="Depth" value={it.d} onCommit={(d) => change({ d })} />
        <LengthField label="Height" value={it.h} onCommit={(h) => change({ h })} />
      </div>
      <div className="actions">
        <button className="btn btn-sm" onClick={() => api.run(rotate(layout, selection))} title={`Turn ${stacked ? 'the whole stack' : 'it'} a quarter, so its depth is across the front (R)`}><RotateCw size={14} /> Rotate</button>
        <button className="btn btn-sm" onClick={() => change({ h: it.d, d: it.h })} title="Swap height and depth">Stand / lay flat</button>
      </div>
      <TurnedNote layout={layout} col={c} />
      <div className="field">
        <span className="field-label">Contents</span>
        <ChipsInput value={it.contents} onChange={(v) => own({ contents: v }, 'contents')} placeholder="Type an item, press Enter" />
      </div>
      <div className="field">
        <span className="field-label">Notes</span>
        <textarea className="soft" rows={2} value={it.notes} placeholder="Optional" onChange={(e) => own({ notes: e.target.value }, 'notes')} />
      </div>
      <div className="field">
        <span className="field-label">Colour</span>
        <Swatches value={it.color} onChange={(col) => change({ color: col ?? '#475569' })} />
      </div>
      {entry && (
        <label className="switch" title="Copies of this saved item can be put on top of each other, like identical bins. Nothing else goes on them.">
          <input type="checkbox" checked={!!entry.stacks} onChange={(e) => api.saved.changeCopy(it, { stacks: e.target.checked })} />
          <span>Copies stack<span className="muted">: copies of “{entry.label}” go on each other</span></span>
        </label>
      )}
      <div className="actions">
        <button className="btn" onClick={() => api.run(duplicate(layout, selection), 'Duplicated.')} title="Duplicate (Ctrl+D)"><Copy size={15} /> Duplicate</button>
        {here && <button className="btn" onClick={() => api.run(moveToHolding(layout, payload), 'Moved to holding.')}><Inbox size={15} /> Holding</button>}
        <button className="btn btn-danger" onClick={() => api.remove(selection)} title="Delete (Del)"><Trash2 size={15} /> Delete</button>
      </div>
      {!entry && (
        <div className="actions">
          <button className="btn" onClick={() => api.saved.saveAsCopy(it)}
            title={twin
              ? 'An item with this label, size and colour is saved under Custom. This one becomes a copy of it: it then follows the saved item.'
              : 'Keep its label, size and colour under Custom in the left rail, to place more of them in any layout. This item becomes its first copy.'}>
            <BookmarkPlus size={15} /> {twin ? 'Follow the saved item' : 'Save to Custom'}
          </button>
        </div>
      )}
      <MoveTo api={api} payload={payload} here={here} />
      {stacked && (
        <section className="sub">
          <div className="sub-head">
            <span><Layers size={14} /> Stack of {c.items.length}</span>
            <span className="muted">{len(stackH)}{max !== null && ` / ${len(max)} max`}</span>
          </div>
          <ItemLevels api={api} col={c} on={it.id} />
          <button className="btn btn-ghost btn-sm" onClick={() => api.select({ kind: 'column', columnId: c.id })}>Select whole stack</button>
        </section>
      )}
    </div>
  );
}
