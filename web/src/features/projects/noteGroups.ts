/**
 * The rules' notes for a door group ("LOCK PREP 25: removed B0435SSS",
 * "LOCK PREP 25: added L2 (vestibule lock)", "Hinge: LO (Lift Off): ...")
 * grouped by what caused them, so one cell's changes read as one list:
 *
 *   LOCK PREP 25 (lockable)
 *     removed B0435SSS
 *     added L2 (vestibule lock)
 */

interface NoteGroup {
  /** What caused the changes ("LOCK PREP 25 (lockable)", "Hinge", "Stop"); '' for notes without one. */
  cause: string
  items: string[]
}

const LOCK_PREP = /^LOCK PREP (\S+?)(?::\s*|\s+)(.*)$/

/** "LOCK PREP 25" -> "LOCK PREP 25 (lockable)" (what the value means, when known). */
function lockCause(value: string): string {
  const prep = value.split('/')[0]
  const meaning = prep === '15' ? 'non-lockable' : prep === '25' ? 'lockable' : 'meaning not confirmed'
  return `LOCK PREP ${value} (${meaning})`
}

export function groupNotes(notes: string[]): NoteGroup[] {
  const groups: NoteGroup[] = []
  const add = (cause: string, item: string) => {
    const g = groups.find((x) => x.cause === cause)
    if (g) {
      if (!g.items.includes(item)) g.items.push(item)
    } else groups.push({ cause, items: [item] })
  }
  for (const note of notes) {
    const lock = LOCK_PREP.exec(note)
    if (lock) {
      add(lockCause(lock[1]), lock[2])
      continue
    }
    const i = note.indexOf(': ')
    // A short lead-in before ": " names the cause ("Hinge", "Stop", "Kick plate (comment)").
    if (i > 0 && i <= 40) add(note.slice(0, i), note.slice(i + 2))
    else add('', note)
  }
  // Notes without a cause last.
  return [...groups.filter((g) => g.cause), ...groups.filter((g) => !g.cause)]
}

export type NoteKind = 'flagged' | 'added' | 'changed' | 'removed'

/** What a note did: flagged (needs a look), added, removed, else changed. */
export function noteKind(item: string): NoteKind {
  if (/flagged|check|not added|pick one|by hand|not confirmed|no cost|— kept|kept the set|no part/i.test(item)) return 'flagged'
  if (/^added\b/i.test(item)) return 'added'
  if (/^removed\b/i.test(item)) return 'removed'
  return 'changed'
}

const KIND_ORDER: NoteKind[] = ['flagged', 'added', 'changed', 'removed']

/** The notes by what they did (flagged first), each kind grouped by cause. */
export function groupNotesByKind(notes: string[]): Array<{ kind: NoteKind; groups: NoteGroup[] }> {
  const byKind = new Map<NoteKind, NoteGroup[]>()
  for (const g of groupNotes(notes)) {
    for (const item of g.items) {
      const kind = noteKind(item)
      const groups = byKind.get(kind) ?? []
      byKind.set(kind, groups)
      const same = groups.find((x) => x.cause === g.cause)
      if (same) same.items.push(item)
      else groups.push({ cause: g.cause, items: [item] })
    }
  }
  return KIND_ORDER.filter((k) => byKind.has(k)).map((kind) => ({ kind, groups: byKind.get(kind)! }))
}
