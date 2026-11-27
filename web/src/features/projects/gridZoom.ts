/** Hardware grid zoom, like Excel's: the grid's text and cells grow or shrink together. */
export const ZOOM_MIN = 50
export const ZOOM_MAX = 200
export const ZOOM_STEP = 10
export const ZOOM_DEFAULT = 100
export const ZOOM_KEY = 'mh.grid.zoom'

/** A whole step between the limits (anything else falls back to 100%). */
export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return ZOOM_DEFAULT
  const stepped = Math.round(value / ZOOM_STEP) * ZOOM_STEP
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, stepped))
}

/** One step in (+1) or out (-1). */
export function stepZoom(value: number, direction: 1 | -1): number {
  return clampZoom(clampZoom(value) + direction * ZOOM_STEP)
}

export function readZoom(): number {
  try {
    const raw = window.localStorage.getItem(ZOOM_KEY)
    return raw === null ? ZOOM_DEFAULT : clampZoom(Number(raw))
  } catch {
    return ZOOM_DEFAULT
  }
}

export function saveZoom(value: number): void {
  try {
    window.localStorage.setItem(ZOOM_KEY, String(value))
  } catch {
    /* ignore */
  }
}
