"use client"

// Selected-flight panel: app Card floating over the map on desktop, draggable bottom sheet on phones.
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useId, useState, type ReactNode } from "react"
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "motion/react"
import { ArrowRight, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { fmtAwb, type Airport, type LiveFlight } from "@/lib/air/types"
import { ACCENT, BADGE, codeTone } from "./live-theme"

export const PANEL_W = 380
export const SHEET_FRACTION = 0.6

export interface FlightPanelProps {
  flight: LiveFlight | null
  airports: Record<string, Airport>
  variant: "side" | "sheet"
  /** offsets inside the map area */
  top: number
  bottom: number
  dark: boolean
  onClose: () => void
}

// ------------------------------ format helpers ------------------------------
const fmtLate = (min: number) => { const m = Math.abs(min); return m <= 120 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h` }
const hhmm = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(11, 16) : "—")
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const dayTime = (iso: string | null | undefined) => {
  if (!iso) return "—"
  const d = new Date(iso)
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]} ${d.toISOString().slice(11, 16)} UTC`
}
const num = (v: number, dec = 0) => v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })
const pad2 = (n: number) => String(n).padStart(2, "0")

export function Badge({ tone, children, className, title }: { tone: keyof typeof BADGE; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", BADGE[tone], className)}>
      {children}
    </span>
  )
}

const Label = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn("text-xs font-semibold uppercase text-slate-500 dark:text-slate-400", className)}>{children}</div>
)

function PlaneGlyph({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-11 -11 22 22" aria-hidden className={className} style={{ overflow: "visible" }}>
      <path
        d="M10 0Q9 -1.4 6 -1.5L2 -1.5L-2 -9.5L-4.2 -9.5L-2.2 -1.5L-7 -1.4L-9 -4.5L-10.4 -4.5L-9.4 0L-10.4 4.5L-9 4.5L-7 1.4L-2.2 1.5L-4.2 9.5L-2 9.5L2 1.5L6 1.5Q9 1.4 10 0Z"
        fill="currentColor"
        className="stroke-white dark:stroke-zinc-900"
        strokeWidth={1.6}
        paintOrder="stroke"
      />
    </svg>
  )
}

/** Only this re-renders every second. */
function Countdown({ flight }: { flight: LiveFlight }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const landed = !!flight.ata
  const departs = !landed && !flight.atd && !!flight.std && flight.phase !== "airborne"
  const target = departs ? flight.std : flight.eta.best
  const raw = target ? Math.floor((Date.parse(target) - now) / 1000) : null
  // Target already passed without the milestone being reported: say so instead of a frozen 00:00:00.
  const overdue = raw != null && raw < 0
  const rem = raw == null ? null : Math.max(0, raw)
  const text = rem == null ? "--:--:--" : overdue ? "Awaiting update" : `${pad2(Math.floor(rem / 3600))}:${pad2(Math.floor(rem / 60) % 60)}:${pad2(rem % 60)}`
  const d = flight.delayMin
  const chip =
    d == null ? null : d <= 0 ? (
      <Badge tone="emerald">{d === 0 ? "On schedule" : `−${fmtLate(d)} vs schedule`}</Badge>
    ) : (
      <Badge tone={d > 15 ? "red" : "amber"}>+{fmtLate(d)} late</Badge>
    )
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <Label>{landed ? "Landed" : overdue ? (departs ? `Departure due ${hhmm(target)} UTC` : `Arrival due ${hhmm(target)} UTC`) : departs ? "Departs in" : "Arrives in"}</Label>
        {landed ? (
          <div className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-50">{hhmm(flight.ata)} UTC</div>
        ) : (
          <div className={`mt-0.5 font-mono ${overdue ? "text-xl text-slate-500 dark:text-slate-400" : "text-[34px] text-slate-900 dark:text-slate-50"} font-semibold leading-tight tracking-tight tabular-nums`} role="timer" aria-live="off">
            {text}
          </div>
        )}
      </div>
      {chip && <div className="mb-1.5">{chip}</div>}
    </div>
  )
}

