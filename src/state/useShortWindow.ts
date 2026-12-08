import { useSyncExternalStore } from 'react';

/**
 * A short window: at most 860 px tall inside. A laptop screen 900 px tall leaves the page about
 * 780 to 820 px under the browser's own bars; a screen 1080 px tall leaves about 950. Below this,
 * what the left rail lists before "Show all" is kept short, so ADD is not pushed out of sight.
 */
const SHORT = '(max-height: 860px)';

const query = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(SHORT) : null);

function subscribe(listener: () => void): () => void {
  const mq = query();
  mq?.addEventListener('change', listener);
  return () => mq?.removeEventListener('change', listener);
}

/** Whether the window is short (see SHORT), kept up to date as it is resized. */
export const useShortWindow = (): boolean => useSyncExternalStore(subscribe, () => query()?.matches ?? false);
