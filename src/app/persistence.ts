/**
 * Asking the browser to keep this site's data.
 *
 * `navigator.storage.persist()` protects localStorage from being evicted when the device runs
 * low on space. Chrome, Edge and Safari decide by themselves without asking; Firefox asks the
 * person. It is not a guarantee, and it does not stop Safari from deleting the data of a site
 * that has not been visited for seven days of use: a downloaded backup is the real protection.
 */

/** Ask, from a click. Never throws, never waits; resolves to what the browser said, or null if it cannot be asked. */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    const storage = navigator.storage as StorageManager | undefined;
    if (typeof storage?.persist !== 'function') return null;
    return await storage.persist();
  } catch {
    return null;
  }
}

/** Whether the browser has agreed to keep the data; null if it cannot say. */
export async function isPersisted(): Promise<boolean | null> {
  try {
    const storage = navigator.storage as StorageManager | undefined;
    if (typeof storage?.persisted !== 'function') return null;
    return await storage.persisted();
  } catch {
    return null;
  }
}