function AltitudeProfile({ q, color }: { q: number; color: string }) {
  const id = useId().replace(/:/g, "")
  const w = 360, h = 56, top = 10
  const prof = (t: number) => (t < 0.08 ? t / 0.08 : t > 0.92 ? (1 - t) / 0.08 : 1)
  const pts = Array.from({ length: 61 }, (_, i) => { const t = i / 60; return `${(t * w).toFixed(1)},${(top + h - prof(t) * h * 0.8).toFixed(1)}` }).join(" ")
  const qq = Math.max(0, Math.min(1, q))
  return (
    <svg viewBox={`-6 0 ${w + 12} ${h + top + 6}`} className="block h-auto w-full" role="img" aria-label={`Altitude profile, ${Math.round(qq * 100)}% of the leg flown`}>
      <defs>
        <clipPath id={`ap-${id}`}><rect x={-6} y={0} width={qq * w + 6} height={h + top + 6} /></clipPath>
      </defs>
      <line x1={0} x2={w} y1={top + h} y2={top + h} className="stroke-slate-200 dark:stroke-zinc-700" strokeWidth={1} />
      <polyline points={pts} fill="none" className="stroke-slate-300 dark:stroke-zinc-600" strokeWidth={2} strokeLinejoin="round" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" clipPath={`url(#ap-${id})`} />
      <circle cx={qq * w} cy={top + h - prof(qq) * h * 0.8} r={5} fill={color} className="stroke-white dark:stroke-zinc-900" strokeWidth={2} />
    </svg>
  )
}

function Tile({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
      <Label className="text-[11px]">{k}</Label>
      <div className="mt-0.5 truncate text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">{v}</div>
    </div>
  )
}

const Divider = () => <div className="h-px w-full bg-slate-100 dark:bg-zinc-800" />

