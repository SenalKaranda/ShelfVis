import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type CanvasHandle } from './components/Canvas';
import { Inspector, type Api } from './components/Inspector';
import {
  BinTypesModal, ConfirmModal, ExportModal, HelpModal, ItemModal, LayoutsModal, ProblemList, RackModal, SettingsModal, type ConfirmSpec,
} from './components/Modals';
import { PrintView } from './components/PrintView';
import { MiniBin } from './components/ui';
import { search } from './model/io';
import { addBin, applyDrop, duplicate, findShelfId, nudge, removeSelection, type OpResult } from './model/ops';
import {
  countBins, errorColumnIds, findBin, findColumn, findShelf, fmt, payloadInfo, resolveDrop, shelfLabel, validateLayout,
  type DragPayload, type DropResult,
} from './model/rules';
import type { Layout, Selection } from './model/types';
import type { VisualScope } from './render/download';
import { useStore } from './state/useStore';

type ModalKind = 'bins' | 'rack' | 'rules' | 'export' | 'item' | 'layouts' | 'help' | null;

interface Toast {
  id: number;
  msg: string;
  kind: 'info' | 'error';
}

interface DragUI {
  label: string;
  x: number;
  y: number;
  result: DropResult | null;
  faded: Set<string>;
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

export default function App() {
  const st = useStore();
  const { layout, commit } = st;
  const [selection, setSelection] = useState<Selection>(null);
  const [unitView, setUnitView] = useState<string>(() => layout.units[0]?.id ?? 'all');
  const [zoom, setZoom] = useState<number | 'width' | 'all'>('all');
  const [resolvedScale, setResolvedScale] = useState(10);
  const [modal, setModal] = useState<ModalKind>(st.layouts.length === 1 && isPristine(layout) ? 'help' : null);
  const [confirmSpec, setConfirmSpec] = useState<ConfirmSpec | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [query, setQuery] = useState('');
  const [dragUI, setDragUI] = useState<DragUI | null>(null);
  const [printScope, setPrintScope] = useState<VisualScope | null>(null);
  const [focusLabel, setFocusLabel] = useState(0);
  const canvasRef = useRef<CanvasHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // Keep the unit view valid when units change or layouts switch.
  useEffect(() => {
    if (unitView !== 'all' && !layout.units.some((u) => u.id === unitView)) setUnitView(layout.units[0]?.id ?? 'all');
  }, [layout.units, unitView]);
  useEffect(() => setSelection(null), [layout.id]);

  // Drop a stale selection (e.g. after undo).
  useEffect(() => {
    if (!selection) return;
    const alive =
      selection.kind === 'bin' ? !!findBin(layout, selection.binId) : selection.kind === 'column' ? !!findColumn(layout, selection.columnId) : !!findShelf(layout, selection.shelfId);
    if (!alive) setSelection(null);
  }, [layout, selection]);

  const problems = useMemo(() => validateLayout(layout), [layout]);
  const errorIds = useMemo(() => errorColumnIds(problems), [problems]);
  const hits = useMemo(() => search(layout, query), [layout, query]);
  const highlightIds = useMemo(() => new Set(hits.map((h) => (h.select.kind === 'bin' ? h.select.binId : h.select.columnId))), [hits]);
  const counts = useMemo(() => countBins(layout), [layout]);

  const toastId = useRef(0);
  function toast(msg: string, kind: 'info' | 'error' = 'info') {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 5000 : 2500);
  }

  /** Switch the view to the unit holding a selection (if a single unit is shown). */
  function reveal(sel: Selection, L: Layout = layout) {
    if (!sel || unitView === 'all') return;
    let unitId: string | null = null;
    if (sel.kind === 'bin') unitId = findBin(L, sel.binId)?.ref.unit?.id ?? null;
    else if (sel.kind === 'column') unitId = findColumn(L, sel.columnId)?.unit?.id ?? null;
    else unitId = findShelf(L, sel.shelfId)?.unit.id ?? null;
    if (unitId && unitId !== unitView) setUnitView(unitId);
  }

  function select(sel: Selection) {
    setSelection(sel);
    reveal(sel);
  }

  function run(r: OpResult, okMsg?: string) {
    if (!r.ok) {
      if (r.reason) toast(r.reason, 'error');
      return;
    }
    commit(r.layout);
    if (r.select !== undefined) {
      setSelection(r.select);
      reveal(r.select, r.layout);
    }
    if (r.reason) toast(r.reason);
    else if (okMsg) toast(okMsg);
  }

