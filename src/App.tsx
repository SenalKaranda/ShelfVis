import {
  ChevronDown, ChevronUp, CircleAlert, Download, HelpCircle, Layers2, Monitor, Moon, PanelLeft, Redo2, RotateCcw, Ruler, Search, Settings2, SlidersHorizontal, Sun, Undo2,
  Warehouse, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { blurActive } from './app/focus';
import { requestPersistence } from './app/persistence';
import { useDragController } from './app/useDragController';
import { useNavigation } from './app/useNavigation';
import { usePrint } from './app/usePrint';
import { useShortcuts } from './app/useShortcuts';
import { useToasts } from './app/useToasts';
import { useUndoToast } from './app/useUndoToast';
import { hintsSeen, markHintSeen, readView, saveView, type Hint } from './app/viewStore';
import { AlignGroup } from './components/AlignGroup';
import { BackupNudge } from './components/BackupNudge';
import { DragGhost } from './components/DragGhost';
import { HoldingBar } from './components/HoldingBar';
import { Inspector, inspects, type Api } from './components/Inspector';
import {
  BinTypesModal, ConfirmModal, ExportModal, HelpModal, ItemModal, LayoutsModal, ProblemList, RackModal, SettingsModal, type ConfirmSpec,
} from './components/Modals';
import { PrintView } from './components/PrintView';
import { Rail, type RailHandle } from './components/Rail';
import { SetupScreen } from './components/SetupScreen';
import type { MiniDrop } from './components/RoomMap';
import { ShelfSettings } from './components/ShelfSettings';
import { ShelfStage, type StageHandle } from './components/ShelfStage';
import { Toasts } from './components/Toasts';
import { Menu } from './components/ui';
import { addFromBackup, exportBackup, replaceWithBackup, type ImportFile, type ParsedBackup, type Preferences } from './model/backup';
import { DEFAULT_LAYOUT_NAME, layoutName } from './model/defaults';
import { search } from './model/io';
import type { LibraryEntry } from './model/library';
import { addBin, addItem, moveToShelf, newItem, removalSummary, removeSelection, touch, type OpResult } from './model/ops';
import {
  countBins, errorColumnIds, findBin, findShelf, fmt, freeWidth, gapNote, problemKey, shelfLabel, structuralProblems, validateLayout,
  type DragPayload,
} from './model/rules';
import { freeName, ownerRoom } from './model/setup';
import { readSkipped } from './model/storage';
import type { Layout, Selection } from './model/types';
import { download, stamp } from './render/download';
import { useBackupState } from './state/useBackupState';
import { useLatest } from './state/useLatest';
import { useLibrary } from './state/useLibrary';
import { useStore } from './state/useStore';
import { useTheme } from './state/useTheme';

type ModalKind = 'bins' | 'rack' | 'rules' | 'export' | 'item' | 'layouts' | 'help' | null;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export default function App() {
  /** The setup was completed in this visit (this page load): the backup reminder waits for the next one. */
  const [setupThisVisit, setSetupThisVisit] = useState(false);
  const backup = useBackupState(setupThisVisit);
  const st = useStore(backup.changed);
  /**
   * The setup, when it is showing. 'first': nothing has ever been saved here, so it is the whole
   * page until it is finished. 'again': asked for from the Setup menu, over the app, and closable.
   */
  const [setup, setSetup] = useState<'first' | 'again' | null>(st.firstRun ? 'first' : null);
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
  const custom = useLibrary(backup.changed);
  /** The entry of the Custom library being edited (in the item dialog), if any. */
  const [editing, setEditing] = useState<LibraryEntry | null>(null);
  const [modal, setModal] = useState<ModalKind>(null);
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
    suspended: !!(modal || confirmSpec || dragUI || setup),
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

  // ------------------------------------------------------------------ backups
  const preferences = (): Preferences => ({ theme: theme.mode, view: { shelfId, depth } });

  /** Download everything as one file, and note that it was done. Returns the name of the file. */
  function fullBackup(beforeImport = false): string {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const name = beforeImport ? `shelfvis-before-import-${stamp()}-${time}.json` : `shelfvis-backup-${stamp()}.json`;
    download(name, exportBackup(st.store, custom.entries, preferences(), now), 'application/json');
    backup.backedUp();
    return name;
  }

  function backupNow() {
    toast(`Backup downloaded: ${fullBackup()}. Keep it somewhere safe.`);
  }

  /** Theme and view as a backup had them. The shelf is opened if the layout now open has it. */
  function applyPreferences(prefs: Preferences | null) {
    if (!prefs) return;
    theme.set(prefs.theme);
    setDepth(prefs.view.depth);
    if (prefs.view.shelfId) nav.openShelf(prefs.view.shelfId);
  }

  function importBackup(file: ParsedBackup, how: 'replace' | 'add') {
    const n = plural(file.layouts.length, 'layout');
    if (how === 'replace') {
      // What is here now is downloaded first, so "replace" can always be taken back.
      const copy = fullBackup(true);
      st.replaceStore(replaceWithBackup(file));
      custom.replace(file.library);
      applyPreferences(file.preferences);
      toast(`Replaced everything with the backup (${n}). What was here before is in ${copy}.`);
      return;
    }
    const { store, added } = addFromBackup(st.store, file);
    st.replaceStore(store);
    const items = custom.merge(file.library);
    const shown = added.find((l) => l.id === store.activeId) ?? added[0];
    toast(`Added ${n}${items ? ` and ${plural(items, 'saved item')}` : ''}. Now showing "${layoutName(shown)}".`);
  }

  // ------------------------------------------------------------------ setup
  /** The first-run setup is over: from here on this is an ordinary visit, except that the backup reminder waits for the next one. */
  function leaveFirstRun() {
    setSetupThisVisit(true);
    setSetup(null);
    // Ask the browser to keep this site's data. It may say no; nothing waits for the answer.
    void requestPersistence();
  }

  /** A room was made: by the setup, or by the developer's shortcut. On a first visit it is the room; later it is one more layout. */
  function roomMade(room: Layout) {
    if (setup === 'first') {
      st.replaceStore({ activeId: room.id, layouts: [room] });
      leaveFirstRun();
      // One message instead of a second wall of text: the help is a click away, here and under the ? button.
      const then = room.binTypes.length ? 'Click a size under Add to place a bin.' : 'Add your bins in Setup → Bin sizes.';
      toast(`Your room is ready. ${then} The ? button explains the rest.`, 'info', { label: 'How it works', run: () => setModal('help') });
      return;
    }
    st.addLayout(room);
    setSetup(null);
    void requestPersistence();
    toast(`Now editing "${layoutName(room)}". "${layoutName(layout)}" is still there, under its name in the top bar.`);
  }

  /** A first visit that starts from a file instead of the setup: a full backup puts everything back, a single layout becomes the room. */
  function restoreFirst(file: ImportFile) {
    if (file.kind === 'backup') {
      st.replaceStore(replaceWithBackup(file.backup), { fromBackup: true });
      custom.replace(file.backup.library);
      applyPreferences(file.backup.preferences);
      // What is here is exactly what that file has: it is the last backup.
      backup.restored(file.backup.exportedAt);
      toast(`Restored ${plural(file.backup.layouts.length, 'layout')} from your backup.`);
    } else {
      st.replaceStore({ activeId: file.layout.id, layouts: [file.layout] });
      custom.merge(file.library);
      toast(`Restored "${layoutName(file.layout)}".`);
    }
    leaveFirstRun();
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
  const notSaved = st.saveError ?? custom.saveError;

  // A first visit: the setup is the whole page. There is no room to show behind it yet.
  if (setup === 'first') {
    return (
      <>
        <SetupScreen mode="first" layouts={[]} onFinish={roomMade} onDevSkip={() => roomMade(ownerRoom())} onRestore={restoreFirst} />
        <Toasts toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <div className={'app' + (railOpen ? ' rail-open' : '')} inert={setup !== null}>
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
              className={'save-state' + (st.saving && !notSaved ? '' : ' bad')}
              title={st.saving && !notSaved ? 'Everything is saved in this browser' : st.stale ? 'Saving is paused: this layout was changed in another tab' : (notSaved ?? st.bootWarning ?? 'Changes are not being saved')}
            >
              {st.saving && !notSaved ? 'Saved' : 'Not saved'}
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
                { label: 'Run setup again…', icon: <RotateCcw size={15} />, onClick: () => setSetup('again') },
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
            {backup.reminder.show && !dragUI && <BackupNudge reminder={backup.reminder} onBackup={backupNow} onDismiss={backup.dismiss} />}
            <button className="btn btn-primary" onClick={() => setModal('export')}><Download size={16} /> Export</button>
          </div>
        </header>

        {(st.stale || notSaved || st.bootWarning) && (
          <div className="banners" role="status">
            {st.stale && (
              <div className="banner">
                <span>This layout was changed in another tab. Reload to see the latest.</span>
                <button className="btn btn-sm" onClick={() => window.location.reload()}>Reload</button>
              </div>
            )}
            {st.saveError && <div className="banner"><span>{st.saveError}</span></div>}
            {custom.saveError && <div className="banner"><span>{custom.saveError}</span></div>}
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
          backup={backup}
          layoutCount={st.layouts.length}
          onFullBackup={backupNow}
          onImportBackup={importBackup}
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
      {modal === 'help' && <HelpModal onClose={() => setModal(null)} />}
      {confirmSpec && <ConfirmModal spec={confirmSpec} onClose={() => setConfirmSpec(null)} />}

      {setup === 'again' && (
        <SetupScreen mode="again" layouts={st.layouts} current={layout} onFinish={roomMade} onClose={() => setSetup(null)}
          onDevSkip={() => roomMade(ownerRoom(freeName(DEFAULT_LAYOUT_NAME, st.layouts)))} />
      )}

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
