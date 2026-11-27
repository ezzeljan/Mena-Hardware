import { useRef, useState } from 'react'
import type { Part } from '@/types/database'
import { SkuAutocomplete } from '@/features/standard-sets/SkuAutocomplete'
import { Input } from '@/components/ui/input'

export interface CellMove {
  dRow: number
  dCol: number
}

interface GridCellEditorProps {
  initialValue: string
  /**
   * Search the parts library while typing: 'sku' (PART NUMBER) or
   * 'description' (DESCRIPTION). Picking a part fills the SKU, description and
   * price; typed text is kept as it is otherwise.
   */
  partSearch?: 'sku' | 'description' | null
  parts: Part[]
  /** Show each suggestion's supplier. */
  showSupplier?: boolean
  alignRight?: boolean
  onCommit: (value: string, move?: CellMove) => void
  onCancel: () => void
  onSelectPart: (part: Part) => void
}

const CELL_INPUT = 'h-6 rounded-none border-neutral-950 px-1.5 text-xs shadow-none'

/**
 * The input shown while a grid cell is being edited. It keeps the typed text
 * in its own state, so typing only re-renders this cell instead of the whole
 * hardware grid.
 */
export function GridCellEditor({
  initialValue,
  partSearch = null,
  parts,
  showSupplier = false,
  alignRight = false,
  onCommit,
  onCancel,
  onSelectPart,
}: GridCellEditorProps) {
  const [value, setValue] = useState(initialValue)
  // Once the edit is committed, cancelled or a part picked, later events
  // (the input's blur as it goes away) must not commit it again.
  const done = useRef(false)
  const finish = (fn: () => void) => {
    if (done.current) return
    done.current = true
    fn()
  }

  if (partSearch) {
    return (
      <div
        onKeyDown={(e) => {
          // A key the dropdown used (picking with Enter, closing with Escape) is handled.
          if (e.defaultPrevented) return
          if (e.key === 'Escape') {
            e.preventDefault()
            finish(onCancel)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            finish(() => onCommit(value, { dRow: 1, dCol: 0 }))
          } else if (e.key === 'Tab') {
            e.preventDefault()
            finish(() => onCommit(value, { dRow: 0, dCol: e.shiftKey ? -1 : 1 }))
          }
        }}
      >
        <SkuAutocomplete
          value={value}
          parts={parts}
          showSupplier={showSupplier}
          searchField={partSearch}
          floating
          autoFocus
          aria-label={partSearch === 'sku' ? 'Part number' : 'Description'}
          placeholder={partSearch === 'sku' ? 'SKU or description…' : 'Type to search parts…'}
          inputClassName={`${CELL_INPUT} ${partSearch === 'sku' ? 'font-mono' : ''}`}
          onChange={setValue}
          onSelectPart={(part) => finish(() => onSelectPart(part))}
          onBlur={() => finish(() => onCommit(value))}
        />
      </div>
    )
  }

  return (
    <Input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(() => onCommit(value))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(() => onCommit(value, { dRow: 1, dCol: 0 }))
        } else if (e.key === 'Tab') {
          e.preventDefault()
          finish(() => onCommit(value, { dRow: 0, dCol: e.shiftKey ? -1 : 1 }))
        } else if (e.key === 'Escape') {
          e.preventDefault()
          finish(onCancel)
        }
      }}
      className={`${CELL_INPUT} font-mono ${alignRight ? 'text-right' : ''}`}
    />
  )
}
