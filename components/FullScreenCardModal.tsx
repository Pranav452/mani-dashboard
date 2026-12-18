'use client'

import { useEffect, useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Seg } from '@/components/dashboard/ui'

interface FullScreenCardModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  cardType: string
  data: any
  chartComponent?: React.ReactNode
  detailsComponent?: React.ReactNode
}

type Tab = 'chart' | 'details'

export function FullScreenCardModal({
  open,
  onOpenChange,
  title,
  description,
  cardType,
  chartComponent,
  detailsComponent,
}: FullScreenCardModalProps) {
  const hasChart = !!chartComponent
  const hasDetails = !!detailsComponent
  const [tab, setTab] = useState<Tab>(hasChart ? 'chart' : 'details')

  // Re-pick the starting tab whenever a different card is opened.
  useEffect(() => {
    setTab(hasChart ? 'chart' : 'details')
  }, [cardType, hasChart])

  const active: Tab = tab === 'chart' && !hasChart ? 'details' : tab === 'details' && !hasDetails && hasChart ? 'chart' : tab

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex h-[94vh] w-[96vw] max-w-[1680px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden',
            'rounded-2xl border border-d-line bg-d-card text-d-tx shadow-2xl outline-none',
            'duration-200 data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95'
          )}
        >
          {/* Fixed header: never scrolls */}
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-d-line px-6 py-4 md:px-8">
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-xl font-semibold tracking-tight text-d-tx">{title}</DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 line-clamp-2 text-[13px] text-d-mu">{description}</DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {hasChart && hasDetails && (
                <Seg<Tab>
                  label="View"
                  value={active}
                  onChange={setTab}
                  options={[{ value: 'chart', label: 'Chart' }, { value: 'details', label: 'Details' }]}
                />
              )}
              <DialogPrimitive.Close
                aria-label="Close full screen view"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-d-line text-d-mu transition-colors hover:bg-d-soft hover:text-d-tx focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>
          </header>

          {/* Body: the only scroll region. Overflowing rows/labels scroll in here, the header stays put. */}
          <div className="min-h-0 min-w-0 flex-1 overflow-auto px-6 py-5 md:px-8">
            {active === 'chart' && hasChart ? (
              <div className="flex h-full min-h-[420px] min-w-0 flex-col">
                <div className="min-h-0 flex-1">{chartComponent}</div>
              </div>
            ) : detailsComponent ? (
              <div className="h-full min-h-0 min-w-0">{detailsComponent}</div>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-d-mu">Details view not available</div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
