import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HardwarePreview, previewRows, type PreviewLine } from '@/features/projects/HardwarePreview'

const set = (sku: string, description: string, qty: number, set_index: number): PreviewLine => ({
  sku, description, qty_per_door: qty, origin: 'set', set_index,
})
const SET: PreviewLine[] = [
  set('MMHINGE', 'HINGES 100X100', 3, 0),
  set('1500BCSIL', 'CLOSER', 1, 1),
  set('B0163SSS', 'PASSAGE SET', 1, 2),
  set('MMDOORSTOP', '290 DOOR STOP', 1, 3),
]

describe('previewRows', () => {
  it('marks kept, changed, added, flagged and removed parts', () => {
    const lines: PreviewLine[] = [
      { ...SET[0], description: 'HINGES 100X75', qty_per_door: 4 }, // hinge size + extra hinge
      SET[1],
      { ...SET[2], review_flag: 'Not priced in the quotation' },
      { sku: 'ELECTRICSTRIKE', description: 'BY SECURITY', qty_per_door: 1, origin: 'added', mhqt_remarks: 'BY OTHERS' },
    ]
    const rows = previewRows(SET, lines)
    expect(rows.map((r) => [r.kind, r.sku, r.qty, !!r.flag])).toEqual([
      ['changed', 'MMHINGE', 4, false],
      ['kept', '1500BCSIL', 1, false],
      ['kept', 'B0163SSS', 1, true],
      ['added', 'ELECTRICSTRIKE', 1, false],
      ['removed', 'MMDOORSTOP', 1, false],
    ])
    expect(rows[0].from).toBe('MMHINGE HINGES 100X100 ×3')
  })

  it('a quantity change alone says what it was', () => {
    const closer = { ...SET[1], set_index: 0 }
    const rows = previewRows([closer], [{ ...closer, qty_per_door: 2 }])
    expect(rows[0]).toMatchObject({ kind: 'changed', from: '×1' })
  })

  it('without a standard set every part is added', () => {
    const rows = previewRows([], [{ sku: 'MMHINGE', description: 'HINGES 100X75', qty_per_door: 3, origin: 'added' }])
    expect(rows.map((r) => r.kind)).toEqual(['added'])
  })
})

describe('HardwarePreview', () => {
  it('labels each status in words as well as colour', () => {
    render(
      <HardwarePreview
        setLines={SET.slice(0, 2)}
        lines={[{ ...SET[0], review_flag: 'check' }, { sku: 'KP', description: 'KICK PLATE', qty_per_door: 1, origin: 'added' }]}
      />,
    )
    expect(screen.getByText('Flagged')).toBeInTheDocument()
    expect(screen.getByText('Added')).toBeInTheDocument()
    expect(screen.getByText('Removed')).toBeInTheDocument()
    expect(screen.getByText('1500BCSIL').closest('li')).toHaveAttribute('data-kind', 'removed')
  })
})
