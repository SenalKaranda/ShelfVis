import { CircleAlert, CircleCheck } from 'lucide-react';
import { forwardRef, useImperativeHandle, useRef, type CSSProperties } from 'react';
import type { StartDrag } from '../app/useDragController';
import type { AddGroups } from '../model/backup';
import type { CatalogLine } from '../model/catalog';
import type { LibraryEntry } from '../model/library';
import { countCopies, type Problem } from '../model/rules';
import type { BinType, Selection, SizedLayout } from '../model/types';
import type { DrawTheme } from '../render/theme';
import { AddPanel } from './AddPanel';
import { CustomPanel, customLeast } from './CustomPanel';
import { RoomMap, type MiniDrop } from './RoomMap';

export interface RailHandle {
  /** Bring the list of problems into view and draw the eye to it. */
  showProblems(): void;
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

/**
 * The left rail, top to bottom: the room map, what is wrong, ADD (a card per built-in bin size,
 * for the lines that are ticked, with how many of each the plan uses), then CUSTOM (the owner's
 * own bin sizes and saved custom items). The rail is never taller than the window: a section
 * that does not fit scrolls inside itself.
 */
export const Rail = forwardRef<RailHandle, Props>(function Rail(p, ref) {
  const { layout, problems } = p;
  const problemsRef = useRef<HTMLElement>(null);
  const errors = problems.filter((x) => x.level === 'error');
  const warnings = problems.filter((x) => x.level === 'warning');
  /** The owner's own sizes: CUSTOM lists them, not ADD. */
  const mine = layout.binTypes.filter((t) => t.group === 'mine');
  const least = customLeast(mine.length, p.custom.length);

  function showProblems() {
    const el = problemsRef.current;
    if (!el) return;
    el.scrollIntoView({ block: 'nearest' });
    // restart the flash even when it is already running
    el.classList.remove('flash');
    el.getBoundingClientRect();
    el.classList.add('flash');
  }
  useImperativeHandle(ref, () => ({ showProblems }));

  return (
    <aside className="rail" aria-label="Room">
      <div className="rail-head">
        <span>Room</span>
        {errors.length > 0 && (
          <button className="pill pill-err" onClick={showProblems} title="Show the problems" aria-label={`${errors.length} problem${errors.length === 1 ? '' : 's'}: show them`}>
            <CircleAlert size={12} /> {errors.length}
          </button>
        )}
      </div>
      <div className="rail-map">
        <RoomMap layout={layout} theme={p.theme} currentShelfId={p.currentShelfId} errorShelfIds={p.errorShelfIds} drop={p.drop} onOpen={p.onOpen} />
      </div>
      {p.tip && <p className="rail-tip">Click a shelf to open it, or drop a bin on it.</p>}

      <section className="rail-section rail-problems" ref={problemsRef} aria-label="Problems">
        {errors.length === 0 ? (
          <div className="all-good"><CircleCheck size={15} /> Everything fits</div>
        ) : (
          <>
            <h2 className="rail-title err"><CircleAlert size={13} /> {errors.length} problem{errors.length === 1 ? '' : 's'}</h2>
            <ul className="problems">
              {errors.map((x, i) => (
                <li key={i} className="error">
                  {x.columnId ? <button className="linkish" onClick={() => p.onSelect({ kind: 'column', columnId: x.columnId! })}>{x.message}</button> : x.message}
                </li>
              ))}
            </ul>
          </>
        )}
        {warnings.length > 0 && (
          <ul className="problems">
            {warnings.map((x, i) => <li key={i} className="warning">{x.message}</li>)}
          </ul>
        )}
      </section>

      {/* The two share what the map and the problems leave: see styles.css. */}
      <div className="rail-pair" style={least === undefined ? undefined : ({ '--custom-least': `${least}px` } as CSSProperties)}>
        <AddPanel types={layout.binTypes} counts={p.counts} shown={p.addGroups} onShow={p.onShowGroup} collapsed={p.collapsed} onFold={p.onFoldGroup} hint={p.addHint} onStartDrag={p.onStartDrag} onAdd={p.onAdd} />
        <CustomPanel bins={mine} counts={p.counts} entries={p.custom} copies={countCopies(layout)} onStartDrag={p.onStartDrag}
          onAddBin={p.onAdd} onNewBin={p.onNewBin} onEditBin={p.onEditBin} onDeleteBin={p.onDeleteBin}
          onPlace={p.onPlaceCustom} onNewItem={p.onNewCustom} onEdit={p.onEditCustom} onDelete={p.onDeleteCustom} />
      </div>
    </aside>
  );
});
