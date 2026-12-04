import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HardwareCell } from '@/features/projects/quotationDisplay'

const HEADERS: Array<[string, string]> = [
  ['Closer', 'Self Closing'],
  ['Hinge', 'Hinge'],
  ['Grille', 'Door Grille'],
  ['ES', 'Electric Strike'],
  ['Lock', 'Lock'],
]

describe('HardwareCell (Builder HW column)', () => {
  it('lists only the door schedule columns, each after a check: Electric Strike as in the cell, Door Grille by name', () => {
    render(
      <HardwareCell
        part="builder"
        hardware="Closer · Hinge: LO · Grille: DG · ES: ES RS · Lock · Viewer"
        headers={HEADERS}
      />,
    )
    const items = screen.getAllByRole('listitem').map((li) => li.textContent)
    // "Viewer" comes from the comments, not a door schedule column.
    expect(items).toEqual(['Self Closing', 'Hinge: LO', 'Door Grille', 'ES RS', 'Lock'])
    expect(screen.getAllByLabelText('Yes')).toHaveLength(5)
    expect(screen.queryByText(/from comments/i)).toBeNull()
  })

  it('still lists comment items, under their heading, where all the hardware is shown together', () => {
    render(<HardwareCell hardware="Lock · Viewer" headers={HEADERS} />)
    expect(screen.getByText(/from comments/i)).toBeInTheDocument()
    expect(screen.getByTestId('comment-items')).toHaveTextContent('Viewer')
  })
})
