import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { SkuAutocomplete } from '@/features/standard-sets/SkuAutocomplete'
import type { Part } from '@/types/database'

const part = (id: string, sku: string): Part =>
  ({ id, sku, description: `Part ${sku}`, supplier_id: 's1', unit_cost: 10, active: true }) as unknown as Part

describe('SkuAutocomplete', () => {
  // jsdom has no layout: keeping the highlighted option in view is a no-op here.
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {}
  })

  it('lists the exact part number first, so Enter picks it', () => {
    const onSelectPart = vi.fn()
    // The caller's order puts the longer number first (e.g. it's in the line's folder).
    render(
      <SkuAutocomplete value="L100" parts={[part('a', 'L1001'), part('b', 'L100')]} onChange={() => {}} onSelectPart={onSelectPart} />,
    )
    const input = screen.getByRole('combobox')
    fireEvent.focus(input)
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('L100')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSelectPart).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }))
  })
})
