import {
  ChevronDown, ChevronUp, CircleAlert, Download, HelpCircle, Layers2, Monitor, Moon, PanelLeft, Redo2, RotateCcw, Ruler, Search, Settings2, SlidersHorizontal, Sun, Undo2,
  Warehouse, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
import { Inspector, inspects, type Api, type BinsApi, type SavedApi } from './components/Inspector';
import {
  BinSizeModal, BinsModal, ConfirmModal, ExportModal, HelpModal, ItemModal, LayoutsModal, ProblemList, RackModal, SettingsModal, type ConfirmSpec,
} from './components/Modals';
import { PhoneNotice } from './components/PhoneNotice';
import { PrintView } from './components/PrintView';
import { Rail, type RailHandle } from './components/Rail';
import { SetupScreen } from './components/SetupScreen';
import type { MiniDrop } from './components/RoomMap';
import { ShelfSettings } from './components/ShelfSettings';
import { ShelfStage, type StageHandle } from './components/ShelfStage';
import { Toasts } from './components/Toasts';
import { Menu, UnitSwitch } from './components/ui';
import { addFromBackup, exportBackup, parseCollapsed, replaceWithBackup, takeLayout, type ImportFile, type ParsedBackup, type Preferences } from './model/backup';
import { addSize, adoptTypes, binTypes, binUsage, usedTypes, type BinRegistry, type MyBin } from './model/bins';
import { layoutName } from './model/defaults';
import { search } from './model/io';
import { updateEntry, type LibraryEntry, type Saved } from './model/library';
import { copyIds, copyUsage, relink, remapLinks, setLink, syncLinks } from './model/links';
import { addBin, addItem, changeOrTakeOff, clearTops, markNoTop, moveToShelf, newItem, removalSummary, removeSelection, restoreTops, slideDepth, touch, type OpResult, type TakenOff } from './model/ops';
import {
  binCalled, countBins, errorColumnIds, findBin, findColumn, findItem, findShelf, findThing, freeNote, freeWidth, problemKey, shelfLabel, structuralProblems, thingName, turnedToFit, turnToFit, validateLayout,
  type DragPayload,
} from './model/rules';
import { len, setUnits, type Units } from './model/units';
import type { CatalogLine } from './model/catalog';
import { sized } from './model/sized';
import { clearNotice, loadEverything, originalAsBackup, readNotice, readSkipped, type BinsNotice } from './model/storage';
import type { CustomItem, Layout, Selection, SizedLayout } from './model/types';
import { download, stamp } from './render/download';
import { useBackupState } from './state/useBackupState';
import { useBins } from './state/useBins';
import { useLatest } from './state/useLatest';
import { useLibrary } from './state/useLibrary';
import { usePhone } from './state/usePhone';
import { useStore } from './state/useStore';
import { flushSync } from 'react-dom';
import { useTheme } from './state/useTheme';
import { useUnits } from './state/useUnits';

type ModalKind = 'bins' | 'bin' | 'rack' | 'rules' | 'export' | 'item' | 'layouts' | 'help' | null;

/** What is wrong (not merely worth knowing) in a layout, with these bin sizes. */
const errorsOf = (l: Layout, types: ReturnType<typeof binTypes>) => validateLayout(sized(l, types)).filter((p) => p.level === 'error');
const copyWord = (n: number) => (n === 1 ? '1 copy' : `${n} copies`);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The advice under the problems a change would make: a size is re-measured, a rule is chosen. */
const applyAnyway = (what: string) =>
  /shelf|tier|open top/.test(what)
    ? 'Apply it anyway? Do this if you re-measured and the new number is the real one. The problems stay outlined in red until you move things.'
    : what === 'the stacking rule'
      ? 'Apply it anyway? Nothing is moved: each of these stays outlined in red until you take it apart, or change the rule back.'
      : 'Apply it anyway? Nothing is moved: the problems stay outlined in red until you move things, or change this back.';

export default function App() {
  /** The setup was completed in this visit (this page load): the backup reminder waits for the next one. */
  const [setupThisVisit, setSetupThisVisit] = useState(false);
  const backup = useBackupState(setupThisVisit);
  const { toasts, toast, dismiss: dismissToast } = useToasts();
  /** What this browser had saved when the page loaded: read once, and brought up to date if it was from an older version. */
  const [boot] = useState(loadEverything);
  /** The bin sizes: the built-in catalog and Custom bins, the same for every layout. */
  const bins = useBins(boot, backup.changed, () => toast('Your bins were changed in another tab at the same moment. This tab now shows that change; yours was not applied.', 'error'));
  const st = useStore(boot, bins.types, backup.changed);
  /**
   * The setup, when it is showing. 'first': nothing has ever been saved here, so it is the whole
   * page until it is finished. 'again': asked for from the Setup menu, over the app, and closable.
   */
  const [setup, setSetup] = useState<'first' | 'again' | null>(st.firstRun ? 'first' : null);
  const theme = useTheme();
  /** Inches or centimetres, for the whole app. Reading it here redraws everything when it changes. */
  const units = useUnits();
  const { layout } = st;
  const nav = useNavigation(layout);
  const { shelfId, selection } = nav;
  /**
   * The plan (the shelf seen from above) over the front view. Off until asked for, or until
   * something is first moved front to back: then it opens by itself, once, to show where that went.
   */
  const [depth, setDepth] = useState(() => readView().depth);
  /** Which built-in lines ADD shows: a preference of this browser, whichever layout is open. */
  const [addGroups, setAddGroups] = useState(() => readView().add);
  /** The lines whose heading under ADD is folded away: kept with the checklist, and backed up with it. */
  const [collapsed, setCollapsed] = useState(() => readView().collapsed);
  /** What happened to the sizes of layouts saved by an older version: shown until it is dismissed. */
  const [binsNotice, setBinsNotice] = useState(readNotice);
  /** Below 1280 px the rail (room map, problems, bins to add) is a drawer over the stage: this says whether it is out. */
  const [railOpen, setRailOpen] = useState(false);
  const [hints, setHints] = useState(hintsSeen);
  const learned = useCallback((hint: Hint) => {
    setHints((h) => (h[hint] ? h : { ...h, [hint]: true }));
    markHintSeen(hint);
  }, []);
  /** On a phone, until "Continue anyway": the notice that this is made for a larger screen. */
  const phone = usePhone();
  const phoneNotice = phone && !hints.phone ? <PhoneNotice onDismiss={() => learned('phone')} /> : null;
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
  // Copies follow their saved items: whenever the library or the layouts change (here, in another tab, by a file, by an undo),
  // every copy is made to say what its saved item says, in every layout and in what undo and redo would bring back.
  // It is no undo step, and where nothing differs nothing happens.
  const { rewrite } = st;
  useEffect(() => {
    if (!custom.readable) return;
    const library = custom.entries;
    // What another tab changed, that tab saves: this one only shows it.
    rewrite((l) => syncLinks(l, library), library === custom.theirs);
  }, [custom.entries, custom.readable, custom.theirs, st.store, rewrite]);
  /** The entry of the Custom library being edited (in the item dialog), if any. */
  const [editing, setEditing] = useState<LibraryEntry | null>(null);
  const [modal, setModal] = useState<ModalKind>(null);
  /** The size Setup → Bins opens on, when it was opened from that size's card under CUSTOM. */
  const [binsFocus, setBinsFocus] = useState<string | null>(null);
  const [confirmSpec, setConfirmSpec] = useState<ConfirmSpec | null>(null);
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
    (l: SizedLayout, key?: string) => {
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

  useEffect(() => saveView({ shelfId, depth, add: addGroups, collapsed, units }), [shelfId, depth, addGroups, collapsed, units]);

  const problems = useMemo(() => problemsIn(layout, units), [layout, units]);
  const errorIds = useMemo(() => errorColumnIds(problems), [problems]);
  const errorShelfIds = useMemo(() => new Set(problems.filter((p) => p.level === 'error' && p.shelfId).map((p) => p.shelfId!)), [problems]);
  const hits = useMemo(() => search(layout, query), [layout, query]);
  const highlightIds = useMemo(() => new Set(hits.map((h) => (h.select.kind === 'bin' ? h.select.binId : h.select.kind === 'item' ? h.select.itemId : h.select.columnId))), [hits]);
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

  function commitChecked(next: SizedLayout, what: string, key?: string) {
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
          <p>{applyAnyway(what)}</p>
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
  function land(r: OpResult, target: string | null, isNew = false) {
    commit(r.layout);
    if (isNew) learned('tray');
    const move = { shelfId: target, select: r.select };
    const away = nav.afterMove(move);
    if (away) {
      const f = target ? findShelf(r.layout, target) : null;
      toast(`${isNew ? 'Added' : 'Moved'} to ${f ? shelfLabel(f.unit, f.shelf) : 'that shelf'}`, 'info', { label: 'Go there', run: () => nav.goThere(move) });
    }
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

  function commitUndoable(next: SizedLayout, msg: string) {
    if (next === layoutRef.current) return;
    commit(next);
    offerUndo(msg);
  }

  // ------------------------------------------------------------------ bins
  /**
   * Change the registry from what it is right now. If another tab changed it at the same moment,
   * the change is made again on top of what that tab saved. Returns false if it still did not go in.
   */
  function changeBins(change: (reg: BinRegistry) => BinRegistry): boolean {
    return bins.put(change(bins.current())) || bins.put(change(bins.current()));
  }

  /** A size was changed: every layout that has bins of it is looked at first, and the change is asked about if things stop fitting. */
  function resizeBins(next: BinRegistry, what: string) {
    const was = binTypes(bins.current());
    const now = binTypes(next);
    // Sizes that make no physical sense are refused outright (unless they were already like that).
    const nonsense = new Set(structuralProblems(sized(layout, was)));
    const refused = structuralProblems(sized(layout, now)).find((m) => !nonsense.has(m));
    if (refused) return toast(refused, 'error');
    const added = st.layouts.flatMap((l) => {
      const before = new Set(errorsOf(l, was).map(problemKey));
      const fresh = errorsOf(l, now).filter((p) => !before.has(problemKey(p)));
      return fresh.length ? [{ name: layoutName(l), problems: fresh }] : [];
    });
    if (!added.length) return void bins.put(next);
    const count = added.reduce((n, a) => n + a.problems.length, 0);
    setConfirmSpec({
      title: `Changing ${what} creates ${plural(count, 'problem')}`,
      body: (
        <>
          <p>This size is the same in every layout. With the change, some things no longer physically fit:</p>
          {added.map((a) => (
            <div key={a.name}>
              {st.layouts.length > 1 && <p className="problems-where">In “{a.name}”:</p>}
              <ProblemList problems={a.problems} />
            </div>
          ))}
          <p>Apply it anyway? Do this if you re-measured and the new number is the real one. The problems stay outlined in red until you move things.</p>
        </>
      ),
      confirm: 'Apply anyway',
      onConfirm: () => void bins.put(next),
    });
  }

  /** Just say something, in a dialog with one button. */
  function tell(title: string, body: ReactNode) {
    setConfirmSpec({ title, body, confirm: 'OK', notice: true, onConfirm: () => {} });
  }

  /** Delete one of the Custom bins. Never while bins of that size are in any layout: those could not be drawn or counted any more. */
  function deleteBin(id: string) {
    const bin = bins.current().mine.find((m) => m.id === id);
    if (!bin) return;
    if (st.stale) {
      return tell(`${bin.code} was not deleted`, <p>Your layouts were changed in another tab, so this tab cannot tell whether {bin.code} is in use. Reload, then delete it.</p>);
    }
    const usage = binUsage(st.layouts, id);
    if (usage.length) {
      const total = usage.reduce((n, u) => n + u.bins, 0);
      return tell(`${bin.code} is in use`, (
        <>
          <p>{plural(total, 'bin')} of this size {total === 1 ? 'is' : 'are'} in your layouts:</p>
          <ul className="usage copies-where">
            {usage.map((u) => <li key={u.name}>“{u.name}”: {plural(u.bins, 'bin')}</li>)}
          </ul>
          <p>Nothing was deleted. Delete or replace those bins first (search for <b>{bin.code}</b> to find them), then delete the size.</p>
        </>
      ));
    }
    if (bins.remove(id)) toast(`Deleted ${bin.code} from Custom bins.`, 'info', { label: 'Undo', run: () => void bins.restore(id) });
  }

  // A size that went away while bins of it are (again) in a layout: undo brought them back, or another
  // tab deleted the size while this one was using it. The size is put back, so they can be drawn.
  const { restore: restoreBin, types: allTypes } = bins;
  useEffect(() => {
    const known = new Set(allTypes.map((t) => t.id));
    const missing = new Set(st.layouts.flatMap((l) => [...usedTypes(l).keys()]).filter((id) => !known.has(id)));
    for (const id of missing) {
      const back = restoreBin(id);
      if (back) toast(`${back.code} is back in Custom bins: bins of that size are on your shelves again.`);
    }
  }, [st.layouts, allTypes, restoreBin, toast]);

  /** A size typed into the quick form under CUSTOM joins the registry; null if it did not (the form says why it could not). */
  function addBinSize(size: Parameters<typeof addSize>[1]): MyBin | null {
    let made: MyBin | null = null;
    const ok = changeBins((reg) => {
      const r = addSize(reg, size);
      made = r?.bin ?? null;
      return r?.registry ?? reg;
    });
    return ok ? made : null;
  }

  const binsApi: BinsApi = { registry: bins.registry, set: (next) => void bins.put(next), resize: resizeBins, add: addBinSize, remove: deleteBin };

  // ------------------------------------------------------------------ saved items and their copies
  /** Where the copies of a saved item are, as a list for a dialog. */
  const copiesList = (usage: ReturnType<typeof copyUsage>) => (
    <ul className="usage copies-where">
      {usage.map((u) => <li key={u.id}>“{u.name}”: {copyWord(u.copies)}{u.id === layout.id && st.layouts.length > 1 ? ' (this layout)' : ''}</li>)}
    </ul>
  );

  /**
   * What changing a saved item would break: per layout, the problems its copies would cause that
   * are not there now. `here` is the open layout as the change will leave it, where that is more
   * than its copies following (see clearForSaved).
   */
  function newProblems(entry: LibraryEntry, next: Saved, here?: SizedLayout) {
    const library = updateEntry(custom.entries, entry.id, next);
    const types = bins.types;
    return st.layouts.flatMap((l) => {
      const after = here && l.id === layout.id ? here : syncLinks(l, library);
      if (after === l) return [];
      const before = new Set(errorsOf(l, types).map(problemKey));
      const fresh = errorsOf(after, types).filter((p) => !before.has(problemKey(p)));
      return fresh.length ? [{ id: l.id, name: layoutName(l), problems: fresh }] : [];
    });
  }

  /**
   * The part of a dialog that says what a change to a saved item would do to the shelves. `moved`:
   * how many things in the open layout go to Holding with it (see clearForSaved).
   */
  function problemsNote(added: ReturnType<typeof newProblems>, moved = 0) {
    const count = added.reduce((n, a) => n + a.problems.length, 0);
    const here = moved > 0 && (
      <p data-cleared={moved}>In this layout {plural(moved, 'thing')} {moved === 1 ? 'stands' : 'stand'} on copies of it: {moved === 1 ? 'it goes' : 'they go'} to Holding, as one step you can undo.</p>
    );
    if (!count) return <>{here}<p data-new-problems="0">The change causes no new problems{moved > 0 ? ' in other layouts' : ''}.</p></>;
    return (
      <>
        {here}
        <p data-new-problems={count}>The change would cause {plural(count, 'new problem')}: some things would no longer physically fit.</p>
        {added.map((a) => (
          <div key={a.id}>
            {st.layouts.length > 1 && <p className="problems-where">In “{a.name}”: {plural(a.problems.length, 'new problem')}</p>}
            <ProblemList problems={a.problems} />
          </div>
        ))}
        <p>{moved > 0 ? 'In the other layouts nothing is moved' : 'Nothing is moved'}: the problems stay outlined in red until you move things.</p>
      </>
    );
  }

  /**
   * A saved item that is to say "Nothing goes on top of it" from now on: in the open layout, what
   * stands on its copies and may not any more goes to Holding with the change (one undo step).
   * Other layouts are not touched: their copies become problems there. Null when nothing moves.
   */
  function clearForSaved(entry: LibraryEntry, next: Saved): { layout: SizedLayout; moved: number; taken: TakenOff[] } | null {
    if (!next.noTop || entry.noTop) return null;
    const from = layoutRef.current;
    const copies = new Set(copyIds(from, entry.id));
    if (!copies.size) return null;
    const r = clearTops(syncLinks(from, updateEntry(custom.entries, entry.id, next)), copies);
    return r.moved ? r : null;
  }

  /**
   * Ask before what stands on something goes to Holding because nothing may go on top of it now:
   * "2 things stand on B-004. Move them to Holding?". `go` makes the change.
   */
  function askClearTop(name: string, moved: number, go: () => void) {
    setConfirmSpec({
      title: `${plural(moved, 'thing')} ${moved === 1 ? 'stands' : 'stand'} on ${name}. Move ${moved === 1 ? 'it' : 'them'} to Holding?`,
      body: <p>Nothing may stand on {name} once this is ticked. What is on it goes to the holding area as the stack it is now, and Undo puts it back.</p>,
      confirm: 'Move to Holding',
      onConfirm: go,
    });
  }

  /**
   * "Nothing goes on top of it", ticked or unticked on a bin or on an item of its own. With things
   * standing on it, it asks first whether to move them to Holding.
   */
  function setNoTop(thingId: string, on: boolean) {
    const from = layoutRef.current;
    const f = findThing(from, thingId);
    if (!f) return;
    const r = markNoTop(from, thingId, on);
    if (!r.ok) return;
    const name = f.thing.kind === 'bin' ? binCalled(from, f.thing) : thingName(from, f.thing);
    const done = () => {
      commit(r.layout);
      if (r.moved) toast(`Moved ${plural(r.moved, 'thing')} to Holding: nothing goes on top of ${name} now.`);
    };
    if (r.moved) askClearTop(name, r.moved, done);
    else done();
  }


  /** Apply a change to a saved item. Its copies follow (see the effect above); the message offers to take it back. */
  function applySaved(entry: LibraryEntry, next: Saved, copies: number): boolean {
    // What stands on copies here and may not any more goes to Holding first, as a change to this layout (on Ctrl+Z).
    const cleared = clearForSaved(entry, next);
    if (updateEntry(custom.entries, entry.id, next) === custom.entries) {
      toast('Another saved item is exactly like that.', 'error');
      return false;
    }
    if (cleared) commit(cleared.layout);
    if (!custom.update(entry.id, next)) {
      toast('Another saved item is exactly like that.', 'error');
      return false;
    }
    const name = next.label.trim() || 'Custom item';
    const moved = cleared ? ` ${plural(cleared.moved, 'thing')} that stood on copies here ${cleared.moved === 1 ? 'was' : 'were'} moved to Holding.` : '';
    // Like a bin size, a saved item is the same in every layout: changing it is not on Ctrl+Z, so the message carries the way back.
    // That way back is the whole change: the saved item as it was, and what went to Holding back on its copies, where nothing has moved it since.
    const takeBack = () => {
      if (!custom.update(entry.id, entry)) return toast('Another saved item is exactly like that now: the change cannot be taken back.', 'error');
      if (!cleared) return;
      const r = restoreTops(layoutRef.current, cleared.taken);
      if (r.restored) commit(r.layout);
      if (r.left) toast(`${plural(r.left, 'thing')} moved to Holding ${r.left === 1 ? 'was' : 'were'} moved again since, so ${r.left === 1 ? 'it stays' : 'they stay'} where ${r.left === 1 ? 'it is' : 'they are'}.`);
    };
    if (copies) toast(`Updated "${name}" and ${copies === 1 ? 'its copy' : `its ${copies} copies`}.${moved}`, 'info', { label: 'Undo', run: takeBack });
    else toast(`Saved "${name}".`);
    return true;
  }

  /** Change a saved item (the pencil under CUSTOM). With copies anywhere, it asks first: how many, where, and what would stop fitting. */
  function changeSaved(entry: LibraryEntry, next: Saved, done?: () => void) {
    if (updateEntry(custom.entries, entry.id, next) === custom.entries) return toast('Another saved item is exactly like that.', 'error');
    const usage = copyUsage(st.layouts, entry.id);
    const copies = usage.reduce((n, u) => n + u.copies, 0);
    if (!copies) {
      if (applySaved(entry, next, 0)) done?.();
      return;
    }
    setConfirmSpec({
      title: `Update ${copies === 1 ? 'the copy' : `all ${copies} copies`} of “${entry.label}”?`,
      body: (
        <>
          <p>Saved items are shared by every layout. This one has {copyWord(copies)} on your shelves, and {copies === 1 ? 'it changes' : 'they all change'} with it:</p>
          {copiesList(usage)}
          {savedNote(entry, next)}
        </>
      ),
      confirm: 'Update all',
      onConfirm: () => {
        if (applySaved(entry, next, copies)) done?.();
      },
    });
  }

  /**
   * Something a copy takes from its saved item was changed on the copy itself (in the inspector).
   * Either every copy changes, through the saved item, or this one stops being a copy.
   */
  function changeCopy(item: CustomItem, patch: Partial<Saved>) {
    const entry = custom.entries.find((e) => e.id === item.link);
    if (!entry) return;
    const next: Saved = { ...entry, ...patch };
    const usage = copyUsage(st.layouts, entry.id);
    const copies = usage.reduce((n, u) => n + u.copies, 0);
    const twin = updateEntry(custom.entries, entry.id, next) === custom.entries;
    const onlyThis = () => {
      // It stands alone from here on: no longer a copy, with the change made to it. Out of a stack of copies it goes beside it, or to holding.
      const { stacks: _stacks, ...own } = patch;
      const from = setLink(layoutRef.current, item.id, null);
      // "Nothing goes on top of it": what stands on it goes to Holding (asked first), and it stays where it is.
      const marked = own.noTop ? markNoTop(from, item.id, true) : null;
      const go = () => {
        // In a stack it stays where it may still stand (as something no larger on a flat top, if not as a copy any more); else it is taken off.
        const r = changeOrTakeOff(marked?.layout ?? from, item.id, own);
        if (!r.ok) return toast(r.reason ?? 'That size does not fit here.', 'error');
        const moved = r.moved === 'beside' ? ' It was taken off the stack and stands beside it.' : r.moved === 'holding' ? ' It was taken off the stack and is in the holding area.' : '';
        const cleared = marked?.moved ? ` ${plural(marked.moved, 'thing')} that stood on it ${marked.moved === 1 ? 'was' : 'were'} moved to Holding.` : '';
        commit(r.layout);
        nav.reveal(r.select ?? selection, r.layout);
        const rest = copies - 1;
        toast(`This one no longer follows “${entry.label}” in Custom: it is an item of its own now.${rest > 0 ? ` The other ${rest === 1 ? 'copy' : `${rest} copies`} did not change.` : ''}${moved}${cleared}`);
      };
      if (marked?.moved) askClearTop(thingName(from, item), marked.moved, go);
      else go();
    };
    setConfirmSpec({
      title: `Change ${copies === 1 ? 'the saved item' : `all ${copies} copies`}, or only this one?`,
      body: (
        <>
          <p>This item is a copy of the saved item “{entry.label}”, which {copies === 1 ? 'has no other copy' : <>has {copyWord(copies)}</>}:</p>
          {copiesList(usage)}
          {twin
            ? <p>Another saved item is exactly like that already, so the saved item cannot be changed this way. You can still change only this one.</p>
            : <><p><b>{copies === 1 ? 'Change the saved item' : `Change all ${copies} copies`}</b> changes the saved item, and every copy with it, in every layout.</p>{savedNote(entry, next)}</>}
          <p><b>Only this one</b> changes this item alone. It then stops following the saved item, and later changes to “{entry.label}” no longer reach it.</p>
        </>
      ),
      confirm: copies === 1 ? 'Change the saved item' : `Change all ${copies} copies`,
      confirmDisabled: twin,
      alt: { label: 'Only this one', run: onlyThis },
      onConfirm: () => void applySaved(entry, next, copies),
    });
  }

  /** Make an item that stands alone a copy of a saved item: the one just like it, saved now if it was not. */
  function saveAsCopy(item: CustomItem) {
    const { label, w, d, h, color } = item;
    const r = custom.add({ label, w, d, h, color });
    commit(setLink(layoutRef.current, item.id, r.entry.id));
    toast(r.added ? `Saved "${r.entry.label}" to Custom. This item now follows it.` : `This item now follows "${r.entry.label}" in Custom.`);
  }

  /** What a change to a saved item does to the shelves: what goes to Holding here, and the new problems elsewhere. */
  function savedNote(entry: LibraryEntry, next: Saved) {
    const cleared = clearForSaved(entry, next);
    return problemsNote(newProblems(entry, next, cleared?.layout), cleared?.moved);
  }

  const savedApi: SavedApi = { change: changeSaved, changeCopy, saveAsCopy, copies: (link) => copyUsage(st.layouts, link).reduce((n, u) => n + u.copies, 0) };

  /** The plan has been opened for a move front to back (it is done once: closed again, it stays closed). */
  const planOpened = useRef(false);
  function movedInDepth() {
    if (planOpened.current) return;
    planOpened.current = true;
    setDepth(true);
  }

  /** "Push to back" and "Pull to front", from the inspector and the B and F keys. */
  function slide(columnId: string, to: 'front' | 'back') {
    const r = slideDepth(layoutRef.current, columnId, to);
    if (!r.ok) return toast(r.reason ?? 'It cannot move that way.', 'error');
    commit(r.layout);
    movedInDepth();
  }

  const api: Api = { layout, commit, commitChecked, commitUndoable, run, moveTo, remove, slide, noTop: setNoTop, select: nav.reveal, toast, custom, saved: savedApi, bins: binsApi };

  // A drag out of the rail has to reach the stage: where the rail is a drawer over it, the drawer gets out of the way.
  const { drag: dragUI, startDrag } = useDragController({ layoutRef, stageRef, land, toast, nav, onLeaveRail: () => setRailOpen(false) });

  function addHere(typeId: string) {
    if (!shelfId) return;
    blurActive(true);
    // Stack first: on the selected stack if it can take one more of these.
    // Too deep for this shelf as it is listed, but not turned a quarter: it goes in turned.
    const from = layoutRef.current;
    const asked: DragPayload = { kind: 'new-bin', typeId };
    const turned = turnToFit(from, asked, shelfId) !== asked;
    const r = addBin(from, typeId, shelfId, columnOf(from, selection), turned);
    if (!r.ok) return toast(r.reason ?? 'No room here.', 'error');
    // On a stack it stands as the stack does: only a bin put down on its own is turned.
    const put = r.select?.kind === 'bin' ? findBin(r.layout, r.select.binId)?.ref.column : null;
    run(r, turned && put?.things.length === 1 && put.things[0].turned ? turnedToFit(from, asked, shelfId) : undefined);
    learned('tray');
    // Nothing takes the focus: the keys are the shelf's at once (B pushes the new bin back). Enter names it.
  }

  /**
   * Enter: the cursor in the name of what is selected, its text selected, as a double-click does.
   * A stack has no name of its own: with a whole stack (or a column of one bin) selected, its top
   * thing is selected and named. An item that stands alone is named as it is.
   */
  function nameSelected() {
    if (!selection || selection.kind === 'shelf') return;
    if (selection.kind === 'column') {
      const things = findColumn(layout, selection.columnId)?.column.things ?? [];
      const top = things.at(-1);
      if (!top) return;
      if (things.length > 1 || top.kind === 'bin') nav.pick(top.kind === 'bin' ? { kind: 'bin', binId: top.id } : { kind: 'item', itemId: top.id });
    }
    nav.focusLabel();
  }

  /**
   * A click on a saved custom item: one more copy of it on the shelf in view. On the floor, unless
   * its copies stack: then on the selected stack of them, or the rightmost one with room, first.
   */
  function placeCustom(entry: LibraryEntry) {
    blurActive(true);
    const { label, w, d, h, color } = entry;
    const copy = { label, w, d, h, color, link: entry.id, ...(entry.stacks ? { stacks: true } : {}), ...(entry.noTop ? { noTop: true } : {}) };
    // Too deep for this shelf as it was saved, but not turned a quarter: it goes in turned.
    const from = layoutRef.current;
    const asked: DragPayload = { kind: 'new-item', item: copy };
    const turned = !!shelfId && turnToFit(from, asked, shelfId) !== asked;
    const r = addItem(from, newItem(copy), shelfId, columnOf(from, selection), turned);
    if (!r.ok) return toast(r.reason ?? 'No room here.', 'error');
    // On a stack it stands as the stack does: only a copy put down on its own is turned.
    const alone = r.select?.kind === 'column';
    run(r, !shelfId ? `"${label}" is in the holding area. Drag it onto a shelf.` : turned && alone ? turnedToFit(from, asked, shelfId) : undefined);
    // A copy has its saved item's name: there is nothing to name, and typing over it would ask about every copy.
  }

  /**
   * Delete a saved item. Its copies stay where they are and stop following it; with any, that is said first.
   * It is not a change to one layout, so it has its own Undo, on the message that says it is gone.
   */
  function deleteCustom(entry: LibraryEntry) {
    const usage = copyUsage(st.layouts, entry.id);
    const copies = usage.reduce((n, u) => n + u.copies, 0);
    const go = () => {
      // Which items were its copies, so that Undo can make them copies again.
      const were = new Map(st.layouts.map((l) => [l.id, new Set(copyIds(l, entry.id))]));
      const at = custom.remove(entry.id);
      if (at < 0) return;
      const back = () => {
        custom.restore(entry, at);
        rewrite((l) => relink(l, were.get(l.id) ?? NO_IDS, entry.id));
      };
      toast(`Deleted "${entry.label}" from Custom.${copies ? ` ${copies === 1 ? 'Its copy stays where it is, as an item of its own' : `Its ${copies} copies stay where they are, as items of their own`}.` : ''}`, 'info', { label: 'Undo', run: back });
    };
    if (!copies) return go();
    setConfirmSpec({
      title: `Delete “${entry.label}” from Custom?`,
      body: (
        <>
          <p>It has {copyWord(copies)} on your shelves:</p>
          {copiesList(usage)}
          <p>{copies === 1 ? 'The copy stays where it is, with its size, contents and ID. It stops' : 'The copies stay where they are, with their sizes, contents and IDs. They stop'} following a saved item: each becomes an item of its own. A stack of them stays a stack, but nothing more can go on it.</p>
        </>
      ),
      confirm: 'Delete',
      danger: true,
      onConfirm: go,
    });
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

  const foldGroup = useCallback((group: CatalogLine['id'], folded: boolean) => setCollapsed((c) => (c.includes(group) === folded ? c : parseCollapsed(folded ? [...c, group] : c.filter((id) => id !== group)))), []);
  const showGroup = useCallback((group: CatalogLine['id'], on: boolean) => setAddGroups((g) => (g[group] === on ? g : { ...g, [group]: on })), []);

  useShortcuts({
    suspended: !!(modal || confirmSpec || dragUI || setup),
    layout,
    selection,
    nav,
    run,
    remove,
    commit,
    toast,
    slide,
    nameSelected,
    movedInDepth,
    undo,
    redo,
    focusSearch: () => searchRef.current?.focus(),
    focusAdd: () => {
      // Where the rail is a drawer, it is opened first.
      flushSync(() => setRailOpen(true));
      railRef.current?.focusSearch();
    },
    toggleView: () => setDepth((d) => !d),
    zoomBy,
    zoomToFit,
  });

  function downloadSkipped() {
    const kept = readSkipped();
    download('shelfvis-skipped-layouts.json', JSON.stringify(kept.length ? kept : st.skipped, null, 2), 'application/json');
  }

  // ------------------------------------------------------------------ backups
  const preferences = (): Preferences => ({ theme: theme.mode, view: { shelfId, depth }, add: addGroups, collapsed, units });

  /** Download everything as one file, and note that it was done. Returns the name of the file. */
  function fullBackup(beforeImport = false): string {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const name = beforeImport ? `shelfvis-before-import-${stamp()}-${time}.json` : `shelfvis-backup-${stamp()}.json`;
    download(name, exportBackup(st.store, bins.registry, custom.entries, preferences(), now), 'application/json');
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
    if (prefs.add) setAddGroups(prefs.add);
    if (prefs.collapsed) setCollapsed(prefs.collapsed);
    // A file from before there was a choice says nothing: the unit stays as it is.
    if (prefs.units) setUnits(prefs.units);
    if (prefs.view.shelfId) nav.openShelf(prefs.view.shelfId);
  }

  function importBackup(file: ParsedBackup, how: 'replace' | 'add') {
    const n = plural(file.layouts.length, 'layout');
    if (how === 'replace') {
      // What is here now is downloaded first, so "replace" can always be taken back.
      const copy = fullBackup(true);
      // The sizes first: the layouts that follow refer to them.
      if (!bins.put(file.bins)) return;
      st.replaceStore(replaceWithBackup(file));
      custom.replace(file.library);
      applyPreferences(file.preferences);
      toast(`Replaced everything with the backup (${n}). What was here before is in ${copy}.`);
      return;
    }
    const { store, bins: joined, added, newBins } = addFromBackup(st.store, bins.current(), file);
    if (!bins.put(joined)) return;
    // Its saved items join the ones here, and the copies in its layouts follow them as they are called here.
    const merged = custom.merge(file.library);
    const fresh = new Set(added.map((l) => l.id));
    st.replaceStore({ ...store, layouts: store.layouts.map((l) => (fresh.has(l.id) ? remapLinks(l, merged.ids) : l)) });
    const items = merged.added;
    const shown = added.find((l) => l.id === store.activeId) ?? added[0];
    const extras = [newBins.length ? plural(newBins.length, 'bin size') : '', items ? plural(items, 'saved item') : ''].filter(Boolean);
    toast(`Added ${[n, ...extras].join(extras.length > 1 ? ', ' : ' and ')}. Now showing "${layoutName(shown)}".`);
  }

  // ------------------------------------------------------------------ setup
  /** The first-run setup is over: from here on this is an ordinary visit, except that the backup reminder waits for the next one. */
  function leaveFirstRun() {
    setSetupThisVisit(true);
    setSetup(null);
    // Ask the browser to keep this site's data. It may say no; nothing waits for the answer.
    void requestPersistence();
  }

  /** The setup made a room. On a first visit it is the room; later it is one more layout. */
  function roomMade(room: Layout, rows: MyBin[] = []) {
    // The sizes typed in the setup join the owner's own (listed under Custom): they are for every layout. One that is there already (or is a built-in size) is not added again.
    if (rows.length) changeBins((reg) => adoptTypes(reg, rows.map((r) => ({ ...r, owned: null }))).registry);
    if (setup === 'first') {
      st.replaceStore({ activeId: room.id, layouts: [room] });
      leaveFirstRun();
      // One message instead of a second wall of text: the help is a click away, here and under the ? button.
      toast('Your room is ready. Click a size under Add to place a bin. The ? button explains the rest.', 'info', { label: 'How it works', run: () => setModal('help') });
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
      if (!bins.put(file.backup.bins)) return;
      st.replaceStore(replaceWithBackup(file.backup), { fromBackup: true });
      custom.replace(file.backup.library);
      applyPreferences(file.backup.preferences);
      // What is here is exactly what that file has: it is the last backup.
      backup.restored(file.backup.exportedAt);
      toast(`Restored ${plural(file.backup.layouts.length, 'layout')} from your backup.`);
    } else {
      const taken = takeLayout(bins.current(), file.layout, file.types);
      if (!bins.put(taken.bins)) return;
      const merged = custom.merge(file.library);
      const room = remapLinks(taken.layout, merged.ids);
      st.replaceStore({ activeId: room.id, layouts: [room] });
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
  const notSaved = st.saveError ?? bins.saveError ?? custom.saveError;

  // A first visit: the setup is the whole page. There is no room to show behind it yet.
  if (setup === 'first') {
    return (
      <>
        <SetupScreen mode="first" layouts={[]} mine={bins.registry.mine} notice={phoneNotice} onFinish={roomMade} onRestore={restoreFirst} />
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
                { label: 'Bins', icon: <Ruler size={15} />, onClick: () => setModal('bins') },
                { label: 'Rack & shelves', icon: <Warehouse size={15} />, onClick: () => setModal('rack') },
                { label: 'Placement rules', icon: <SlidersHorizontal size={15} />, onClick: () => setModal('rules') },
                { label: 'Run setup again…', icon: <RotateCcw size={15} />, onClick: () => setSetup('again') },
              ]}
            />
            <UnitSwitch />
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

        {(st.stale || notSaved || st.bootWarning || binsNotice || phoneNotice) && (
          <div className="banners" role="status">
            {phoneNotice}
            {binsNotice && (
              <BinsNoticeBanner
                notice={binsNotice}
                onProblems={binsNotice.problems.some((x) => x.layout === layoutName(layout)) ? showProblems : undefined}
                onDismiss={() => {
                  clearNotice();
                  setBinsNotice(null);
                }}
              />
            )}
            {st.stale && (
              <div className="banner">
                <span>This layout was changed in another tab. Reload to see the latest.</span>
                <button className="btn btn-sm" onClick={() => window.location.reload()}>Reload</button>
              </div>
            )}
            {st.saveError && <div className="banner"><span>{st.saveError}</span></div>}
            {bins.saveError && <div className="banner"><span>{bins.saveError}</span></div>}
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
          addGroups={addGroups} onShowGroup={showGroup} collapsed={collapsed} onFoldGroup={foldGroup}
          onNewBin={() => setModal('bin')} onDeleteBin={(t) => deleteBin(t.id)}
          onEditBin={(t) => {
            setBinsFocus(t.id);
            setModal('bins');
          }}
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
                <span className="chip-stat" title={freeNote(layout)}>{len(free)} free</span>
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
                title="Show the shelf from above, over the front view: what stands behind what, and how far back. Drag things in it to move them front to back (V)">
                <Layers2 size={15} /> Plan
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
                preview={dragUI?.result && dragUI.where === 'stage' ? { result: dragUI.result, label: dragUI.label } : null}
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

      {modal === 'bins' && (
        <BinsModal api={api} layouts={st.layouts} focus={binsFocus} onClose={() => {
          setModal(null);
          setBinsFocus(null);
        }} />
      )}
      {modal === 'bin' && <BinSizeModal api={api} onClose={() => setModal(null)} />}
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
          onImport={(file, types, how, library) => {
            // The sizes the file came with join Custom bins (a size that is here already is not doubled), and so do its saved custom items.
            const taken = takeLayout(bins.current(), file, types);
            if (!bins.put(taken.bins)) return;
            // Its saved items join the ones here; its copies follow them as they are called here.
            const merged = custom.merge(library);
            const l = remapLinks(taken.layout, merged.ids);
            const items = merged.added;
            const also = [
              taken.newBins.length ? ` ${plural(taken.newBins.length, 'bin size')} added to Custom bins.` : '',
              items ? ` ${plural(items, 'saved item')} added to Custom.` : '',
            ].join('');
            if (how === 'new') {
              st.addLayout(l);
              toast(`Imported "${layoutName(l)}" as a new layout.${also}`);
            } else {
              commitUndoable(sized({ ...l, id: layout.id }, binTypes(taken.bins)), `Replaced with "${layoutName(l)}"`);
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
        <SetupScreen mode="again" layouts={st.layouts} current={layout} mine={bins.registry.mine} onFinish={roomMade} onClose={() => setSetup(null)} />
      )}

      {printScope && <PrintView layout={layout} scope={printScope} />}
    </>
  );
}

const EMPTY = new Set<string>();
const NO_IDS: ReadonlySet<string> = new Set();

/** The problems of a layout, as worded in `_units`: the unit in force (units.ts), named here so that they are worked out again when it changes. */
const problemsIn = (layout: SizedLayout, _units: Units) => validateLayout(layout);
const ZOOMS = [1, 1.5, 2, 3];

/** The stack or item column a selection is (in). */
function columnOf(layout: SizedLayout, sel: Selection): string | null {
  if (sel?.kind === 'column') return sel.columnId;
  if (sel?.kind === 'bin') return findBin(layout, sel.binId)?.ref.column.id ?? null;
  if (sel?.kind === 'item') return findItem(layout, sel.itemId)?.column.id ?? null;
  return null;
}

/**
 * Shown once, after layouts saved by a version that kept bin sizes inside each layout were
 * brought up to date: what happened to those sizes, and where to look if something no longer fits.
 */
function BinsNoticeBanner({ notice, onProblems, onDismiss }: { notice: BinsNotice; onProblems?: () => void; onDismiss: () => void }) {
  const { resized, mine, renamed, problems } = notice;
  const count = problems.reduce((n, x) => n + x.count, 0);
  const [original] = useState(originalAsBackup);
  return (
    <div className="banner banner-info" aria-label="What happened to your bin sizes">
      <span>
        <b>Bin sizes are now built in, and the same in every layout.</b>{' '}
        {resized.length > 0 && <>Your ReadySpace bins now have the maker’s sizes ({resized.join(', ')} changed). </>}
        {mine.length > 0 && <>Your other sizes ({mine.join(', ')}) are under <b>Custom</b>. </>}
        {renamed.length > 0 && <>Two sizes had the same code, so {renamed.map((r) => `${r.from} is now ${r.to}`).join(', ')}. </>}
        {count > 0
          ? <>Nothing was moved or deleted, but {plural(count, 'thing')} no longer {count === 1 ? 'fits' : 'fit'} ({problems.map((x) => `${x.count} in “${x.layout}”`).join(', ')}): see <b>Problems</b>.</>
          : <>Nothing was moved or deleted.</>}
      </span>
      {onProblems && <button className="btn btn-sm" onClick={onProblems}>Show problems</button>}
      {original && (
        <button className="btn btn-sm" title="Your layouts exactly as they were saved before this update, as a backup file that Export → Backup & import can read"
          onClick={() => download(`shelfvis-before-update-${stamp()}.json`, original, 'application/json')}>
          Download data from before
        </button>
      )}
      <button className="btn btn-sm" onClick={onDismiss}>Got it</button>
    </div>
  );
}
