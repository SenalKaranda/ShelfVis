import { summarize, type ParsedBackup } from '../model/backup';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** "(2 not here yet)": how many of `of` things in a file this browser does not have; nothing where that is not known. */
const notHere = (n: number | undefined, of: number) =>
  n !== undefined && of > 0 && <span className="muted"> ({n === 0 ? 'all here already' : n === of ? 'none here yet' : `${n} not here yet`})</span>;

/**
 * What is in a full backup file, shown before anything is done with it: every layout with what
 * it holds, the saved custom items, and whether preferences are part of it. Layouts that cannot
 * be read are named, with the reason.
 */
export function BackupContents({ backup, newItems, newBins }: {
  backup: ParsedBackup;
  /** How many of the file's saved custom items are not in this browser yet; leave out where that does not matter (nothing is here). */
  newItems?: number;
  /** The same for the file's own bin sizes (Custom bins). */
  newBins?: number;
}) {
  const { layouts, invalid, library, preferences, exportedAt, bins } = backup;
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
        Custom bins: <b>{bins.mine.length}</b>
        {notHere(newBins, bins.mine.length)}
        {' · '}Saved custom items: <b>{library.length}</b>
        {notHere(newItems, library.length)}
        {' · '}Preferences (theme and view): <b>{preferences ? 'included' : 'not included'}</b>
      </p>
      <ResizedNote codes={backup.resized} />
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

/**
 * For a file from before bin sizes were built in: which of its ReadySpace sizes get the catalog's
 * numbers when it is opened, and what that can mean. Nothing for any other file.
 */
export function ResizedNote({ codes }: { codes: string[] }) {
  if (!codes.length) return null;
  return (
    <p className="backup-extras">
      This file is from before bin sizes were built in. Its ReadySpace bins get the built-in sizes ({codes.join(', ')} {codes.length === 1 ? 'changes' : 'change'}),
      so some shelves may show less free space or new problems. Nothing is moved or deleted.
    </p>
  );
}
