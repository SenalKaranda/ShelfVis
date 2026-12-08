/**
 * Where keyboard focus is, and moving it out of the way.
 *
 * The shelf drawing never takes focus itself: the keyboard is the shelf's whenever nobody is
 * typing into a field.
 */

/** Kinds of <input> that take no text: a key pressed on one is not typing. */
const NOT_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

/**
 * True while the user is in a text-entry control: a text, number or search input (any input that
 * takes typing), a textarea, a select, or something contenteditable. A button, a checkbox or a
 * link is not one.
 */
export function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !NOT_TEXT.has((t as HTMLInputElement).type);
}

const ARROW_OWNERS = 'input[type="radio"], input[type="range"], [role="menu"], [role="radiogroup"], [role="tablist"], [role="listbox"]';

/**
 * Plain-key shortcuts (R, V, Delete, arrows, +/− …) apply wherever focus is, as long as nobody is
 * typing: clicking a button in the inspector leaves focus on it, and the keys still mean the
 * shelf. The one exception is the arrow keys on a control that moves by them itself (a radio
 * group, a menu, a tab list, a slider): there they stay that control's.
 */
export function controlOwnsKey(e: KeyboardEvent): boolean {
  return e.key.startsWith('Arrow') && e.target instanceof Element && !!e.target.closest(ARROW_OWNERS);
}

/**
 * A menu or a dropdown list is open (Setup, Export, the lines under ADD, "New" under CUSTOM …):
 * until it is closed the keys are its own, wherever focus happens to be.
 */
export function menuOpen(): boolean {
  return document.querySelector('[role="menu"], .menu') !== null;
}

/** The focus was last moved with Tab (true), or with the pointer (false). See trackFocusWay. */
let byTab = false;

const tabbed = (e: KeyboardEvent) => {
  if (e.key === 'Tab') byTab = true;
};
const pointed = () => {
  byTab = false;
};

/** Note how the focus is moved, by the keyboard (Tab) or by the pointer, for enterOwned. Returns what stops it. */
export function trackFocusWay(): () => void {
  window.addEventListener('keydown', tabbed, true);
  window.addEventListener('pointerdown', pointed, true);
  return () => {
    window.removeEventListener('keydown', tabbed, true);
    window.removeEventListener('pointerdown', pointed, true);
  };
}

const ENTER_OWNERS = 'button, a[href], input, select, textarea, summary, [role="button"], [role="menuitem"], [role="tab"], [role="option"], [role="checkbox"], [role="switch"]';

/**
 * Enter belongs to the control that has focus when it was reached with Tab: a keyboard user's
 * Enter presses the button they moved to. A button that was clicked keeps the focus too (see
 * controlOwnsKey), but there Enter means the shelf: it names what is selected.
 */
export function enterOwned(t: EventTarget | null): boolean {
  return byTab && t instanceof Element && !!t.closest(ENTER_OWNERS);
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
