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
  /** What is on screen, kept here as it changes (state follows it): a message said again while it is still up is not shown twice. */
  const shown = useRef<Toast[]>([]);
  const show = useCallback((list: Toast[]) => {
    shown.current = list;
    setToasts(list);
  }, []);

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    if (shown.current.some((t) => t.id === id)) show(shown.current.filter((t) => t.id !== id));
  }, [show]);

  const toast = useCallback<ShowToast>(
    (msg, kind = 'info', action) => {
      // The same words again (a refused key held down, say): the message on screen stays up longer instead.
      // One with a button is about one change, so each of those is shown.
      const same = action ? undefined : shown.current.find((t) => !t.action && t.kind === kind && t.msg === msg && timers.current.has(t.id));
      if (same) {
        window.clearTimeout(timers.current.get(same.id));
        timers.current.set(same.id, window.setTimeout(() => dismiss(same.id), SHOW_MS[kind]));
        return same.id;
      }
      const id = ++nextId.current;
      // Messages leave oldest first, so the ones a new message pushes out are the oldest timers still pending.
      for (const old of [...timers.current.keys()].slice(0, -(MAX_VISIBLE - 1))) {
        window.clearTimeout(timers.current.get(old));
        timers.current.delete(old);
      }
      show([...shown.current.slice(-(MAX_VISIBLE - 1)), { id, msg, kind, action }]);
      timers.current.set(id, window.setTimeout(() => dismiss(id), action ? SHOW_WITH_ACTION_MS : SHOW_MS[kind]));
      return id;
    },
    [dismiss, show],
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