  function commitChecked(next: Layout, what: string) {
    const before = new Set(problems.filter((p) => p.level === 'error').map((p) => p.message));
    const added = validateLayout(next).filter((p) => p.level === 'error' && !before.has(p.message));
    if (!added.length) return commit(next);
    setConfirmSpec({
      title: `Changing ${what} creates ${added.length} problem${added.length === 1 ? '' : 's'}`,
      body: (
        <>
          <p>With this change, some things no longer physically fit:</p>
          <ProblemList problems={added} />
          <p>Apply it anyway? (Do this if you re-measured and the new number is the real one.) The problems will be outlined in red until you move things.</p>
        </>
      ),
      confirm: 'Apply anyway',
      onConfirm: () => commit(next),
    });
  }

  const api: Api = { layout, commit, commitChecked, run, select, toast };

  // ------------------------------------------------------------------ drag
  function startDrag(e: React.PointerEvent, payload: DragPayload, grabDX: number, click: () => void) {
    const info = payloadInfo(layoutRef.current, payload);
    if (!info) return;
    const faded = new Set<string>(payload.kind === 'bin' ? [payload.binId] : payload.kind === 'column' ? [payload.columnId] : []);
    const s = { active: false, result: null as DropResult | null, springTab: null as string | null, springTimer: 0, sx: e.clientX, sy: e.clientY };

    const move = (ev: PointerEvent) => {
      if (!s.active) {
        if (Math.hypot(ev.clientX - s.sx, ev.clientY - s.sy) < 4) return;
        s.active = true;
        document.body.classList.add('is-dragging');
      }
      canvasRef.current?.edgeScroll(ev.clientX, ev.clientY);
      const hit = canvasRef.current?.hitTest(ev.clientX, ev.clientY) ?? null;
      const L = layoutRef.current;
      s.result =
        hit?.kind === 'shelf'
          ? resolveDrop(L, payload, { area: 'shelf', shelfId: hit.shelfId, x: hit.x - grabDX, y: hit.y })
          : hit?.kind === 'holding'
            ? resolveDrop(L, payload, { area: 'holding' })
            : null;
      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const tab = el?.closest<HTMLElement>('[data-unit-tab]')?.dataset.unitTab ?? null;
      if (tab !== s.springTab) {
        clearTimeout(s.springTimer);
        s.springTab = tab;
        if (tab) s.springTimer = window.setTimeout(() => setUnitView(tab), 450);
      }
      setDragUI({ label: info.label, x: ev.clientX, y: ev.clientY, result: s.result, faded });
    };
    const finish = (drop: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      clearTimeout(s.springTimer);
      document.body.classList.remove('is-dragging');
      setDragUI(null);
      if (!s.active) {
        if (drop) click();
        return;
      }
      if (!drop || !s.result) return;
      if (!s.result.ok) return toast(s.result.reason ?? 'That won’t fit there.', 'error');
      run(applyDrop(layoutRef.current, payload, s.result));
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
  }

  const targetShelfId = findShelfId(layout, selection);
  const targetShelf = targetShelfId ? findShelf(layout, targetShelfId) : null;

  function clickAdd(typeId: string) {
    if (targetShelfId) run(addBin(layout, typeId, targetShelfId));
    else run(addBin(layout, typeId, null), 'Added to the holding area. Drag it onto a shelf, or click a shelf first.');
  }

  // ------------------------------------------------------------- keyboard
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (modal || confirmSpec || dragUI) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      if (isTyping(e.target)) return;
      e.preventDefault();
      if (e.shiftKey) st.redo();
      else st.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      if (isTyping(e.target)) return;
      e.preventDefault();
      st.redo();
      return;
    }
    if (isTyping(e.target)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    if (e.key === '/') {
      e.preventDefault();
      searchRef.current?.focus();
    } else if (e.key === 'Escape') setSelection(null);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selection && selection.kind !== 'shelf') {
      e.preventDefault();
      run(removeSelection(layout, selection));
    } else if (mod && e.key.toLowerCase() === 'd' && selection) {
      e.preventDefault();
      run(duplicate(layout, selection), 'Duplicated.');
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selection && selection.kind !== 'shelf') {
      e.preventDefault();
      const colId = selection.kind === 'column' ? selection.columnId : findBin(layout, selection.binId)?.ref.column.id;
      if (!colId) return;
      const step = (e.shiftKey ? 1 : layout.settings.snap) * (e.key === 'ArrowLeft' ? -1 : 1);
      const r = nudge(layout, colId, step);
      if (r.ok) commit(r.layout, `nudge:${colId}`);
      else if (r.reason) toast(r.reason, 'error');
    } else if (e.key === '[' || e.key === ']') {
      const ids = layout.units.map((u) => u.id);
      if (!ids.length) return;
      const i = unitView === 'all' ? -1 : ids.indexOf(unitView);
      const next = e.key === ']' ? (i + 1) % ids.length : (i - 1 + ids.length) % ids.length;
      setUnitView(ids[next]);
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // --------------------------------------------------------------- print
  useEffect(() => {
    if (!printScope) return;
    const done = () => setPrintScope(null);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 150);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printScope]);

