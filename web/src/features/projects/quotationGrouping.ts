// Grouping doors and working out the summary, kept apart from the parser so the
// import wizard can re-group (applyRowInclusions) without loading the whole parser.
// Relative paths (not '@/') so it also loads in the Playwright tests.
import { makeGroupKey, parseGroupKey, typicalDoorOf } from './groupKey';
import type {
  ExcludedQuotationRow,
  ParsedDoorGroupPreview,
  ParsedQuotationDoor,
  ParseIssue,
  QuotationParseResult,
} from './quotationParser';

/** Item -> distinct values, joined with "/" ("22" + "44" -> "22/44"). */
export function joinValues(a: Record<string, string>, b: Record<string, string>): Record<string, string> {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const seen = (out[k] ?? '').split('/').filter(Boolean);
    for (const x of v.split('/')) if (x && !seen.includes(x)) seen.push(x);
    out[k] = seen.join('/');
  }
  return out;
}

/**
 * Group doors into typical doors: the same room, classification, leaf, size
 * (height and widths), hardware and prep / install cost values (the group key; see groupKey.ts). The door type doesn't change
 * the hardware, so doors of several door types in one room are one group that
 * lists them ("D-03 / D-04"). The room is compared ignoring capitals and
 * spacing; the group keeps it as first written. A door whose hardware differs
 * gets its own group.
 */
export function groupDoors(doors: ParsedQuotationDoor[]): ParsedDoorGroupPreview[] {
  const groupMap = new Map<string, ParsedDoorGroupPreview>();
  const roomsOf = new Map<string, Map<string, string>>(); // key -> ROOM -> room as first written
  const roomQty = new Map<string, Map<string, number>>(); // key -> ROOM -> doors
  const tagsOf = new Map<string, Map<string, string>>(); // key -> TAG -> tag as first written
  for (const d of doors) {
    const key = makeGroupKey({
      room: d.room_name,
      classification: d.classification,
      leaf: d.leaf,
      size: d.door_size,
      hardware: d.hardware,
      // Cost values name the parts: doors whose costs differ are apart.
      costs: d.prep_values,
    });

    const rooms = roomsOf.get(key) ?? new Map<string, string>();
    roomsOf.set(key, rooms);
    const roomKey = d.room_name.replace(/\s+/g, ' ').trim().toUpperCase();
    if (!rooms.has(roomKey)) rooms.set(roomKey, d.room_name.replace(/\s+/g, ' ').trim());
    const qtys = roomQty.get(key) ?? new Map<string, number>();
    roomQty.set(key, qtys);
    qtys.set(roomKey, (qtys.get(roomKey) ?? 0) + d.qty);
    const tags = tagsOf.get(key) ?? new Map<string, string>();
    tagsOf.set(key, tags);
    const tag = d.door_tag.trim();
    if (tag && !tags.has(tag.toUpperCase())) tags.set(tag.toUpperCase(), tag);

    const existing = groupMap.get(key);
    if (existing) {
      existing.door_qty += d.qty;
      existing.source_rows.push(d.source_row);
      existing.prep_values = joinValues(existing.prep_values ?? {}, d.prep_values ?? {});
      existing.room_name = [...rooms.values()].join(' / ');
      existing.door_tag = [...tags.values()].join(' / ');
      if (d.door_detail && !(existing.door_details ?? []).includes(d.door_detail))
        existing.door_details = [...(existing.door_details ?? []), d.door_detail];
    } else {
      groupMap.set(key, {
        position: groupMap.size + 1,
        group_key: key,
        door_tag: d.door_tag,
        room_name: d.room_name,
        classification: d.classification,
        leaf: d.leaf,
        door_size: d.door_size,
        door_qty: d.qty,
        source_rows: [d.source_row],
        hardware: d.hardware,
        match_room: d.room_name,
        extra_hinges: d.extra_hinges,
        activities: d.activities,
        lock_cost: d.lock_cost,
        door_details: d.door_detail ? [d.door_detail] : [],
        prep_values: { ...d.prep_values },
      });
    }
  }
  for (const [key, g] of groupMap) {
    // Most doors wins; on a tie, the room seen first.
    let best = '';
    let bestQty = -1;
    for (const [room, qty] of roomQty.get(key) ?? []) {
      if (qty > bestQty) [best, bestQty] = [room, qty];
    }
    g.match_room = roomsOf.get(key)?.get(best) ?? g.room_name;
  }
  // Numbered A–Z by room name (then rating, leaf, size, first row), not in
  // the file's order, so every list and the export follow the same order.
  const text = (a: string | null, b: string | null) =>
    (a ?? '').localeCompare(b ?? '', undefined, { numeric: true, sensitivity: 'base' });
  return Array.from(groupMap.values())
    .sort(
      (a, b) =>
        text(a.room_name, b.room_name) ||
        text(a.classification, b.classification) ||
        text(a.leaf, b.leaf) ||
        text(a.door_size, b.door_size) ||
        a.source_rows[0] - b.source_rows[0]
    )
    .map((g, i) => ({ ...g, position: i + 1 }));
}

