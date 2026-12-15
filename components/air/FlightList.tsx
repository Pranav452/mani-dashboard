"use client"

// Compact list of every flight in the payload — left drawer card on desktop, full-height sheet on phones.
// Also the keyboard / screen-reader path to selecting a flight.
import { useEffect, useMemo, useRef } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { fmtAwb, type LiveFlight } from "@/lib/air/types"

export const LIST_W = 320

export interface FlightListProps {
  flights: LiveFlight[]
  selectedId: string | null
  onSelect: (id: string) => void
  open: boolean
  onClose: () => void
  variant: "drawer" | "sheet"
  top: number
  bottom: number
  /** heading, reflects the active filter */
  title?: string
}

const RANK: Record<LiveFlight["phase"], number> = { airborne: 0, ground: 1, scheduled: 2, landed: 3, delivered: 4 }
const PHASE: Record<LiveFlight["phase"], { t: string; cls: string }> = {
  airborne: { t: "Airborne", cls: "text-blue-600 dark:text-blue-400" },
  ground: { t: "On ground", cls: "text-amber-600 dark:text-amber-400" },
  scheduled: { t: "Scheduled", cls: "text-slate-500 dark:text-slate-400" },
  landed: { t: "Landed", cls: "text-emerald-600 dark:text-emerald-400" },
  delivered: { t: "Delivered", cls: "text-emerald-600 dark:text-emerald-400" },
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const dayTime = (iso: string | null) => {
  if (!iso) return "—"
  const d = new Date(iso)
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]} ${d.toISOString().slice(11, 16)}`
}
const hhmm = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(11, 16) : "—")
const etaMs = (f: LiveFlight) => (f.eta.best ? Date.parse(f.eta.best) : Number.MAX_SAFE_INTEGER)

export default function FlightList({ flights, selectedId, onSelect, open, onClose, variant, top, bottom, title = "Flights" }: FlightListProps) {
  const reduce = useReducedMotion()
  const firstBtn = useRef<HTMLButtonElement>(null)
  const sorted = useMemo(() => [...flights].sort((a, b) =>
    RANK[a.phase] - RANK[b.phase]
    || (a.phase === "delivered" ? (b.deliveredAt ?? "").localeCompare(a.deliveredAt ?? "") : etaMs(a) - etaMs(b))), [flights])
  useEffect(() => { if (open) firstBtn.current?.focus({ preventScroll: true }) }, [open])

  const sheet = variant === "sheet"
  return (
    <AnimatePresence>
      {open && (
        <motion.nav
          key={variant}
          aria-label="Flight list"
          initial={reduce ? { opacity: 0 } : sheet ? { opacity: 0, y: 20 } : { opacity: 0, x: -30 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          exit={reduce ? { opacity: 0 } : sheet ? { opacity: 0, y: 20 } : { opacity: 0, x: -30 }}
          transition={reduce ? { duration: 0.1 } : { type: "spring", stiffness: 300, damping: 32 }}
          className={cn(
            "absolute z-30 flex flex-col overflow-hidden border-slate-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900",
            sheet ? "inset-x-0" : "left-3 rounded-xl border",
          )}
          style={{ top, bottom, width: sheet ? undefined : LIST_W }}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-zinc-800">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {title} <span className="ml-1 font-normal text-slate-500 dark:text-slate-400">{flights.length}</span>
            </div>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close flight list" className="-mr-2 h-8 w-8 text-slate-500 dark:text-slate-400">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <ul className="air-scroll min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto overscroll-contain dark:divide-zinc-800" data-lenis-prevent>
            {sorted.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">No flights match this filter.</li>}
            {sorted.map((f, i) => {
              const sel = f.id === selectedId
              const ph = PHASE[f.phase]
              const done = f.phase === "delivered"
              return (
                <li key={f.id}>
                  <button
                    ref={i === 0 ? firstBtn : undefined}
                    type="button"
                    onClick={() => onSelect(f.id)}
                    aria-current={sel ? "true" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                      sel
                        ? done ? "bg-emerald-50 shadow-[inset_3px_0_0_#10b981] dark:bg-emerald-950/30" : "bg-blue-50 shadow-[inset_3px_0_0_#3b82f6] dark:bg-blue-950/30"
                        : "hover:bg-slate-50 dark:hover:bg-zinc-800/50",
                      done && !sel && "opacity-60 hover:opacity-100",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{f.flight ?? "—"}</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">{done ? `${f.route[0] ?? f.from} → ${f.route[f.route.length - 1] ?? f.to}` : `${f.from} → ${f.to}`}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{fmtAwb(f.awb)}</span>{f.cargo.consignee ? ` · ${f.cargo.consignee}` : ""}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={cn("text-[11px] font-semibold", ph.cls)}>
                        {ph.t}{f.delayed ? <span className="text-red-600 dark:text-red-400"> · Late</span> : null}
                      </div>
                      <div className="mt-0.5 text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                        {done ? `DLV ${dayTime(f.deliveredAt)}` : f.ata ? `ATA ${hhmm(f.ata)}` : f.phase === "scheduled" && !f.atd ? `STD ${hhmm(f.std)}` : `ETA ${hhmm(f.eta.best)}`}
                      </div>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        </motion.nav>
      )}
    </AnimatePresence>
  )
}
