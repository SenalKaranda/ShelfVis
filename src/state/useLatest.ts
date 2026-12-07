import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * A ref that always holds the value from the latest committed render.
 *
 * For callbacks that outlive the render that created them (window listeners,
 * a drag in progress, imperative handles): they read `.current` when they
 * run, so they never act on a stale layout, shelf or handler.
 *
 * The ref is updated in a layout effect, not during render: event handlers
 * only ever run after that, and a render React throws away never leaks into it.
 */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
