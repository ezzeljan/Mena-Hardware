import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Part } from '@/types/database'
import { Input } from '@/components/ui/input'
import { cn, formatCurrency } from '@/lib/utils'

/** Options with this id prefix are generic set items, not parts (migration 027). */
export const GENERIC_OPTION_PREFIX = 'generic:'

const MAX_SHOWN = 12
const LIST_WIDTH = 460
const GAP = 4
const MARGIN = 12

interface SkuAutocompleteProps {
  id?: string
  value: string
  parts: Part[]
  onChange: (value: string) => void
  onSelectPart: (part: Part) => void
  placeholder?: string
  /** Show each part's supplier (when parts from several suppliers are listed). */
  showSupplier?: boolean
  /** What the box holds and searches first: the part number (default) or the description. */
  searchField?: 'sku' | 'description'
  /**
   * Show the list over the page (fixed, in a portal), so a scrolling box like
   * the hardware grid doesn't clip it. Leave off inside dialogs.
   */
  floating?: boolean
  autoFocus?: boolean
  inputClassName?: string
  onBlur?: () => void
  'aria-label'?: string
}

/** How well a part matches: lower is better; null when it doesn't. */
function rankOf(part: Part, q: string, field: 'sku' | 'description'): number | null {
  const sku = part.sku.toLowerCase()
  const desc = part.description.toLowerCase()
  const [first, second] = field === 'sku' ? [sku, desc] : [desc, sku]
  // Exactly what was typed comes first ("L100" before "L1001"), so Enter picks it.
  if (first.trim() === q) return -1
  if (first.startsWith(q)) return 0
  if (first.split(/[\s/-]+/).some((w) => w.startsWith(q))) return 1
  if (first.includes(q)) return 2
  if (second.startsWith(q)) return 3
  if (second.includes(q)) return 4
  // Every word typed appears somewhere ("lever passage" -> "PASSAGE SET LEVER").
  const words = q.split(/\s+/).filter(Boolean)
  if (words.length > 1 && words.every((w) => desc.includes(w) || sku.includes(w))) return 5
  return null
}

/** The text with the typed part in bold. */
function Highlight({ text, q }: { text: string; q: string }): ReactNode {
  const i = q ? text.toLowerCase().indexOf(q) : -1
  if (i < 0) return text
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-transparent font-semibold text-inherit underline decoration-neutral-400 underline-offset-2">
        {text.slice(i, i + q.length)}
      </mark>
      {text.slice(i + q.length)}
    </>
  )
}

