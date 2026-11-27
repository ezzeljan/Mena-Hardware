import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ZOOM_KEY, clampZoom, readZoom, saveZoom, stepZoom } from '@/features/projects/gridZoom'

describe('grid zoom', () => {
  // The test browser has no storage of its own: a small stand-in.
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('steps by 10% between 50% and 200%', () => {
    expect(stepZoom(100, 1)).toBe(110)
    expect(stepZoom(100, -1)).toBe(90)
    expect(stepZoom(200, 1)).toBe(200)
    expect(stepZoom(50, -1)).toBe(50)
  })

  it('keeps a saved value to a whole step within the limits', () => {
    expect(clampZoom(137)).toBe(140)
    expect(clampZoom(10)).toBe(50)
    expect(clampZoom(999)).toBe(200)
    expect(clampZoom(Number.NaN)).toBe(100)
  })

  it('remembers the zoom in this browser', () => {
    expect(readZoom()).toBe(100)
    saveZoom(130)
    expect(readZoom()).toBe(130)
    window.localStorage.setItem(ZOOM_KEY, 'junk')
    expect(readZoom()).toBe(100)
  })
})
