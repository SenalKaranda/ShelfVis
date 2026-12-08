import { useSyncExternalStore } from 'react';

/**
 * A phone: the main pointer is a finger, and the shorter side of the window is under 600 px.
 *
 *  - The pointer keeps out narrow desktop windows and laptops with a touch screen (their main
 *    pointer is the mouse or trackpad).
 *  - The shorter side, not the width, so a phone turned sideways is still a phone (844 × 390),
 *    and so that tablets are not: the smallest in use are 600 px (7-inch Android) and 744 px
 *    (iPad mini) on their short side, while no phone reaches 500.
 */
const PHONE = '(pointer: coarse) and (max-width: 599px), (pointer: coarse) and (max-height: 599px)';

const query = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE) : null);

function subscribe(listener: () => void): () => void {
  const mq = query();
  mq?.addEventListener('change', listener);
  return () => mq?.removeEventListener('change', listener);
}

/** Whether this is a phone, kept up to date as the window turns or is resized. */
export const usePhone = (): boolean => useSyncExternalStore(subscribe, () => query()?.matches ?? false);
