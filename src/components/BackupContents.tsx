import { summarize, type ParsedBackup } from '../model/backup';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/**
 * What is in a full backup file, shown before anything is done with it: every layout with what
 * it holds, the saved custom items, and whether preferences are part of it. Layouts that cannot
 * be read are named, with the reason.
 */
export function BackupContents({ backup, newItems }: {
  backup: ParsedBackup;
  /** How many of the file's saved custom items are not in this browser yet; leave out where that does not matter (nothing is here). */
  newItems?: number;
}) {
  const { layouts, invalid, library, preferences, exportedAt } = backup;
  return (
    <div className="backup-contents">
      <p className="backup-contents-head">
        <b>Full backup</b>{exportedAt ? <> made {new Date(exportedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</> : null}: {plural(layouts.length, 'layout')}
      </p>
      <ul className="backup-layouts">
        {layouts.map((l) => {
          const s = summarize(l);
          return (
            <li key={l.id}>
              <b>{s.name}</b>
              {l.id === backup.activeId && layouts.length > 1 && <span className="tag">was open</span>}
              <span className="muted">
                {plural(s.units, 'unit')} · {plural(s.bins, 'bin')} · {plural(s.items, 'item')} · changed {day(s.updatedAt)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="backup-extras">
        Saved custom items: <b>{library.length}</b>
        {newItems !== undefined && library.length > 0 && <span className="muted"> ({newItems === 0 ? 'all here already' : newItems === library.length ? 'none here yet' : `${newItems} not here yet`})</span>}
        {' · '}Preferences (theme and view): <b>{preferences ? 'included' : 'not included'}</b>
      </p>
      {invalid.length > 0 && (
        <div className="warn-box">
          <p>{invalid.length === 1 ? 'One layout in this file cannot be read' : `${invalid.length} layouts in this file cannot be read`} and would be left out:</p>
          <ul className="backup-invalid">
            {invalid.map((i, n) => <li key={n}><b>{i.name}</b>: {i.reason}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
