import { describe, expect, it } from 'vitest'
import { groupDoors } from '@/features/projects/quotationGrouping'
import { makeGroupFinder, makeGroupKey } from '@/features/projects/groupKey'
import type { ParsedQuotationDoor } from '@/features/projects/quotationParser'

const door = (row: number, frameSeal: string): ParsedQuotationDoor =>
  ({
    door_ref: `Row ${row}`,
    door_tag: 'D65b',
    room_name: 'Fire Egress - Commercial',
    classification: 'FIRE RATED',
    leaf: 'SINGLE',
    door_size: '2340x920',
    qty: 1,
    source_row: row,
    hardware: 'Self Closing · Lock · Electric Strike: RS',
    prep_values: { Stop: '7', 'Frame seal': frameSeal },
  }) as unknown as ParsedQuotationDoor

describe('grouping by cost values', () => {
  it('splits doors whose prep / install costs differ (frame seal 38 vs 26)', () => {
    const groups = groupDoors([door(30, '38'), door(31, '38'), door(50, '26'), door(88, '26')])
    expect(groups.map((g) => g.source_rows)).toEqual([[30, 31], [50, 88]])
    expect(groups.map((g) => g.prep_values?.['Frame seal'])).toEqual(['38', '26'])
  })

  it('ignores the order of the cost columns', () => {
    const base = { room: 'R', classification: 'X', leaf: 'SINGLE', size: '2040x820', hardware: 'Lock' }
    expect(makeGroupKey({ ...base, costs: { Stop: '7', Closer: '22' } })).toBe(
      makeGroupKey({ ...base, costs: { Closer: '22', Stop: '7' } }),
    )
  })

  it('still finds a group saved before costs were in the key', () => {
    const base = { room: 'R', classification: 'X', leaf: 'SINGLE', size: '2040x820', hardware: 'Lock' }
    const old = { group_key: makeGroupKey(base), door_qty: 2 }
    expect(makeGroupFinder([old])(makeGroupKey({ ...base, costs: { Stop: '7' } }))).toBe(old)
  })
})
