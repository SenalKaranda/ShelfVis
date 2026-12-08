import { useCallback, useState, type RefObject } from 'react';
import type { StageHandle } from '../components/ShelfStage';
import { applyDrop } from '../model/ops';
import type { OpResult } from '../model/ops';
import { autoPlace, payloadInfo, resolveDrop, turnedToFit, turnToFit, type DragPayload, type DropResult } from '../model/rules';
import type { SizedLayout } from '../model/types';
import { useLatest } from '../state/useLatest';
import { blurActive, swallowNextClick } from './focus';
import type { Navigation } from './useNavigation';
import type { ShowToast } from './useToasts';

/** What a drag in progress looks like right now; null between drags. */
export interface DragUI {
  /** What is being dragged, e.g. "XL bin". */
  label: string;
  /** Pointer position (client px). */
  x: number;
  y: number;
  /** Whether it could be dropped here, and where it would land. Null over nothing droppable. */
  result: DropResult | null;
  /** What the pointer is over: the shelf drawing, a shelf on the room map, or the holding area. */
  where: 'stage' | 'mini' | 'hold' | null;
  miniShelfId: string | null;
  /** Bins / columns to draw faded because they are the ones being moved. */
  faded: Set<string>;
  /** Something new that would go in turned a quarter here, because it is too deep for this shelf the way it is listed. */
  turned: boolean;
}

/**
 * Begin a possible drag from a pointerdown.
 * @param grabDX where the thing was grabbed, in inches from its left edge
 * @param click  called instead if the pointer is released without having moved
 * @param grabDZ where it was grabbed front to back, in inches behind its front face: given when it is picked
 *               up in the plan. Without it, a thing taken to the plan is held by its middle.
 */
export type StartDrag = (e: React.PointerEvent, payload: DragPayload, grabDX: number, click: () => void, grabDZ?: number) => void;

interface Deps {
  /** The newest layout, including one committed earlier in the same event. */
  layoutRef: RefObject<SizedLayout>;
  stageRef: RefObject<StageHandle | null>;
  /**
   * Commit a successful drop and settle the view. `target` is the shelf it landed on (null for the
   * holding area); `isNew` says the thing came from the rail (an ADD card or a saved custom item). Returns true if it went to a shelf that is not in view.
   */
  land: (r: OpResult, target: string | null, isNew: boolean) => boolean;
  toast: ShowToast;
  nav: Pick<Navigation, 'springOpen' | 'focusLabel'>;
  /** Called once when something new is dragged out of the rail (a press that has become a drag). */
  onLeaveRail: () => void;
}

/** The pointer has to travel this far (px) before a press becomes a drag (of a bin, or of the stage itself). */
export const DRAG_THRESHOLD = 4;
/** Hovering a shelf on the room map for this long (ms) opens it. */
const SPRING_OPEN_MS = 650;
const WONT_FIT = 'That won’t fit there.';
/** While dragging: how near the top or bottom of the rail (px) the pointer scrolls it, and by how much a frame. */
const RAIL_EDGE = 44;
const RAIL_STEP = 14;

/**
 * Drag and drop for bins, stacks and items: from the rail (ADD and CUSTOM), the
 * stage or the holding area, onto the stage, a room-map shelf or the holding area.
 *
 * One drag lives across many renders (every pointer move re-renders, and a
 * spring-open changes the shelf underneath it), so nothing inside it may use
 * values captured when it started. Everything it needs is read at the moment
 * of use, through `latest`, the layout ref and the stage ref.
 */
