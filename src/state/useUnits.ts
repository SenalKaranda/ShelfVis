import { useSyncExternalStore } from 'react';
import { getUnits, subscribeUnits, type Units } from '../model/units';

/**
 * The unit lengths are shown in. A component that calls this is drawn again when the unit
 * changes; so is everything it renders, unless that is memoised (which then calls it too).
 */
export const useUnits = (): Units => useSyncExternalStore(subscribeUnits, getUnits);
