/**
 * Where keyboard focus is, and moving it out of the way.
 *
 * The shelf drawing and the tray never take focus themselves, so "focus is on
 * the page" means the shelf has the keyboard.
 */

/** True while the user is typing into a field. */
export const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

const CONTROLS = 'button, a[href], input, select, textarea, [contenteditable], [role="button"], [role="menu"], [role="radiogroup"], [role="tablist"], [role="listbox"], [role="dialog"]';

/**
 * Plain-key shortcuts (arrows, Delete, V, +/− …) belong to the shelf drawing.
 * They only apply while focus is on the page itself or the stage, never while
 * a button, menu, radio group, tab list or field has it (those use the same keys).
 */
export function focusOnStage(t: EventTarget | null): boolean {
  if (!(t instanceof Element) || t === document.body || t === document.documentElement) return true;
  return !!t.closest('[data-shortcut-scope]') && !t.closest(CONTROLS);
}

/** Take focus off whatever has it. A field that is being edited commits on blur. */
export function blurActive(onlyFields = false) {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body && (!onlyFields || isTyping(el))) el.blur();
}

/** After a drag, the browser still sends a click to whatever is under the pointer: drop it. */
export function swallowNextClick() {
  const off = () => {
    window.removeEventListener('click', stop, true);
    window.removeEventListener('pointerdown', off, true);
  };
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    off();
  };
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerdown', off, true);
}
