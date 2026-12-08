/**
 * The backup reminder: what is remembered about backups, and when to say something.
 *
 * Everything lives in one browser, and a browser can lose it (cleared site data, storage
 * pressure, Safari's seven-day rule). A full backup file is the only real protection, so the app
 * keeps track of when one was last downloaded and whether anything has changed since, and nudges
 * when there are changes that no backup has and the last backup is over a week old (or never happened).
 */

/** Its own key, beside the layouts: a change of theme or view never touches it. */
export const BACKUP_KEY = 'shelfvis.backup';
/** A backup older than this, with changes since, is worth a nudge. */
export const REMIND_AFTER_DAYS = 7;
/** How long "not now" lasts. */
export const SNOOZE_DAYS = 3;
const DAY = 24 * 60 * 60 * 1000;

export interface BackupState {
  /** When a full backup was last downloaded (or restored from); null if never. */
  lastBackupAt: string | null;
  /** Layouts or saved custom items have been saved with different content since then. */
  changes: boolean;
  /** The nudge was dismissed: nothing is shown until this time, or the next backup. */
  snoozedUntil: string | null;
}

const time = (iso: string | null): number | null => {
  const t = iso === null ? NaN : Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** Whole days since the last full backup; null if there has never been one. Never negative. */
export function daysSinceBackup(state: BackupState, now: number): number | null {
  const at = time(state.lastBackupAt);
  return at === null ? null : Math.max(0, Math.floor((now - at) / DAY));
}

export interface Reminder {
  show: boolean;
  /** Whole days since the last full backup; null if there has never been one. */
  days: number | null;
}

/**
 * Whether to nudge, right now.
 *
 * Yes when there are changes no full backup has, and the last backup is more than seven days old
 * or never happened; unless it was dismissed less than three days ago. Never in the visit in
 * which the setup was completed: someone who has just arrived is not asked to back up two
 * minutes in. From their next visit on, the rule applies as written.
 */
export function backupReminder(state: BackupState, now: number, opts: { setupThisVisit?: boolean } = {}): Reminder {
  const days = daysSinceBackup(state, now);
  const at = time(state.lastBackupAt);
  const overdue = at === null || now - at > REMIND_AFTER_DAYS * DAY;
  const until = time(state.snoozedUntil);
  const snoozed = until !== null && now < until;
  return { show: state.changes && overdue && !snoozed && !opts.setupThisVisit, days };
}

/** What the nudge says. */
export function reminderText(r: Reminder): string {
  if (r.days === null) return 'No backup yet';
  return `Last backup ${r.days} days ago`;
}

/** A full backup was just downloaded: everything is in it, and any snooze is over. */
export const afterBackup = (now: number): BackupState => ({ lastBackupAt: new Date(now).toISOString(), changes: false, snoozedUntil: null });

/**
 * This browser was just filled from a backup file made at `exportedAt`: what is here is exactly
 * what that file has. (A file that does not say when it was made counts as made now.)
 */
export const afterRestore = (exportedAt: string | null, now: number): BackupState => ({
  lastBackupAt: new Date(Math.min(time(exportedAt) ?? now, now)).toISOString(),
  changes: false,
  snoozedUntil: null,
});

/** Layouts or the Custom library were saved with different content. */
export const afterChange = (state: BackupState): BackupState => (state.changes ? state : { ...state, changes: true });

/** The nudge was dismissed. */
export const afterDismiss = (state: BackupState, now: number): BackupState => ({ ...state, snoozedUntil: new Date(now + SNOOZE_DAYS * DAY).toISOString() });

/**
 * "3 days ago (Dec 5)", "today (Dec 8)", "never". The date is in the reader's own time zone
 * unless one is given.
 */
export function lastBackupText(state: BackupState, now: number, timeZone?: string): string {
  const at = time(state.lastBackupAt);
  const days = daysSinceBackup(state, now);
  if (at === null || days === null) return 'never';
  const date = new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }), timeZone });
  return `${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`} (${date})`;
}

/**
 * What a browser with nothing remembered starts from. If it already holds saved layouts (from
 * before the reminder existed), none of that is in a full backup, so it counts as changes.
 */
export const initialBackupState = (hasData: boolean): BackupState => ({ lastBackupAt: null, changes: hasData, snoozedUntil: null });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const date = (v: unknown): string | null => (typeof v === 'string' && time(v) !== null ? v : null);

/** Read what is remembered. Never throws: anything unreadable is the same as nothing remembered. */
export function loadBackupState(hasData: boolean): BackupState {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null');
    if (!isObj(v)) return initialBackupState(hasData);
    return { lastBackupAt: date(v.lastBackupAt), changes: v.changes === true, snoozedUntil: date(v.snoozedUntil) };
  } catch {
    return initialBackupState(hasData);
  }
}

/** Returns false if it could not be written. */
export function saveBackupState(state: BackupState): boolean {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
