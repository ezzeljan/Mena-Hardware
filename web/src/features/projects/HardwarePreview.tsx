/**
 * Matching review: the parts a door group will get, against its standard set,
 * so the estimator sees at a glance what the import rules added, removed,
 * changed or flagged (the notes beside it say why).
 */

export interface PreviewLine {
  sku: string
  description: string
  qty_per_door: number | string
  origin: 'set' | 'added'
  review_flag?: string
  mhqt_remarks?: string
  /** Which standard set line this came from (its place in the set). */
  set_index?: number
}

export type PreviewKind = 'kept' | 'added' | 'changed' | 'removed'

export interface PreviewRow {
  kind: PreviewKind
  sku: string
  description: string
  qty: number
  /** Changed: what the set had ("MMHINGE ×3"). */
  from?: string
  /** Why the estimator should check it. */
  flag?: string
  remarks?: string
}

const same = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase()

/** The group's final lines against its set's lines, plus the set lines the rules removed. */
export function previewRows(setLines: PreviewLine[], lines: PreviewLine[]): PreviewRow[] {
  const used = new Set<number>()
  const rows: PreviewRow[] = lines.map((l) => {
    const qty = Number(l.qty_per_door)
    const base = { sku: l.sku, description: l.description, qty, flag: l.review_flag || undefined, remarks: l.mhqt_remarks || undefined }
    const orig = l.origin === 'set' && l.set_index !== undefined ? setLines[l.set_index] : undefined
    if (!orig) return { ...base, kind: 'added' }
    used.add(l.set_index!)
    const partChanged = !same(orig.sku, l.sku) || !same(orig.description, l.description)
    const qtyChanged = Number(orig.qty_per_door) !== qty
    if (!partChanged && !qtyChanged) return { ...base, kind: 'kept' }
    return {
      ...base,
      kind: 'changed',
      from: partChanged ? `${orig.sku} ${orig.description} ×${Number(orig.qty_per_door)}` : `×${Number(orig.qty_per_door)}`,
    }
  })
  setLines.forEach((l, i) => {
    if (!used.has(i)) rows.push({ kind: 'removed', sku: l.sku, description: l.description, qty: Number(l.qty_per_door) })
  })
  return rows
}

const LABEL: Record<PreviewKind, string> = { kept: '', added: 'Added', changed: 'Changed', removed: 'Removed' }

/** Row colours, as in the hardware grid: added green, flagged orange. */
const ROW_CLASS: Record<PreviewKind, string> = {
  kept: '',
  added: 'bg-green-100/80',
  changed: 'bg-sky-100/70',
  removed: 'bg-red-50 text-red-800 line-through decoration-red-400',
}
const TAG_CLASS: Record<PreviewKind | 'flagged', string> = {
  kept: '',
  added: 'border-green-700 text-green-800',
  changed: 'border-sky-700 text-sky-800',
  removed: 'border-red-700 text-red-800',
  flagged: 'border-orange-600 text-orange-800',
}

function Tag({ kind, children }: { kind: PreviewKind | 'flagged'; children: string }) {
  return (
    <span className={`mr-1 inline-block border bg-white px-1 text-[9px] font-semibold uppercase tracking-wider no-underline ${TAG_CLASS[kind]}`}>
      {children}
    </span>
  )
}

export function PreviewLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-[11px] text-neutral-600" data-testid="hardware-preview-legend">
      <span className="inline-flex items-center gap-1"><span className="h-3 w-3 border border-green-700 bg-green-100" />Added</span>
      <span className="inline-flex items-center gap-1"><span className="h-3 w-3 border border-sky-700 bg-sky-100" />Changed from the set</span>
      <span className="inline-flex items-center gap-1"><span className="h-3 w-3 border border-red-700 bg-red-50" />Removed from the set</span>
      <span className="inline-flex items-center gap-1"><span className="h-3 w-3 border border-orange-600 bg-orange-50" />Flagged — check it</span>
    </div>
  )
}

export function HardwarePreview({ setLines, lines }: { setLines: PreviewLine[]; lines: PreviewLine[] }) {
  const rows = previewRows(setLines, lines)
  if (rows.length === 0) return <span className="text-xs text-neutral-400">No parts</span>
  return (
    <ul className="space-y-px text-xs leading-snug" data-testid="hardware-preview">
      {rows.map((r, i) => (
        <li
          key={i}
          data-kind={r.kind}
          data-flagged={r.flag ? 'true' : undefined}
          className={`px-1 py-0.5 ${r.flag && r.kind !== 'removed' ? 'bg-orange-50 ring-1 ring-inset ring-orange-300' : ROW_CLASS[r.kind]}`}
          title={[r.from && `Set had: ${r.from}`, r.flag, r.remarks].filter(Boolean).join('\n') || undefined}
        >
          {r.kind !== 'kept' && <Tag kind={r.kind}>{LABEL[r.kind]}</Tag>}
          {r.flag && r.kind !== 'removed' && <Tag kind="flagged">Flagged</Tag>}
          <span className="tabular-nums font-semibold">{r.qty}×</span>{' '}
          <span className="font-semibold">{r.sku}</span>{' '}
          <span className={r.kind === 'removed' ? '' : 'text-neutral-600'}>{r.description}</span>
          {r.remarks && <span className="ml-1 text-[10px] font-semibold uppercase text-neutral-500">({r.remarks})</span>}
          {r.from && <div className="pl-1 text-[10px] text-sky-800">was {r.from}</div>}
        </li>
      ))}
    </ul>
  )
}
