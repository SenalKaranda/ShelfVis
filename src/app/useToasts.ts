import { useCallback, useRef, useState } from 'react';

export type ToastKind = 'info' | 'error';

export interface Toast {
  id: number;
  msg: string;
  kind: ToastKind;
}

/** Show a short message at the bottom of the screen. Errors stay up longer. */
export type ShowToast = (msg: string, kind?: ToastKind) => void;

const SHOW_MS: Record<ToastKind, number> = { info: 2500, error: 5000 };
/** At most this many are on screen; a new one pushes the oldest out. */
const MAX_VISIBLE = 3;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const toast = useCallback<ShowToast>(
    (msg, kind = 'info') => {
      const id = ++nextId.current;
      setToasts((list) => [...list.slice(-(MAX_VISIBLE - 1)), { id, msg, kind }]);
      setTimeout(() => dismiss(id), SHOW_MS[kind]);
    },
    [dismiss],
  );

  return { toasts, toast, dismiss };
}
