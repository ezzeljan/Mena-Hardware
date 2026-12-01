import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import type { DoorGroup, ProjectLine, ProjectVersion } from '@/types/database'
import { baseGroupKey, doorsOf, hardwareSignature, matchingGroups, trimWs } from '@/features/projects/doorView'
import { buildProjectExportWorkbook } from '@/features/projects/projectExcelExport'

const T = '2026-01-01T00:00:00Z'
const group = (over: Partial<DoorGroup>): DoorGroup => ({
  id: 'g1',
  version_id: 'v1',
  position: 1,
  group_key: 'G1',
  door_tag: '',
  room_name: 'Office',
  classification: 'Non rated',
  leaf: 'Single',
  door_size: '2040x820',
  door_qty: 3,
  matched_set_id: null,
  match_status: 'confirmed',
  match_score: 1,
  match_reason: '',
  pm_remarks: '',
  created_at: T,
  updated_at: T,
  ...over,
})
const line = (over: Partial<ProjectLine>): ProjectLine => ({
  id: 'l1',
  group_id: 'g1',
  sheet_id: 's1',
  position: 1,
  sku: 'H-1',
  description: 'Hinge',
  qty_per_door: 3,
  unit_price: 10,
  origin: 'set',
  part_id: null,
  created_at: T,
  updated_at: T,
  ...over,
})

describe('doorsOf', () => {
  it('lists every door of a group with its room', () => {
    const doors = doorsOf(group({ door_qty: 3 }), 'D-1')
    expect(doors.map((d) => [d.key, d.roomName, d.doorTag, d.index, d.total, d.part])).toEqual([
      ['g1#1', 'Office', 'D-1', 1, 3, 0],
      ['g1#2', 'Office', 'D-1', 2, 3, 0],
      ['g1#3', 'Office', 'D-1', 3, 3, 0],
    ])
  })

  it('keeps the room each door of a merged group came from', () => {
    const doors = doorsOf(
      group({
        door_qty: 3,
        room_name: 'Office, Store',
        merged_from: [
          { group_key: 'G1', room_name: 'Office', door_qty: 2, door_tag: '' },
          { group_key: 'G2', room_name: 'Store', door_qty: 1, door_tag: 'S' },
        ],
      }),
    )
    expect(doors.map((d) => [d.roomName, d.part, d.doorTag])).toEqual([
      ['Office', 0, ''],
      ['Office', 0, ''],
      ['Store', 1, 'S'],
    ])
  })
})

describe('matching a door to a group', () => {
  it('strips the split suffix from a key', () => {
    expect(baseGroupKey('A | B~2')).toBe('A | B')
    expect(baseGroupKey('A | B')).toBe('A | B')
  })

  it('compares hardware in any order, ignoring case, spaces and number formatting', () => {
    const a = [line({ sku: 'H-1' }), line({ id: 'l2', sku: 'L-2', description: 'Lock', qty_per_door: 1, unit_price: 80 })]
    const b = [line({ id: 'x', sku: 'l-2 ', description: ' lock', qty_per_door: 1, unit_price: 80.0 }), line({ id: 'y' })]
    expect(hardwareSignature(a)).toBe(hardwareSignature(b))
    expect(hardwareSignature(a)).not.toBe(hardwareSignature([a[0]]))
    expect(hardwareSignature([line({ unit_price: null })])).not.toBe(hardwareSignature([line({ unit_price: 0 })]))
  })

  it('trims tabs, line breaks and non-breaking spaces as the database does', () => {
    expect(trimWs(' \tHinge \r\n')).toBe('Hinge')
    expect(trimWs(null)).toBe('')
    expect(hardwareSignature([line({ description: 'Hinge\t' })])).toBe(hardwareSignature([line({})]))
  })

  it('finds groups with the same size, leaf, classification and hardware only', () => {
    const from = group({ id: 'g1' })
    const groups = [
      from,
      group({ id: 'g2', room_name: 'Store' }),
      group({ id: 'g3', room_name: 'Plant', door_size: '2340x920' }),
      group({ id: 'g4', room_name: 'Hall', leaf: 'Double' }),
      group({ id: 'g5', room_name: 'Lab' }),
    ]
    const hw = [line({})]
    const linesOf = (id: string) => (id === 'g5' ? [line({ sku: 'OTHER' })] : [line({ group_id: id })])
    expect(matchingGroups(from, hw, groups, linesOf).map((g) => g.id)).toEqual(['g2'])
  })
})

describe('export by individual door', () => {
  it('writes one block per door at door qty 1, with the same totals', async () => {
    const version: ProjectVersion = {
      id: 'v1',
      project_id: 'p1',
      quote_id: 'q1',
      version_no: 1,
      status: 'draft',
      upload_id: null,
      markup_pct: 0,
      created_by: 'u1',
      submitted_at: null,
      created_at: T,
      updated_at: T,
    }
    const groups = [
      group({ id: 'g1', door_qty: 2, door_tag: 'D-1' }),
      group({ id: 'g2', position: 2, room_name: 'Store', door_qty: 1 }),
    ]
    const lines = [line({ id: 'a', group_id: 'g1' }), line({ id: 'b', group_id: 'g2', unit_price: 5 })]
    const read = async (byDoor: boolean) => {
      const buf = await buildProjectExportWorkbook({
        projectName: 'P',
        clientName: 'C',
        scheduleNo: '1/1/2026',
        version,
        groups,
        lines,
        byDoor,
      })
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(buf)
      return wb.worksheets[0]
    }
    const result = (v: ExcelJS.CellValue) => (typeof v === 'object' && v && 'result' in v ? v.result : v)

    const byGroup = await read(false)
    const byDoor = await read(true)
    // Rows: header (5), then per block a DOOR QTY row and its one line.
    const blocks = (ws: ExcelJS.Worksheet) => {
      const out: Array<[unknown, unknown, unknown]> = []
      ws.eachRow((row, n) => {
        if (n > 5 && row.getCell(4).value === 'DOOR QTY:') out.push([row.getCell(1).value, row.getCell(2).value, row.getCell(5).value])
      })
      return out
    }
    expect(blocks(byGroup)).toEqual([
      ['Office', 'D-1', 2],
      ['Store', '', 1],
    ])
    expect(blocks(byDoor)).toEqual([
      ['Office', 'D-1', 1],
      ['Office', 'D-1', 1],
      ['Store', '', 1],
    ])
    expect(result(byDoor.getCell('E4').value)).toBe(3)
    expect(result(byDoor.getCell('K3').value)).toBe(result(byGroup.getCell('K3').value))
  })
})
