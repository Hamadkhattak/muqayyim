// Module 8: where the self-view camera sits in the room — a corner of the conversation area (never over the answer
// controls), draggable, snapping to the nearest corner on release, with a minimised state; remembered in localStorage.

export const SELF_VIEW_KEY = 'interview.selfView';
export const CORNERS = ['tl', 'tr', 'bl', 'br'];
export const DEFAULT_SELF_VIEW = { corner: 'tr', minimised: false };
export const CORNER_CLASSES = { tl: 'top-2 left-2', tr: 'top-2 right-2', bl: 'bottom-2 left-2', br: 'bottom-2 right-2' };

export const loadSelfView = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(SELF_VIEW_KEY) || 'null');
    return { corner: CORNERS.includes(saved?.corner) ? saved.corner : 'tr', minimised: saved?.minimised === true };
  } catch {
    return { ...DEFAULT_SELF_VIEW };
  }
};

export const saveSelfView = (pref) => {
  try { localStorage.setItem(SELF_VIEW_KEY, JSON.stringify(pref)); } catch { /* private mode */ }
};

/** The corner nearest to a point (the dragged view's centre) inside an area of width × height. */
export const snapCorner = (x, y, width, height) => `${y < height / 2 ? 't' : 'b'}${x < width / 2 ? 'l' : 'r'}`;

/** Keeps a position inside the area. */
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