function PanelBody({ f, airports, dark, onClose }: { f: LiveFlight; airports: Record<string, Airport>; dark: boolean; onClose: () => void }) {
  const router = useRouter()
  const href = `/tracking/air/${f.awb}`
  const delivered = f.phase === "delivered"
  const phase: { t: string; tone: keyof typeof BADGE } =
    delivered ? { t: "Delivered", tone: "emerald" }
    : f.phase === "airborne" ? { t: "Airborne", tone: "blue" }
      : f.phase === "landed" ? { t: "Landed", tone: "emerald" }
        : f.phase === "ground" ? { t: "On ground", tone: "amber" }
          : { t: "Scheduled", tone: "slate" }
  const timing: { t: string; tone: keyof typeof BADGE } = f.delayed
    ? { t: "Delayed", tone: "red" }
    : f.delayMin != null && f.delayMin > 5
      ? { t: `Late +${fmtLate(f.delayMin)}`, tone: "amber" }
      : { t: "On time", tone: "emerald" }
  const accent = delivered ? ACCENT.emerald : f.delayed ? ACCENT.red : dark ? ACCENT.blueDark : ACCENT.blue
  const q = f.phase === "landed" || delivered ? 1 : f.phase === "scheduled" ? 0 : f.progress
  const from = delivered ? f.route[0] ?? f.from : f.from
  const to = delivered ? f.route[f.route.length - 1] ?? f.to : f.to
  const pos = f.position
  const finalAp = airports[f.route[f.route.length - 1]]
  const destCity = finalAp?.city ?? f.route[f.route.length - 1]
  const showBoth = f.eta.airline && f.eta.computed

  return (
    <div className="flex flex-col gap-4 p-5">
      {/* badges */}
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          <Badge tone={phase.tone}>{phase.t}</Badge>
          {!delivered && <Badge tone={timing.tone}>{timing.t}</Badge>}
          <span className="inline-flex items-center rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-500 dark:border-zinc-700 dark:text-slate-400" title="Tracking data source">
            {f.provider}
          </span>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close flight details" className="-mr-2 -mt-1.5 h-8 w-8 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* flight id */}
      <div>
        <div className="flex items-center justify-between gap-3">
          <h2 className="truncate text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">{f.flight ?? f.callsign ?? "—"}</h2>
          {pos?.type && <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-slate-300">{pos.type}</span>}
        </div>
        <div className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {f.airline.name ?? f.airline.iata ?? "Airline"}
          <span className="mx-1.5">·</span>AWB <span className="font-mono text-slate-700 dark:text-slate-300">{fmtAwb(f.awb)}</span>
        </div>
      </div>

      {/* route + progress */}
      <div>
        <div className="flex items-center gap-3">
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-50">{from}</div>
          <div className="relative mx-2 flex-1" aria-hidden>
            <div className="h-1 rounded-full bg-slate-200 dark:bg-zinc-700" />
            <div className="absolute left-0 top-0 h-1 rounded-full" style={{ width: `${q * 100}%`, background: accent }} />
            <div className="absolute top-0.5 -translate-x-1/2 -translate-y-1/2 text-slate-700 dark:text-slate-200" style={{ left: `${q * 100}%` }}><PlaneGlyph size={18} /></div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-50">{to}</div>
        </div>
        {!delivered && <div className="mt-1.5 flex items-start justify-between text-xs text-slate-500 tabular-nums dark:text-slate-400">
          <span>Dep {hhmm(f.atd ?? f.std)} UTC</span>
          <span className="font-mono">{(q * 100).toFixed(1)}%</span>
          <span>ETA {hhmm(f.ata ?? f.eta.best)} UTC</span>
        </div>}
        {f.route.length > 2 && (
          <div className="mt-1.5 font-mono text-xs text-slate-500 dark:text-slate-400">
            Routing {f.route.map((r, i) => <span key={i} className={!delivered && (r === f.from || r === f.to) ? "font-semibold text-slate-900 dark:text-slate-100" : undefined}>{i ? " → " : ""}{r}</span>)}
          </div>
        )}
      </div>

      {delivered ? (
        <>
          <Divider />
          <div className="flex items-end justify-between gap-3">
            <div>
              <Label>Delivered</Label>
              <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">{dayTime(f.deliveredAt)}</div>
            </div>
            {f.erpEta && <div className="mb-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">ERP ETA {f.erpEta}</div>}
          </div>
          <Divider />
        </>
      ) : (
        <>
          <Divider />
          <Countdown flight={f} />
          {showBoth && (
            <div className="-mt-3 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Airline ETA {hhmm(f.eta.airline)} · Live ETA <span className="font-semibold text-slate-900 dark:text-slate-100">{hhmm(f.eta.computed)}</span>
            </div>
          )}

          {/* stats */}
          <div className="grid grid-cols-2 gap-2.5">
            <Tile k="Altitude" v={pos?.altFt != null ? `${num(pos.altFt)} ft` : "—"} />
            <Tile k="Ground speed" v={pos?.gsKt != null ? `${num(Math.round(pos.gsKt * 1.852))} km/h` : "—"} />
            <Tile k="Heading" v={pos?.track != null ? `${Math.round(pos.track)}°` : "—"} />
            <Tile k="Remaining" v={f.remainingKm != null ? `${num(f.remainingKm, 1)} km` : "—"} />
          </div>
          {pos?.source === "estimated" && (
            <div className="-mt-2 text-xs text-amber-600 dark:text-amber-400">Position estimated from schedule — no live ADS-B fix.</div>
          )}

          <div>
            <Label>Altitude profile</Label>
            <div className="mt-2"><AltitudeProfile q={q} color={accent} /></div>
          </div>

          <Divider />

          {/* final ETA */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Label>Final ETA · {f.route[f.route.length - 1]}</Label>
              <div className="mt-1 font-medium text-slate-900 tabular-nums dark:text-slate-100">{dayTime(f.finalEta)}</div>
              <div className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">ERP ETA {f.erpEta ?? "—"}</div>
            </div>
            {f.delayed && <Badge tone="red">Delayed</Badge>}
          </div>

          <Divider />
        </>
      )}

      {/* cargo */}
      <div>
        <Label>Cargo on board</Label>
        <div className="mt-1 font-semibold text-slate-900 tabular-nums dark:text-slate-100">
          {f.cargo.pieces != null ? `${num(f.cargo.pieces)} pcs` : "— pcs"}
          <span className="mx-1.5 text-slate-400">·</span>
          {f.cargo.chargeableKg != null ? `${num(f.cargo.chargeableKg)} kg chargeable` : "— kg"}
        </div>
        <div className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Consignee <span className="text-slate-700 dark:text-slate-300">{f.cargo.consignee ?? "—"}</span>
          <span className="mx-1.5">·</span>{destCity}
        </div>
        {f.hawbs.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5" aria-label="House AWBs">
            {f.hawbs.map((h) => <span key={h} className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-slate-300">{h}</span>)}
          </div>
        )}
      </div>

      {f.lastEvent && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold uppercase">Last event</span>
          <Badge tone={codeTone(f.lastEvent.code)} className="rounded-md px-1.5 font-mono font-semibold">{f.lastEvent.code}</Badge>
          <span className="font-mono text-slate-700 dark:text-slate-300">{f.lastEvent.place ?? ""}</span>
          <span className="tabular-nums">{dayTime(f.lastEvent.time)}</span>
        </div>
      )}

      <Button asChild variant="outline" className="w-full border-slate-200 dark:border-zinc-700">
        <Link href={href} prefetch={false} onMouseEnter={() => router.prefetch(href)} onFocus={() => router.prefetch(href)}>
          Open AWB file <ArrowRight className="ml-1.5 h-4 w-4" />
        </Link>
      </Button>
    </div>
  )
}

const CARD = "border border-slate-200 bg-white text-slate-900 shadow-lg dark:border-zinc-800 dark:bg-zinc-900 dark:text-slate-50"

export default function FlightPanel({ flight, airports, variant, top, bottom, dark, onClose }: FlightPanelProps) {
  const reduce = useReducedMotion()
  const drag = useDragControls()
  const label = flight ? `Flight ${flight.flight ?? flight.awb} details` : undefined

  return (
    <AnimatePresence>
      {flight && variant === "side" && (
        <motion.aside
          key="side"
          aria-label={label}
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }}
          transition={reduce ? { duration: 0.12 } : { type: "spring", stiffness: 280, damping: 32 }}
          className={cn("air-scroll absolute right-3 z-20 overflow-y-auto overscroll-contain rounded-xl", CARD)}
          style={{ top, bottom, width: PANEL_W }}
          data-lenis-prevent
        >
          <PanelBody f={flight} airports={airports} dark={dark} onClose={onClose} />
        </motion.aside>
      )}
      {flight && variant === "sheet" && (
        <motion.aside
          key="sheet"
          aria-label={label}
          drag={reduce ? false : "y"}
          dragControls={drag}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0.05, bottom: 0.7 }}
          onDragEnd={(_, info) => { if (info.offset.y > 110 || info.velocity.y > 600) onClose() }}
          initial={reduce ? { opacity: 0 } : { y: "100%" }}
          animate={reduce ? { opacity: 1 } : { y: 0 }}
          exit={reduce ? { opacity: 0 } : { y: "100%" }}
          transition={reduce ? { duration: 0.12 } : { type: "spring", stiffness: 320, damping: 34 }}
          className={cn("absolute inset-x-0 z-30 flex flex-col rounded-t-2xl border-b-0", CARD)}
          style={{ bottom, height: `${SHEET_FRACTION * 100}%` }}
        >
          <div onPointerDown={(e) => drag.start(e)} className="flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-2.5 active:cursor-grabbing" aria-hidden>
            <div className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-zinc-600" />
          </div>
          <div className="air-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain" data-lenis-prevent>
            <PanelBody f={flight} airports={airports} dark={dark} onClose={onClose} />
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
