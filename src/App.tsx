import {
  ChevronDown, ChevronUp, CircleAlert, Download, HelpCircle, Layers2, Monitor, Moon, PanelLeft, Redo2, Ruler, Search, Settings2, SlidersHorizontal, Sun, Undo2, Warehouse,
  ZoomIn, ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { blurActive } from './app/focus';
import { useDragController } from './app/useDragController';
import { useNavigation } from './app/useNavigation';
import { usePrint } from './app/usePrint';
import { useShortcuts } from './app/useShortcuts';
import { useToasts } from './app/useToasts';
import { useUndoToast } from './app/useUndoToast';
import { helpSeen, hintsSeen, markHelpSeen, markHintSeen, readView, saveView, type Hint } from './app/viewStore';
import { AlignGroup } from './components/AlignGroup';
import { DragGhost } from './components/DragGhost';
import { HoldingBar } from './components/HoldingBar';
import { Inspector, inspects, type Api } from './components/Inspector';
import {
  BinTypesModal, ConfirmModal, ExportModal, HelpModal, ItemModal, LayoutsModal, ProblemList, RackModal, SettingsModal, type ConfirmSpec,
} from './components/Modals';
import { PrintView } from './components/PrintView';
import { Rail, type RailHandle } from './components/Rail';
import type { MiniDrop } from './components/RoomMap';
import { ShelfSettings } from './components/ShelfSettings';
import { ShelfStage, type StageHandle } from './components/ShelfStage';
import { Toasts } from './components/Toasts';
import { Menu } from './components/ui';
import { layoutName } from './model/defaults';
import { search } from './model/io';
import type { LibraryEntry } from './model/library';
import { addBin, addItem, moveToShelf, newItem, removalSummary, removeSelection, touch, type OpResult } from './model/ops';
import {
  countBins, errorColumnIds, findBin, findShelf, fmt, freeWidth, gapNote, problemKey, shelfLabel, structuralProblems, validateLayout,
  type DragPayload,
} from './model/rules';
import { readSkipped } from './model/storage';
import type { Layout, Selection } from './model/types';
import { download } from './render/download';
import { useLatest } from './state/useLatest';
import { useLibrary } from './state/useLibrary';
import { useStore } from './state/useStore';
import { useTheme } from './state/useTheme';

type ModalKind = 'bins' | 'rack' | 'rules' | 'export' | 'item' | 'layouts' | 'help' | null;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export default function App() {
  const st = useStore();
  const theme = useTheme();
  const { layout } = st;
  const nav = useNavigation(layout);
  const { shelfId, selection } = nav;
  /** The depth strip above the front view. Off until asked for. */
  const [depth, setDepth] = useState(() => readView().depth === true);
  /** Below 1280 px the rail (room map, problems, bins to add) is a drawer over the stage: this says whether it is out. */
  const [railOpen, setRailOpen] = useState(false);
  const [hints, setHints] = useState(hintsSeen);
  const learned = useCallback((hint: Hint) => {
    setHints((h) => (h[hint] ? h : { ...h, [hint]: true }));
    markHintSeen(hint);
  }, []);
  const [zoom, setZoom] = useState(1);
  /** The place in the stage header where the stage shows its overview. */
  const [navSlot, setNavSlot] = useState<HTMLElement | null>(null);
  const stageRef = useRef<StageHandle>(null);
  /** Every change of zoom goes through here: the stage first notes what is in the middle, to keep it there. */
  const zoomTo = (next: (z: number) => number) => {
    stageRef.current?.holdCentre();
    setZoom(next);
  };
  const zoomBy = (dir: -1 | 1) => zoomTo((z) => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + dir))] ?? 1);
  const zoomToFit = () => zoomTo(() => 1);
  /** The saved custom items of this browser: the same list whichever layout is open. */
  const custom = useLibrary();
  /** The entry of the Custom library being edited (in the item dialog), if any. */
  const [editing, setEditing] = useState<LibraryEntry | null>(null);
  const [modal, setModal] = useState<ModalKind>(st.layouts.length === 1 && isPristine(layout) && !helpSeen() ? 'help' : null);
  const [confirmSpec, setConfirmSpec] = useState<ConfirmSpec | null>(null);
  const { toasts, toast, dismiss: dismissToast } = useToasts();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const { printScope, print } = usePrint();
  const searchRef = useRef<HTMLInputElement>(null);
  const searchBlur = useRef(0);
  const railRef = useRef<RailHandle>(null);
  // Always the newest layout, including one committed earlier in the same event.
  const layoutRef = useLatest(layout);
  const storeCommit = st.commit;
  const commit = useCallback(
    (l: Layout, key?: string) => {
      layoutRef.current = l;
      storeCommit(l, key);
    },
    [layoutRef, storeCommit],
  );

  // Undo and redo go through here, so the view can follow a change that is not on the shelf in view.
  const steps = useLatest({ undo: st.undoTarget, redo: st.redoTarget });
  const { undo: storeUndo, redo: storeRedo } = st;
  const { afterHistory } = nav;
  const history = useCallback(
    (dir: 'undo' | 'redo') => {
      const target = steps.current[dir];
      if (!target) return;
      const before = layoutRef.current;
      layoutRef.current = target;
      if (dir === 'undo') storeUndo();
      else storeRedo();
      const said = afterHistory(before, target, dir === 'undo' ? 'Undone' : 'Redone');
      if (said) toast(said);
    },
    [steps, layoutRef, storeUndo, storeRedo, afterHistory, toast],
  );
  const undo = useCallback(() => history('undo'), [history]);
  const redo = useCallback(() => history('redo'), [history]);
  /** Say what was just removed, with a button that takes it back. Call it in the event that commits the change. */
  const offerUndo = useUndoToast(layout, toast, dismissToast, undo);

  const current = shelfId ? findShelf(layout, shelfId) : null;

  useEffect(() => saveView({ shelfId, depth }), [shelfId, depth]);

  const problems = useMemo(() => validateLayout(layout), [layout]);
  const errorIds = useMemo(() => errorColumnIds(problems), [problems]);
  const errorShelfIds = useMemo(() => new Set(problems.filter((p) => p.level === 'error' && p.shelfId).map((p) => p.shelfId!)), [problems]);
  const hits = useMemo(() => search(layout, query), [layout, query]);
  const highlightIds = useMemo(() => new Set(hits.map((h) => (h.select.kind === 'bin' ? h.select.binId : h.select.columnId))), [hits]);
  const counts = useMemo(() => countBins(layout), [layout]);

  function run(r: OpResult, okMsg?: string) {
    if (!r.ok) {
      if (r.reason) toast(r.reason, 'error');
      return;
    }
    commit(r.layout);
    // Whatever an operation produced is shown: the view follows it to its shelf.
    if (r.select !== undefined) nav.reveal(r.select, r.layout);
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

  /**
   * Commit a move (a drop, or "Move to…") and settle the view, the same way however it was made:
   * the view stays where it is, and a thing sent to another shelf is announced with a way to follow it.
   * Returns true if it went to another shelf.
   */
  function land(r: OpResult, target: string | null, isNew = false): boolean {
    commit(r.layout);
    if (isNew) learned('tray');
    const move = { shelfId: target, select: r.select };
    const away = nav.afterMove(move);
    if (away) {
      const f = target ? findShelf(r.layout, target) : null;
      toast(`${isNew ? 'Added' : 'Moved'} to ${f ? shelfLabel(f.unit, f.shelf) : 'that shelf'}`, 'info', { label: 'Go there', run: () => nav.goThere(move) });
    }
    return away;
  }

  function moveTo(payload: DragPayload, target: string) {
    const r = moveToShelf(layoutRef.current, payload, target);
    if (!r.ok) return void toast(r.reason ?? 'That won’t fit there.', 'error');
    land(r, target);
  }

  function remove(sel: Selection) {
    const from = layoutRef.current;
    const r = removeSelection(from, sel);
    if (!r.ok) return;
    run(r);
    offerUndo(`Deleted ${removalSummary(from, sel)}`);
  }

  function commitUndoable(next: Layout, msg: string) {
    if (next === layoutRef.current) return;
    commit(next);
    offerUndo(msg);
  }

  const api: Api = { layout, commit, commitChecked, commitUndoable, run, moveTo, remove, select: nav.reveal, toast, custom };

  // A drag out of the rail has to reach the stage: where the rail is a drawer over it, the drawer gets out of the way.
  const { drag: dragUI, startDrag } = useDragController({ layoutRef, stageRef, land, toast, nav, onLeaveRail: () => setRailOpen(false) });

  function addHere(typeId: string) {
    if (!shelfId) return;
    blurActive(true);
    // Stack first: on the selected stack if it can take one more of these.
    const r = addBin(layoutRef.current, typeId, shelfId, columnOf(layoutRef.current, selection));
    if (!r.ok) return toast(r.reason ?? 'No room here.', 'error');
    run(r);
    learned('tray');
    nav.focusLabel();
  }

  /** A click on a saved custom item: one more of it on the shelf in view (on the floor: items never stack), ready to be named. */
  function placeCustom(entry: LibraryEntry) {
    blurActive(true);
    const { label, w, d, h, color } = entry;
    const r = addItem(layoutRef.current, newItem({ label, w, d, h, color }), shelfId);
    if (!r.ok) return toast(r.reason ?? 'No room here.', 'error');
    run(r, shelfId ? undefined : `"${label}" is in the holding area. Drag it onto a shelf.`);
    nav.focusLabel();
  }

  /** Deleting a saved item is not a change to the layout, so it has its own Undo, on the message that says it is gone. */
  function deleteCustom(entry: LibraryEntry) {
    const at = custom.remove(entry.id);
    if (at < 0) return;
    toast(`Deleted "${entry.label}" from Custom. The ones already placed stay.`, 'info', { label: 'Undo', run: () => custom.restore(entry, at) });
  }

  const { openShelf } = nav;
  const openFromMap = useCallback(
    (id: string) => {
      openShelf(id);
      learned('map');
      setRailOpen(false);
    },
    [openShelf, learned],
  );

  function showProblems() {
    setRailOpen(true);
    railRef.current?.showProblems();
  }

  useShortcuts({
    suspended: !!(modal || confirmSpec || dragUI),
    layout,
    selection,
    nav,
    run,
    remove,
    commit,
    toast,
    undo,
    redo,
    focusSearch: () => searchRef.current?.focus(),
    toggleView: () => setDepth((d) => !d),
    zoomBy,
    zoomToFit,
  });

  function downloadSkipped() {
    const kept = readSkipped();
    download('shelfvis-skipped-layouts.json', JSON.stringify(kept.length ? kept : st.skipped, null, 2), 'application/json');
  }

  function closeHelp() {
    setModal(null);
    markHelpSeen();
  }

  const shelfErrors = current ? problems.filter((p) => p.level === 'error' && p.shelfId === current.shelf.id).length : 0;
  const free = current ? freeWidth(layout, current.shelf) : 0;
  const miniShelf = dragUI?.where === 'mini' ? dragUI.miniShelfId : null;
  const miniOk = !!dragUI?.result?.ok;
  const miniDrop = useMemo<MiniDrop | null>(() => (miniShelf ? { shelfId: miniShelf, ok: miniOk } : null), [miniShelf, miniOk]);
  /** The inspector is a drawer over the right edge of the stage, there only while something is selected. */
  const panelOpen = inspects(layout, selection);
  const paneRef = useRef<HTMLElement>(null);
  // It can open right under the pointer (the click that selected a bin there). For a moment it lets
  // presses through, so the second press of a double-click still reaches the shelf beneath it.
  useEffect(() => {
    const el = paneRef.current;
    if (!panelOpen || !el) return;
    el.dataset.opening = '';
    const t = window.setTimeout(() => delete el.dataset.opening, 450);
    return () => {
      clearTimeout(t);
      delete el.dataset.opening;
    };
  }, [panelOpen]);
  const ThemeIcon = theme.mode === 'system' ? Monitor : theme.dark ? Moon : Sun;

  return (
    <>
      <div className={'app' + (railOpen ? ' rail-open' : '')}>
        {/* ------------------------------------------------------ top bar */}
        <header className="topbar">
          <button className={'btn-icon rail-toggle' + (railOpen ? ' on' : '')} onClick={() => setRailOpen((o) => !o)} aria-label="Room map" aria-expanded={railOpen} title="Room map, problems, and bins to add">
            <PanelLeft size={18} />
          </button>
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
              onFocus={() => {
                // Coming straight back cancels the close that leaving had scheduled.
                clearTimeout(searchBlur.current);
                setSearchOpen(true);
              }}
              onBlur={() => {
                searchBlur.current = window.setTimeout(() => setSearchOpen(false), 150);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hits[0]) {
                  nav.reveal(hits[0].select);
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
                  <button key={h.key} className="search-hit" onMouseDown={(e) => e.preventDefault()} onClick={() => { nav.reveal(h.select); setSearchOpen(false); }}>
                    <span className="search-hit-title">{h.title}</span>
                    <span className="search-hit-where">{h.id && <><b className="mono search-hit-id">{h.id}</b> · </>}{h.where} · <span className="mono">{h.code}</span></span>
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
              <button className="btn-icon" onClick={undo} disabled={!st.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={17} /></button>
              <button className="btn-icon" onClick={redo} disabled={!st.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 size={17} /></button>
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
        <Rail ref={railRef} layout={layout} theme={theme.draw} currentShelfId={shelfId} problems={problems} errorShelfIds={errorShelfIds} counts={counts}
          drop={miniDrop} tip={!hints.map} addHint={!hints.tray} onOpen={openFromMap} onSelect={nav.reveal}
          onStartDrag={startDrag} onAdd={addHere}
          custom={custom.entries} onPlaceCustom={placeCustom} onNewCustom={() => setModal('item')} onEditCustom={setEditing} onDeleteCustom={deleteCustom} />

        {/* ------------------------------------------------------ stage */}
        <main className="stage">
          {current && (
            <div className="stage-head">
              <div className="crumbs">
                <div className="crumb-nav">
                  <button className="btn-icon btn-sm" onClick={() => nav.step(-1)} title="Previous shelf (↑)" aria-label="Previous shelf"><ChevronUp size={17} /></button>
                  <button className="btn-icon btn-sm" onClick={() => nav.step(1)} title="Next shelf (↓)" aria-label="Next shelf"><ChevronDown size={17} /></button>
                </div>
                <div className="crumb-text">
                  <div className="crumb-unit">{current.unit.name}</div>
                  <h1 className="crumb-shelf">
                    <span className="code-badge">{current.shelf.code}</span> <span className="crumb-name">{current.shelf.name}</span>
                  </h1>
                </div>
              </div>
              <div className="stage-meta">
                <ShelfSettings api={api} shelf={current.shelf} />
                <span className="chip-stat" title={`Width you can still use on this shelf${gapNote(layout)}`}>{fmt(free)}″ free</span>
                {shelfErrors > 0 && (
                  <button className="chip-stat chip-btn bad" onClick={showProblems} title="Show the problems">
                    <CircleAlert size={13} /> {shelfErrors} problem{shelfErrors === 1 ? '' : 's'}
                  </button>
                )}
              </div>
              {/* The stage puts its overview here while the drawing is larger than the window. */}
              <div className="stage-nav" ref={setNavSlot} />
              <AlignGroup api={api} shelf={current.shelf} />
              <button className={'btn-toggle' + (depth ? ' on' : '')} aria-pressed={depth} onClick={() => setDepth((d) => !d)}
                title="Show how deep each thing reaches, in a strip above the shelf (V)">
                <Layers2 size={15} /> Depth
              </button>
              <div className="zoom" role="group" aria-label="Zoom">
                <button className="btn-icon btn-sm" onClick={() => zoomBy(-1)} disabled={zoom === ZOOMS[0]} aria-label="Zoom out" title="Zoom out (−)"><ZoomOut size={15} /></button>
                <button className="zoom-val" onClick={zoomToFit} title="Fit the shelf to the window (0)">{zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}</button>
                <button className="btn-icon btn-sm" onClick={() => zoomBy(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} aria-label="Zoom in" title="Zoom in (+)"><ZoomIn size={15} /></button>
              </div>
            </div>
          )}
          <div className={'stage-body' + (panelOpen ? ' has-panel' : '')}>
            {current ? (
              <ShelfStage
                ref={stageRef}
                layout={layout}
                shelf={current.shelf}
                theme={theme.draw}
                showDepth={depth}
                panel={panelOpen}
                zoom={zoom}
                navSlot={navSlot}
                selection={selection}
                errorIds={errorIds}
                highlightIds={highlightIds}
                fadedIds={dragUI?.faded ?? EMPTY}
                preview={dragUI?.result && dragUI.where === 'stage' ? { result: dragUI.result, label: dragUI.label, d: dragUI.d } : null}
                onStartDrag={startDrag}
                onSelect={(s) => {
                  // The stage never takes focus, so a click on it clears focus from anything, not just fields.
                  blurActive();
                  nav.pick(s);
                }}
                onOpen={(s) => {
                  nav.pick(s);
                  nav.focusLabel();
                }}
              />
            ) : (
              <div className="stage-empty">No shelves yet. Open <b>Setup → Rack & shelves</b> to add a unit.</div>
            )}
            <HoldingBar layout={layout} selection={selection} holdHot={dragUI ? dragUI.where === 'hold' : null} onStartDrag={startDrag} onSelect={nav.pick} />
            {/* Always mounted (a request to focus the label must not be replayed each time it opens), shown only with a selection. */}
            <aside className="inspector-pane" aria-label="Selected" hidden={!panelOpen} ref={paneRef}>
              <Inspector api={api} selection={selection} focusLabel={nav.labelFocus} />
            </aside>
          </div>
        </main>
      </div>

      {dragUI && <DragGhost drag={dragUI} layout={layout} />}

      <Toasts toasts={toasts} onDismiss={dismissToast} />

      {modal === 'bins' && <BinTypesModal api={api} onClose={() => setModal(null)} confirm={setConfirmSpec} />}
      {modal === 'rack' && <RackModal api={api} onClose={() => setModal(null)} confirm={setConfirmSpec} />}
      {modal === 'rules' && <SettingsModal api={api} onClose={() => setModal(null)} />}
      {modal === 'item' && (
        <ItemModal api={api} shelfId={shelfId} shelfName={current ? shelfLabel(current.unit, current.shelf) : null} onClose={() => setModal(null)} />
      )}
      {editing && <ItemModal api={api} shelfId={null} shelfName={null} edit={editing} onClose={() => setEditing(null)} />}
      {modal === 'export' && (
        <ExportModal
          api={api}
          problems={problems}
          onClose={() => setModal(null)}
          onPrint={(scope) => {
            setModal(null);
            print(scope);
          }}
          onImport={(l, how, library) => {
            // Saved custom items in the file join the ones here (those already here are not doubled).
            const added = custom.merge(library);
            const also = added ? ` ${plural(added, 'saved item')} added to Custom.` : '';
            if (how === 'new') {
              st.addLayout(l);
              toast(`Imported "${layoutName(l)}" as a new layout.${also}`);
            } else {
              commitUndoable({ ...l, id: layout.id }, `Replaced with "${layoutName(l)}"`);
              if (also) toast(also.trim());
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

/** The stack or item column a selection is (in). */
function columnOf(layout: Layout, sel: Selection): string | null {
  if (sel?.kind === 'column') return sel.columnId;
  if (sel?.kind === 'bin') return findBin(layout, sel.binId)?.ref.column.id ?? null;
  return null;
}

function isPristine(l: Layout) {
  return l.holding.length === 0 && l.units.every((u) => u.shelves.every((s) => s.columns.length === 0));
}
