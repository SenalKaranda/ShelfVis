import { CircleAlert } from 'lucide-react';
import type { Toast } from '../app/useToasts';

/** The stack of short messages at the bottom of the screen. Click one to dismiss it; its button (if any) acts and dismisses. */
export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={'toast ' + t.kind} onClick={() => onDismiss(t.id)}>
          {t.kind === 'error' && <CircleAlert size={15} />}
          <span className="toast-msg">{t.msg}</span>
          {t.action && (
            // The click carries on to the message itself, which dismisses it.
            <button className="toast-action" onClick={t.action.run}>{t.action.label}</button>
          )}
        </div>
      ))}
    </div>
  );
}
