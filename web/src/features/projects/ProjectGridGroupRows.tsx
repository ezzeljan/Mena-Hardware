import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Flag, MessageSquare, Plus, Trash2, Split } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import type { DoorGroup, ProjectLine } from '@/types/database'
import { DoorGroupPopover } from '@/features/projects/DoorGroupPopover'
import type { GroupQuoteInfo } from '@/features/projects/groupQuoteInfo'
import type { DoorOfGroup } from '@/features/projects/doorView'
import { Button } from '@/components/ui/button'
import { AUTO_MATCH_THRESHOLD } from '@/features/projects/doorMatcher'

/** Editable grid columns: 0 sku, 1 description, 2 qty_per_door, 3 unit cost, 4 MHQT remarks. */
export type EditableCol = 0 | 1 | 2 | 3 | 4

/** Last editable column (keyboard navigation wraps after it). */
export const LAST_EDITABLE_COL: EditableCol = 4

/** Grid column headers, in the order of the NOVAS Template (door details first). */
export const GRID_COLUMNS: { label: string; align?: 'right' | 'center' }[] = [
  { label: 'ROOM NAME' },
  { label: 'DOOR TAG' },
  { label: 'DOOR SIZE' },
  { label: 'DOOR CLASSIFICATION' },
  { label: 'LEAFS' },
  { label: 'LEGEND' },
  { label: 'MANUFACTURER' },
  { label: 'PART NUMBER (SKU)' },
  { label: 'DESCRIPTION' },
  { label: 'QTY', align: 'right' },
  { label: 'COST', align: 'right' },
  { label: 'COST DOOR', align: 'right' },
  { label: 'PRICE', align: 'right' },
  { label: 'PRICE DOOR', align: 'right' },
  { label: 'HW PRICE PER DOOR TYPE', align: 'right' },
  { label: 'OVERALL HW PRICE PER TYPICAL DOOR', align: 'right' },
  { label: 'TOTAL ITEMS PER TYPICAL DOOR', align: 'center' },
  { label: 'MHQT REMARKS' },
]

/** Supplier of a line, from its Parts Library part. */
export interface LineSupplier {
  id: string
  name: string
  ownerSupplied: boolean
  /** LEGEND column: the part's legend, else "MM" for owner-supplied parts. */
  legend: string
  /** The part is from another supplier than the sheet's. */
  other: boolean
}

/** One door group in the hardware grid: its header row and its line rows. */
interface GroupRowsFragmentProps {
  group: DoorGroup
  /** Individual-doors view: this door of the group (door qty 1, its room). */
  door?: DoorOfGroup
  /** The block's key in the grid: the door's key, else the group's id (cells are "<line id>@<block key>"). */
  blockKey?: string
  doorTag: string
  groupLines: ProjectLine[]
  markupFactor: number
  editable: boolean
  supplierOf: (line: ProjectLine) => LineSupplier | null
  /** MANUFACTURER choices (every supplier) and the change handler (editable drafts). */
  suppliers?: Array<{ id: string; name: string }>
  onChangeSupplier?: (line: ProjectLine, supplierId: string | null) => void
  /** PM comments on this door group. */
  commentCount: number
  onOpenComments?: () => void
  /** Scrolled to and highlighted (picked in the comments drawer). */
  highlighted?: boolean
  renderEditableCell: (
    line: ProjectLine,
    col: EditableCol,
    display: ReactNode,
    alignRight: boolean,
    rowKey: string,
  ) => ReactNode
  onAddLine: () => void
  onDeleteLine: (line: ProjectLine) => void
  /** Clears a line's review flag (the estimator has checked it). */
  onClearFlag?: (line: ProjectLine) => void
  onMoveLine: (line: ProjectLine, dir: -1 | 1) => void
  /** Ticked to merge with other groups (editable drafts only). */
  selected?: boolean
  onToggleSelect?: () => void
  /** The group was merged: split it back into the groups it was made from. */
  onUnmerge?: () => void
  /** What the quotation said about the group (the room name's popover); null when not kept. */
  quoteInfo?: GroupQuoteInfo | null
}

