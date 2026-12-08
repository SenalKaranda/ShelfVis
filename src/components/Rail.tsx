import { CircleAlert, CircleCheck } from 'lucide-react';
import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { StartDrag } from '../app/useDragController';
import { railFolds, saveRailFolds, type RailSection } from '../app/viewStore';
import type { AddGroups } from '../model/backup';
import type { CatalogLine } from '../model/catalog';
import { searchTerms } from '../model/find';
import type { LibraryEntry } from '../model/library';
import { countCopies, type Problem } from '../model/rules';
import type { BinType, Selection, SizedLayout } from '../model/types';
import type { DrawTheme } from '../render/theme';
import { useShortWindow } from '../state/useShortWindow';
import { AddPanel } from './AddPanel';
import { CustomPanel } from './CustomPanel';
import { RailTitle } from './RailTitle';
import { RoomMap, type MiniDrop } from './RoomMap';

export interface RailHandle {
  /** Open the list of problems, bring it into view and draw the eye to it. */
  showProblems(): void;
  /** Put the cursor in the search box over ADD and CUSTOM. */
  focusSearch(): void;
}

interface Props {
  layout: SizedLayout;
  theme: DrawTheme;
  currentShelfId: string | null;
  problems: Problem[];
  errorShelfIds: Set<string>;
  counts: Map<string, { placed: number; holding: number; total: number }>;
  drop: MiniDrop | null;
  /** Show the one-line tip under the map (until a shelf has been opened from it once). */
  tip: boolean;
  /** Say how the ADD cards work (until a bin has been added once). */
  addHint: boolean;
  onOpen: (shelfId: string) => void;
  onSelect: (s: Selection) => void;
  onStartDrag: StartDrag;
  onAdd: (typeId: string) => void;
  /** Which built-in lines ADD lists, and the checklist that changes it. */
  addGroups: AddGroups;
  onShowGroup: (line: CatalogLine['id'], on: boolean) => void;
  /** The lines whose heading under ADD is folded away. */
  collapsed: ReadonlyArray<CatalogLine['id']>;
  onFoldGroup: (line: CatalogLine['id'], folded: boolean) => void;
  /** CUSTOM, the owner's own bin sizes: a new one, changing one (in Setup → Bins), deleting one. */
  onNewBin: () => void;
  onEditBin: (bin: BinType) => void;
  onDeleteBin: (bin: BinType) => void;
  /** CUSTOM, the saved custom items, and what can be done with them. */
  custom: LibraryEntry[];
  onPlaceCustom: (entry: LibraryEntry) => void;
  onNewCustom: () => void;
  onEditCustom: (entry: LibraryEntry) => void;
  onDeleteCustom: (entry: LibraryEntry) => void;
}

/** How many problems are listed before "Show all": fewer in a short window, where they would push ADD out of sight. */
const FIRST = 5;
const FIRST_SHORT = 2;

/**
 * The left rail, top to bottom: the room map, what is wrong, ADD (a card per built-in bin size,
 * for the lines that are ticked, with how many of each the plan uses), then CUSTOM (the owner's
 * own bin sizes and saved custom items).
 *
 * The whole rail is one scrolling column: nothing in it scrolls inside itself, so nothing is
 * ever squeezed. Each part folds under its heading, and the heading of the part in view stays at
 * the top. The search box at the top of ADD narrows ADD and CUSTOM together.
 */
