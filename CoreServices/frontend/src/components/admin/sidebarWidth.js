// Admin sidebar width: dragged or set with the keyboard, kept between MIN and MAX, remembered in this browser.

export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 400;
export const SIDEBAR_DEFAULT = 256; // the old fixed width (w-64)
export const SIDEBAR_STEP = 16; // arrow keys; Shift + arrow = 4 steps
const STORAGE_KEY = 'muqayyim.admin.sidebarWidth';

export function clampWidth(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return SIDEBAR_DEFAULT;
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, n)));
}

export function loadWidth() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === null ? SIDEBAR_DEFAULT : clampWidth(saved);
  } catch {
    return SIDEBAR_DEFAULT;
  }
}

export function saveWidth(width) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(clampWidth(width)));
  } catch {
    // storage blocked: the width still works for this page view
  }
}

// Width after a key press on the resize handle, or null when the key does nothing.
export function widthForKey(width, key, shift = false) {
  const step = SIDEBAR_STEP * (shift ? 4 : 1);
  if (key === 'ArrowLeft') return clampWidth(width - step);
  if (key === 'ArrowRight') return clampWidth(width + step);
  if (key === 'Home') return SIDEBAR_MIN;
  if (key === 'End') return SIDEBAR_MAX;
  return null;
}
