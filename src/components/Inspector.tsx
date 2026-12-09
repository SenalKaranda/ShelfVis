import { ArrowDownToLine, ArrowRightLeft, ArrowUpToLine, BookmarkPlus, Copy, Inbox, Layers, Link2, RotateCw, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { updateMine, type BinRegistry, type MyBin } from '../model/bins';
import { groupTag } from '../model/catalog';
import type { LibraryEntry, Saved } from '../model/library';
import { duplicate, moveToHolding, rotate, updateBin, updateItem, type OpResult } from '../model/ops';
import { behindOf, binsOf, binType, columnDims, depthRoom, depthWords, describeColumn, EPS, findBin, findColumn, findItem, inFrontOf, isMixed, locationCode, showsIds, stackCode, thingColor, thingDims, usableHeight, type DragPayload } from '../model/rules';
import { fmt, len, unitSymbol } from '../model/units';
import type { Bin, Column, ColumnRef, CustomItem, SizedLayout, Selection, Thing } from '../model/types';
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
  /** Pull a column to the front of its shelf, or push it to the back, as far as it goes. */
  slide: (columnId: string, to: 'front' | 'back') => void;
  /**
   * "Nothing goes on top of it", ticked or unticked on a bin or an item of its own. With things on
   * it, it asks first whether to move them to Holding (one undo step).
   */
  noTop: (thingId: string, on: boolean) => void;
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
  add: (size: Pick<MyBin, 'code' | 'name' | 'w' | 'd' | 'h' | 'flatTop'>) => MyBin | null;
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
function TurnedNote({ layout, col, thing }: { layout: SizedLayout; col: Column; thing?: Thing }) {
  const turned = col.things.filter((t) => t.turned);
  // One thing of a column: what it is as it stands, if it is turned. (A thing on a larger one may be turned on its own.)
  if (thing ? !thing.turned : !turned.length) return null;
  const all = turned.length === col.things.length;
  if (!thing && !all)
    return (
      <p className="turned-note" data-turned-note="">
        <RotateCw size={13} /> Partly turned: {turned.length} of its {col.things.length} things stand turned on the ones under them.
      </p>
    );
  const d = thing ? thingDims(layout, thing) : columnDims(layout, col);
  const open = (thing ? [thing] : turned).some((t) => t.kind === 'bin' && binType(layout, t).frontOpening);
  return (
    <p className="turned-note" data-turned-note="">
      <RotateCw size={13} /> Turned: {len(d.w)} across the front, {len(d.d)} deep.
      {open && <> Its opening faces the side, not the front.</>}
    </p>
  );
}

/**
 * Where a column stands front to back, and the two buttons that slide it: to the front edge, or
 * to the back, as far as it goes before the edge or whatever stands in its way. Only for things on a shelf.
 */
function DepthBox({ api, cref }: { api: Api; cref: ColumnRef }) {
  const { layout } = api;
  const { shelf, column: c } = cref;
  if (!shelf) return null;
  const room = depthRoom(layout, shelf, c);
  const ahead = inFrontOf(layout, shelf, c);
  const behind = behindOf(layout, shelf, c);
  const d = columnDims(layout, c);
  const atFront = c.z <= room.front + EPS;
  const atBack = c.z >= room.back - EPS;
  const fills = d.d >= shelf.d - EPS;
  const the = (o: Column) => `the ${describeColumn(layout, o)}`;
  return (
    <section className="sub depth-box" data-depth-box="">
      <div className="sub-head">
        <span>Front to back</span>
        <span className="muted" data-depth-words="">{depthWords(layout, shelf, c, len)}</span>
      </div>
      {(ahead || behind) && (
        <p className="muted small" data-depth-near="">
          {ahead && <>Behind {the(ahead)}. </>}
          {behind && <>In front of {the(behind)}.</>}
        </p>
      )}
      <div className="actions">
        <button className="btn btn-sm" disabled={atFront} onClick={() => api.slide(c.id, 'front')}
          title={atFront ? (room.ahead ? `It is against ${the(room.ahead)} in front of it` : 'It is at the front edge') : `Pull it to the front${room.ahead ? `, up to ${the(room.ahead)}` : ' edge'} (F)`}>
          <ArrowDownToLine size={14} /> Pull to front
        </button>
        <button className="btn btn-sm" disabled={atBack} onClick={() => api.slide(c.id, 'back')}
          title={atBack ? (fills ? 'It fills the shelf front to back' : room.behind ? `It is against ${the(room.behind)} behind it` : 'It is at the back of the shelf') : `Push it to the back${room.behind ? `, up to ${the(room.behind)}` : ''}: ${len(room.back - c.z)} farther (B)`}>
          <ArrowUpToLine size={14} /> Push to back
        </button>
      </div>
    </section>
  );
}

/**
 * What can go on a bin, said in a line (for one of the owner's own sizes, the switch that says its
 * top is flat); under it, the switch that says nothing goes on this one bin.
 */
function TopNote({ api, bin }: { api: Api; bin: Bin }) {
  const t = api.layout.binTypes.find((x) => x.id === bin.typeId);
  if (!t) return null;
  const size = t.group === 'mine'
    ? (
      <label className="switch" data-flat-top="" title="A bin with a flat top (a lid) can carry anything that is no wider and no deeper than it is. Without it, only bins of the same size go on it. This is the same for every bin of this size, in every layout.">
        <input type="checkbox" checked={!!t.flatTop} onChange={(e) => api.bins.resize(updateMine(api.bins.registry, t.id, { flatTop: e.target.checked }), `the top of ${t.code}`)} />
        <span>Flat top<span className="muted">: things can go on {t.code} bins</span></span>
      </label>
    )
    : (
      <p className="muted small" data-top-note="">
        {bin.noTop
          ? `Nothing goes on top of this bin (ticked below). Other ${t.code} bins carry what their size allows.`
          : !t.flatTop
            ? `Open top: only ${t.code} bins go on it.`
            : api.layout.settings.freeStack
              ? 'Flat top: anything no wider and no deeper can go on it.'
              : 'Flat top, but smaller things on larger ones is switched off in this layout (Setup → Placement rules).'}
      </p>
    );
  return (
    <>
      {size}
      <label className="switch" data-no-top="" title={`Tick this for a bin that must carry nothing: a fragile one, or one full of books. Nothing then goes on it, not even another ${t.code}. Only this bin: other ${t.code} bins are not changed.`}>
        <input type="checkbox" checked={!!bin.noTop} onChange={(e) => api.noTop(bin.id, e.target.checked)} />
        <span>Nothing goes on top of it<span className="muted">: this bin only, not even another {t.code}</span></span>
      </label>
    </>
  );
}

/** The things of a column, top first, each a button that selects it. */
function Levels({ api, col, on }: { api: Api; col: Column; on?: string }) {
  const { layout } = api;
  const ids = showsIds(layout);
  const n = col.things.length;
  return (
    <ol className="levels">
      {[...col.things].reverse().map((x, i) => (
        <li key={x.id}>
          <button className={'level' + (x.id === on ? ' on' : '')} onClick={() => api.select(x.kind === 'bin' ? { kind: 'bin', binId: x.id } : { kind: 'item', itemId: x.id })}>
            <span className="level-no">L{n - i}</span>
            {x.kind === 'bin' && <span className="level-size" title={binType(layout, x).name}>{binType(layout, x).code}</span>}
            <span className="level-label">
              {(x.kind === 'item' ? x.contents.split('\n').find((l) => l.trim()) || x.label : x.label) || <span className="muted">no label</span>}
              {x.turned && !col.things.every((t) => t.turned) && <span className="muted"> · turned</span>}
            </span>
            {ids && <span className="level-id">{x.ref}</span>}
          </button>
        </li>
      ))}
    </ol>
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
      const col = f.ref.column;
      const b = f.bin;
      const t = binType(layout, b);
      const turned = !!b.turned;
      // The bin as it stands: turned, its depth is across the front.
      const as = thingDims(layout, b);
      const n = col.things.length;
      const stackH = columnDims(layout, col).h;
      const max = f.ref.shelf ? usableHeight(layout, f.ref.shelf) : null;
      const set = (patch: Parameters<typeof updateBin>[2], key: string) => api.commit(updateBin(layout, b.id, patch), `${b.id}:${key}`);
      // Keyed by what is selected: a half-typed field never carries over to the next bin.
      return (
        <div className="panel" key={`bin:${b.id}`}>
          <Head glyph={<BinGlyph color={b.color ?? t.color} w={t.w} h={t.h} maxW={maxW} maxH={maxH} />} eyebrow={`${t.code} bin · ${groupTag(t.group)} · ${fmt(as.w)}×${fmt(as.d)}×${fmt(as.h)} ${unitSymbol()}${turned ? ' · turned' : ''}`} id={ids ? b.ref : undefined} code={locationCode(layout, col.id, f.binIndex + 1)} onClose={close} />
          <input ref={labelRef} className="title-input" value={b.label} placeholder="Name this bin… (Enter)" aria-label="Label"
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
            <RotateButton api={api} selection={selection} what={n > 1 ? 'the whole stack' : 'this bin'} />
            {f.ref.shelf && <button className="btn" onClick={() => api.run(moveToHolding(layout, { kind: 'bin', binId: b.id }), 'Moved to holding.')} title="Take off the shelf"><Inbox size={15} /> Holding</button>}
            <button className="btn btn-danger" onClick={() => api.remove(selection)} title="Delete (Del)"><Trash2 size={15} /> Delete</button>
          </div>
          <TurnedNote layout={layout} col={col} thing={b} />
          <TopNote api={api} bin={b} />
          <DepthBox api={api} cref={f.ref} />
          <MoveTo api={api} payload={{ kind: 'bin', binId: b.id }} here={f.ref.shelf?.id ?? null} />
          {n > 1 && (
            <section className="sub">
              <div className="sub-head">
                <span><Layers size={14} /> Stack of {n}</span>
                <span className="muted">{len(stackH)}{max !== null && ` / ${len(max)} max`}</span>
              </div>
              <Levels api={api} col={col} on={b.id} />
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
  const shown = one ?? (lone?.column.things.length === 1 && lone.column.things[0].kind === 'item' ? findItem(layout, lone.column.things[0].id) : null);
  if (shown && selection) return <ItemPanel key={`item:${shown.item.id}`} api={api} selection={selection} found={shown} labelRef={labelRef} onClose={close} />;

  if (selection?.kind === 'column') {
    const ref = findColumn(layout, selection.columnId);
    if (ref) {
      const c = ref.column;
      const here = ref.shelf?.id ?? null;
      const dims = columnDims(layout, c);
      const max = ref.shelf ? usableHeight(layout, ref.shelf) : null;
      const [first] = c.things;
      const n = c.things.length;
      const mixed = isMixed(c);
      const bins = binsOf(c).length;
      const turned = c.things.every((t) => t.turned);
      // What it is: one bin ("S5L bin"); a stack of one kind of bin or of copies of one item; or a mixed one,
      // named by its layers (stackCode). (A column of one item opens that item's own panel, under its name, above.)
      const single = n === 1;
      const what = single && first.kind === 'bin'
        ? `${binType(layout, first).code} bin`
        : first.kind === 'item' && !mixed
          ? `Stack of ${n} · ${first.label || 'Custom item'}`
          : `${stackCode(layout, c)} stack · ${n} ${bins === n ? 'bins' : 'things'}`;
      const glyph = first.kind === 'item'
        ? <BinGlyph color={first.color} w={dims.w} h={dims.h} maxW={Math.max(dims.w, maxW)} maxH={Math.max(dims.h, maxH)} item />
        : <BinGlyph color={thingColor(layout, first)} w={binType(layout, first).w} h={binType(layout, first).h} maxW={maxW} maxH={maxH} />;
      return (
        <div className="panel" key={`stack:${c.id}`}>
          <Head glyph={glyph} eyebrow={`${what} · ${len(dims.h)} tall${turned ? ' · turned' : ''}`} code={locationCode(layout, c.id)} onClose={close} />
          <Levels api={api} col={c} />
          <p className="muted small" data-stack-size="">{len(dims.h)}{max !== null && ` of ${len(max)} max`} · {fmt(dims.w)}×{fmt(dims.d)} {unitSymbol()} footprint</p>
          {mixed && <p className="tip" data-mixed-note="">A mixed stack: each level is what is named beside it. It is as wide and as deep as the largest thing in it.</p>}
          <div className="actions">
            <RotateButton api={api} selection={selection} what={single ? 'this bin' : 'the whole stack'} />
            {ref.shelf && <button className="btn" onClick={() => api.run(moveToHolding(layout, { kind: 'column', columnId: c.id }), single ? 'Moved to holding.' : 'Stack moved to holding.')}><Inbox size={15} /> Holding</button>}
            <button className="btn btn-danger" onClick={() => api.remove(selection)}><Trash2 size={15} /> {single ? 'Delete' : 'Delete stack'}</button>
          </div>
          <TurnedNote layout={layout} col={c} />
          <DepthBox api={api} cref={ref} />
          <MoveTo api={api} payload={{ kind: 'column', columnId: c.id }} here={here} />
          {!single && <p className="tip">Shift+drag anything in it to move the whole stack.</p>}
        </div>
      );
    }
  }

  return null;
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
    <input ref={labelRef} className="title-input" value={text} placeholder="Name this item… (Enter)" aria-label="Label" onChange={(e) => setText(e.target.value)} onBlur={commit}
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
  const stacked = c.things.length > 1;
  const maxW = Math.max(...layout.binTypes.map((t) => t.w), 1);
  const maxH = Math.max(...layout.binTypes.map((t) => t.h), 1);
  /** The saved item it is a copy of, if it is one. */
  const entry = it.link === undefined ? null : (api.custom.entries.find((e) => e.id === it.link) ?? null);
  const copies = entry ? api.saved.copies(entry.id) : 0;
  const twin = entry ? null : api.custom.find(it);
  const payload: DragPayload = stacked ? { kind: 'item', itemId: it.id } : { kind: 'column', columnId: c.id };
  /** A change to what a copy takes from its saved item is asked about; on an item of its own it is just made. */
  const change = (patch: Partial<Pick<CustomItem, 'label' | 'w' | 'd' | 'h' | 'color' | 'noTop'>>, key?: string) => {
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
        eyebrow={`Custom item${entry ? ' · copy' : ''}${it.turned ? ' · turned' : ''}`} id={ids ? it.ref : undefined} code={locationCode(layout, c.id, stacked ? found.itemIndex + 1 : undefined)} onClose={onClose} />
      {entry
        ? <CopyLabel item={it} labelRef={labelRef} onCommit={(label) => change({ label })} />
        : <input ref={labelRef} className="title-input" value={it.label} placeholder="Name this item… (Enter)" aria-label="Label" onChange={(e) => change({ label: e.target.value }, `${it.id}:label`)} />}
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
      <TurnedNote layout={layout} col={c} thing={it} />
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
        <label className="switch" title="Copies of this saved item can be put on top of each other, like identical bins, whatever else may go on them.">
          <input type="checkbox" checked={!!entry.stacks} onChange={(e) => api.saved.changeCopy(it, { stacks: e.target.checked })} />
          <span>Copies stack<span className="muted">: copies of “{entry.label}” go on each other</span></span>
        </label>
      )}
      <label className="switch" data-no-top="" title="Tick this for something that cannot carry anything: a lamp, a plant, a bag. Otherwise things that are no wider and no deeper than it can be put on it.">
        <input type="checkbox" checked={!!it.noTop} onChange={(e) => (entry ? change({ noTop: e.target.checked }) : api.noTop(it.id, e.target.checked))} />
        <span>Nothing goes on top of it</span>
      </label>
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
      <DepthBox api={api} cref={ref} />
      <MoveTo api={api} payload={payload} here={here} />
      {stacked && (
        <section className="sub">
          <div className="sub-head">
            <span><Layers size={14} /> Stack of {c.things.length}</span>
            <span className="muted">{len(stackH)}{max !== null && ` / ${len(max)} max`}</span>
          </div>
          <Levels api={api} col={c} on={it.id} />
          <button className="btn btn-ghost btn-sm" onClick={() => api.select({ kind: 'column', columnId: c.id })}>Select whole stack</button>
        </section>
      )}
    </div>
  );
}
