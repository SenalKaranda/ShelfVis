import { CircleAlert, CircleCheck } from 'lucide-react';
import { forwardRef, useImperativeHandle, useRef } from 'react';
import type { Problem } from '../model/rules';
import type { Layout, Selection } from '../model/types';
import type { DrawTheme } from '../render/theme';
import { RoomMap, type MiniDrop } from './RoomMap';

export interface RailHandle {
  /** Bring the list of problems into view and draw the eye to it. */
  showProblems(): void;
}

interface Props {
  layout: Layout;
  theme: DrawTheme;
  currentShelfId: string | null;
  problems: Problem[];
  errorShelfIds: Set<string>;
  counts: Map<string, { placed: number; holding: number; total: number }>;
  drop: MiniDrop | null;
  /** Show the one-line tip under the map (until a shelf has been opened from it once). */
  tip: boolean;
  onOpen: (shelfId: string) => void;
  onSelect: (s: Selection) => void;
}

/** The left rail: the room map, then what is wrong, then how many bins the plan uses. */
export const Rail = forwardRef<RailHandle, Props>(function Rail(p, ref) {
  const { layout, problems } = p;
  const problemsRef = useRef<HTMLElement>(null);
  const errors = problems.filter((x) => x.level === 'error');
  const warnings = problems.filter((x) => x.level === 'warning');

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
      <RoomMap layout={layout} theme={p.theme} currentShelfId={p.currentShelfId} errorShelfIds={p.errorShelfIds} drop={p.drop} onOpen={p.onOpen} />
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

      <section className="rail-section" aria-label="Bins in the plan">
        <h2 className="rail-title">Bins <span className="muted">planned / owned</span></h2>
        <ul className="totals">
          {layout.binTypes.map((t) => {
            const n = p.counts.get(t.id) ?? { placed: 0, holding: 0, total: 0 };
            const over = t.owned !== null && n.total > t.owned;
            return (
              <li key={t.id} className={over ? 'over' : n.total === 0 ? 'none' : ''}
                title={`${t.name}: ${n.placed} on shelves, ${n.holding} in holding${t.owned === null ? '' : `, ${t.owned} owned`}`}>
                <span className="dot" style={{ background: t.color }} />
                <span className="totals-code">{t.code}</span>
                <span className="totals-n">{n.total}{t.owned !== null && <span className="totals-owned"> / {t.owned}</span>}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </aside>
  );
});