const CELL = 'border border-neutral-300 px-2 py-0.5'
const NUM = 'text-right tabular-nums text-xs whitespace-nowrap'
const dash = <span className="text-neutral-400">—</span>

function GroupRowsFragment({
  group,
  door,
  blockKey = door?.key ?? group.id,
  doorTag,
  groupLines,
  markupFactor,
  editable,
  supplierOf,
  suppliers = [],
  onChangeSupplier,
  commentCount,
  onOpenComments,
  highlighted = false,
  renderEditableCell,
  onAddLine,
  onDeleteLine,
  onMoveLine,
  onClearFlag,
  selected = false,
  onToggleSelect,
  onUnmerge,
  quoteInfo = null,
}: GroupRowsFragmentProps) {
  const rowRef = useRef<HTMLTableRowElement | null>(null)
  const roomRef = useRef<HTMLButtonElement | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const flaggedCount = groupLines.filter((l) => l.review_flag?.trim()).length

  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [highlighted])

  // Template formulas: Cost Door = QTY × Cost; Price = Cost × (1 + markup);
  // Price Door = QTY × Price; per door type = Σ Price Door; overall = door qty × that.
  const doorQty = door ? 1 : Number(group.door_qty)
  const roomName = door?.roomName ?? group.room_name
  const costPerDoor = groupLines.reduce(
    (sum, l) => (l.unit_price === null ? sum : sum + Number(l.qty_per_door) * Number(l.unit_price)),
    0,
  )
  const pricePerDoor = costPerDoor * markupFactor

  return (
    <>
      {/* Door Group Header Row (matches Excel DOOR HARDWARE SET sheet) */}
      <tr
        ref={rowRef}
        className={`font-semibold text-neutral-950 transition-colors ${highlighted ? 'bg-amber-100' : 'bg-neutral-100'
          }`}
        data-group-id={group.id}
        data-door-key={door?.key}
      >
        <td className="border border-neutral-300 px-2 py-1 whitespace-nowrap">
          <span className="inline-flex items-center gap-2">
            {onToggleSelect && !door && (
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-neutral-950"
                checked={selected}
                onChange={onToggleSelect}
                aria-label={`Select ${roomName} to merge`}
                title="Select to merge with other door groups"
              />
            )}
            {/* The quotation's details, flagged lines and the import's notes. */}
            <button
              ref={roomRef}
              type="button"
              onClick={() => setDetailsOpen((o) => !o)}
              className="underline decoration-neutral-400 decoration-dotted underline-offset-2 hover:decoration-neutral-950"
              aria-expanded={detailsOpen}
              aria-haspopup="dialog"
              title="Show what the quotation says, flagged lines and suggestions"
            >
              {roomName}
            </button>
            {door && door.total > 1 && (
              <span className="text-[10px] font-normal text-neutral-500" data-testid="door-of-group">
                door {door.index} of {door.total}
              </span>
            )}
            {/* Matches are accepted without confirming: the ones to check. */}
            {!door && group.match_status === 'unmatched' && (
              <span
                className="rounded-full bg-red-100 px-1.5 py-px text-[10px] font-semibold text-red-700"
                title="No standard set matched: hardware suggested from the quotation. Check it."
                data-testid="match-badge"
              >
                No set
              </span>
            )}
            {!door &&
              group.match_status === 'auto' &&
              group.match_score !== null &&
              Number(group.match_score) < AUTO_MATCH_THRESHOLD && (
                <span
                  className="rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800"
                  title={`Low match to its standard set (${Math.round(Number(group.match_score) * 100)}%): check the set is right.`}
                  data-testid="match-badge"
                >
                  Low match {Math.round(Number(group.match_score) * 100)}%
                </span>
              )}
            {flaggedCount > 0 && (
              <span
                className="inline-flex items-center gap-0.5 rounded-full bg-orange-100 px-1.5 py-px text-[10px] font-semibold text-orange-700"
                title={`${flaggedCount} line${flaggedCount === 1 ? '' : 's'} flagged for review`}
              >
                <Flag className="h-2.5 w-2.5" aria-hidden="true" />
                {flaggedCount}
              </span>
            )}
            {detailsOpen && roomRef.current && (
              <DoorGroupPopover
                group={group}
                info={quoteInfo}
                lines={groupLines}
                anchor={roomRef.current}
                onClose={() => setDetailsOpen(false)}
              />
            )}
            {onUnmerge && !door && (
              <button
                type="button"
                onClick={onUnmerge}
                className="inline-flex items-center gap-1 rounded border border-neutral-300 bg-white px-1.5 py-px text-[10px] font-semibold text-neutral-700 hover:bg-neutral-50"
                title={`Merged from ${(group.merged_from ?? []).map((p) => `${p.room_name} (${Number(p.door_qty)})`).join(', ')}`}
                aria-label={`Unmerge ${group.room_name}`}
              >
                <Split className="h-2.5 w-2.5" />
                Unmerge
              </button>
            )}
            {onOpenComments && commentCount > 0 && (
              <button
                type="button"
                onClick={onOpenComments}
                className="inline-flex items-center gap-0.5 rounded-full bg-neutral-950 px-1.5 py-px text-[10px] font-semibold text-white hover:bg-neutral-700"
                aria-label={`${commentCount} PM comment${commentCount === 1 ? '' : 's'} on ${roomName}`}
                title="Show PM comments"
              >
                <MessageSquare className="h-2.5 w-2.5" />
                {commentCount}
              </button>
            )}
          </span>
        </td>
        <td className="border border-neutral-300 px-2 py-1 whitespace-nowrap font-normal text-neutral-700">
          {door ? door.doorTag : doorTag}
        </td>
        <td className="border border-neutral-300 px-2 py-1 whitespace-nowrap tabular-nums">
          {group.door_size || ''}
        </td>
        <td className="border border-neutral-300 px-2 py-1 whitespace-nowrap">
          {group.classification || ''}
        </td>
        <td className="border border-neutral-300 px-2 py-1 whitespace-nowrap">
          {group.leaf || ''}
        </td>
        {/* LEGEND: only the parts' legends (the quotation's hardware is in the room name's popover). */}
        <td className="border border-neutral-300 px-2 py-1" />
        <td className="border border-neutral-300 px-2 py-1" />
        <td className="border border-neutral-300 px-2 py-1" />
        {/* As in the Excel export: the label in DESCRIPTION, only the number in QTY. */}
        <td className="border border-neutral-300 px-2 py-1 text-right tabular-nums whitespace-nowrap">
          DOOR QTY:
        </td>
        <td className="border border-neutral-300 px-2 py-1 text-right tabular-nums bg-neutral-200/70 whitespace-nowrap">
          {door ? 1 : group.door_qty}
        </td>
        <td className="border border-neutral-300 px-2 py-1" />
        <td className="border border-neutral-300 px-2 py-1 text-right tabular-nums whitespace-nowrap">
          {formatCurrency(costPerDoor)}
        </td>
        <td className="border border-neutral-300 px-2 py-1" />
        <td className="border border-neutral-300 px-2 py-1 text-right tabular-nums whitespace-nowrap">
          {formatCurrency(pricePerDoor)}
        </td>
        <td className="border border-neutral-300 px-2 py-1 text-right tabular-nums font-normal whitespace-nowrap">
          {formatCurrency(pricePerDoor)}
        </td>
        <td className="border border-neutral-300 px-2 py-1 text-right tabular-nums whitespace-nowrap bg-sky-100/70">
          {formatCurrency(doorQty * pricePerDoor)}
        </td>
        <td className="border border-neutral-300 px-2 py-1" />
        <td className="border border-neutral-300 px-2 py-1" />
        {editable && (
          <td className="border border-neutral-300 px-1 py-0.5 text-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[11px]"
              onClick={onAddLine}
            >
              <Plus className="h-3 w-3" />
              <span>Add</span>
            </Button>
          </td>
        )}
      </tr>

      {/* Hardware Line Rows directly beneath */}
      {groupLines.map((line, idx) => {
        const qty = Number(line.qty_per_door)
        const cost = line.unit_price === null ? null : Number(line.unit_price)
        const price = cost === null ? null : cost * markupFactor
        const maker = supplierOf(line)

        const isAdded = line.origin === 'added'
        const addedBg = isAdded ? 'bg-green-100/80' : ''
        const noPriceBg = cost === null ? 'bg-amber-50' : addedBg

        const flag = line.review_flag?.trim() ?? ''
        const rowKey = `${line.id}@${blockKey}`
        return (
          <tr
            key={line.id}
            className={flag ? 'bg-orange-50' : 'bg-white'}
            data-flagged={flag ? 'true' : undefined}
          >
            <td className={`${CELL} whitespace-nowrap`}>
              {/* Flagged on import (e.g. a set part the quotation doesn't price): check, then clear. */}
              {flag && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700" title={flag}>
                  <Flag className="h-3 w-3" aria-hidden="true" />
                  <span>Check</span>
                  {editable && onClearFlag && (
                    <button
                      type="button"
                      className="ml-1 rounded border border-orange-300 bg-white px-1 text-[10px] font-medium text-orange-800 hover:bg-orange-100"
                      aria-label={`Clear flag: ${flag}`}
                      title={`${flag} — click when checked`}
                      onClick={() => onClearFlag(line)}
                    >
                      Clear
                    </button>
                  )}
                </span>
              )}
            </td>
            <td className={CELL} />
            <td className={CELL} />
            <td className={CELL} />
            <td className={CELL} />
            <td className={`${CELL} text-xs font-medium text-neutral-700 whitespace-nowrap ${addedBg}`}>
              {maker?.legend ?? ''}
            </td>
            <td className={`${CELL} text-xs text-neutral-700 whitespace-nowrap ${addedBg}`}>
              {editable && onChangeSupplier ? (
                // Any supplier; the part swaps to that supplier's equivalent.
                // The name as text (so the cell fits it and the "Other supplier"
                // tag), with the dropdown laid over it, invisible.
                <span className="group/maker relative inline-flex items-center gap-1 rounded-sm px-1 -mx-1 py-0.5 hover:bg-neutral-100 focus-within:bg-white focus-within:ring-1 focus-within:ring-neutral-950">
                  <span className={maker ? '' : 'text-neutral-400'}>{maker?.name ?? '—'}</span>
                  <ChevronDown
                    className="h-3 w-3 shrink-0 text-neutral-400 group-hover/maker:text-neutral-700"
                    aria-hidden="true"
                  />
                  <select
                    aria-label={`Manufacturer of ${line.sku || line.description || 'this line'}`}
                    value={maker?.id ?? ''}
                    onChange={(e) => onChangeSupplier(line, e.target.value || null)}
                    className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
                    data-testid="manufacturer-select"
                  >
                    <option value="">—</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </span>
              ) : (
                maker?.name ?? ''
              )}
              {maker?.other && (
                <span
                  className="ml-1.5 rounded border border-amber-300 bg-amber-50 px-1 py-px text-[10px] font-semibold uppercase text-amber-800"
                  title="This part is from another supplier than the sheet's"
                  data-testid="other-supplier-badge"
                >
                  Other supplier
                </span>
              )}
            </td>
            <td className={`border border-neutral-300 p-0 whitespace-nowrap ${addedBg}`}>
              {renderEditableCell(
                line,
                0,
                <span className="tabular-nums text-xs font-medium text-neutral-950 whitespace-nowrap">
                  {line.sku || dash}
                </span>,
                false,
                rowKey,
              )}
            </td>
            <td className={`border border-neutral-300 p-0 whitespace-nowrap ${addedBg}`}>
              {renderEditableCell(
                line,
                1,
                <span className="text-xs text-neutral-900 whitespace-nowrap">
                  {line.description || dash}
                </span>,
                false,
                rowKey,
              )}
            </td>
            <td className={`border border-neutral-300 p-0 whitespace-nowrap ${addedBg}`}>
              {renderEditableCell(line, 2, <span className="tabular-nums text-xs">{line.qty_per_door}</span>, true, rowKey)}
            </td>
            <td className={`border border-neutral-300 p-0 whitespace-nowrap ${noPriceBg}`}>
              {renderEditableCell(
                line,
                3,
                cost === null ? (
                  <span className="tabular-nums text-xs text-neutral-400">—</span>
                ) : (
                  <span className="tabular-nums text-xs">{formatCurrency(cost)}</span>
                ),
                true,
                rowKey,
              )}
            </td>
            <td className={`${CELL} ${NUM} text-neutral-900 ${noPriceBg}`}>
              {cost === null ? dash : formatCurrency(qty * cost)}
            </td>
            <td className={`${CELL} ${NUM} text-neutral-900 ${noPriceBg}`}>
              {price === null ? dash : formatCurrency(price)}
            </td>
            <td className={`${CELL} ${NUM} text-neutral-900 ${noPriceBg}`}>
              {price === null ? dash : formatCurrency(qty * price)}
            </td>
            <td className={CELL} />
            <td className={CELL} />
            <td className={`${CELL} text-center tabular-nums text-xs text-neutral-900`}>
              {qty * doorQty}
            </td>
            <td className="border border-neutral-300 p-0 whitespace-nowrap">
              {renderEditableCell(
                line,
                4,
                <span
                  className="block max-w-[16rem] truncate text-xs text-neutral-800"
                  title={line.mhqt_remarks || undefined}
                >
                  {line.mhqt_remarks || ''}
                </span>,
                false,
                rowKey,
              )}
            </td>
            {editable && (
              <td className="border border-neutral-300 px-1 py-0.5 text-center">
                <div className="inline-flex items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5"
                    disabled={idx === 0}
                    aria-label="Move line up"
                    onClick={() => onMoveLine(line, -1)}
                  >
                    <ArrowUp className="h-3 w-3" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5"
                    disabled={idx === groupLines.length - 1}
                    aria-label="Move line down"
                    onClick={() => onMoveLine(line, 1)}
                  >
                    <ArrowDown className="h-3 w-3" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5"
                    aria-label="Delete line"
                    onClick={() => onDeleteLine(line)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </td>
            )}
          </tr>
        )
      })}
    </>
  )
}

