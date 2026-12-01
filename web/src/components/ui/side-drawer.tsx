import { useRef, type ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * A panel that slides in from the right, like the PM comments drawer. It is
 * not modal: the page behind stays usable and scrollable (no scroll lock, so
 * a large grid isn't laid out again when it opens). Escape closes it only
 * while focus is inside it, so Escape in the grid (cancelling a cell edit)
 * doesn't.
 */
export function SideDrawer({
  open,
  onOpenChange,
  title,
  description,
  icon,
  width = 'max-w-md',
  testId,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  /** Tailwind max-width class for the panel. */
  width?: string
  testId?: string
  children: ReactNode
}) {
  const contentRef = useRef<HTMLDivElement | null>(null)
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          ref={contentRef}
          {...(description ? {} : { 'aria-describedby': undefined })}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (!contentRef.current?.contains(document.activeElement)) e.preventDefault()
          }}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className={cn(
            'fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-neutral-300 bg-white shadow-2xl data-[state=open]:animate-in data-[state=open]:slide-in-from-right',
            width,
          )}
          data-testid={testId}
        >
          <div className="flex items-start justify-between gap-2 border-b border-neutral-200 px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {icon && <span className="text-neutral-500">{icon}</span>}
                <DialogPrimitive.Title className="text-sm font-semibold text-neutral-950">{title}</DialogPrimitive.Title>
              </div>
              {description && (
                <DialogPrimitive.Description className="mt-0.5 text-xs text-neutral-600">
                  {description}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-950"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