export const Rail = forwardRef<RailHandle, Props>(function Rail(p, ref) {
  const { layout, problems } = p;
  const railRef = useRef<HTMLElement>(null);
  const problemsRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [folded, setFolded] = useState(railFolds);
  const [allProblems, setAllProblems] = useState(false);
  const first = useShortWindow() ? FIRST_SHORT : FIRST;
  const [query, setQuery] = useState('');
  /** Matches in lines that are not ticked are listed too, for this search. */
  const [reveal, setReveal] = useState(false);
  const terms = searchTerms(query);
  const searching = terms.length > 0;
  const errors = problems.filter((x) => x.level === 'error');
  const warnings = problems.filter((x) => x.level === 'warning');
  const all = [...errors, ...warnings];
  const listed = allProblems ? all : all.slice(0, first);
  /** The owner's own sizes: CUSTOM lists them, not ADD. */
  const mine = layout.binTypes.filter((t) => t.group === 'mine');

  const isFolded = (s: RailSection) => folded.includes(s);
  function fold(s: RailSection, on: boolean) {
    setFolded((f) => {
      const next = on ? [...f.filter((x) => x !== s), s] : f.filter((x) => x !== s);
      saveRailFolds(next);
      return next;
    });
  }
  function search(text: string) {
    setQuery(text);
    if (searchTerms(text).length === 0) setReveal(false);
  }

  function showProblems() {
    // Opened first, so that what is scrolled to is the list and not only its heading.
    flushSync(() => fold('problems', false));
    const el = problemsRef.current;
    const rail = railRef.current;
    if (!el || !rail) return;
    rail.scrollTo({ top: rail.scrollTop + el.getBoundingClientRect().top - rail.getBoundingClientRect().top });
    // restart the flash even when it is already running
    el.classList.remove('flash');
    el.getBoundingClientRect();
    el.classList.add('flash');
  }
  function focusSearch() {
    flushSync(() => fold('add', false));
    searchRef.current?.focus();
    searchRef.current?.select();
  }
  useImperativeHandle(ref, () => ({ showProblems, focusSearch }));

  const count = `${errors.length} problem${errors.length === 1 ? '' : 's'}`;
  return (
    <aside className="rail" aria-label="Room" ref={railRef}>
      <div className="rail-head">
        <span>Room</span>
        {errors.length > 0 && (
          <button className="pill pill-err" onClick={showProblems} title="Show the problems" aria-label={`${count}: show them`}>
            <CircleAlert size={12} /> {errors.length}
          </button>
        )}
      </div>
      <div className="rail-map">
        <RoomMap layout={layout} theme={p.theme} currentShelfId={p.currentShelfId} errorShelfIds={p.errorShelfIds} drop={p.drop} onOpen={p.onOpen} />
      </div>
      {p.tip && <p className="rail-tip">Click a shelf to open it, or drop a bin on it.</p>}

      <section className={'rail-section rail-problems' + (isFolded('problems') ? ' folded' : '')} ref={problemsRef} aria-label="Problems">
        {errors.length === 0 ? (
          <>
            <div className="all-good"><CircleCheck size={15} /> Everything fits</div>
            {warnings.length > 0 && (
              <ul className="problems">
                {warnings.map((x, i) => <li key={i} className="warning">{x.message}</li>)}
              </ul>
            )}
          </>
        ) : (
          <>
            <RailTitle folded={isFolded('problems')} onFold={(on) => fold('problems', on)} tone="err" label={<><CircleAlert size={13} /> {count}</>} />
            {!isFolded('problems') && (
              <>
                <ul className="problems">
                  {listed.map((x, i) => (
                    <li key={i} className={x.level}>
                      {x.level === 'error' && x.columnId ? <button className="linkish" onClick={() => p.onSelect({ kind: 'column', columnId: x.columnId! })}>{x.message}</button> : x.message}
                    </li>
                  ))}
                </ul>
                {all.length > first && (
                  <button className="linkish problems-more" aria-expanded={allProblems} onClick={() => setAllProblems(!allProblems)}>
                    {allProblems ? `Show the first ${first} only` : `Show all ${errors.length}${warnings.length ? ` (and ${warnings.length} warning${warnings.length === 1 ? '' : 's'})` : ''}`}
                  </button>
                )}
              </>
            )}
          </>
        )}
      </section>

      <AddPanel types={layout.binTypes} counts={p.counts} shown={p.addGroups} onShow={p.onShowGroup} collapsed={p.collapsed} onFold={p.onFoldGroup} hint={p.addHint} onStartDrag={p.onStartDrag} onAdd={p.onAdd}
        folded={isFolded('add') && !searching} onFoldAll={(on) => fold('add', on)} query={query} terms={terms} onQuery={search} searchRef={searchRef} reveal={reveal} onReveal={setReveal} />
      <CustomPanel bins={mine} counts={p.counts} entries={p.custom} copies={countCopies(layout)} onStartDrag={p.onStartDrag}
        folded={isFolded('custom') && !searching} onFold={(on) => fold('custom', on)} query={query} terms={terms} onClear={() => search('')}
        onAddBin={p.onAdd} onNewBin={p.onNewBin} onEditBin={p.onEditBin} onDeleteBin={p.onDeleteBin}
        onPlace={p.onPlaceCustom} onNewItem={p.onNewCustom} onEdit={p.onEditCustom} onDelete={p.onDeleteCustom} />
    </aside>
  );
});