export function useDragController(deps: Deps): { drag: DragUI | null; startDrag: StartDrag } {
  const [drag, setDrag] = useState<DragUI | null>(null);
  const latest = useLatest(deps);

  const startDrag = useCallback<StartDrag>(
    (e, payload, grabDX, click, grabDZ) => {
      const now = () => latest.current;
      const layoutNow = () => latest.current.layoutRef.current;
      const stage = () => latest.current.stageRef.current;

      // Dragging never leaves focus on what was pressed: clear it, so a field being edited commits now
      // (to what it belongs to) and keyboard shortcuts apply to the shelf again.
      blurActive();
      const info = payloadInfo(layoutNow(), payload);
      if (!info) return;
      /** From the rail: an ADD card or a saved custom item, not something that is in the layout already. */
      const isNew = payload.kind === 'new-bin' || payload.kind === 'new-item';
      const faded = new Set<string>(payload.kind === 'bin' ? [payload.binId] : payload.kind === 'item' ? [payload.itemId] : payload.kind === 'column' ? [payload.columnId] : []);
      const s = {
        active: false, result: null as DropResult | null, where: null as DragUI['where'], spring: null as string | null, springTimer: 0,
        /** What would be dropped: the payload, or (something new, over a shelf it is too deep for) the payload turned to fit. */
        payload,
        sx: e.clientX, sy: e.clientY,
        /** Where the pointer was last, and the loop that scrolls the rail while it is held at the rail's top or bottom. */
        last: null as PointerEvent | null, raf: 0,
      };

      // The rail is one long scrolling column: something picked up at the bottom of it (a CUSTOM row) can
      // still be taken to the room map at the top, by holding it at the rail's edge.
      const railScroll = () => {
        s.raf = requestAnimationFrame(railScroll);
        const ev = s.last;
        const rail = document.querySelector<HTMLElement>('.rail');
        if (!ev || !rail) return;
        const r = rail.getBoundingClientRect();
        if (ev.clientX < r.left || ev.clientX > r.right) return;
        const dir = ev.clientY < r.top + RAIL_EDGE ? -1 : ev.clientY > r.bottom - RAIL_EDGE ? 1 : 0;
        const was = rail.scrollTop;
        if (dir) rail.scrollTop += dir * RAIL_STEP;
        // What is under the pointer has changed without the pointer moving.
        if (rail.scrollTop !== was) move(ev);
      };

      const move = (ev: PointerEvent) => {
        if (!s.active) {
          if (Math.hypot(ev.clientX - s.sx, ev.clientY - s.sy) < DRAG_THRESHOLD) return;
          s.active = true;
          document.body.classList.add('is-dragging');
          if (isNew) now().onLeaveRail();
          s.raf = requestAnimationFrame(railScroll);
        }
        s.last = ev;
        stage()?.edgeScroll(ev.clientX, ev.clientY);
        const L = layoutNow();
        let mini: string | null = null;
        s.result = null;
        s.where = null;
        s.payload = payload;
        const hit = stage()?.hitTest(ev.clientX, ev.clientY) ?? null;
        if (hit) {
          s.payload = turnToFit(L, payload, hit.shelfId);
          // Turned, it is as wide as it was deep: it stays under the pointer by its middle.
          const cur = s.payload === payload ? info : (payloadInfo(L, s.payload) ?? info);
          const grab = s.payload === payload ? grabDX : cur.w / 2;
          // Over the plan it is placed front to back as well.
          const z = hit.z === undefined ? undefined : hit.z - (s.payload === payload && grabDZ !== undefined ? grabDZ : cur.d / 2);
          s.result = resolveDrop(L, s.payload, { area: 'shelf', shelfId: hit.shelfId, x: hit.x - grab, y: hit.y, ...(z === undefined ? {} : { z }) });
          s.where = 'stage';
        } else {
          const el = document.elementFromPoint(ev.clientX, ev.clientY);
          mini = el?.closest('[data-mini-shelf]')?.getAttribute('data-mini-shelf') ?? null;
          if (mini) {
            s.payload = turnToFit(L, payload, mini);
            s.result = autoPlace(L, s.payload, mini);
            s.where = 'mini';
          } else if (el?.closest('[data-hold-zone]')) {
            s.result = { ok: true, mode: 'holding' };
            s.where = 'hold';
          }
        }
        // hover a mini shelf to open it
        if (mini !== s.spring) {
          clearTimeout(s.springTimer);
          s.spring = mini;
          if (mini) s.springTimer = window.setTimeout(() => now().nav.springOpen(mini), SPRING_OPEN_MS);
        }
        setDrag({ label: info.label, x: ev.clientX, y: ev.clientY, result: s.result, where: s.where, miniShelfId: mini, faded, turned: s.payload !== payload });
      };

      const finish = (dropIt: boolean) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('keydown', key, true);
        clearTimeout(s.springTimer);
        cancelAnimationFrame(s.raf);
        document.body.classList.remove('is-dragging');
        setDrag(null);
        if (!s.active) {
          if (dropIt) click();
          return;
        }
        swallowNextClick();
        if (!dropIt || !s.result) return;
        const { toast, land, nav } = now();
        if (!s.result.ok) return void toast(s.result.reason ?? WONT_FIT, 'error');
        const r = applyDrop(layoutNow(), s.payload, s.result);
        if (!r.ok) return void toast(r.reason ?? WONT_FIT, 'error');
        const away = land(r, s.result.shelfId ?? null, isNew);
        // Turned to fit, and standing on the floor that way (on a stack it stands as the stack does).
        if (s.payload !== payload && s.result.mode === 'floor' && s.result.shelfId) toast(turnedToFit(layoutNow(), payload, s.result.shelfId));
        // Turned as it landed, to fit the top it was put on.
        else if (s.result.turnNote) toast(s.result.turnNote);
        // Aimed at a top that cannot carry it: it stands beside instead, and the message says why.
        else if (s.result.aside && s.where === 'stage') toast(`${s.result.aside} Put beside it instead.`);
        // A new bin is ready to be named. A copy of a saved item has that item's name already.
        if (isNew && !away && payload.kind !== 'new-item') nav.focusLabel();
      };
      const up = () => finish(true);
      const cancel = () => finish(false);
      const key = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          finish(false);
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', key, true);
    },
    [latest],
  );

  return { drag, startDrag };
}
