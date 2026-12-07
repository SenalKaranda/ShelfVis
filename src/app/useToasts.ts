import { useCallback, useEffect, useRef, useState } from 'react';

export type ToastKind = 'info' | 'error';

/** The one button a message can carry, e.g. "Undo" or "Go there". Pressing it also dismisses the message. */
export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  msg: string;
  kind: ToastKind;
  action?: ToastAction;
}

/** Show a short message at the bottom of the screen; returns its id. Errors, and messages with a button, stay up longer. */
export type ShowToast = (msg: string, kind?: ToastKind, action?: ToastAction) => number;

const SHOW_MS: Record<ToastKind, number> = { info: 2500, error: 5000 };
/** Long enough to read the message and reach its button. */
const SHOW_WITH_ACTION_MS = 7000;
/** At most this many are on screen; a new one pushes the oldest out. */
const MAX_VISIBLE = 3;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  /** The pending auto-dismiss timer of every message on screen, by id. */
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => (list.some((t) => t.id === id) ? list.filter((t) => t.id !== id) : list));
  }, []);

  const toast = useCallback<ShowToast>(
    (msg, kind = 'info', action) => {
      const id = ++nextId.current;
      // Messages leave oldest first, so the ones a new message pushes out are the oldest timers still pending.
      for (const old of [...timers.current.keys()].slice(0, -(MAX_VISIBLE - 1))) {
        window.clearTimeout(timers.current.get(old));
        timers.current.delete(old);
      }
      setToasts((list) => [...list.slice(-(MAX_VISIBLE - 1)), { id, msg, kind, action }]);
      timers.current.set(id, window.setTimeout(() => dismiss(id), action ? SHOW_WITH_ACTION_MS : SHOW_MS[kind]));
      return id;
    },
    [dismiss],
  );

  // Nothing may fire after the app is gone.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of pending.values()) window.clearTimeout(t);
      pending.clear();
    };
  }, []);

  return { toasts, toast, dismiss };
}