// One IntersectionObserver per scroll box for all the placeholders in it
// (hundreds of them in the doors view).
const watchers = new Map<Element | null, { io: IntersectionObserver; near: Map<Element, () => void> }>()
function watchNear(root: Element | null, el: Element, onNear: () => void): () => void {
  let w = watchers.get(root)
  if (!w) {
    const near = new Map<Element, () => void>()
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          const fn = near.get(e.target)
          near.delete(e.target)
          io.unobserve(e.target)
          fn?.()
        }
      },
      { root, rootMargin: '1200px 0px' },
    )
    w = { io, near }
    watchers.set(root, w)
  }
  const watcher = w
  watcher.near.set(el, onNear)
  watcher.io.observe(el)
  return () => {
    watcher.near.delete(el)
    watcher.io.unobserve(el)
    if (watcher.near.size === 0) {
      watcher.io.disconnect()
      watchers.delete(root)
    }
  }
}

/** What the grid's blocks call back into (kept in a ref, so blocks don't redraw when it changes). */
export interface GridBlockApi {
  supplierOf: (line: ProjectLine) => LineSupplier | null
  suppliers: Array<{ id: string; name: string }>
  renderEditableCell: GroupRowsFragmentProps['renderEditableCell']
  onChangeSupplier: (line: ProjectLine, supplierId: string | null, door?: DoorOfGroup) => void
  onAddLine: (group: DoorGroup, door?: DoorOfGroup) => void
  onDeleteLine: (line: ProjectLine, door?: DoorOfGroup) => void
  onClearFlag: (line: ProjectLine) => void
  onMoveLine: (groupId: string, line: ProjectLine, dir: -1 | 1) => void
  onToggleSelect: (groupId: string) => void
  onUnmerge: (group: DoorGroup) => void
  onOpenComments?: (groupId: string) => void
}

