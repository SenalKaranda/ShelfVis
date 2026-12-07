import {
  ChevronDown, ChevronUp, CircleAlert, Download, HelpCircle, Monitor, Moon, Redo2, Ruler, Search, Settings2, SlidersHorizontal, Sun, Undo2, Warehouse, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dock } from './components/Dock';
import { Inspector, type Api } from './components/Inspector';
import {
  BinTypesModal, ConfirmModal, ExportModal, HelpModal, ItemModal, LayoutsModal, ProblemList, RackModal, SettingsModal, type ConfirmSpec,
} from './components/Modals';
import { PrintView } from './components/PrintView';
import { RoomMap, type MiniDrop } from './components/RoomMap';
import { ShelfStage, type StageHandle } from './components/ShelfStage';
import { Menu, Segmented } from './components/ui';
import { layoutName } from './model/defaults';
import { search } from './model/io';
import { addBin, applyDrop, duplicate, nudge, removeSelection, touch, type OpResult } from './model/ops';
import {
  allShelves, autoPlace, countBins, errorColumnIds, findBin, findColumn, findShelf, fmt, freeWidth, inch, payloadInfo, problemKey, resolveDrop, shelfLabel,
  structuralProblems, validateLayout, type DragPayload, type DropResult,
} from './model/rules';
import { readSkipped } from './model/storage';
import type { Layout, Selection } from './model/types';
import { download, type VisualScope } from './render/download';
import { useLatest } from './state/useLatest';
import { useStore } from './state/useStore';
import { useTheme } from './state/useTheme';

type ModalKind = 'bins' | 'rack' | 'rules' | 'export' | 'item' | 'layouts' | 'help' | null;
type ViewMode = 'front' | 'plan';

interface Toast { id: number; msg: string; kind: 'info' | 'error' }

interface DragUI {
  label: string;
  x: number;
  y: number;
  result: DropResult | null;
  where: 'stage' | 'mini' | 'hold' | null;
  miniShelfId: string | null;
  faded: Set<string>;
  d: number;
}

const VIEW_KEY = 'shelfvis.view';
const HELP_KEY = 'shelfvis.help-seen';
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/**
 * Plain-key shortcuts (arrows, Delete, V, +/− …) belong to the shelf drawing.
 * They only apply while focus is on the page itself or the stage, never while
 * a button, menu, radio group, tab list or field has it (those use the same keys).
 */
const CONTROLS = 'button, a[href], input, select, textarea, [contenteditable], [role="button"], [role="menu"], [role="radiogroup"], [role="tablist"], [role="listbox"], [role="dialog"]';
function focusOnStage(t: EventTarget | null): boolean {
  if (!(t instanceof Element) || t === document.body || t === document.documentElement) return true;
  return !!t.closest('[data-shortcut-scope]') && !t.closest(CONTROLS);
}

/** Take focus off whatever has it. A field that is being edited commits on blur. */
function blurActive(onlyFields = false) {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body && (!onlyFields || isTyping(el))) el.blur();
}

/** After a drag, the browser still sends a click to whatever is under the pointer: drop it. */
function swallowNextClick() {
  const off = () => {
    window.removeEventListener('click', stop, true);
    window.removeEventListener('pointerdown', off, true);
  };
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    off();
  };
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerdown', off, true);
}

function helpSeen(): boolean {
  try {
    return localStorage.getItem(HELP_KEY) === '1';
  } catch {
    return false;
  }
}

