import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatCurrency } from '@/lib/utils'
import type { DoorGroup, ProjectLine } from '@/types/database'
import type { DoorOfGroup } from '@/features/projects/doorView'

export type DoorEditChoice = { kind: 'group' } | { kind: 'split' } | { kind: 'move'; targetId: string }

interface DoorEditDialogProps {
  pending: {
    door: DoorOfGroup
    change:
      | { kind: 'update'; line: ProjectLine; next: ProjectLine }
      | { kind: 'delete'; line: ProjectLine }
      | { kind: 'add'; groupId: string }
    matches: DoorGroup[]
  } | null
  sheetName: (sheetId: string) => string
  busy: boolean
  error: string | null
  onCancel: () => void
  onChoose: (choice: DoorEditChoice) => void
}

const lineText = (l: ProjectLine) =>
  `${l.sku || '—'} ×${Number(l.qty_per_door)} ${l.description}${l.unit_price === null ? '' : ` (${formatCurrency(Number(l.unit_price))})`}`

/**
 * The individual-doors view: the estimator changed one door's hardware.
 * Apply it to every door of the group, give the door its own group, or move
 * it into a group that has exactly this hardware (same size, leaf and
 * classification).
 */
export function DoorEditDialog({ pending, sheetName, busy, error, onCancel, onChoose }: DoorEditDialogProps) {
  const [choice, setChoice] = useState<string>('group')
  useEffect(() => {
    if (pending) setChoice('group')
  }, [pending])

  if (!pending) return null
  const { door, change, matches } = pending
  const group = door.group
  const qty = Number(group.door_qty)

  const what =
    change.kind === 'update' ? (
      <>
        <span className="line-through text-neutral-500">{lineText(change.line)}</span>
        <span className="mx-1.5">→</span>
        <span className="font-medium text-neutral-950">{lineText(change.next)}</span>
      </>
    ) : change.kind === 'delete' ? (
      <>
        Remove <span className="font-medium text-neutral-950">{lineText(change.line)}</span>
      </>
    ) : (
      <>Add a new hardware item</>
    )
  const sheetId = change.kind === 'add' ? null : change.line.sheet_id

  const option = (value: string, title: string, detail: string, disabled = false) => (
    <label
      key={value}
      className={`flex items-start gap-2.5 rounded-md border px-3 py-2 text-sm ${
        disabled
          ? 'cursor-not-allowed border-neutral-200 text-neutral-400'
          : choice === value
            ? 'cursor-pointer border-neutral-950 bg-neutral-50'
            : 'cursor-pointer border-neutral-200 hover:bg-neutral-50'
      }`}
    >
      <input
        type="radio"
        name="door-edit-choice"
        className="mt-1 accent-neutral-950"
        value={value}
        checked={choice === value}
        disabled={disabled || busy}
        onChange={() => setChoice(value)}
      />
      <span className="space-y-0.5">
        <span className={`block font-medium ${disabled ? '' : 'text-neutral-950'}`}>{title}</span>
        <span className="block text-xs text-neutral-600">{detail}</span>
      </span>
    </label>
  )

  const confirm = () => {
    if (choice === 'group') onChoose({ kind: 'group' })
    else if (choice === 'split') onChoose({ kind: 'split' })
    else onChoose({ kind: 'move', targetId: choice.replace(/^move:/, '') })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="max-w-lg" data-testid="door-edit-dialog">
        <DialogHeader>
          <DialogTitle>
            Change {door.roomName} — door {door.index} of {door.total}
          </DialogTitle>
          <DialogDescription>
            All {qty} doors of this group have the same hardware. Where should this change go?
          </DialogDescription>
        </DialogHeader>

        <p className="rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-700">
          {sheetId && <span className="mr-1.5 font-semibold uppercase text-neutral-500">{sheetName(sheetId)}:</span>}
          {what}
        </p>

        <div className="space-y-2" role="radiogroup" aria-label="Apply the change to">
          {option('group', `Every door in the group (${qty} doors)`, `${group.room_name} keeps one set of hardware for all its doors.`)}
          {option(
            'split',
            'Just this door — its own group',
            `This door becomes a new group of 1 with the change; ${group.room_name} goes down to ${qty - 1} door${qty - 1 === 1 ? '' : 's'}.`,
          )}
          {matches.length === 0
            ? option(
                'move:none',
                'Move this door to a matching group',
                'No other group has the same door size, leaf, classification and this exact hardware.',
                true,
              )
            : matches.map((m) =>
                option(
                  `move:${m.id}`,
                  `Move this door to ${m.room_name}`,
                  `It has the same size, leaf, classification and hardware: it goes up to ${Number(m.door_qty) + 1} doors.`,
                ),
              )}
        </div>

        {error && (
          <p role="alert" className="border border-neutral-950 bg-neutral-50 p-2.5 text-xs text-neutral-950">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={confirm} disabled={busy || choice === 'move:none'} data-testid="door-edit-confirm">
            <Check className="h-3.5 w-3.5" />
            <span>{busy ? 'Saving…' : 'Apply'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
