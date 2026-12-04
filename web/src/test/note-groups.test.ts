import { describe, expect, it } from 'vitest'
import { groupNotes } from '@/features/projects/noteGroups'

describe('groupNotes', () => {
  it("groups one cell's changes under it, with what the lock prep means", () => {
    expect(
      groupNotes([
        'LOCK PREP 25: removed B0435SSS',
        'LOCK PREP 25: added L2 (vestibule lock)',
        'Hinge: LO (Lift Off): MMHINGE → MMHINGELIFTOFF',
        'LOCK PREP 25: added K1A (cylinder)',
        'LOCK PREP 15 means non-lockable, but the Builder Schedule says YES',
        'Closer 1 → 2 (priced in the quotation)',
      ]),
    ).toEqual([
      { cause: 'LOCK PREP 25 (lockable)', items: ['removed B0435SSS', 'added L2 (vestibule lock)', 'added K1A (cylinder)'] },
      { cause: 'Hinge', items: ['LO (Lift Off): MMHINGE → MMHINGELIFTOFF'] },
      { cause: 'LOCK PREP 15 (non-lockable)', items: ['means non-lockable, but the Builder Schedule says YES'] },
      // No short lead-in: listed last, without a cause.
      { cause: '', items: ['Closer 1 → 2 (priced in the quotation)'] },
    ])
  })

  it('an unconfirmed lock prep value says so', () => {
    expect(groupNotes(['LOCK PREP 30: meaning not confirmed yet — check the lock'])[0].cause).toBe(
      'LOCK PREP 30 (meaning not confirmed)',
    )
  })
})

describe('groupNotesByKind', () => {
  it('puts each note under Flagged, Added, Changed or Removed, flagged first', async () => {
    const { groupNotesByKind } = await import('@/features/projects/noteGroups')
    const out = groupNotesByKind([
      'CAVITY SLIDING ROUND PRIVACY LOCK: no part to quote it with — pick one',
      'Stop: added MM (priced in the quotation)',
      'LOCK PREP 25: added L1 (storeroom lock)',
      'LOCK PREP 25: removed B0435SSS',
      'Hinge: LO (Lift Off, bathroom), 100X75: the set has no hinges — add them by hand',
      'SLIDING DOOR TRACK → MMSLIDTRACK (the default part)',
    ])
    expect(out.map((k) => k.kind)).toEqual(['flagged', 'added', 'changed', 'removed'])
    expect(out[0].groups.map((g) => g.cause)).toEqual(['CAVITY SLIDING ROUND PRIVACY LOCK', 'Hinge'])
    expect(out[1].groups.map((g) => g.cause)).toEqual(['Stop', 'LOCK PREP 25 (lockable)'])
    expect(out[2].groups[0].items).toEqual(['SLIDING DOOR TRACK → MMSLIDTRACK (the default part)'])
    expect(out[3].groups[0]).toEqual({ cause: 'LOCK PREP 25 (lockable)', items: ['removed B0435SSS'] })
  })
})