function readView(): { shelfId?: string; mode?: ViewMode } {
  try {
    return JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function firstShelfId(l: Layout): string | null {
  for (const r of allShelves(l)) if (r.shelf.columns.length) return r.shelf.id;
  const u = l.units[0];
  return u?.shelves.find((s) => !s.open)?.id ?? u?.shelves[0]?.id ?? null;
}

export default function App() {
  const st = useStore();
  const theme = useTheme();
  const { layout } = st;
  const [selection, setSelection] = useState<Selection>(null);
  const [shelfId, setShelfId] = useState<string | null>(() => {
    const v = readView().shelfId;
    return v && findShelf(layout, v) ? v : firstShelfId(layout);
  });
  const [mode, setMode] = useState<ViewMode>(() => (readView().mode === 'front' ? 'front' : 'plan'));
  const [zoom, setZoom] = useState(1);
  const zoomBy = (dir: -1 | 1) => setZoom((z) => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + dir))] ?? 1);
  const [modal, setModal] = useState<ModalKind>(st.layouts.length === 1 && isPristine(layout) && !helpSeen() ? 'help' : null);
  const [confirmSpec, setConfirmSpec] = useState<ConfirmSpec | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [dragUI, setDragUI] = useState<DragUI | null>(null);
  const [printScope, setPrintScope] = useState<VisualScope | null>(null);
  const [focusLabel, setFocusLabel] = useState(0);
  const stageRef = useRef<StageHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Always the newest layout, including one committed earlier in the same event.
  const layoutRef = useLatest(layout);
  const commit = (l: Layout, key?: string) => {
    layoutRef.current = l;
    st.commit(l, key);
  };
  const shelfIdRef = useLatest(shelfId);

  const current = shelfId ? findShelf(layout, shelfId) : null;

  // keep the current shelf valid (layout switch, shelf removed, undo…)
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- resets the view when the layout changes under it; deriving it instead would change what undo does
    if (!shelfId || !findShelf(layout, shelfId)) setShelfId(firstShelfId(layout));
  }, [layout, shelfId]);
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ shelfId, mode }));
    } catch {
      /* ignore */
    }
  }, [shelfId, mode]);
  // oxlint-disable-next-line react/set-state-in-effect -- a different layout was opened: its ids mean nothing to the old selection
  useEffect(() => setSelection(null), [layout.id]);
  useEffect(() => {
    if (!selection) return;
    const alive =
      selection.kind === 'bin' ? !!findBin(layout, selection.binId) : selection.kind === 'column' ? !!findColumn(layout, selection.columnId) : !!findShelf(layout, selection.shelfId);
    // oxlint-disable-next-line react/set-state-in-effect -- drops a selection whose bin or shelf no longer exists (undo, delete, import)
    if (!alive) setSelection(null);
  }, [layout, selection]);

  const problems = useMemo(() => validateLayout(layout), [layout]);
  const errorIds = useMemo(() => errorColumnIds(problems), [problems]);
  const errorShelfIds = useMemo(() => new Set(problems.filter((p) => p.level === 'error' && p.shelfId).map((p) => p.shelfId!)), [problems]);
  const hits = useMemo(() => search(layout, query), [layout, query]);
  const highlightIds = useMemo(() => new Set(hits.map((h) => (h.select.kind === 'bin' ? h.select.binId : h.select.columnId))), [hits]);
  const counts = useMemo(() => countBins(layout), [layout]);
  const order = useMemo(() => [...allShelves(layout)].map((r) => r.shelf.id), [layout]);

  const toastId = useRef(0);
  function toast(msg: string, kind: 'info' | 'error' = 'info') {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 5000 : 2500);
  }

  function shelfOf(sel: Selection, L: Layout = layout): string | null {
    if (!sel) return null;
    if (sel.kind === 'shelf') return sel.shelfId;
    if (sel.kind === 'bin') return findBin(L, sel.binId)?.ref.shelf?.id ?? null;
    return findColumn(L, sel.columnId)?.shelf?.id ?? null;
  }

  /** Change the selection. A field still being edited is committed first, to the thing it belongs to. */
  function pick(sel: Selection) {
    blurActive(true);
    setSelection(sel);
  }

  /** Open a shelf; drop a selection that lives on another shelf. */
  function goTo(id: string) {
    blurActive(true);
    setShelfId(id);
    const s = shelfOf(selection);
    if (s && s !== id) setSelection(null);
  }

  function select(sel: Selection, L: Layout = layout) {
    blurActive(true);
    setSelection(sel);
    const s = shelfOf(sel, L);
    if (s) setShelfId(s);
  }

  function run(r: OpResult, okMsg?: string) {
    if (!r.ok) {
      if (r.reason) toast(r.reason, 'error');
      return;
    }
    commit(r.layout);
    if (r.select !== undefined) select(r.select, r.layout);
    if (r.reason) toast(r.reason);
    else if (okMsg) toast(okMsg);
  }

  function commitChecked(next: Layout, what: string, key?: string) {
    // Sizes that make no physical sense are refused outright (unless they were already like that).
    const nonsense = new Set(structuralProblems(layout));
    const refused = structuralProblems(next).find((m) => !nonsense.has(m));
    if (refused) return toast(refused, 'error');
    const before = new Set(problems.filter((p) => p.level === 'error').map(problemKey));
    const added = validateLayout(next).filter((p) => p.level === 'error' && !before.has(problemKey(p)));
    if (!added.length) return commit(next, key);
    setConfirmSpec({
      title: `Changing ${what} creates ${added.length} problem${added.length === 1 ? '' : 's'}`,
      body: (
        <>
          <p>With this change, some things no longer physically fit:</p>
          <ProblemList problems={added} />
          <p>Apply it anyway? Do this if you re-measured and the new number is the real one. The problems stay outlined in red until you move things.</p>
        </>
      ),
      confirm: 'Apply anyway',
      onConfirm: () => commit(next),
    });
  }

  const api: Api = { layout, commit, commitChecked, run, select: (s) => select(s), toast };

  // ------------------------------------------------------------------ drag
  function startDrag(e: React.PointerEvent, payload: DragPayload, grabDX: number, click: () => void) {
    // The stage and the tray never take focus: clear it, so a field being edited commits now
    // (to what it belongs to) and keyboard shortcuts apply to the shelf again.
    blurActive();
    const info = payloadInfo(layoutRef.current, payload);
    if (!info) return;
    const faded = new Set<string>(payload.kind === 'bin' ? [payload.binId] : payload.kind === 'column' ? [payload.columnId] : []);
    const s = {
      active: false, result: null as DropResult | null, where: null as DragUI['where'], spring: null as string | null, springTimer: 0,
      sx: e.clientX, sy: e.clientY,
    };

    const move = (ev: PointerEvent) => {
      if (!s.active) {
        if (Math.hypot(ev.clientX - s.sx, ev.clientY - s.sy) < 4) return;
        s.active = true;
        document.body.classList.add('is-dragging');
      }
      stageRef.current?.edgeScroll(ev.clientX, ev.clientY);
      const L = layoutRef.current;
      let mini: string | null = null;
      s.result = null;
      s.where = null;
      const hit = stageRef.current?.hitTest(ev.clientX, ev.clientY) ?? null;
      if (hit) {
        s.result = resolveDrop(L, payload, { area: 'shelf', shelfId: hit.shelfId, x: hit.x - grabDX, y: hit.y });
        s.where = 'stage';
      } else {
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        mini = el?.closest('[data-mini-shelf]')?.getAttribute('data-mini-shelf') ?? null;
        if (mini) {
          s.result = autoPlace(L, payload, mini);
          s.where = 'mini';
        } else if (el?.closest('[data-hold-zone]')) {
          s.result = { ok: true, mode: 'holding' };
          s.where = 'hold';
        }
      }
      // hover a mini shelf to open it
      if (mini !== s.spring) {
        clearTimeout(s.springTimer);
        s.spring = mini;
        if (mini) s.springTimer = window.setTimeout(() => setShelfId(mini), 650);
      }
      setDragUI({ label: info.label, x: ev.clientX, y: ev.clientY, result: s.result, where: s.where, miniShelfId: mini, faded, d: info.d });
    };
    const finish = (dropIt: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      clearTimeout(s.springTimer);
      document.body.classList.remove('is-dragging');
      setDragUI(null);
      if (!s.active) {
        if (dropIt) click();
        return;
      }
      swallowNextClick();
      if (!dropIt || !s.result) return;
      if (!s.result.ok) return toast(s.result.reason ?? 'That won’t fit there.', 'error');
      const r = applyDrop(layoutRef.current, payload, s.result);
      if (!r.ok) return toast(r.reason ?? 'That won’t fit there.', 'error');
      commit(r.layout);
      const target = s.result.shelfId ?? null;
      if (s.where === 'mini' && target && target !== shelfIdRef.current) {
        const f = findShelf(r.layout, target);
        toast(`Moved to ${f ? shelfLabel(f.unit, f.shelf) : 'that shelf'}.`);
        setSelection(null);
      } else {
        setSelection(r.select ?? null);
        if (payload.kind === 'new-bin') setFocusLabel((n) => n + 1);
      }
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

  function addHere(typeId: string) {
    if (!shelfId) return;
    blurActive(true);
    const r = addBin(layoutRef.current, typeId, shelfId);
    if (!r.ok) return toast(r.reason ?? 'No room here.', 'error');
    run(r);
    setFocusLabel((n) => n + 1);
  }

  function step(dir: -1 | 1) {
    if (!shelfId) return;
    const i = order.indexOf(shelfId);
    const next = order[(i + dir + order.length) % order.length];
    if (next) goTo(next);
  }
  function stepUnit(dir: -1 | 1) {
    if (!current) return;
    const ui = (current.unitIndex + dir + layout.units.length) % layout.units.length;
    const u = layout.units[ui];
    const target = u.shelves[Math.min(current.shelfIndex, u.shelves.length - 1)];
    if (target) goTo(target.id);
  }

  // ------------------------------------------------------------- keyboard
  // The one window listener below calls whatever this holds, so it always sees the current state.
  const keyRef = useLatest((e: KeyboardEvent) => {
    if (modal || confirmSpec || dragUI) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      searchRef.current?.focus();
      return;
    }
    if (mod && e.key.toLowerCase() === 'z' && !isTyping(e.target)) {
      e.preventDefault();
      if (e.shiftKey) st.redo();
      else st.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y' && !isTyping(e.target)) {
      e.preventDefault();
      st.redo();
      return;
    }
    if (isTyping(e.target)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    if (mod || e.altKey) {
      if (mod && e.key.toLowerCase() === 'd' && selection) {
        e.preventDefault();
        run(duplicate(layout, selection), 'Duplicated.');
      }
      return;
    }
    if (!focusOnStage(e.target)) return;
    if (e.key === '/') {
      e.preventDefault();
      searchRef.current?.focus();
    } else if (e.key === 'Escape') setSelection(null);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selection && selection.kind !== 'shelf') {
      e.preventDefault();
      run(removeSelection(layout, selection));
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selection && selection.kind !== 'shelf') {
      e.preventDefault();
      const colId = selection.kind === 'column' ? selection.columnId : findBin(layout, selection.binId)?.ref.column.id;
      if (!colId) return;
      const amount = (e.shiftKey ? 1 : layout.settings.snap) * (e.key === 'ArrowLeft' ? -1 : 1);
      const r = nudge(layout, colId, amount);
      if (r.ok) commit(r.layout, `nudge:${colId}`);
      else if (r.reason) toast(r.reason, 'error');
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      step(e.key === 'ArrowUp' ? -1 : 1);
    } else if (e.key === '[' || e.key === ']') {
      stepUnit(e.key === '[' ? -1 : 1);
    } else if (e.key.toLowerCase() === 'v') {
      setMode((m) => (m === 'plan' ? 'front' : 'plan'));
    } else if (e.key === '+' || e.key === '=') zoomBy(1);
    else if (e.key === '-' || e.key === '_') zoomBy(-1);
    else if (e.key === '0') setZoom(1);
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [keyRef]);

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

  function downloadSkipped() {
    const kept = readSkipped();
    download('shelfvis-skipped-layouts.json', JSON.stringify(kept.length ? kept : st.skipped, null, 2), 'application/json');
  }

  function closeHelp() {
    setModal(null);
    try {
      localStorage.setItem(HELP_KEY, '1');
    } catch {
      /* ignore */
    }
  }

  const errorCount = problems.filter((p) => p.level === 'error').length;
  const shelfErrors = current ? problems.filter((p) => p.level === 'error' && p.shelfId === current.shelf.id).length : 0;
  const free = current ? freeWidth(layout, current.shelf) : 0;
  const miniDrop: MiniDrop | null = dragUI?.where === 'mini' && dragUI.miniShelfId ? { shelfId: dragUI.miniShelfId, ok: !!dragUI.result?.ok } : null;
  const ThemeIcon = theme.mode === 'system' ? Monitor : theme.dark ? Moon : Sun;
  const ghostTarget = dragUI?.miniShelfId ? findShelf(layout, dragUI.miniShelfId) : null;

  return (
    <>
      <div className="app">
        {/* ------------------------------------------------------ top bar */}
        <header className="topbar">
          <div className="brand">
            <img src="/favicon.svg" alt="" width={24} height={24} />
            <span>ShelfVis</span>
          </div>
          <button className="layout-switch" onClick={() => setModal('layouts')} title="Switch, duplicate or rename layouts">
            <span className="layout-switch-name">{layoutName(layout)}</span>
            <ChevronDown size={14} />
          </button>

          <div className="search">
            <Search size={15} className="search-icon" />
            <input
              ref={searchRef}
              type="search"
              placeholder="Find a bin or item…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hits[0]) {
                  select(hits[0].select);
                  setSearchOpen(false);
                  (e.target as HTMLInputElement).blur();
                }
                if (e.key === 'Escape') {
                  setQuery('');
                  (e.target as HTMLInputElement).blur();
                }
              }}
              aria-label="Search bins and items"
            />
            {!query && <kbd className="search-kbd">/</kbd>}
            {searchOpen && query.trim() && (
              <div className="search-pop" role="listbox">
                {hits.length === 0 && <div className="search-empty">Nothing matches “{query}”.</div>}
                {hits.slice(0, 40).map((h) => (
                  <button key={h.key} className="search-hit" onMouseDown={(e) => e.preventDefault()} onClick={() => { select(h.select); setSearchOpen(false); }}>
                    <span className="search-hit-title">{h.title}</span>
                    <span className="search-hit-where">{h.where} · <span className="mono">{h.code}</span></span>
                    {h.snippet && <span className="search-hit-snip">{h.snippet}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="topbar-right">
            <span
              className={'save-state' + (st.saving ? '' : ' bad')}
              title={st.saving ? 'Everything is saved in this browser' : st.stale ? 'Saving is paused: this layout was changed in another tab' : (st.saveError ?? st.bootWarning ?? 'Changes are not being saved')}
            >
              {st.saving ? 'Saved' : 'Not saved'}
            </span>
            <div className="btn-group">
              <button className="btn-icon" onClick={st.undo} disabled={!st.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={17} /></button>
              <button className="btn-icon" onClick={st.redo} disabled={!st.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 size={17} /></button>
            </div>
            <Menu
              label="Setup"
              trigger={<><Settings2 size={16} /> Setup</>}
              items={[
                { label: 'Bin sizes', icon: <Ruler size={15} />, onClick: () => setModal('bins') },
                { label: 'Rack & shelves', icon: <Warehouse size={15} />, onClick: () => setModal('rack') },
                { label: 'Placement rules', icon: <SlidersHorizontal size={15} />, onClick: () => setModal('rules') },
              ]}
            />
            <Menu
              label="Theme"
              trigger={<ThemeIcon size={16} />}
              items={[
                { label: 'System', icon: <Monitor size={15} />, onClick: () => theme.set('system'), checked: theme.mode === 'system' },
                { label: 'Light', icon: <Sun size={15} />, onClick: () => theme.set('light'), checked: theme.mode === 'light' },
                { label: 'Dark', icon: <Moon size={15} />, onClick: () => theme.set('dark'), checked: theme.mode === 'dark' },
              ]}
            />
            <button className="btn-icon" onClick={() => setModal('help')} aria-label="Help" title="Help & shortcuts"><HelpCircle size={18} /></button>
            <button className="btn btn-primary" onClick={() => setModal('export')}><Download size={16} /> Export</button>
          </div>
        </header>

        {(st.stale || st.saveError || st.bootWarning) && (
          <div className="banners" role="status">
            {st.stale && (
              <div className="banner">
                <span>This layout was changed in another tab. Reload to see the latest.</span>
                <button className="btn btn-sm" onClick={() => window.location.reload()}>Reload</button>
              </div>
            )}
            {st.saveError && <div className="banner"><span>{st.saveError}</span></div>}
            {st.bootWarning && (
              <div className="banner">
                <span>{st.bootWarning}</span>
                {st.skipped.length > 0 && <button className="btn btn-sm" onClick={downloadSkipped}>Download skipped data</button>}
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------------ room rail */}
        <aside className="rail">
          <div className="rail-head">
            <span>Room</span>
            {errorCount > 0 && (
              <button className="pill pill-err" onClick={() => pick(null)} title="See problems in the right panel">
                <CircleAlert size={12} /> {errorCount}
              </button>
            )}
          </div>
          <RoomMap layout={layout} theme={theme.draw} currentShelfId={shelfId} errorShelfIds={errorShelfIds} drop={miniDrop} onOpen={goTo} />
          <p className="rail-tip">Click a shelf to open it. Drop a bin on one to send it there.</p>
        </aside>

        {/* ------------------------------------------------------ stage */}
        <main className="stage">
          {current ? (
            <>
              <div className="stage-head">
                <div className="crumbs">
                  <div className="crumb-nav">
                    <button className="btn-icon btn-sm" onClick={() => step(-1)} title="Previous shelf (↑)" aria-label="Previous shelf"><ChevronUp size={17} /></button>
                    <button className="btn-icon btn-sm" onClick={() => step(1)} title="Next shelf (↓)" aria-label="Next shelf"><ChevronDown size={17} /></button>
                  </div>
                  <div>
                    <div className="crumb-unit">{current.unit.name}</div>
                    <h1 className="crumb-shelf">
                      <span className="code-badge">{current.shelf.code}</span> {current.shelf.name}
                    </h1>
                  </div>
                </div>
                <div className="stage-meta">
                  {/* The problem count takes the place of the size chip, so the header never reflows. */}
                  <span className="chip-slot">
                    <span className={'chip-stat' + (shelfErrors > 0 ? ' is-off' : '')} aria-hidden={shelfErrors > 0} title="Width × depth × clear height">
                      {fmt(current.shelf.w)} × {fmt(current.shelf.d)} × {fmt(current.shelf.h)} in
                    </span>
                    <span className={'chip-stat bad' + (shelfErrors > 0 ? '' : ' is-off')} aria-hidden={shelfErrors === 0}
                      title={`This shelf is ${fmt(current.shelf.w)} × ${fmt(current.shelf.d)} × ${fmt(current.shelf.h)} in. See the list in the right panel.`}>
                      <CircleAlert size={13} /> {shelfErrors} problem{shelfErrors === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="chip-stat" title={`Width you can still use on this shelf, after keeping the ${inch(layout.settings.gap)} gap between neighbours`}>{fmt(free)}″ free</span>
                </div>
                <div className="zoom" role="group" aria-label="Zoom">
                  <button className="btn-icon btn-sm" onClick={() => zoomBy(-1)} disabled={zoom === ZOOMS[0]} aria-label="Zoom out" title="Zoom out (−)"><ZoomOut size={15} /></button>
                  <button className="zoom-val" onClick={() => setZoom(1)} title="Fit the shelf to the window (0)">{zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}</button>
                  <button className="btn-icon btn-sm" onClick={() => zoomBy(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} aria-label="Zoom in" title="Zoom in (+)"><ZoomIn size={15} /></button>
                </div>
                <Segmented
                  label="View"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'front', label: 'Front', title: 'Front view only (V)' },
                    { value: 'plan', label: 'Front + top-down', title: 'Front view plus a to-scale top-down view showing depth (V)' },
                  ]}
                />
              </div>
              <ShelfStage
                ref={stageRef}
                layout={layout}
                shelf={current.shelf}
                theme={theme.draw}
                showPlan={mode === 'plan'}
                zoom={zoom}
                selection={selection}
                errorIds={errorIds}
                highlightIds={highlightIds}
                fadedIds={dragUI?.faded ?? EMPTY}
                preview={dragUI?.result && dragUI.where === 'stage' ? { result: dragUI.result, label: dragUI.label, d: dragUI.d } : null}
                onStartDrag={startDrag}
                onSelect={(s) => {
                  blurActive();
                  setSelection(s);
                }}
                onOpen={(s) => {
                  pick(s);
                  setFocusLabel((n) => n + 1);
                }}
              />
            </>
          ) : (
            <div className="stage-empty">No shelves yet. Open <b>Setup → Rack & shelves</b> to add a unit.</div>
          )}
          <Dock
            layout={layout}
            counts={counts}
            selection={selection}
            holdHot={dragUI ? dragUI.where === 'hold' : null}
            onStartDrag={startDrag}
            onAdd={addHere}
            onAddItem={() => setModal('item')}
            onSelect={pick}
          />
        </main>

        {/* ------------------------------------------------------ inspector */}
        <aside className="inspector-pane">
          <Inspector api={api} selection={selection} problems={problems} focusLabel={focusLabel} currentShelfId={shelfId} />
        </aside>
      </div>

      {dragUI && (
        <div className={'drag-ghost ' + (dragUI.result ? (dragUI.result.ok ? 'ok' : 'bad') : '')} style={{ left: dragUI.x + 16, top: dragUI.y + 18 }}>
          <b>{dragUI.label}</b>
          <span>
            {!dragUI.result
              ? 'Drop on the shelf, the room map, or Holding'
              : !dragUI.result.ok
                ? dragUI.result.reason
                : dragUI.where === 'hold'
                  ? 'Put in holding'
                  : dragUI.where === 'mini'
                    ? `Send to ${ghostTarget ? `${ghostTarget.unit.name} › ${ghostTarget.shelf.code}` : 'shelf'} · hold to open`
                    : dragUI.result.mode === 'stack'
                      ? 'Stack it here'
                      : `${fmt(dragUI.result.x ?? 0)}″ from the left`}
          </span>
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind} onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
            {t.kind === 'error' && <CircleAlert size={15} />}
            <span>{t.msg}</span>
          </div>
        ))}
      </div>

      {modal === 'bins' && <BinTypesModal api={api} onClose={() => setModal(null)} confirm={setConfirmSpec} />}
      {modal === 'rack' && <RackModal api={api} onClose={() => setModal(null)} confirm={setConfirmSpec} />}
      {modal === 'rules' && <SettingsModal api={api} onClose={() => setModal(null)} />}
      {modal === 'item' && (
        <ItemModal api={api} shelfId={shelfId} shelfName={current ? shelfLabel(current.unit, current.shelf) : null} onClose={() => setModal(null)} />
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
          onImport={(l, how) => {
            if (how === 'new') {
              st.addLayout(l);
              toast(`Imported "${layoutName(l)}" as a new layout.`);
            } else {
              commit({ ...l, id: layout.id });
              toast(`Replaced with "${layoutName(l)}". Ctrl+Z to undo.`);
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
            toast(`Now editing "${layoutName(l)}".`);
          }}
          onDelete={st.deleteLayout}
          onRename={(name) => commit(touch({ ...layout, name }), 'layout:name')}
          onClose={() => setModal(null)}
          confirm={setConfirmSpec}
        />
      )}
      {modal === 'help' && <HelpModal onClose={closeHelp} />}
      {confirmSpec && <ConfirmModal spec={confirmSpec} onClose={() => setConfirmSpec(null)} />}

      {printScope && <PrintView layout={layout} scope={printScope} />}
    </>
  );
}

const EMPTY = new Set<string>();
const ZOOMS = [1, 1.5, 2, 3];

function isPristine(l: Layout) {
  return l.holding.length === 0 && l.units.every((u) => u.shelves.every((s) => s.columns.length === 0));
}