  const unitErrors = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of problems) {
      if (p.level !== 'error' || !p.shelfId) continue;
      const u = findShelf(layout, p.shelfId)?.unit.id;
      if (u) m.set(u, (m.get(u) ?? 0) + 1);
    }
    return m;
  }, [problems, layout]);

  const errorCount = problems.filter((p) => p.level === 'error').length;
  const unitIds = useMemo(() => (unitView === 'all' ? ('all' as const) : [unitView]), [unitView]);

  return (
    <>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <img src="/favicon.svg" alt="" width={22} height={22} />
            <span>ShelfVis</span>
          </div>
          <button className="layout-name" onClick={() => setModal('layouts')} title="Switch, duplicate or rename layouts">
            {layout.name} <span className="caret">▾</span>
          </button>
          <div className="spacer" />
          <div className="group">
            <button onClick={st.undo} disabled={!st.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
            <button onClick={st.redo} disabled={!st.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">↷</button>
          </div>
          <div className="group">
            <button onClick={() => setModal('bins')}>Bin sizes</button>
            <button onClick={() => setModal('rack')}>Rack</button>
            <button onClick={() => setModal('rules')}>Rules</button>
          </div>
          <button className="primary" onClick={() => setModal('export')}>Export / import</button>
          <button className="icon" onClick={() => setModal('help')} aria-label="Help" title="Help">?</button>
        </header>

        {(st.bootWarning || st.saveError) && <div className="banner warn">{st.saveError ?? st.bootWarning}</div>}

        <aside className="sidebar">
          <h2>Add</h2>
          <p className="hint tight">Drag onto a shelf{targetShelf ? <>, or click to add to <b>{shelfLabel(targetShelf.unit, targetShelf.shelf)}</b></> : <>. Click a shelf first to add with one click</>}.</p>
          <ul className="palette">
            {layout.binTypes.map((t) => {
              const n = counts.get(t.id)?.total ?? 0;
              const over = t.owned !== null && n > t.owned;
              return (
                <li key={t.id}>
                  <button
                    className="palette-item"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      startDrag(e, { kind: 'new-bin', typeId: t.id }, t.w / 2, () => clickAdd(t.id));
                    }}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), clickAdd(t.id))}
                    title={`${t.name}: ${fmt(t.w)}" wide × ${fmt(t.d)}" deep × ${fmt(t.h)}" tall`}
                  >
                    <MiniBin color={t.color} w={t.w} h={t.h} />
                    <span className="pi-code">{t.code}</span>
                    <span className="pi-dims">{fmt(t.w)}×{fmt(t.d)}×{fmt(t.h)}</span>
                    <span className={'pi-count' + (over ? ' over' : '')} title={t.owned !== null ? `${n} used of ${t.owned} owned` : `${n} in this layout`}>
                      {n}{t.owned !== null ? `/${t.owned}` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button className="full" onClick={() => setModal('item')}>+ Custom item (laptop, bag…)</button>

          <h2>Find</h2>
          <input ref={searchRef} className="search" type="search" placeholder="Search labels & contents  ( / )" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query.trim() && (
            <ul className="results">
              {hits.length === 0 && <li className="muted">Nothing matches “{query}”.</li>}
              {hits.slice(0, 50).map((h) => (
                <li key={h.key}>
                  <button className="result" onClick={() => select(h.select)}>
                    <b>{h.title}</b>
                    <span className="mono small">{h.code}</span>
                    <span className="small muted">{h.where}</span>
                    {h.snippet && <span className="small">{h.snippet}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="main">
          <div className="canvas-toolbar">
            <div className="unit-tabs" role="tablist" aria-label="Shelving units">
              {layout.units.map((u) => (
                <button key={u.id} role="tab" data-unit-tab={u.id} aria-selected={unitView === u.id} className={unitView === u.id ? 'on' : ''} onClick={() => setUnitView(u.id)}>
                  {u.name}
                  {unitErrors.get(u.id) ? <span className="badge-err">{unitErrors.get(u.id)}</span> : null}
                </button>
              ))}
              <button role="tab" data-unit-tab="all" aria-selected={unitView === 'all'} className={unitView === 'all' ? 'on' : ''} onClick={() => setUnitView('all')}>
                All units
              </button>
            </div>
            <div className="zoom">
              <button onClick={() => setZoom(Math.max(1.5, resolvedScale / 1.25))} aria-label="Zoom out" title="Zoom out">−</button>
              <span className="zoom-val" title="Pixels per inch">{Math.round(resolvedScale * 10) / 10} px/in</span>
              <button onClick={() => setZoom(Math.min(40, resolvedScale * 1.25))} aria-label="Zoom in" title="Zoom in">+</button>
              <button className={zoom === 'width' ? 'on' : ''} onClick={() => setZoom('width')}>Fit width</button>
              <button className={zoom === 'all' ? 'on' : ''} onClick={() => setZoom('all')}>Fit all</button>
            </div>
          </div>
          <Canvas
            ref={canvasRef}
            layout={layout}
            unitIds={unitIds}
            selection={selection}
            errorIds={errorIds}
            highlightIds={highlightIds}
            fadedIds={dragUI?.faded ?? EMPTY}
            preview={dragUI?.result ? { result: dragUI.result, label: dragUI.label } : null}
            zoom={zoom}
            onZoomResolved={setResolvedScale}
            onStartDrag={startDrag}
            onSelect={setSelection}
            onOpen={(s) => {
              setSelection(s);
              setFocusLabel((n) => n + 1);
            }}
          />
          <footer className="statusbar">
            <span>Drag to move · <b>Shift+drag</b> = whole stack · Double-click to label · Del deletes · Ctrl+Z undoes</span>
            <span className="spacer" />
            {errorCount > 0 ? (
              <button className="linkish err-text" onClick={() => setSelection(null)}>{errorCount} problem{errorCount === 1 ? '' : 's'}: see Overview</button>
            ) : (
              <span className="ok-text">✓ Everything fits</span>
            )}
            <span className="muted">· {st.saveError ? 'Not saved' : 'Saved in this browser'}</span>
          </footer>
        </main>

        <aside className="inspector-pane">
          <Inspector api={api} selection={selection} problems={problems} focusLabel={focusLabel} />
        </aside>
      </div>

      {dragUI && (
        <div className={'drag-ghost ' + (dragUI.result ? (dragUI.result.ok ? 'ok' : 'bad') : '')} style={{ left: dragUI.x + 16, top: dragUI.y + 16 }}>
          <b>{dragUI.label}</b>
          <div>
            {!dragUI.result
              ? 'Drop on a shelf or in the holding area'
              : dragUI.result.ok
                ? dragUI.result.mode === 'holding'
                  ? '✓ Holding area'
                  : dragUI.result.mode === 'stack'
                    ? '✓ Stack it here'
                    : `✓ Fits at ${fmt(dragUI.result.x ?? 0)}" from left`
                : `✕ ${dragUI.result.reason}`}
          </div>
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind} onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
            {t.msg}
          </div>
        ))}
      </div>

      {modal === 'bins' && <BinTypesModal api={api} onClose={() => setModal(null)} confirm={setConfirmSpec} />}
      {modal === 'rack' && <RackModal api={api} onClose={() => setModal(null)} confirm={setConfirmSpec} />}
      {modal === 'rules' && <SettingsModal api={api} onClose={() => setModal(null)} />}
      {modal === 'item' && (
        <ItemModal api={api} shelfId={targetShelfId} shelfName={targetShelf ? shelfLabel(targetShelf.unit, targetShelf.shelf) : null} onClose={() => setModal(null)} />
      )}
      {modal === 'export' && (
        <ExportModal
          api={api}
          problems={problems}
          onClose={() => setModal(null)}
          onPrint={(scope) => {
            setModal(null);
            setPrintScope(scope);
          }}
          onImport={(l, mode) => {
            if (mode === 'new') {
              st.addLayout(l);
              toast(`Imported "${l.name}" as a new layout.`);
            } else {
              commit({ ...l, id: layout.id });
              toast(`Replaced with "${l.name}". Ctrl+Z to undo.`);
            }
          }}
        />
      )}
      {modal === 'layouts' && (
        <LayoutsModal
          layouts={st.layouts}
          activeId={layout.id}
          onSwitch={(id) => st.switchTo(id)}
          onAdd={(l) => {
            st.addLayout(l);
            toast(`Now editing "${l.name}".`);
          }}
          onDelete={st.deleteLayout}
          onRename={st.rename}
          onClose={() => setModal(null)}
          confirm={setConfirmSpec}
        />
      )}
      {modal === 'help' && <HelpModal onClose={() => setModal(null)} />}
      {confirmSpec && <ConfirmModal spec={confirmSpec} onClose={() => setConfirmSpec(null)} />}

      {printScope && <PrintView layout={layout} scope={printScope} />}
    </>
  );
}

const EMPTY = new Set<string>();

function isPristine(l: Layout) {
  return l.holding.length === 0 && l.units.every((u) => u.shelves.every((s) => s.columns.length === 0));
}
