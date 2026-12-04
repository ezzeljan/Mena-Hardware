import { describe, expect, it } from 'vitest'
import { makePartIndex, supplierFirst, type SizingPart } from '../features/projects/doorSizing'

const part = (id: string, supplier_id: string, unit_cost: number | null = 4, active = true, sku = 'MMHINGE'): SizingPart => ({
  id,
  sku,
  legend: 'MM',
  description: id,
  supplier_id,
  unit_cost,
  active,
})

describe('makePartIndex', () => {
  it("lists the sheet supplier's active parts first; price never decides", () => {
    const index = makePartIndex(
      [part('mm-dear', 'mm', 9), part('nv-cheap', 'nv', 1), part('mm-cheap', 'mm', 2), part('nv-hidden', 'nv', 0, false)],
      'nv',
    )
    expect(index.active.map((p) => p.id)).toEqual(['nv-cheap', 'mm-dear', 'mm-cheap'])
    expect(index.supplierId).toBe('nv')
  })

  it('keeps the library order without a sheet supplier', () => {
    const index = makePartIndex([part('a', 'mm', 9), part('b', 'nv', 1)])
    expect(index.active.map((p) => p.id)).toEqual(['a', 'b'])
  })

  it("looks a repeated part number up as the sheet supplier's part, even when another is cheaper", () => {
    const parts = [
      part('old', 'nv', 1, false, 'SP8530-353SC'),
      part('dk', 'dk', 37.53, true, 'SP8530-353SC'),
      part('nv', 'nv', 99, true, 'SP8530-353SC'),
    ]
    expect(makePartIndex(parts, 'nv').bySku.get('SP8530-353SC')?.id).toBe('nv')
    expect(makePartIndex(parts, 'dk').bySku.get('SP8530-353SC')?.id).toBe('dk')
    // No sheet supplier: the oldest active part.
    expect(makePartIndex(parts).bySku.get('SP8530-353SC')?.id).toBe('dk')
  })
})

describe('supplierFirst', () => {
  it('moves the supplier to the front and keeps the order otherwise', () => {
    const rows = [
      { id: 1, supplier_id: 'a' },
      { id: 2, supplier_id: 'b' },
      { id: 3, supplier_id: 'a' },
    ]
    expect(supplierFirst(rows, 'b').map((r) => r.id)).toEqual([2, 1, 3])
    expect(supplierFirst(rows, null).map((r) => r.id)).toEqual([1, 2, 3])
  })
})
