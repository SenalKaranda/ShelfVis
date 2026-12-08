import { beforeEach, describe, expect, it } from 'vitest';
import {
  afterBackup, afterChange, afterDismiss, afterRestore, BACKUP_KEY, backupReminder, daysSinceBackup, initialBackupState, lastBackupText, loadBackupState,
  reminderText, saveBackupState, type BackupState,
} from './reminder';

const DAY = 24 * 60 * 60 * 1000;
/** A fixed clock: noon UTC on 8 December 2026. */
const NOW = Date.parse('2026-12-08T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const state = (patch: Partial<BackupState> = {}): BackupState => ({ lastBackupAt: null, changes: true, snoozedUntil: null, ...patch });

describe('when to remind', () => {
  it('never backed up, with changes: yes, and it says so', () => {
    const r = backupReminder(state(), NOW);
    expect(r).toEqual({ show: true, days: null });
    expect(reminderText(r)).toBe('No backup yet');
  });

  it('never backed up but nothing to back up: no', () => {
    expect(backupReminder(state({ changes: false }), NOW).show).toBe(false);
  });

  it('a backup 6 days old is recent enough; one 8 days old is not', () => {
    expect(backupReminder(state({ lastBackupAt: ago(6) }), NOW)).toEqual({ show: false, days: 6 });
    const r = backupReminder(state({ lastBackupAt: ago(8) }), NOW);
    expect(r).toEqual({ show: true, days: 8 });
    expect(reminderText(r)).toBe('Last backup 8 days ago');
  });

  it('the line is at seven days exactly: more than seven, not seven', () => {
    expect(backupReminder(state({ lastBackupAt: ago(7) }), NOW).show).toBe(false);
    expect(backupReminder(state({ lastBackupAt: ago(7) }), NOW + 1).show).toBe(true);
  });

  it('an old backup with nothing changed since: no', () => {
    expect(backupReminder(state({ lastBackupAt: ago(40), changes: false }), NOW)).toEqual({ show: false, days: 40 });
  });

  it('dismissing it snoozes it for three days, and no longer', () => {
    const snoozed = afterDismiss(state({ lastBackupAt: ago(9) }), NOW);
    expect(snoozed.snoozedUntil).toBe(new Date(NOW + 3 * DAY).toISOString());
    expect(backupReminder(snoozed, NOW).show).toBe(false);
    expect(backupReminder(snoozed, NOW + 3 * DAY - 1).show).toBe(false);
    expect(backupReminder(snoozed, NOW + 3 * DAY)).toEqual({ show: true, days: 12 });
  });

  it('a backup clears it: the changes are in the file, and the snooze is over', () => {
    const snoozed = afterDismiss(state({ lastBackupAt: ago(9) }), NOW);
    const done = afterBackup(NOW + DAY);
    expect(done).toEqual({ lastBackupAt: new Date(NOW + DAY).toISOString(), changes: false, snoozedUntil: null });
    expect(backupReminder(done, NOW + DAY).show).toBe(false);
    // a change after it does not bring the nudge back for a week…
    const changed = afterChange(done);
    expect(changed.changes).toBe(true);
    expect(backupReminder(changed, NOW + 7 * DAY).show).toBe(false);
    // …and then it does, whatever the old snooze said
    expect(backupReminder(changed, NOW + 9 * DAY)).toEqual({ show: true, days: 8 });
    expect(snoozed.snoozedUntil).not.toBeNull();
  });

  it('never in the visit in which the setup was completed; from the next visit on, the rule applies', () => {
    const fresh = afterChange(initialBackupState(false));
    expect(backupReminder(fresh, NOW, { setupThisVisit: true }).show).toBe(false);
    expect(backupReminder(state({ lastBackupAt: ago(30) }), NOW, { setupThisVisit: true }).show).toBe(false);
    expect(backupReminder(fresh, NOW, { setupThisVisit: false }).show).toBe(true);
    expect(backupReminder(fresh, NOW).show).toBe(true);
  });

  it('a clock that went backwards, or dates that are not dates, do no harm', () => {
    expect(daysSinceBackup(state({ lastBackupAt: new Date(NOW + 5 * DAY).toISOString() }), NOW)).toBe(0);
    expect(backupReminder(state({ lastBackupAt: new Date(NOW + 5 * DAY).toISOString() }), NOW).show).toBe(false);
    expect(backupReminder(state({ lastBackupAt: 'last week' }), NOW)).toEqual({ show: true, days: null });
    expect(backupReminder(state({ snoozedUntil: 'tomorrow' }), NOW).show).toBe(true);
  });

  it('afterChange leaves a state that already has changes untouched', () => {
    const s = state();
    expect(afterChange(s)).toBe(s);
  });
});

describe('restoring from a backup file', () => {
  it('counts the file as the last backup: what is here is what it has', () => {
    expect(afterRestore(ago(20), NOW)).toEqual({ lastBackupAt: ago(20), changes: false, snoozedUntil: null });
    // nothing to say until something changes; then the age of that file counts
    expect(backupReminder(afterRestore(ago(20), NOW), NOW).show).toBe(false);
    expect(backupReminder(afterChange(afterRestore(ago(20), NOW)), NOW)).toEqual({ show: true, days: 20 });
  });

  it('a file that does not say when it was made, or claims the future, counts as made now', () => {
    expect(afterRestore(null, NOW).lastBackupAt).toBe(new Date(NOW).toISOString());
    expect(afterRestore('2031-01-01T00:00:00Z', NOW).lastBackupAt).toBe(new Date(NOW).toISOString());
  });
});

describe('"Last backed up"', () => {
  const said = (s: Partial<BackupState>) => lastBackupText(state(s), NOW, 'UTC');
  it('says how long ago, and the date', () => {
    expect(said({})).toBe('never');
    expect(said({ lastBackupAt: ago(0) })).toBe('today (Dec 8)');
    expect(said({ lastBackupAt: ago(1) })).toBe('yesterday (Dec 7)');
    expect(said({ lastBackupAt: ago(3) })).toBe('3 days ago (Dec 5)');
    expect(said({ lastBackupAt: '2025-11-30T09:00:00Z' })).toBe('373 days ago (Nov 30, 2025)');
  });
});

describe('what is remembered', () => {
  let data: Map<string, string>;
  let failWrites = false;
  beforeEach(() => {
    data = new Map();
    failWrites = false;
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (failWrites) throw new Error('blocked');
        data.set(k, v);
      },
    };
  });

  it('starts from nothing; a browser that already has layouts has changes no backup holds', () => {
    expect(loadBackupState(false)).toEqual({ lastBackupAt: null, changes: false, snoozedUntil: null });
    expect(loadBackupState(true)).toEqual({ lastBackupAt: null, changes: true, snoozedUntil: null });
  });

  it('is kept under its own key, and read back as written', () => {
    const s = afterDismiss(afterChange(afterBackup(NOW)), NOW);
    expect(saveBackupState(s)).toBe(true);
    expect([...data.keys()]).toEqual([BACKUP_KEY]);
    expect(BACKUP_KEY).toBe('shelfvis.backup');
    // once something is remembered, that is what counts, whether or not there are layouts
    expect(loadBackupState(true)).toEqual(s);
    expect(loadBackupState(false)).toEqual(s);
  });

  it('survives rubbish in storage, and storage that cannot be written', () => {
    data.set(BACKUP_KEY, '{not json');
    expect(loadBackupState(true)).toEqual(initialBackupState(true));
    data.set(BACKUP_KEY, JSON.stringify({ lastBackupAt: 42, changes: 'yes', snoozedUntil: 'soon' }));
    expect(loadBackupState(true)).toEqual({ lastBackupAt: null, changes: false, snoozedUntil: null });
    failWrites = true;
    expect(saveBackupState(afterBackup(NOW))).toBe(false);
  });
});