export function SkuAutocomplete({
  id,
  value,
  parts,
  onChange,
  onSelectPart,
  placeholder,
  showSupplier = false,
  searchField = 'sku',
  floating = false,
  autoFocus = false,
  inputClassName,
  onBlur,
  'aria-label': ariaLabel,
}: SkuAutocompleteProps) {
  const [open, setOpen] = useState(false)
  // Searching by part number, Enter picks the first match. By description,
  // nothing is picked until an arrow key or a click, so Enter keeps the text typed.
  // With nothing typed, nothing is picked either (an empty new row's Enter
  // must not quietly take the first part listed).
  const q = value.trim().toLowerCase()
  const firstIndex = searchField === 'sku' && q ? 0 : -1
  const [highlightedIndex, setHighlightedIndex] = useState(firstIndex)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null)

  const { matches, total } = useMemo(() => {
    const activeParts = parts.filter((p) => p.active)
    if (!q) return { matches: activeParts.slice(0, MAX_SHOWN), total: activeParts.length }
    const ranked: Array<{ part: Part; rank: number; i: number }> = []
    activeParts.forEach((part, i) => {
      const rank = rankOf(part, q, searchField)
      if (rank !== null) ranked.push({ part, rank, i })
    })
    // Best match first; the caller's order (e.g. this sheet's supplier first) breaks ties.
    ranked.sort((a, b) => a.rank - b.rank || a.i - b.i)
    return { matches: ranked.slice(0, MAX_SHOWN).map((r) => r.part), total: ranked.length }
  }, [q, parts, searchField])

  useEffect(() => {
    setHighlightedIndex(firstIndex)
  }, [q, matches.length, firstIndex])

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      const t = e.target as Node
      if (!containerRef.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  const listboxId = id ? `${id}-listbox` : `part-autocomplete-${searchField}-listbox`
  const isListboxOpen = open && matches.length > 0
  const activeOption = isListboxOpen && highlightedIndex >= 0 ? matches[highlightedIndex] : undefined

  // Floating: under the box (above it when there's more room there), on screen.
  useLayoutEffect(() => {
    if (!floating || !isListboxOpen) return
    const place = () => {
      const r = inputRef.current?.getBoundingClientRect()
      if (!r) return
      const width = Math.min(Math.max(r.width, LIST_WIDTH), window.innerWidth - 2 * MARGIN)
      const left = Math.min(Math.max(MARGIN, r.left), window.innerWidth - width - MARGIN)
      const below = window.innerHeight - r.bottom - GAP - MARGIN
      const above = r.top - GAP - MARGIN
      const height = listRef.current?.scrollHeight ?? 0
      const openAbove = height > below && above > below
      const maxHeight = Math.min(360, openAbove ? above : below)
      const shown = Math.min(height, maxHeight)
      setPos({ top: openAbove ? r.top - GAP - shown : r.bottom + GAP, left, width, maxHeight })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [floating, isListboxOpen, matches])

  // Keep the highlighted option in view while using the arrow keys.
  useEffect(() => {
    if (activeOption) document.getElementById(`${listboxId}-opt-${activeOption.id}`)?.scrollIntoView({ block: 'nearest' })
  }, [activeOption, listboxId])

  const pick = (part: Part) => {
    onSelectPart(part)
    setOpen(false)
  }

  const list = isListboxOpen && (
    <ul
      ref={listRef}
      id={listboxId}
      role="listbox"
      aria-label="Part suggestions"
      // Its scrollbar and padding mustn't take the focus from the input
      // (a grid cell would save the half-typed text and close).
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        'z-50 overflow-auto rounded-md border border-neutral-200 bg-white py-1 font-sans shadow-xl ring-1 ring-black/5',
        floating ? 'fixed' : 'absolute mt-1 max-h-80 w-full min-w-[min(28rem,90vw)]',
      )}
      style={
        floating
          ? { top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.width ?? LIST_WIDTH, maxHeight: pos?.maxHeight }
          : undefined
      }
      data-testid="part-suggestions"
    >
      {matches.map((part, idx) => {
        const isHighlighted = idx === highlightedIndex
        const isGeneric = part.id.startsWith(GENERIC_OPTION_PREFIX)
        return (
          <li
            key={part.id}
            id={`${listboxId}-opt-${part.id}`}
            role="option"
            aria-selected={isHighlighted}
            onMouseDown={(e) => {
              e.preventDefault()
              pick(part)
            }}
            onMouseEnter={() => setHighlightedIndex(idx)}
            className={cn(
              'flex cursor-pointer items-start justify-between gap-4 border-l-2 px-3 py-2',
              isHighlighted ? 'border-neutral-950 bg-neutral-100' : 'border-transparent',
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[13px] font-semibold tracking-tight text-neutral-950">
                  <Highlight text={part.sku} q={q} />
                </span>
                {showSupplier && part.suppliers?.name && (
                  <span className="rounded-sm bg-neutral-200/70 px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-neutral-600">
                    {part.suppliers.name}
                  </span>
                )}
              </div>
              <div className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-neutral-600">
                <Highlight text={part.description} q={q} />
              </div>
            </div>
            <div className="shrink-0 pt-px text-right text-[12.5px] font-medium tabular-nums text-neutral-900">
              {isGeneric ? (
                <span className="text-neutral-500">Generic</span>
              ) : part.unit_cost === null ? (
                <span className="text-neutral-400">No price</span>
              ) : (
                formatCurrency(Number(part.unit_cost))
              )}
            </div>
          </li>
        )
      })}
      {total > matches.length && (
        <li role="presentation" className="border-t border-neutral-100 px-3 pb-1 pt-1.5 text-[11px] text-neutral-500">
          Showing {matches.length} of {total} — keep typing to narrow it down
        </li>
      )}
    </ul>
  )

  return (
    <div ref={containerRef} className="relative">
      <Input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={isListboxOpen}
        aria-controls={listboxId}
        aria-activedescendant={activeOption ? `${listboxId}-opt-${activeOption.id}` : undefined}
        value={value}
        placeholder={placeholder ?? (searchField === 'sku' ? 'Type SKU or search library...' : 'Type to search parts...')}
        autoComplete="off"
        autoFocus={autoFocus}
        className={inputClassName}
        onFocus={() => setOpen(true)}
        onBlur={onBlur}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (!open || matches.length === 0) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setHighlightedIndex((prev) => (prev + 1) % matches.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setHighlightedIndex((prev) => (prev <= 0 ? matches.length - 1 : prev - 1))
          } else if (e.key === 'Enter') {
            const picked = highlightedIndex >= 0 ? matches[highlightedIndex] : undefined
            if (picked) {
              e.preventDefault()
              pick(picked)
            }
          } else if (e.key === 'Escape') {
            // Closes the list first; a second Escape reaches the caller.
            e.preventDefault()
            e.stopPropagation()
            setOpen(false)
          }
        }}
      />
      {floating ? list && createPortal(list, document.body) : list}
    </div>
  )
}
