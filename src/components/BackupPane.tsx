import { Download, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isPersisted, requestPersistence } from '../app/persistence';
import { addFromBackup, readImportFile, takeLayout, type ImportFile, type ParsedBackup } from '../model/backup';
import type { FileBinType } from '../model/bins';
import { layoutName } from '../model/defaults';
import { exportJSON } from '../model/io';
import { mergeLibrary, type LibraryEntry } from '../model/library';
import { ImportError } from '../model/migrate';
import { lastBackupText } from '../model/reminder';
import { clearSkipped, readSkipped } from '../model/storage';
import type { Layout } from '../model/types';
import { download, slug, stamp } from '../render/download';
import type { BackupStatus } from '../state/useBackupState';
import { BackupContents, ResizedNote } from './BackupContents';
import type { Api } from './Inspector';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Export → Backup & import. Three things, most important first:
 *  - the full backup: one file with every layout, the bins, the Custom library and the preferences;
 *  - this layout alone, as a file to share or keep (it does not count as a backup);
 *  - importing either kind of file. What a file holds is shown before anything changes.
 */
export function BackupPane({ api, layoutCount, status, onFullBackup, onImportLayout, onImportBackup, onClose }: {
  api: Api;
  layoutCount: number;
  status: BackupStatus;
  /** Download everything as one file. */
  onFullBackup: () => void;
  /** `types` are the bin sizes a single-layout file carries, and `library` its saved custom items: both join what is here either way. */
  onImportLayout: (layout: Layout, types: FileBinType[], mode: 'replace' | 'new', library: LibraryEntry[]) => void;
  onImportBackup: (backup: ParsedBackup, mode: 'replace' | 'add') => void;
  onClose: () => void;
}) {
  const { layout } = api;
  const library = api.custom.entries;
  const [importErr, setImportErr] = useState<string | null>(null);
  const [pending, setPending] = useState<ImportFile | null>(null);
  /** Agreed to import a backup without the layouts that cannot be read. */
  const [anyway, setAnyway] = useState(false);
  const [skipped, setSkipped] = useState(readSkipped);
  /** What the browser says about keeping this site's data: undefined until it has answered, null if it cannot say. */
  const [kept, setKept] = useState<boolean | null | undefined>(undefined);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let live = true;
    void isPersisted().then((v) => live && setKept(v));
    return () => {
      live = false;
    };
  }, []);

  async function readFile(f: File) {
    setImportErr(null);
    setPending(null);
    setAnyway(false);
    if (f.size > 20_000_000) return setImportErr('That file is too large to be a ShelfVis file.');
    try {
      setPending(readImportFile(await f.text()));
    } catch (e) {
      setImportErr(e instanceof ImportError ? e.message : 'Could not read that file.');
    }
  }

  /** How many of the file's saved items are not in Custom yet. */
  const fresh = pending ? mergeLibrary(library, pending.kind === 'backup' ? pending.backup.library : pending.library).added : 0;
  /** The file's bin sizes that are not here yet: they would join Custom bins. */
  const newBins = !pending ? [] : pending.kind === 'backup' ? addFromBackup({ activeId: '', layouts: [] }, api.bins.registry, pending.backup).newBins : takeLayout(api.bins.registry, pending.layout, pending.types).newBins;
  const blocked = pending?.kind === 'backup' && pending.backup.invalid.length > 0 && !anyway;

  return (
    <div className="export-pane">
      <h4>Back up everything</h4>
      <p className="hint">
        Everything is saved in <b>this browser only</b>. A full backup is one file with all of it: {layoutCount === 1 ? 'your layout' : `your ${layoutCount} layouts`},{' '}
        your bins (your own sizes and how many of each size you own), {library.length > 0 ? `your ${plural(library.length, 'saved custom item')}` : 'your saved custom items'} and your preferences. It puts the lot back in any browser.
      </p>
      <div className="backup-row">
        <button className="btn btn-primary" onClick={onFullBackup}><Download size={16} /> Download full backup</button>
        <span className="last-backup">Last backed up: <b>{lastBackupText(status.state, status.now)}</b></span>
      </div>
      {kept !== undefined && (
        <p className={'storage-note' + (kept ? ' ok' : '')}>
          {kept ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}
          <span>
            {kept === true && 'This browser has agreed to keep ShelfVis data.'}
            {kept === false && 'This browser may clear ShelfVis data when space runs low.'}
            {kept === null && 'This browser cannot say whether it will keep ShelfVis data.'}
            {kept === false && !asked && (
              <>
                {' '}
                <button className="linkish" onClick={async () => {
                  setAsked(true);
                  setKept((await requestPersistence()) ?? false);
                }}>Ask it to keep the data</button>.
              </>
            )}
            {kept === false && asked && ' It did not agree this time: browsers decide this by how much you use a site.'}
            {' '}Safari can still delete it after 7 days without a visit. A backup file is the real protection.
          </span>
        </p>
      )}

      <h4>This layout only</h4>
      <p className="hint">
        A file with just “{layoutName(layout)}”, the bin sizes it uses{library.length > 0 && <> and your {plural(library.length, 'saved custom item')}</>}, to share or to keep one version of it. It does not count as a backup.
      </p>
      <button className="btn" onClick={() => download(`${slug(layout.name)}-${stamp()}.shelfvis.json`, exportJSON(layout, library), 'application/json')}>Download this layout (.json)</button>

      <h4>Import</h4>
      <p className="hint">Choose a full backup or a single-layout file. You see what is in it first; nothing changes until you say what to do with it.</p>
      <input type="file" accept=".json,application/json" aria-label="File to import" onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])} />
      {importErr && <p className="err-box">{importErr}</p>}
      {pending?.kind === 'layout' && (
        <div className="import-ok">
          <p>Ready to import <b>{pending.layout.name}</b>: {plural(pending.layout.units.length, 'unit')}, last changed {new Date(pending.layout.updatedAt).toLocaleString()}.</p>
          {newBins.length > 0 && (
            <p className="import-library">
              {newBins.length === 1 ? 'One of its bin sizes is' : `${newBins.length} of its bin sizes are`} not here yet ({newBins.map((b) => b.code).join(', ')}): {newBins.length === 1 ? 'it' : 'they'} will be added to Custom bins.
            </p>
          )}
          <ResizedNote codes={pending.resized} />
          {pending.library.length > 0 && (
            <p className="import-library">
              The file also has {plural(pending.library.length, 'saved custom item')}: {fresh === 0 ? 'all of them are in Custom already.' : `${fresh === pending.library.length ? '' : `${fresh} of them `}will be added to Custom.`}
            </p>
          )}
          <div className="btn-row">
            <button className="btn btn-primary" onClick={() => { onImportLayout(pending.layout, pending.types, 'new', pending.library); onClose(); }}>Import as a new layout</button>
            <button className="btn btn-danger" onClick={() => { onImportLayout(pending.layout, pending.types, 'replace', pending.library); onClose(); }}>Replace "{layoutName(layout)}"</button>
          </div>
        </div>
      )}
      {pending?.kind === 'backup' && (
        <div className="import-ok import-backup">
          <BackupContents backup={pending.backup} newItems={fresh} newBins={newBins.length} />
          {pending.backup.invalid.length > 0 && (
            <label className="switch">
              <input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />
              <span>Import the other {plural(pending.backup.layouts.length, 'layout')} without {pending.backup.invalid.length === 1 ? 'it' : 'them'}</span>
            </label>
          )}
          <div className="btn-row">
            <button className="btn btn-primary" disabled={blocked} onClick={() => { onImportBackup(pending.backup, 'add'); onClose(); }}>Add to what I have</button>
            <button className="btn btn-danger" disabled={blocked} onClick={() => { onImportBackup(pending.backup, 'replace'); onClose(); }}>Replace everything</button>
          </div>
          <p className="hint">
            <b>Add</b> keeps what you have: the file’s layouts become new layouts, its bin sizes and saved custom items join yours, and your preferences stay.
            Where the file and this browser both say how many of a size you own, the larger number is kept.{' '}
            <b>Replace everything</b> first downloads a full backup of what is here now, then swaps in the file’s layouts, bins, saved custom items{pending.backup.preferences ? ' and preferences' : ''}.
          </p>
        </div>
      )}
      {skipped.length > 0 && (
        <>
          <h4>Skipped data</h4>
          <p className="hint">
            {skipped.length === 1 ? 'A saved layout' : `${skipped.length} saved layouts`} could not be read and {skipped.length === 1 ? 'was' : 'were'} set aside instead of being deleted:{' '}
            {skipped.map((s) => `"${s.name}" (${s.reason.replace(/\.$/, '')})`).join(', ')}.
          </p>
          <div className="btn-row">
            <button className="btn" onClick={() => download('shelfvis-skipped-layouts.json', JSON.stringify(skipped, null, 2), 'application/json')}>Download skipped data</button>
            <button className="btn btn-danger" onClick={() => { clearSkipped(); setSkipped([]); }}>Delete it from this browser</button>
          </div>
        </>
      )}
    </div>
  );
}
