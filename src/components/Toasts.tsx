import { CircleAlert } from 'lucide-react';
import type { Toast } from '../app/useToasts';

/** The stack of short messages at the bottom of the screen. Click one to dismiss it. */
export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={'toast ' + t.kind} onClick={() => onDismiss(t.id)}>
          {t.kind === 'error' && <CircleAlert size={15} />}
          <span>{t.msg}</span>
        </div>
      ))}
    </div>
  );
}
