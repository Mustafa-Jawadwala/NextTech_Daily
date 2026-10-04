// Pure drag logic for the mobile floating Assistant button (no React/DOM).
// Kept separate so the tap-vs-drag rule and the viewport clamping can be
// tested without a browser.

/** The same breakpoint the mobile tab bar uses, so the button is draggable
 * exactly when the bottom navigation is shown. Desktop is unaffected. */
export const MOBILE_QUERY = "(max-width: 900px)";

/** Finger/pointer travel (px) below which a gesture is still a TAP. */
export const DRAG_THRESHOLD = 6;

/** Matches .chat-fab width/height in chat-button.css. */
export const FAB_SIZE = 58;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Keep the whole button inside the viewport (top-left coordinates). */
export function clampPosition({ x, y }, size, vw, vh) {
  return {
    x: clamp(x, 0, Math.max(0, vw - size)),
    y: clamp(y, 0, Math.max(0, vh - size)),
  };
}

export const exceedsThreshold = (dx, dy, threshold = DRAG_THRESHOLD) => Math.hypot(dx, dy) >= threshold;

/**
 * One press-move-release gesture. `start` is the pointer position and the
 * button's top-left at pointerdown. Until the pointer travels past the
 * threshold the gesture is a tap (the caller lets the click open the
 * Assistant); after that it is a drag and move() returns the clamped position.
 */
export function createDragSession(start, size, vw, vh) {
  let dragging = false;
  return {
    move(x, y) {
      const dx = x - start.pointerX;
      const dy = y - start.pointerY;
      if (!dragging && !exceedsThreshold(dx, dy)) return { dragging: false, pos: null };
      dragging = true;
      return { dragging: true, pos: clampPosition({ x: start.left + dx, y: start.top + dy }, size, vw, vh) };
    },
    get dragging() {
      return dragging;
    },
  };
}
