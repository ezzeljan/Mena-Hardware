import type { DoorGroup, ProjectLine } from '@/types/database'

/**
 * The Hardware grid's individual-doors view: every door of a door group,
 * each with the group's hardware at door qty 1 (the team breaks groups down
 * into doors). A door of a merged group keeps the room it came from.
 */
export interface DoorOfGroup {
  /** Unique in the grid: "<group id>#<n>". */
  key: string
  group: DoorGroup
  /** Its part in the group's merged_from (0 when the group isn't merged): split_door's p_part. */
  part: number
  roomName: string
  doorTag: string
  /** 1-based, within the group. */
  index: number
  /** Doors in the group. */
  total: number
}

export type GridView = 'groups' | 'doors'

/** The doors of a group, in order (by part, for a merged group). */
export function doorsOf(group: DoorGroup, doorTag = group.door_tag ?? ''): DoorOfGroup[] {
  const total = Math.max(0, Math.round(Number(group.door_qty)))
  const merged = (group.merged_from?.length ?? 0) >= 2 ? group.merged_from! : null
  const parts = merged
    ? merged.map((p, part) => ({ part, room: p.room_name, tag: p.door_tag || doorTag, qty: Math.round(Number(p.door_qty)) }))
    : [{ part: 0, room: group.room_name, tag: doorTag, qty: total }]
  const doors: DoorOfGroup[] = []
  for (const p of parts) {
    for (let i = 0; i < p.qty && doors.length < total; i++) {
      doors.push({
        key: `${group.id}#${doors.length + 1}`,
        group,
        part: p.part,
        roomName: p.room,
        doorTag: p.tag,
        index: doors.length + 1,
        total,
      })
    }
  }
  // merged_from out of step with door_qty: the rest are the group's own room.
  while (doors.length < total) {
    doors.push({
      key: `${group.id}#${doors.length + 1}`,
      group,
      part: 0,
      roomName: group.room_name,
      doorTag,
      index: doors.length + 1,
      total,
    })
  }
  return doors
}

/** A door group key without the "~<n>" a split door's group gets (the quotation's key). */
export function baseGroupKey(key: string): string {
  return key.replace(/~\d+$/, '')
}

const num = (v: unknown) => String(Number(v))

/**
 * Spaces, tabs, line breaks and non-breaking spaces off both ends: the same
 * characters as the database's trim_ws (migration 031), so a group the grid
 * offers is one split_door accepts.
 */
export function trimWs(s: string | null | undefined): string {
  return (s ?? '').replace(/^[ \t\r\n\f\v\u00a0]+|[ \t\r\n\f\v\u00a0]+$/g, '')
}

/**
 * What makes two doors' hardware the same (as split_door checks it): per
 * sheet, each line's part number, description, qty per door and unit price,
 * in any order.
 */
export function hardwareSignature(
  lines: Array<Pick<ProjectLine, 'sheet_id' | 'sku' | 'description' | 'qty_per_door' | 'unit_price'>>,
): string {
  return lines
    .map((l) =>
      [
        l.sheet_id,
        trimWs(l.sku).toUpperCase(),
        trimWs(l.description).toLowerCase(),
        num(l.qty_per_door ?? 0),
        l.unit_price === null || l.unit_price === undefined ? '-' : num(l.unit_price),
      ].join('|'),
    )
    .sort()
    .join('\n')
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  trimWs(a).toLowerCase() === trimWs(b).toLowerCase()

/**
 * Groups a door with this hardware can join: another group of the version
 * with the same door size, leaf and classification and exactly that hardware.
 */
export function matchingGroups(
  from: DoorGroup,
  doorLines: Parameters<typeof hardwareSignature>[0],
  groups: DoorGroup[],
  linesOfGroup: (groupId: string) => ProjectLine[],
): DoorGroup[] {
  const sig = hardwareSignature(doorLines)
  return groups.filter(
    (g) =>
      g.id !== from.id &&
      same(g.door_size, from.door_size) &&
      same(g.leaf, from.leaf) &&
      same(g.classification, from.classification) &&
      hardwareSignature(linesOfGroup(g.id)) === sig,
  )
}
