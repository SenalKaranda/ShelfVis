import { computeGeometry } from '../render/geometry';
import { RackDrawing } from '../render/RackDrawing';
import type { VisualScope } from '../render/download';
import { layoutName } from '../model/defaults';
import { backNote, binType, countBins, EPS, errorColumnIds, getType, locationCode, showsIds, sortedColumns, validateLayout } from '../model/rules';
import { fmt, lenText, unitWord } from '../model/units';
import type { Column, SizedLayout } from '../model/types';

/** Column headings of the location tables; the ID column is there only when the layout shows IDs. */
function Heads({ layout }: { layout: SizedLayout }) {
  return (
    <thead><tr>{showsIds(layout) && <th>ID</th>}<th>Location</th><th>Type</th><th>Label</th><th>Contents / notes</th></tr></thead>
  );
}

function Rows({ layout, cols }: { layout: SizedLayout; cols: Column[] }) {
  const ids = showsIds(layout);
  return (
    <>
      {cols.flatMap((c) =>
        [...c.things.keys()].reverse().map((i) => {
          const t = c.things[i];
          // A thing that stands alone needs no level; a bin always had one.
          const level = t.kind === 'bin' || c.things.length > 1 ? i + 1 : undefined;
          const type = `${t.kind === 'bin' ? binType(layout, t).code : 'Item'}${t.turned ? ', turned' : ''}${t.noTop ? ', nothing on top' : ''}`;
          return (
            <tr key={t.id}>
              {ids && <td className="mono"><b>{t.ref}</b></td>}
              <td className="mono">{locationCode(layout, c.id, level)}{c.z > EPS && <span className="print-back"> · {backNote(c)}</span>}</td>
              <td>{type}</td>
              <td><b>{t.label || '—'}</b></td>
              <td>{[t.contents.replace(/\n+/g, ', '), t.notes].filter(Boolean).join(' — ')}</td>
            </tr>
          );
        }),
      )}
    </>
  );
}

export function PrintView({ layout, scope }: { layout: SizedLayout; scope: VisualScope }) {
  const units = scope.unitIds === 'all' ? layout.units : layout.units.filter((u) => (scope.unitIds as string[]).includes(u.id));
  const problems = validateLayout(layout);
  const errorIds = errorColumnIds(problems);
  const counts = countBins(layout);
  return (
    <div className="print-root">
      {units.map((u) => {
        const geo = computeGeometry(layout, [u.id], false);
        return (
          <section className="print-page" key={u.id}>
            <h1>{u.name} <span className="muted">· {layoutName(layout)} · {new Date().toLocaleDateString()} · sizes in {unitWord()}</span></h1>
            <div className="print-drawing">
              <RackDrawing layout={layout} geo={geo} errorIds={errorIds} />
            </div>
            <table className="print-table">
              <Heads layout={layout} />
              {u.shelves.map((s) => (
                <tbody key={s.id}>
                  <tr className="shelf-row"><th colSpan={showsIds(layout) ? 5 : 4}>{s.name} ({s.code}) · {fmt(s.w)}×{fmt(s.d)}×{lenText(s.h)}{s.columns.length ? '' : ' · empty'}</th></tr>
                  <Rows layout={layout} cols={sortedColumns(s)} />
                </tbody>
              ))}
            </table>
          </section>
        );
      })}
      {scope.holding && (
        <section className="print-page">
          <h1>Summary <span className="muted">· {layoutName(layout)}</span></h1>
          {layout.holding.length > 0 && (
            <>
              <h2>Holding area (not on a shelf)</h2>
              <table className="print-table">
                <Heads layout={layout} />
                <tbody><Rows layout={layout} cols={layout.holding} /></tbody>
              </table>
            </>
          )}
          <h2>Bin totals</h2>
          <table className="print-table narrow">
            <thead><tr><th>Bin</th><th>Size (W×D×H)</th><th>On shelves</th><th>Holding</th><th>Owned</th><th>To buy</th></tr></thead>
            <tbody>
              {[...counts].map(([id, n]) => {
                const t = getType(layout, id);
                if (!t) return null;
                return (
                  <tr key={id}>
                    <td>{t.code}</td><td>{fmt(t.w)}×{fmt(t.d)}×{fmt(t.h)}</td><td>{n.placed}</td><td>{n.holding}</td><td>{t.owned ?? '—'}</td>
                    <td>{t.owned !== null && n.total > t.owned ? n.total - t.owned : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h2>Problems</h2>
          {problems.length ? <ul>{problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul> : <p>None. Everything fits.</p>}
        </section>
      )}
    </div>
  );
}
