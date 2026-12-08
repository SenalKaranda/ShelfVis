import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  afterBackup, afterChange, afterDismiss, afterRestore, BACKUP_KEY, backupReminder, loadBackupState, saveBackupState, type BackupState, type Reminder,
} from '../model/reminder';
import { STORE_KEY } from '../model/storage';

export interface BackupStatus {
  state: BackupState;
  /** The time the reminder was last worked out for. */
  now: number;
  reminder: Reminder;
  /** Layouts or saved custom items were saved with different content. */
  changed: () => void;
  /** A full backup was downloaded. */
  backedUp: () => void;
  /** This browser was filled from a backup file made at `exportedAt`. */
  restored: (exportedAt: string | null) => void;
  /** "Not now": hide the nudge for a few days. */
  dismiss: () => void;
}

/** Whether layouts are saved in this browser. */
function hasData(): boolean {
  try {
    return localStorage.getItem(STORE_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * What this browser remembers about backups, and whether to nudge. Kept under its own storage
 * key and shared between tabs. `setupThisVisit` holds the nudge back for the visit in which
 * setup was completed.
 */
export function useBackupState(setupThisVisit: boolean): BackupStatus {
  const [state, setState] = useState(() => loadBackupState(hasData()));
  const [now, setNow] = useState(Date.now);
  // Always the newest, so two updates in one event build on each other.
  const latest = useRef(state);

  const put = useCallback((next: BackupState) => {
    setNow(Date.now());
    if (next === latest.current) return;
    latest.current = next;
    setState(next);
    saveBackupState(next);
  }, []);

  useEffect(() => {
    // Another tab downloaded a backup, changed something, or dismissed the nudge.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== BACKUP_KEY) return;
      latest.current = loadBackupState(hasData());
      setState(latest.current);
      setNow(Date.now());
    };
    // A tab left open for days: look at the clock again when it is come back to, and now and then.
    const tick = () => setNow(Date.now());
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', tick);
    const timer = window.setInterval(tick, 30 * 60 * 1000);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', tick);
      window.clearInterval(timer);
    };
  }, []);

  const changed = useCallback(() => put(afterChange(latest.current)), [put]);
  const backedUp = useCallback(() => put(afterBackup(Date.now())), [put]);
  const restored = useCallback((exportedAt: string | null) => put(afterRestore(exportedAt, Date.now())), [put]);
  const dismiss = useCallback(() => put(afterDismiss(latest.current, Date.now())), [put]);
  const reminder = useMemo(() => backupReminder(state, now, { setupThisVisit }), [state, now, setupThisVisit]);

  return { state, now, reminder, changed, backedUp, restored, dismiss };
}
