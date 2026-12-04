/**
 * Which hinge a door gets. There's no cost column for the hinge, so the door
 * schedule decides:
 *
 *   Type
 *   - A bathroom (the room name says "bath") -> Lift Off hinge
 *   - else the Hinge column (under HW): LO -> Lift Off, BH -> Ball Bearing
 *
 *   Size, from the DOOR TYPE column under DOOR DETAILS (or LEAF TYPE there)
 *   - MINI                -> 100X75
 *   - MAXI                -> 100X100
 *   - 40mm or thicker     -> 100X100
 *   - thinner than 40mm   -> 100X75
 *
 * A set hinge of another type or size is swapped (the same number of hinges),
 * preferring the quote sheet's supplier (else the set hinge's). Runs before
 * sizing, so extra hinges then go on the swapped line.
 */
import { toPartIndex, type PartIndex, type SizingLine, type SizingPart } from './doorSizing'

interface HingeType {
  code: string
  name: string
  /** Does a part's description say it's this type? */
  is: RegExp
}

const LIFT_OFF: HingeType = { code: 'LO', name: 'Lift Off', is: /lift\s*-?\s*off|\bLOL\b/i }
const HINGE_TYPES: HingeType[] = [
  LIFT_OFF,
  { code: 'BH', name: 'Ball Bearing', is: /ball\s*bearing|\b\d*\s*BB\b/i },
]

const isHinge = (text: string) =>
  /\bHINGES?\b/i.test(text) && !/PIVOT|SOSS|CONCEALED|CONTINUOUS|PIANO/i.test(text)

/** The Hinge column's type ("Hinge: LO"), or undefined. */
export function hingeTypeOf(hardware: string): HingeType | undefined {
  const token = hardware.split(' · ').find((t) => t.startsWith('Hinge: '))
  const value = token?.slice(7).trim().toUpperCase() ?? ''
  return HINGE_TYPES.find((h) => new RegExp(`\\b${h.code}\\b`).test(value))
}

/** A bathroom door gets lift off hinges. */
export const isBathroom = (room: string) => /bath/i.test(room)

/** The hinge size a door needs, from its DOOR TYPE detail ("MAXI 2HR PLY 47mm"), or ''. */
export function hingeSizeOf(detail: string): '100X100' | '100X75' | '' {
  if (/\bMINI\b/i.test(detail)) return '100X75'
  if (/\bMAXI\b/i.test(detail)) return '100X100'
  const mm = /(\d{2,3})\s*mm\b/i.exec(detail)
  if (!mm) return ''
  return Number(mm[1]) >= 40 ? '100X100' : '100X75'
}

const sizeOf = (text: string) => /\b(\d{2,3})\s*X\s*(\d{2,3})\b/i.exec(text)?.slice(1, 3).join('X') ?? ''

export interface HingeDoor {
  /** Hardware columns ("Closer · Hinge: LO"). */
  hardware: string
  /** The room name (a bathroom gets lift off hinges). */
  room?: string
  /** Each door's DOOR TYPE detail in the group ("MAXI 2HR PLY 47mm"). */
  doorDetails?: string[]
}

export function applyHingeType<L extends SizingLine>(
  lines: L[],
  door: string | HingeDoor,
  parts: SizingPart[] | PartIndex,
  makeLine: (part: SizingPart, qty: number) => L,
): { lines: L[]; notes: string[] } {
  const { hardware, room = '', doorDetails = [] } = typeof door === 'string' ? { hardware: door } : door
  const bathroom = isBathroom(room)
  const type = bathroom ? LIFT_OFF : hingeTypeOf(hardware)
  const sizes = [...new Set(doorDetails.map(hingeSizeOf).filter(Boolean))]
  const size = sizes.length === 1 ? sizes[0] : ''
  const notes: string[] = []
  if (sizes.length > 1) notes.push(`Hinge size: the doors need ${sizes.join(' and ')} hinges — size not changed, check by hand`)
  if (!type && !size) return { lines, notes }

  const { byId, bySku, active, supplierId } = toPartIndex(parts)
  const partOf = (l: SizingLine) =>
    (l.part_id ? byId.get(l.part_id) : undefined) ?? bySku.get(l.sku.trim().toUpperCase())
  const textOf = (l: SizingLine) => `${l.description} ${partOf(l)?.description ?? ''}`

  const label = [
    type ? `Hinge: ${type.code} (${type.name}${bathroom ? ', bathroom' : ''})` : 'Hinge',
    size ? `${size} (${doorDetails.find((d) => hingeSizeOf(d) === size)})` : '',
  ]
    .filter(Boolean)
    .join(', ')
  const i = lines.findIndex((l) => isHinge(textOf(l)))
  if (i < 0) return { lines, notes: [...notes, `${label}: the set has no hinges — add them by hand`] }
  const line = lines[i]
  const text = textOf(line)
  const typeOk = (t: string) => (type ? type.is.test(t) : LIFT_OFF.is.test(t) === LIFT_OFF.is.test(text))
  const sizeOk = (t: string) => !size || sizeOf(t) === size
  if ((!type || type.is.test(text)) && sizeOk(text)) return { lines, notes }

  const current = partOf(line)
  const currentSize = sizeOf(text)
  // The type must fit. The size too when no type is asked for; with a type
  // (a lift off for a bathroom) the size is the best fit there is.
  const candidates = active.filter((p) => isHinge(p.description) && typeOk(p.description) && (type || sizeOk(p.description)))
  const score = (p: SizingPart) =>
    Number(!!size && sizeOf(p.description) === size) * 4 +
    Number(p.supplier_id === (supplierId ?? current?.supplier_id)) * 2 +
    Number(!size && !!currentSize && sizeOf(p.description) === currentSize)
  // On a tie the sort keeps the library order (the oldest part first).
  const part = [...candidates].sort((a, b) => score(b) - score(a))[0]
  const wanted = [type?.name, size].filter(Boolean).join(' ')
  if (!part) return { lines, notes: [...notes, `${label}: no ${wanted} hinge in the parts library — not changed`] }
  if (type && type.is.test(text) && !sizeOk(part.description)) {
    return { lines, notes: [...notes, `${label}: no ${wanted} hinge in the parts library — kept ${line.sku}`] }
  }

  const out = [...lines]
  // Still the set's hinge line (origin, place): only the part changes; the
  // set's price stays when the new part has none.
  const swapped = makeLine(part, Number(line.qty_per_door))
  out[i] = { ...line, ...swapped, ...('origin' in line ? { origin: (line as { origin?: unknown }).origin } : {}), unit_price: swapped.unit_price ?? line.unit_price }
  const swapNote = part.sku === line.sku ? `${line.description} → ${part.description}` : `${line.sku} → ${part.sku}`
  return { lines: out, notes: [...notes, `${label}: ${swapNote}`] }
}
