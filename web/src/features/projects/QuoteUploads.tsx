import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/fetchAll'
import { ListSkeleton } from '@/components/ui/skeleton'
import { useProfileDirectory } from '@/features/account/useProfileDirectory'
import type { ProjectVersion } from '@/types/database'
import { compareDoors, type DoorChanges, type DoorRecord } from '@/features/projects/doorChanges'
import { DoorChangesSummary } from '@/features/projects/DoorChangesSummary'

interface UploadRow {
  id: string
  original_filename: string
  uploaded_by: string
  created_at: string
  parse_report: { variationRows?: Array<{ row: number; qty: number | null }> } | null
}

type StoredDoor = DoorRecord & { upload_id: string }

interface QuoteUploadItem {
  upload: UploadRow
  doorQty: number
  variationQty: number
  /** What changed since the quote's upload before it (null for the first). */
  changes: DoorChanges | null
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/**
 * One quote's quotation uploads, newest first, each compared with the quote's
 * upload before it. A quote's uploads are the ones its versions were imported
 * from (a version copied from another keeps its upload).
 */
function useQuoteUploads(versions: ProjectVersion[]) {
  const ids = useMemo(() => {
    const out: string[] = []
    for (const v of [...versions].sort((a, b) => a.version_no - b.version_no)) {
      if (v.upload_id && !out.includes(v.upload_id)) out.push(v.upload_id)
    }
    return out
  }, [versions])

  const query = useQuery({
    queryKey: ['quotation-uploads', ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('quotation_uploads')
        .select('id, original_filename, uploaded_by, created_at, parse_report')
        .in('id', ids)
      if (error) throw error
      const doors = await fetchAllRows<StoredDoor>((from, to) =>
        supabase
          .from('quotation_doors')
          .select('upload_id, door_ref, room_name, classification, leaf, door_size, qty, source_row, id')
          .in('upload_id', ids)
          .order('upload_id')
          .order('source_row')
          .order('id')
          .range(from, to),
      )
      return { uploads: (Array.isArray(data) ? data : []) as UploadRow[], doors }
    },
  })

  const items = useMemo((): QuoteUploadItem[] => {
    if (!query.data) return []
    const uploads = new Map(query.data.uploads.map((u) => [u.id, u]))
    const variationRows = new Map(
      query.data.uploads.map((u) => [u.id, new Set((u.parse_report?.variationRows ?? []).map((x) => x.row))]),
    )
    const doorsOf = new Map<string, DoorRecord[]>()
    for (const d of query.data.doors) {
      const list = doorsOf.get(d.upload_id) ?? []
      list.push({ ...d, variation: variationRows.get(d.upload_id)?.has(d.source_row) ?? false })
      doorsOf.set(d.upload_id, list)
    }
    const present = ids.filter((id) => uploads.has(id))
    return present
      .map((id, i) => {
        const doors = doorsOf.get(id) ?? []
        return {
          upload: uploads.get(id)!,
          doorQty: doors.reduce((n, d) => n + Number(d.qty), 0),
          variationQty: doors.filter((d) => d.variation).reduce((n, d) => n + Number(d.qty), 0),
          changes: i > 0 ? compareDoors(doorsOf.get(present[i - 1]) ?? [], doors) : null,
        }
      })
      .reverse()
  }, [query.data, ids])

  return { count: ids.length, items, isLoading: query.isLoading, isError: query.isError }
}

/** One quote's upload history (newest first). */
export function QuoteUploadHistory({ versions }: { versions: ProjectVersion[] }) {
  const { count, items, isLoading, isError } = useQuoteUploads(versions)
  const { byId: people } = useProfileDirectory()

  if (count === 0) return <div className="text-xs text-neutral-500">No quotation uploaded yet.</div>
  if (isLoading) return <ListSkeleton rows={2} />
  if (isError) return <div className="text-xs text-red-700">Couldn&apos;t load the uploads.</div>

  return (
    <div className="space-y-2" data-testid="quotation-uploads">
      {items.map(({ upload, doorQty, variationQty, changes }) => (
        <div key={upload.id} className="space-y-2 border border-neutral-200 bg-white p-3" data-testid="quotation-upload">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
            <span className="flex items-center gap-1.5 font-medium text-neutral-950">
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />
              {upload.original_filename}
            </span>
            <span className="text-neutral-500">
              {when(upload.created_at)}
              {people.get(upload.uploaded_by)?.full_name ? ` · ${people.get(upload.uploaded_by)!.full_name}` : ''}
            </span>
            <span className="tabular-nums text-neutral-700">{doorQty} doors</span>
            {variationQty > 0 && (
              <span className="border border-green-700 bg-green-50 px-1 text-[11px] font-semibold text-green-800">
                {variationQty} added in variation
              </span>
            )}
          </div>
          {changes ? <DoorChangesSummary changes={changes} /> : <div className="text-xs text-neutral-500">First upload.</div>}
        </div>
      ))}
    </div>
  )
}