/** Issues worked out from all the doors: the sheet total, and groups split by hardware. */
export function summaryIssues(
  doors: ParsedQuotationDoor[],
  groups: ParsedDoorGroupPreview[],
  excluded: ExcludedQuotationRow[],
  includedRows: Set<number>,
  sheetQtyTotal: number | null,
  sheetQtyTotalRow: number | null
): ParseIssue[] {
  const issues: ParseIssue[] = [];
  const totalDoorQty = doors.reduce((sum, d) => sum + d.qty, 0);

  if (sheetQtyTotal !== null && sheetQtyTotal !== totalDoorQty) {
    const diff = sheetQtyTotal - totalDoorQty;
    const candidates = excluded.filter((e) => e.qty !== null && !includedRows.has(e.row));
    const hint = candidates.length
      ? ` Excluded rows that have a QTY: ${candidates
          .slice(0, 12)
          .map((e) => `row ${e.row} (${e.qty})`)
          .join(', ')}${candidates.length > 12 ? ', …' : ''}.`
      : '';
    issues.push({
      row: sheetQtyTotalRow ?? 0,
      severity: 'error',
      kind: 'total',
      rawRef: 'QTY total',
      message: `The sheet's QTY total is ${sheetQtyTotal} but ${totalDoorQty} doors were read (${
        diff > 0 ? `${diff} missing` : `${-diff} extra`
      }).${hint}`,
    });
  }

  // One room's doors split by hardware: say so, so the groups aren't a surprise.
  const byBase = new Map<string, ParsedDoorGroupPreview[]>();
  for (const g of groups) {
    const base = `${typicalDoorOf(g.group_key)} | ${parseGroupKey(g.group_key).room}`;
    byBase.set(base, [...(byBase.get(base) ?? []), g]);
  }
  for (const split of byBase.values()) {
    if (split.length < 2) continue;
    const g = split[0];
    issues.push({
      row: g.source_rows[0],
      severity: 'warning',
      kind: 'group',
      // With the size: several groups can share a room name.
      rawRef: [g.door_tag, g.room_name, g.door_size].filter(Boolean).join(' · '),
      message: `Split into ${split.length} door groups because the hardware differs.`,
      splits: split.map((s) => ({
        position: s.position,
        door_tag: s.door_tag,
        door_qty: s.door_qty,
        source_rows: [...s.source_rows],
        hardware: s.hardware,
        prep_values: s.prep_values,
      })),
    });
  }
  return issues;
}

export function buildReport(r: Omit<QuotationParseResult, 'report'>): Record<string, unknown> {
  return {
    sheetName: r.sheetName,
    headerRow: r.headerRow,
    totalDataRowsScanned: r.totalDataRowsScanned,
    parsedDoorRows: r.doors.length,
    totalDoorQty: r.totalDoorQty,
    sheetQtyTotal: r.sheetQtyTotal,
    doorGroupsCount: r.groups.length,
    excludedCount: r.excludedCount,
    includedRows: r.includedRows,
    skippedCount: r.skippedCount,
    warningCount: r.issues.filter((i) => i.severity === 'warning').length,
    errorCount: r.issues.filter((i) => i.severity === 'error').length,
    excluded: r.excluded.slice(0, 100).map((e) => ({ row: e.row, reason: e.reason, qty: e.qty })),
    variationRowCount: r.variationRows.length,
    variationDoorsRemoved: r.variationRows.filter((v) => v.kind === 'removed').reduce((n, v) => n + (v.qty ?? 0), 0),
    variationDoorsAdded: r.doors.filter((d) => d.variation).reduce((n, d) => n + d.qty, 0),
    variationRows: r.variationRows.slice(0, 300),
    issues: r.issues.slice(0, 100),
  };
}

/**
 * The parse with some excluded rows included again (by row number). Doors,
 * groups, totals and the summary issues are worked out again; the original
 * parse is not changed. Rows without a usable door are ignored.
 */
export function applyRowInclusions(
  result: QuotationParseResult,
  rows: Iterable<number>
): QuotationParseResult {
  const wanted = new Set(rows);
  const extra = result.excluded
    .filter((e) => e.door && wanted.has(e.row))
    .map((e) => e.door as ParsedQuotationDoor);
  const included = new Set(extra.map((d) => d.source_row));
  // Start from the parse without any earlier inclusions.
  const prior = new Set(result.includedRows);
  const doors = [...result.doors.filter((d) => !prior.has(d.source_row)), ...extra].sort(
    (a, b) => a.source_row - b.source_row
  );
  const groups = groupDoors(doors);
  const issues = [
    ...result.issues.filter((i) => (i.kind ?? 'row') === 'row'),
    ...summaryIssues(doors, groups, result.excluded, included, result.sheetQtyTotal, result.sheetQtyTotalRow),
  ];
  const next: Omit<QuotationParseResult, 'report'> = {
    ...result,
    doors,
    groups,
    totalDoorQty: doors.reduce((s, d) => s + d.qty, 0),
    excludedCount: result.excluded.length - included.size,
    issues,
    includedRows: [...included].sort((a, b) => a - b),
  };
  return { ...next, report: buildReport(next) };
}
