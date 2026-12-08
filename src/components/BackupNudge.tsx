import { Download, X } from 'lucide-react';
import { reminderText, SNOOZE_DAYS, type Reminder } from '../model/reminder';

/**
 * The backup reminder: a quiet pill in the top bar, beside Export. It is there only while there
 * are changes that no full backup has and the last backup is over a week old (or never happened).
 * One click downloads the full backup; the × hides it for a few days.
 */
export function BackupNudge({ reminder, onBackup, onDismiss }: { reminder: Reminder; onBackup: () => void; onDismiss: () => void }) {
  return (
    <div className="backup-nudge" role="status" aria-label="Backup reminder">
      <span className="backup-nudge-text">{reminderText(reminder)}</span>
      <button className="backup-nudge-go" onClick={onBackup} title="Download one file with every layout, your saved custom items and your preferences">
        <Download size={14} /> Download backup
      </button>
      <button className="backup-nudge-x" onClick={onDismiss} aria-label="Remind me later" title={`Hide this for ${SNOOZE_DAYS} days`}><X size={14} /></button>
    </div>
  );
}
