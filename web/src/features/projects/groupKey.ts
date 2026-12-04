/**
 * Door group keys: "tag | room | classification | leaf | size | hardware | $costs".
 *
 * The costs part ("$Frame seal=38;Stop=7") is the door's prep / install cost
 * values: they name the parts (frame seal 38 vs 26 are different seals), so
 * doors whose costs differ get their own group. Keys saved before it have no
 * costs part and still match any costs.
 *
 * A door group is one typical door in one room: the same room, rating, leaf,
 * size (the same height and every leaf width) and hardware. The door type
 * doesn't change the hardware, so new keys have "*" for it: doors of different door types in the same room are one
 * group (listing its tags, e.g. "D-03 / D-04"). Rooms stay apart because the
 * quotation's columns don't show every hardware difference between rooms
 * (a bathroom's privacy set vs a bedroom's passage set). The room is compared
 * ignoring capitals and spacing. Doors whose hardware differs get their own
 * group.
 *
 * Groups saved earlier have the door type in the key (and "*" for the room
 * when one door type was merged across rooms); the oldest have no hardware
 * part. A re-import or version comparison still finds them: same rating,
 * leaf and size, the same room (any room for "*"), and the same hardware when
 * the old key has it.
 */

const SEP = ' | '
/** Marks the costs part of a key. */
const COSTS = '$'

/** Prep / install costs as a key part: sorted, so the column order doesn't matter. */
export function costsKeyOf(costs: Record<string, string> | undefined): string {
  const parts = Object.entries(costs ?? {})
    .filter(([, v]) => v)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
  return parts.length ? COSTS + parts.join(';') : ''
}

/** Room part of older keys whose group was merged across rooms. */
const ANY_ROOM = '*'
/** Door type part of new keys: groups are not split by door type. */
const ANY_TAG = '*'

interface GroupKeyParts {
  tag: string
  room: string
  classification: string
  leaf: string
  size: string
  hardware: string
  /** Prep / install costs ("$Frame seal=38;Stop=7"); null for keys saved before costs. */
  costs: string | null
  /** Saved before hardware was part of the key (five parts). */
  noHardware: boolean
}

export function parseGroupKey(key: string): GroupKeyParts {
  const p = key.split(SEP)
  const costs = p.length > 6 && p[p.length - 1].startsWith(COSTS) ? p.pop()! : null
  return {
    tag: p[0] ?? '',
    room: p[1] ?? '',
    classification: p[2] ?? '',
    leaf: p[3] ?? '',
    size: p[4] ?? '',
    hardware: p.slice(5).join(SEP),
    costs,
    noHardware: p.length <= 5,
  }
}

/** Room as compared in keys: capitals and spacing don't matter. */
function roomKeyOf(room: string): string {
  return room.replace(/\s+/g, ' ').trim().toUpperCase()
}

export function makeGroupKey(d: {
  room: string
  classification: string | null
  leaf: string | null
  size: string | null
  hardware: string
  /** Prep / install cost values (item -> value). */
  costs?: Record<string, string>
}): string {
  const costs = costsKeyOf(d.costs)
  return [
    ANY_TAG,
    roomKeyOf(d.room),
    d.classification ?? 'UNKNOWN',
    d.leaf ?? 'UNKNOWN',
    d.size ?? 'UNKNOWN',
    // With costs, an empty hardware part keeps the costs in their place.
    ...(d.hardware || costs ? [d.hardware] : []),
    ...(costs ? [costs] : []),
  ].join(SEP)
}

/** The hardware part of a key ('' for older keys and doors with no hardware). */
export function groupKeyHardware(key: string): string {
  return parseGroupKey(key).hardware
}

/** Rating, leaf and size: what an earlier group must share to be considered. */
export function typicalDoorOf(key: string): string {
  const k = parseGroupKey(key)
  return [k.classification, k.leaf, k.size].join(SEP)
}

/** Could `older` (an earlier group) hold the doors of `key`? */
function sameDoors(key: string, older: string): boolean {
  if (typicalDoorOf(key) !== typicalDoorOf(older)) return false
  const k = parseGroupKey(key)
  const o = parseGroupKey(older)
  const sameRoom = k.room === ANY_ROOM || o.room === ANY_ROOM || roomKeyOf(k.room) === roomKeyOf(o.room)
  const sameCosts = o.costs === null || k.costs === null || o.costs === k.costs
  return sameRoom && sameCosts && (o.noHardware || o.hardware === k.hardware)
}

/**
 * Earlier groups for a key: the same key, or older groups with the same
 * rating, leaf, size, room (any for "*"), hardware and costs (when they have them).
 * `find` gives the one whose lines to keep (the same key, else the one with
 * the most doors); `findAll` gives every earlier group the new group takes
 * doors from.
 */
export function makeGroupFinder<T extends { group_key: string; door_qty?: number | string }>(
  groups: T[],
) {
  const byKey = new Map(groups.map((g) => [g.group_key, g]))
  const byDoor = new Map<string, T[]>()
  for (const g of groups) {
    const k = typicalDoorOf(g.group_key)
    byDoor.set(k, [...(byDoor.get(k) ?? []), g])
  }
  const findAll = (key: string): T[] => {
    const exact = byKey.get(key)
    if (exact) return [exact]
    return (byDoor.get(typicalDoorOf(key)) ?? [])
      .filter((g) => sameDoors(key, g.group_key))
      .sort((a, b) => Number(b.door_qty ?? 0) - Number(a.door_qty ?? 0))
  }
  return Object.assign((key: string): T | undefined => findAll(key)[0], { findAll })
}