interface GridBlockProps {
  api: { current: GridBlockApi }
  group: DoorGroup
  door?: DoorOfGroup
  doorTag: string
  groupLines: ProjectLine[]
  markupFactor: number
  editable: boolean
  commentCount: number
  highlighted: boolean
  selected: boolean
  quoteInfo: GroupQuoteInfo | null
  /** The focused / edited cell when it's in this block ('' otherwise): the block redraws when it changes. */
  activeCell: string
  /** Changes when what the api reads changes (parts, suppliers, the search scope). */
  renderToken: string
  /** Drawn only once scrolled near (a big quote has thousands of rows, more by door). */
  lazy?: boolean
  /** The scroll box it's near (null until it's on screen: the placeholder waits). */
  lazyRoot?: HTMLElement | null
  columns: number
}

/**
 * One block of the grid (a door group, or one door of it) in its own <tbody>.
 * Memoized: an edit or a focus move redraws only the blocks it touches, not
 * every row of the grid. With `lazyRoot`, a placeholder of about the same
 * height stands in until the block is scrolled near.
 */
export const GridBlock = memo(function GridBlock({
  api,
  group,
  door,
  doorTag,
  groupLines,
  markupFactor,
  editable,
  commentCount,
  highlighted,
  selected,
  quoteInfo,
  lazy = false,
  lazyRoot = null,
  columns,
}: GridBlockProps) {
  const placeholderRef = useRef<HTMLTableSectionElement | null>(null)
  const [shown, setShown] = useState(!lazy)
  useEffect(() => {
    // Drawn to be highlighted (from the comments drawer): stays drawn after.
    if (highlighted && !shown) setShown(true)
    if (shown || highlighted || !lazyRoot) return
    const el = placeholderRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShown(true)
      return
    }
    return watchNear(lazyRoot, el, () => setShown(true))
  }, [shown, highlighted, lazyRoot])

  if (!shown && !highlighted) {
    return (
      <tbody ref={placeholderRef} aria-hidden="true" data-testid="grid-block-placeholder">
        <tr>
          <td colSpan={columns} style={{ height: (groupLines.length + 1) * 27 }} />
        </tr>
      </tbody>
    )
  }

  const a = api.current
  return (
    <tbody data-testid={door ? 'door-block' : 'group-block'}>
      <GroupRowsFragment
        group={group}
        door={door}
        doorTag={doorTag}
        groupLines={groupLines}
        markupFactor={markupFactor}
        supplierOf={(l) => api.current.supplierOf(l)}
        suppliers={a.suppliers}
        onChangeSupplier={(line, supplierId) => api.current.onChangeSupplier(line, supplierId, door)}
        editable={editable}
        commentCount={commentCount}
        onOpenComments={a.onOpenComments ? () => api.current.onOpenComments?.(group.id) : undefined}
        highlighted={highlighted}
        renderEditableCell={(...args) => api.current.renderEditableCell(...args)}
        onAddLine={() => api.current.onAddLine(group, door)}
        onDeleteLine={(line) => api.current.onDeleteLine(line, door)}
        onClearFlag={(line) => api.current.onClearFlag(line)}
        onMoveLine={(line, dir) => api.current.onMoveLine(group.id, line, dir)}
        selected={selected}
        onToggleSelect={editable ? () => api.current.onToggleSelect(group.id) : undefined}
        onUnmerge={editable && (group.merged_from?.length ?? 0) >= 2 ? () => api.current.onUnmerge(group) : undefined}
        quoteInfo={quoteInfo}
      />
    </tbody>
  )
})
