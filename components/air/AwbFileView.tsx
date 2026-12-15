"use client"

// AWB / shipment file — layout + motion of the "AWB file" scene of the Links Air film, in mani-dashboard's own theme
// (light + dark). Pure view: takes an AwbFile payload, fetches nothing. All motion is skipped under prefers-reduced-motion.

import Link from "next/link"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { MotionConfig, motion } from "motion/react"
import { ArrowRight, ChevronDown, Truck } from "lucide-react"
import type { AirLeg, AwbFile, Milestone } from "@/lib/air/types"
import { fmtAwb } from "@/lib/air/types"
import { cn } from "@/lib/utils"
import {
  CARD, CheckIcon, Chip, DIVIDE, FAINT, Label, MUTED, Pill, PlaneIcon, StatusPill, fmtDur, fmtLate, fmtFlight, fmtHm, fmtNum, fmtUtc,
} from "./awb-shared"

export interface AwbFileViewProps {
  data: AwbFile
}

// film easings: back(s≈1.2) pop for cards, quint-out for odometer, cubic-out for fills
const EASE_BACK = [0.34, 1.42, 0.64, 1] as const
const EASE_POP = [0.34, 1.6, 0.64, 1] as const
const EASE_QUINT = [0.22, 1, 0.36, 1] as const
const EASE_CUBIC = [0.33, 1, 0.68, 1] as const
const STAGGER = 0.06

// ------------------------------ small building blocks ------------------------------

/** prefers-reduced-motion, hydration-safe: false on the server and during hydration, live afterwards.
 *  (MotionConfig reducedMotion="user" covers the frame in between.) */
const RM_QUERY = "(prefers-reduced-motion: reduce)"
function subscribeRm(cb: () => void) {
  const mq = window.matchMedia(RM_QUERY)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}
function useReduce(): boolean {
  return useSyncExternalStore(subscribeRm, () => window.matchMedia(RM_QUERY).matches, () => false)
}

function Card({ i, reduce, title, right, children, className = "", as = "section", ariaLabel }: {
  i: number; reduce: boolean; title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string
  as?: "section" | "div"; ariaLabel?: string
}) {
  const M = as === "div" ? motion.div : motion.section
  return (
    <M
      aria-label={ariaLabel}
      initial={reduce ? false : { opacity: 0, y: 30, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.55, ease: EASE_BACK, delay: i * STAGGER, opacity: { duration: 0.3, delay: i * STAGGER } }}
      className={cn(CARD, "min-w-0", className)}
    >
      {(title || right) && (
        <div className="flex items-start justify-between gap-3">
          {title ? <h2 className="text-base font-semibold leading-6">{title}</h2> : <span />}
          {right}
        </div>
      )}
      {children}
    </M>
  )
}

/** Rolling-digit odometer (film `odo`): each digit column spins into place, staggered left → right.
 *  Start and end frames both show the real digit, so SSR / reduced motion render the plain value. */
function Odometer({ text, delay = 0.25, dur = 0.9, reduce, className }: { text: string; delay?: number; dur?: number; reduce: boolean; className?: string }) {
  const [go, setGo] = useState(false)
  useEffect(() => {
    if (reduce) return
    let id2 = 0
    const id = requestAnimationFrame(() => { id2 = requestAnimationFrame(() => setGo(true)) })
    return () => { cancelAnimationFrame(id); cancelAnimationFrame(id2) }
  }, [reduce])
  const chars = [...text]
  const nDigits = chars.filter(ch => /\d/.test(ch)).length
  let di = 0
  const LH = 1.12
  return (
    <span aria-label={text} role="text" className={cn("inline-flex whitespace-pre", className)}>
      {chars.map((ch, idx) => {
        if (!/\d/.test(ch)) return <span key={idx} aria-hidden="true" style={{ lineHeight: `${LH}em` }}>{ch}</span>
        const v = +ch, spins = 2 + (nDigits - di), myIdx = di++
        const n = spins * 10
        return (
          <span key={idx} aria-hidden="true" style={{ display: "inline-block", height: `${LH}em`, overflow: "hidden", verticalAlign: "bottom" }}>
            <span
              style={{
                display: "block",
                transform: go || reduce ? "translateY(0)" : `translateY(-${n * LH}em)`,
                transition: go && !reduce ? `transform ${dur}s cubic-bezier(${EASE_QUINT.join(",")}) ${delay + myIdx * 0.06}s` : "none",
              }}
            >
              {Array.from({ length: n + 1 }, (_, k) => <span key={k} style={{ display: "block", height: `${LH}em`, lineHeight: `${LH}em` }}>{(v + k) % 10}</span>)}
            </span>
          </span>
        )
      })}
    </span>
  )
}

/** One-shot count-up (film bars' "5,210 kg" counter). */
function useCountUp(target: number, delayMs: number, durMs: number, reduce: boolean) {
  const [v, setV] = useState(target)
  useEffect(() => {
    if (reduce) return
    let raf = 0
    const t0 = performance.now() + delayMs
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / durMs))
      setV(target * (1 - (1 - p) ** 3))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, delayMs, durMs, reduce])
  return reduce ? target : v
}

function OnTime() {
  return (
    <span className="inline-flex items-center gap-[5px] whitespace-nowrap text-[11px] text-emerald-600 dark:text-emerald-400">
      <CheckIcon size={14} /> on time
    </span>
  )
}

function DelayChip({ min }: { min: number | null }) {
  if (min == null) return null
  if (min > 15) return <Pill tone="amber" className="h-[22px] text-[11px] font-semibold">+{fmtLate(min)}</Pill>
  if (min < -5) return <Pill tone="emerald" className="h-[22px] text-[11px] font-semibold">{fmtLate(min)} early</Pill>
  return <OnTime />
}

// ------------------------------ LIVE strip ------------------------------

function useNow(active: boolean) {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    if (!active) return
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 1000)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [active])
  return now
}

function LiveStrip({ live, reduce }: { live: NonNullable<AwbFile["live"]>; reduce: boolean }) {
  const now = useNow(true)
  const best = live.eta.best ? Date.parse(live.eta.best) : NaN
  let countdown = "--:--:--"
  if (now != null && Number.isFinite(best)) {
    const s = Math.round((best - now) / 1000)
    if (s <= 0) countdown = "landing"
    else {
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60
      countdown = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`
    }
  }
  const p = Math.min(1, Math.max(0, live.progress))
  const alt = live.position?.altFt, gs = live.position?.gsKt
  return (
    <motion.section
      aria-label="Live flight"
      initial={reduce ? false : { opacity: 0, y: 30, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.55, ease: EASE_BACK, opacity: { duration: 0.3 } }}
      className={cn(CARD, "flex flex-wrap items-center gap-x-7 gap-y-4 px-5 py-4")}
    >
      <span className="inline-flex h-7 items-center gap-2 rounded-full bg-blue-600 px-3 text-xs font-semibold tracking-[0.14em] text-white">
        <span className="h-2 w-2 animate-pulse rounded-full bg-white motion-reduce:animate-none" />
        LIVE
      </span>
      <div>
        <div className="text-xl font-semibold leading-6">{live.flight ?? "—"}</div>
        <div className={cn("font-mono text-[11.5px]", MUTED)}>{[live.callsign, live.position?.type, live.position?.reg].filter(Boolean).join(" · ") || live.airline.name}</div>
      </div>
      <div className="min-w-[220px] flex-1">
        <div className="flex items-center gap-3">
          <span className="text-base font-semibold">{live.from}</span>
          <div className="relative h-[18px] flex-1">
            <div className="absolute inset-x-0 top-2 h-0.5 rounded bg-slate-200 dark:bg-zinc-700" />
            <motion.div
              initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.9, ease: EASE_CUBIC, delay: 0.25 }}
              className="absolute left-0 top-2 h-0.5 origin-left rounded bg-blue-500" style={{ width: `${p * 100}%` }}
            />
            <motion.div
              initial={reduce ? false : { left: "0%" }} animate={{ left: `${p * 100}%` }} transition={{ duration: 0.9, ease: EASE_CUBIC, delay: 0.25 }}
              className="absolute top-0 -ml-[9px] text-blue-600 dark:text-blue-400" style={{ left: `${p * 100}%` }}
            >
              <PlaneIcon size={18} />
            </motion.div>
          </div>
          <span className="text-base font-semibold">{live.to}</span>
        </div>
        <div className={cn("mt-1 flex justify-between text-xs", MUTED)}>
          <span>{Math.round(p * 100)}% flown</span>
          {live.remainingKm != null && <span>{fmtNum(live.remainingKm)} km to go</span>}
        </div>
      </div>
      <div className="flex gap-6">
        <div><Label>Altitude</Label><div className="font-mono text-sm tabular-nums">{alt != null ? `${fmtNum(alt)} ft` : "—"}</div></div>
        <div><Label>Speed</Label><div className="font-mono text-sm tabular-nums">{gs != null ? `${gs} kt` : "—"}</div></div>
      </div>
      <div>
        <Label>Arrives in</Label>
        <div className="font-mono text-xl font-semibold leading-6 tabular-nums" suppressHydrationWarning>{countdown}</div>
      </div>
      <Link
        href={`/tracking/air?f=${encodeURIComponent(live.id)}`}
        className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 dark:bg-white dark:text-slate-900"
      >
        View on live map <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </motion.section>
  )
}

// ------------------------------ header ------------------------------

function HeaderCard({ data, reduce, segments, split }: { data: AwbFile; reduce: boolean; segments: number; split: boolean }) {
  const dlv = data.milestones.find(m => m.code === "DLV" && m.done)
  const dest = data.route[data.route.length - 1]
  const note = data.providerState === "fallback" ? "ERP fallback" : data.providerState === "degraded" ? "Feed degraded" : null
  return (
    <Card i={1} reduce={reduce} ariaLabel="Air waybill" className="relative px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start gap-x-10 gap-y-5 lg:flex-nowrap">
        <div className="shrink-0">
          <Label>MAWB</Label>
          <div className="mt-2 font-mono text-[30px] font-medium leading-none tracking-tight">
            <Odometer text={fmtAwb(data.awb)} reduce={reduce} />
          </div>
        </div>
        <div className="min-w-0 max-w-full lg:flex-1">
          <Label>HAWB · {data.hawbs.length}</Label>
          <div className="mt-[10px] flex flex-wrap gap-1.5">
            {data.hawbs.length === 0 && <span className={cn("text-sm", MUTED)}>—</span>}
            {data.hawbs.map((h, i) => (
              <motion.span
                key={h.hawb + i}
                initial={reduce ? false : { opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.4, ease: EASE_BACK, delay: 0.35 + i * 0.1 }}
              >
                <Chip title={[h.job && `Job ${h.job}`, h.consignee && `Consignee: ${h.consignee}`].filter(Boolean).join(" · ") || undefined}>{h.hawb}</Chip>
              </motion.span>
            ))}
          </div>
        </div>
        <div className="shrink-0">
          <Label>Routing</Label>
          <div className="mt-[6px] flex flex-wrap items-center gap-x-2.5 text-2xl font-bold leading-8">
            {data.route.map((code, i) => {
              const ap = data.airports[code]
              return (
                <span key={code + i} className="inline-flex items-center gap-2.5">
                  {i > 0 && <ArrowRight aria-hidden="true" className="h-5 w-5 text-slate-400" />}
                  <span title={ap ? `${ap.city}, ${ap.country} · ${ap.name}` : code} className="cursor-default">{code}</span>
                </span>
              )
            })}
          </div>
          {(dlv || data.finalEta) && (
            <div className={cn("mt-1 text-xs", MUTED)}>
              {dlv ? <>Delivered <span className="font-mono text-slate-900 dark:text-slate-100">{fmtUtc(dlv.time)}</span> UTC</>
                : <>ETA {dest} <span className={cn("font-mono", data.delayed ? "text-red-600 dark:text-red-400" : "text-slate-900 dark:text-slate-100")}>{fmtUtc(data.finalEta)}</span> UTC</>}
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-start gap-1.5 max-sm:w-full sm:ml-auto sm:items-end sm:text-right">
          <div className="flex flex-wrap items-center justify-end gap-1.5 max-sm:absolute max-sm:right-4 max-sm:top-4">
            {data.delayed && data.status !== "DELIVERED" && <Pill tone="red">Delayed</Pill>}
            <StatusPill status={data.status} title={data.statusText ?? undefined} />
          </div>
          <div className={cn("mt-1 text-sm", MUTED)}>
            {[data.airline.iata, data.airline.name, `${segments} leg${segments === 1 ? "" : "s"}${split ? " · split" : ""}`].filter(Boolean).join(" · ")}
          </div>
          <div className={cn("flex flex-wrap items-center gap-1.5 text-xs", MUTED)}>
            <span>{data.provider !== data.airline.name ? `via ${data.provider}` : "Airline feed"}{data.fetchedAt ? <> · updated <span className="font-mono">{fmtHm(data.fetchedAt)}</span> UTC</> : null}</span>
            {note && <Pill tone="amber" className="h-5 px-2 text-[10.5px]" title={`Airline feed ${data.providerState}: showing the last known / ERP data`}>{note}</Pill>}
          </div>
        </div>
      </div>
    </Card>
  )
}

// ------------------------------ pieces & weight ------------------------------

function PiecesCard({ data, reduce }: { data: AwbFile; reduce: boolean }) {
  const t = data.totals
  const vol = t.volumetricKg, gross = t.grossKg
  const charge = t.chargeableKg || Math.max(gross, vol)
  const max = Math.max(gross, vol, 1)
  const extra = Math.round(vol - gross)
  const baseDelay = 2 * STAGGER
  const tBars = baseDelay + 0.75
  const tStamp = tBars + 0.75
  const grossN = useCountUp(gross, tBars * 1000, 600, reduce)
  const volN = useCountUp(vol, (tBars + 0.15) * 1000, 600, reduce)
  const th = cn("whitespace-nowrap pb-2 text-xs font-medium", MUTED)
  const td = "whitespace-nowrap py-2 font-mono tabular-nums"
  return (
    <Card
      i={2} reduce={reduce} className="flex flex-col px-5 pb-5 pt-[18px] sm:px-[22px]"
      title="Pieces & weight"
      right={
        <span className="relative inline-flex h-[26px] items-center overflow-hidden whitespace-nowrap rounded-full bg-slate-100 px-2.5 font-mono text-xs text-slate-600 dark:bg-zinc-800 dark:text-slate-300" title="Volumetric weight per IATA: 1 CBM = 166.67 kg">
          {!reduce && (
            <motion.span
              aria-hidden="true" className="absolute inset-0 bg-blue-500/20"
              initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: 1.1, times: [0, 0.15, 0.7, 1], delay: baseDelay + 0.35 }}
            />
          )}
          <span className="relative">CBM × 1,000,000 / 6000</span>
        </span>
      }
    >
      {data.shared && (
        <div className={cn("mt-2 inline-flex items-center gap-2 self-start rounded-full border border-slate-200 bg-slate-50 px-2.5 py-[3px] text-xs dark:border-zinc-700 dark:bg-zinc-800", MUTED)}>
          <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
          Your cargo in a consolidated MAWB
        </div>
      )}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-[13px] sm:text-sm" style={{ minWidth: 300 }}>
          <thead>
            <tr className="border-b border-slate-200 dark:border-zinc-800">
              <th className={cn(th, "text-left")}>HAWB</th>
              <th className={cn(th, "text-right")}>Pcs</th>
              <th className={cn(th, "text-right")}>Gross kg</th>
              <th className={cn(th, "text-right")}>CBM</th>
              <th className={cn(th, "text-right")}>Vol. kg</th>
            </tr>
          </thead>
          <tbody>
            {data.hawbs.map((h, i) => {
              const v = h.volumetricKg ?? (h.volumeCbm != null ? h.volumeCbm * 1_000_000 / 6000 : null)
              return (
                <motion.tr
                  key={h.hawb + i}
                  initial={reduce ? false : { backgroundColor: "rgba(59,130,246,0)" }}
                  animate={reduce ? undefined : { backgroundColor: ["rgba(59,130,246,0)", "rgba(59,130,246,0.12)", "rgba(59,130,246,0)"] }}
                  transition={{ duration: 0.9, delay: baseDelay + 0.45 + i * 0.22 }}
                >
                  <td className={cn(td, "pr-3 text-left")}>
                    <div>{h.hawb}</div>
                    {h.consignee && <div className={cn("font-sans text-[11px] leading-tight", MUTED)}>{h.consignee}</div>}
                  </td>
                  <td className={cn(td, "text-right align-top")}>{fmtNum(h.pieces)}</td>
                  <td className={cn(td, "text-right align-top")}>{fmtNum(h.grossKg)}</td>
                  <td className={cn(td, "text-right align-top")}>{fmtNum(h.volumeCbm, 2)}</td>
                  <td className={cn(td, "text-right align-top font-sans font-semibold")}>{fmtNum(v, 1)}</td>
                </motion.tr>
              )
            })}
            {data.hawbs.length > 1 && (
              <tr className="border-t border-slate-200 dark:border-zinc-800">
                <td className={cn(td, "font-sans text-xs", MUTED)}>Total</td>
                <td className={cn(td, "text-right")}>{fmtNum(t.pieces)}</td>
                <td className={cn(td, "text-right")}>{fmtNum(gross)}</td>
                <td className={cn(td, "text-right")}>{fmtNum(t.volumeCbm, 2)}</td>
                <td className={cn(td, "text-right font-sans font-semibold")}>{fmtNum(vol, 1)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* gross vs volumetric + CHARGEABLE stamp */}
      <div className="relative mt-auto pt-6 sm:pr-[160px]">
        {([["Gross", gross, grossN, "bg-slate-300 dark:bg-zinc-600", 0], ["Volumetric", vol, volN, "bg-blue-500", 0.15]] as const).map(([k, v, n, col, d]) => (
          <div key={k} className="flex h-9 items-center">
            <span className={cn("w-[90px] flex-none text-[13px]", MUTED)}>{k}</span>
            <div className="relative h-[18px] flex-1">
              <motion.div
                initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.6, ease: EASE_CUBIC, delay: tBars + d }}
                className={cn("absolute inset-y-0 left-0 origin-left rounded", col)}
                style={{ width: `calc((100% - 78px) * ${v / max})`, minWidth: 2 }}
              />
              <motion.span
                initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25, delay: tBars + d + 0.1 }}
                className="absolute top-0 whitespace-nowrap text-[13px] font-semibold leading-[18px] tabular-nums"
                style={{ left: `calc((100% - 78px) * ${v / max} + 10px)` }}
              >
                {fmtNum(Math.round(n))} kg
              </motion.span>
            </div>
          </div>
        ))}
        <motion.div
          initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: tStamp }}
          className={cn("mt-2.5 text-[13px] font-semibold", extra > 0 ? "text-amber-600 dark:text-amber-400" : MUTED)}
        >
          {extra > 0 ? `+${fmtNum(extra)} kg volumetric` : "Gross weight governs"}
        </motion.div>

        <div className="mt-4 flex sm:absolute sm:right-0 sm:top-[calc(50%+4px)] sm:mt-0 sm:-translate-y-1/2">
          <div className="relative h-[72px] w-[138px]">
            {!reduce && [0, 1].map(r => (
              <motion.span
                key={r} aria-hidden="true"
                initial={{ opacity: 0, scale: 0.17 }}
                animate={{ opacity: [0, 1, 0], scale: [0.17, 0.17, 1] }}
                transition={{ duration: 0.65, times: [0, 0.01, 1], ease: EASE_CUBIC, delay: tStamp + r * 0.1 }}
                className="pointer-events-none absolute rounded-full border-[3px] border-blue-500"
                style={{ left: 69 - 84, top: 36 - 84, width: 168, height: 168 }}
              />
            ))}
            <motion.div
              initial={reduce ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ duration: 0.45, ease: EASE_POP, delay: tStamp }}
              className="absolute inset-0 rounded-[10px] bg-slate-900 px-3.5 py-3 text-white shadow-lg shadow-slate-900/20 dark:bg-white dark:text-slate-900 dark:shadow-black/40"
              style={{ transformOrigin: "100% 50%" }}
              aria-label={`Chargeable ${fmtNum(charge)} kg`}
            >
              <div className="text-[11px] font-semibold uppercase leading-[13px] tracking-[0.12em] text-white/60 dark:text-slate-500">Chargeable</div>
              <div className="whitespace-nowrap text-2xl font-bold leading-8 tabular-nums">{fmtNum(Math.round(charge))} kg</div>
            </motion.div>
          </div>
        </div>
      </div>
    </Card>
  )
}

// ------------------------------ flight legs ------------------------------

type Leg = AirLeg & { delayMin: number | null }

function legState(l: Leg): { label: string; cls: string } {
  const truck = l.mode === "truck"
  if (l.ata) return { label: truck ? "delivered" : "arrived", cls: "text-emerald-600 dark:text-emerald-400" }
  if (l.atd) return { label: truck ? "on road" : "airborne", cls: "text-blue-600 dark:text-blue-400" }
  return { label: "scheduled", cls: MUTED }
}

/** One time slot of a leg: actual if known, else scheduled/estimate (muted); scheduled hh:mm alongside when it differs. */
function LegTime({ kind, sched, actual, est }: { kind: "dep" | "arr"; sched: string | null; actual: string | null; est?: boolean }) {
  const label = actual ? (kind === "dep" ? "ATD" : "ATA") : kind === "dep" ? "STD" : est ? "ETA" : "STA"
  const main = actual ?? sched
  const showSched = actual && sched && fmtUtc(sched) !== fmtUtc(actual)
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
      <span className={cn("text-[10.5px] font-semibold tracking-[0.1em]", MUTED)}>{label}</span>
      <span className={cn("font-mono text-[12.5px] tabular-nums", actual ? "" : main ? MUTED : FAINT)}>{fmtUtc(main)}</span>
      {showSched && <span className={cn("font-mono text-[11px]", FAINT)} title={`${kind === "dep" ? "STD" : "STA"} ${fmtUtc(sched)} UTC`}>({kind === "dep" ? "STD" : "STA"} {fmtHm(sched)})</span>}
    </span>
  )
}

function LegRow({ l, reduce, i }: { l: Leg; reduce: boolean; i: number }) {
  const truck = l.mode === "truck"
  const st = legState(l)
  // sta is "scheduled / latest estimated": once departed it's an estimate; recover the plan from ata - delay
  const schedArr = l.ata && l.delayMin != null ? new Date(Date.parse(l.ata) - l.delayMin * 60000).toISOString() : l.sta
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.35, ease: EASE_CUBIC, delay: 3 * STAGGER + 0.3 + i * 0.08 }}
      className="grid grid-cols-[34px_1fr_auto] items-start gap-x-3 py-[11px]"
    >
      <span
        className={cn("mt-[1px] inline-flex h-[34px] w-[34px] items-center justify-center rounded-full",
          truck ? "bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400" : "bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400")}
        title={truck ? "Road feeder service (truck)" : "Flight"}
      >
        {truck ? <Truck className="h-[18px] w-[18px]" /> : <PlaneIcon size={17} rotate={-30} />}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-[17px] font-semibold">{fmtFlight(l.flight)}</span>
          <span className="text-base font-medium">{l.from} <span className={FAINT}>→</span> {l.to}</span>
          {truck && <span className="text-[10.5px] font-semibold tracking-[0.12em] text-amber-600 dark:text-amber-400">RFS · TRUCK</span>}
          {(l.pieces != null || l.kg != null) && (
            <span className={cn("text-xs", MUTED)}>
              {[l.pieces != null && `${fmtNum(l.pieces)} pcs`, l.kg != null && `${fmtNum(l.kg)} kg`].filter(Boolean).join(" · ")}
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-0.5">
          <LegTime kind="dep" sched={l.std} actual={l.atd} />
          <LegTime kind="arr" sched={schedArr} actual={l.ata} est={!!l.atd} />
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 pt-[1px]">
        {l.delayMin != null ? <DelayChip min={l.delayMin} /> : <Pill className="h-[22px] text-[11px]">planned</Pill>}
        <span className={cn("text-[10.5px] font-semibold uppercase tracking-[0.12em]", st.cls)}>{st.label}</span>
      </div>
    </motion.div>
  )
}

function LegsCard({ data, reduce, groups }: { data: AwbFile; reduce: boolean; groups: Leg[][] }) {
  let k = 0
  return (
    <Card
      i={3} reduce={reduce} className="px-5 pb-3 pt-[18px] sm:px-[22px]"
      title="Flight legs"
      right={data.erp.consoleNo ? <span className={cn("pt-[3px] text-xs", MUTED)}>Console <span className="font-mono text-slate-900 dark:text-slate-100">{data.erp.consoleNo}</span></span> : undefined}
    >
      <div className="mt-2">
        {groups.length === 0 && <p className={cn("py-4 text-sm", MUTED)}>No flight legs reported yet.</p>}
        {groups.map((g, gi) => (
          <div key={gi} className={cn(gi > 0 && "border-t", DIVIDE)}>
            {g.length > 1 ? (
              <div className="relative pl-4">
                <span aria-hidden="true" className="absolute bottom-3.5 left-0 top-3.5 w-2 rounded-l-md border-y-2 border-l-2 border-slate-300 dark:border-zinc-600" />
                <div className={cn("pt-3 text-[10.5px] font-semibold tracking-[0.14em]", MUTED)}>
                  SPLIT · {g.length} PARTS · {g[0].from} → {g[0].to}
                </div>
                {g.map((l, li) => <div key={li} className={cn(li > 0 && "border-t border-dashed", DIVIDE)}><LegRow l={l} reduce={reduce} i={k++} /></div>)}
              </div>
            ) : <LegRow l={g[0]} reduce={reduce} i={k++} />}
          </div>
        ))}
      </div>
    </Card>
  )
}

// ------------------------------ milestones ------------------------------

const RAIL_Y = 60
const NODE = 25 // film: r=11 fill + 3px ring in the card colour
const COL_MIN = 94

interface Transfer { i: number; label: string }

function findTransfers(ms: Milestone[]): Transfer[] {
  const out: Transfer[] = []
  for (let i = 0; i < ms.length - 1; i++) {
    const a = ms[i], b = ms[i + 1]
    if (a.code === "ARR" && b.code === "DEP" && a.place && a.place === b.place) {
      const ta = a.time ? Date.parse(a.time) : NaN, tb = b.time ? Date.parse(b.time) : NaN
      out.push({ i, label: Number.isFinite(ta) && Number.isFinite(tb) && tb >= ta ? `transfer · ${fmtDur((tb - ta) / 60000)}` : "transfer" })
    }
  }
  return out
}

function Node({ m, size = NODE }: { m: Milestone; size?: number }) {
  const late = m.done && (m.lateMin ?? 0) > 15
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block rounded-full border-[3px] border-white dark:border-zinc-900",
        !m.done ? "bg-white shadow-[inset_0_0_0_2px_#cbd5e1] dark:bg-zinc-900 dark:shadow-[inset_0_0_0_2px_#52525b]" : late ? "bg-amber-500" : "bg-blue-600 dark:bg-blue-500",
      )}
      style={{ width: size, height: size }}
    />
  )
}

function MilestoneStatus({ m }: { m: Milestone }) {
  if (!m.done) return <span className={cn("text-[11px]", FAINT)}>planned</span>
  if (m.lateMin == null) return null
  if (m.lateMin > 15) return <Pill tone="amber" className="h-[22px] text-[11px] font-semibold">+{fmtLate(m.lateMin)}</Pill>
  return <OnTime />
}

const DASH_AMBER = "repeating-linear-gradient(90deg, #f59e0b 0 4px, transparent 4px 8px)"

function HorizontalTimeline({ ms, reduce, transfers, lastDone, t0 }: { ms: Milestone[]; reduce: boolean; transfers: Transfer[]; lastDone: number; t0: number }) {
  const n = ms.length
  const scroller = useRef<HTMLDivElement>(null)
  const focus = useRef<HTMLLIElement>(null)
  useEffect(() => {
    const s = scroller.current, f = focus.current
    if (!s || !f || s.scrollWidth <= s.clientWidth + 2) return
    s.scrollLeft = Math.max(0, f.offsetLeft + f.offsetWidth / 2 - s.clientWidth / 2)
  }, [])
  const lifted = new Set(transfers.flatMap(t => [t.i, t.i + 1]))
  const st = Math.min(0.17, 1.4 / Math.max(1, n))
  const fillFrac = n > 1 && lastDone > 0 ? lastDone / (n - 1) : 0
  return (
    <div ref={scroller} className="-mx-2 overflow-x-auto overflow-y-hidden px-2 [scrollbar-width:thin]" style={{ scrollSnapType: "x proximity" }}>
      <div className="relative" style={{ minWidth: n * COL_MIN, height: 156 }}>
        {/* rail */}
        <div className="absolute h-1 rounded bg-slate-200 dark:bg-zinc-700" style={{ top: RAIL_Y - 2, left: `${50 / n}%`, right: `${50 / n}%` }}>
          <motion.div
            initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }}
            transition={{ duration: Math.max(0.4, lastDone * st + 0.2), ease: EASE_CUBIC, delay: t0 }}
            className="absolute inset-y-0 left-0 origin-left rounded bg-blue-600 dark:bg-blue-500" style={{ width: `${fillFrac * 100}%` }}
          />
        </div>
        {/* transfer brackets */}
        {transfers.map(t => (
          <motion.div
            key={t.i}
            initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: t0 + (t.i + 1) * st }}
            className="absolute" style={{ left: `${((t.i + 0.5) / n) * 100}%`, width: `${100 / n}%`, top: 14 }}
          >
            <div className="whitespace-nowrap text-center text-xs font-semibold leading-[14px] text-amber-600 dark:text-amber-400">{t.label}</div>
            <div className="mx-3.5 mt-[5px] h-0.5" style={{ background: DASH_AMBER }} />
          </motion.div>
        ))}
        {/* nodes */}
        <ol className="absolute inset-0 m-0 flex list-none p-0">
          {ms.map((m, i) => {
            const k = { delay: t0 + i * st }
            const muted = !m.done
            return (
              <li key={i} ref={i === Math.max(0, lastDone) ? focus : undefined} className="relative flex-1" style={{ minWidth: COL_MIN, scrollSnapAlign: "center" }}
                aria-label={`${m.code} ${m.place ?? ""} ${fmtUtc(m.time)}${m.done ? "" : " planned"}${m.lateMin && m.lateMin > 15 ? `, ${m.lateMin} min late` : ""}`}>
                <motion.div
                  initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, ...k }}
                  className={cn("absolute inset-x-0 text-center text-sm font-semibold leading-4", muted && FAINT)}
                  style={{ top: (lifted.has(i) ? RAIL_Y - 44 : RAIL_Y - 22) - 14 }}
                >
                  {m.code}
                </motion.div>
                <motion.div
                  initial={reduce ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ duration: 0.4, ease: EASE_POP, ...k }}
                  className="absolute left-1/2" style={{ top: RAIL_Y - NODE / 2, marginLeft: -NODE / 2 }}
                >
                  <Node m={m} />
                </motion.div>
                <motion.div
                  initial={reduce ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ...k }}
                  className="absolute inset-x-0 text-center" style={{ top: RAIL_Y + 22 }}
                >
                  <div className={cn("text-[13px] font-semibold leading-4", muted && FAINT)}>{m.place ?? "—"}</div>
                  <div className={cn("mt-1 whitespace-nowrap font-mono text-xs leading-4 tabular-nums", muted ? FAINT : MUTED)}>{fmtUtc(m.time)}</div>
                  <motion.div
                    className="mt-[10px] flex justify-center"
                    initial={reduce ? false : { opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35, ease: EASE_BACK, delay: k.delay + 0.3 }}
                  >
                    <MilestoneStatus m={m} />
                  </motion.div>
                </motion.div>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}

function VerticalTimeline({ ms, reduce, transfers, lastDone, t0 }: { ms: Milestone[]; reduce: boolean; transfers: Transfer[]; lastDone: number; t0: number }) {
  const tAfter = new Map(transfers.map(t => [t.i, t.label]))
  const rail = (filled: boolean) => cn("absolute left-3 w-1", filled ? "bg-blue-600 dark:bg-blue-500" : "bg-slate-200 dark:bg-zinc-700")
  return (
    <ol className="m-0 mt-3 list-none p-0">
      {ms.map((m, i) => {
        const last = i === ms.length - 1
        const trf = tAfter.get(i)
        return (
          <motion.li
            key={i}
            initial={reduce ? false : { opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3, ease: EASE_CUBIC, delay: t0 + i * 0.06 }}
            className="relative grid grid-cols-[28px_1fr_auto] gap-x-3"
          >
            {i > 0 && <span aria-hidden="true" className={rail(i <= lastDone)} style={{ top: 0, height: 18 }} />}
            {!last && <span aria-hidden="true" className={rail(i < lastDone)} style={{ top: 18, bottom: 0 }} />}
            <span className="relative z-[1] mt-[6px] flex justify-center"><Node m={m} size={24} /></span>
            <div className="pb-4">
              <div className={cn("flex items-baseline gap-2 font-semibold", !m.done && FAINT)}>
                <span className="min-w-[34px] text-sm">{m.code}</span>
                <span className="text-[13px]">{m.place ?? "—"}</span>
                {m.flight && <span className={cn("text-xs font-normal", m.done ? MUTED : FAINT)}>{fmtFlight(m.flight)}</span>}
              </div>
              <div className={cn("mt-0.5 font-mono text-xs tabular-nums", m.done ? MUTED : FAINT)}>{fmtUtc(m.time)}</div>
              {trf && (
                <div className="mt-3 inline-block border-l-2 border-dashed border-amber-500 pl-2 text-xs font-semibold text-amber-600 dark:text-amber-400">{trf}</div>
              )}
            </div>
            <div className="pt-1"><MilestoneStatus m={m} /></div>
          </motion.li>
        )
      })}
    </ol>
  )
}

function MilestonesCard({ data, reduce }: { data: AwbFile; reduce: boolean }) {
  const ms = data.milestones
  const transfers = useMemo(() => findTransfers(ms), [ms])
  let lastDone = -1
  ms.forEach((m, i) => { if (m.done) lastDone = i })
  const t0 = 4 * STAGGER + 0.3
  return (
    <Card
      i={4} reduce={reduce} className="px-5 pb-3 pt-[18px] sm:px-[22px]"
      title={<>Milestones <span className={cn("mx-1.5", FAINT)}>·</span> Cargo-iQ</>}
      right={<span className={cn("pt-[3px] text-xs", MUTED)}>times in UTC</span>}
    >
      {ms.length === 0 ? (
        <p className={cn("pb-2 pt-4 text-sm", MUTED)}>No Cargo-iQ milestones reported yet.</p>
      ) : (
        <>
          <div className="mt-3 hidden sm:block"><HorizontalTimeline ms={ms} reduce={reduce} transfers={transfers} lastDone={lastDone} t0={t0} /></div>
          <div className="sm:hidden"><VerticalTimeline ms={ms} reduce={reduce} transfers={transfers} lastDone={lastDone} t0={t0} /></div>
        </>
      )}
    </Card>
  )
}

// ------------------------------ event log ------------------------------

function EventLog({ data, reduce }: { data: AwbFile; reduce: boolean }) {
  const [open, setOpen] = useState(false)
  const rows = useMemo(() => [...data.events].sort((a, b) => (b.time ?? "").localeCompare(a.time ?? "")), [data.events])
  const th = "whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium"
  const td = "whitespace-nowrap px-4 py-2 font-mono text-[12.5px] tabular-nums"
  return (
    <Card i={5} reduce={reduce} as="div" className="overflow-hidden">
      <button
        type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left text-sm font-semibold hover:bg-slate-50 dark:hover:bg-zinc-800/50 sm:px-[22px]"
      >
        <span>Event log <span className={cn("font-normal", MUTED)}>· {rows.length} message{rows.length === 1 ? "" : "s"}</span></span>
        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 text-slate-400", !reduce && "transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="overflow-x-auto border-t border-slate-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-slate-400">
              <tr><th className={th}>Time (UTC)</th><th className={th}>Code</th><th className={th}>Place</th><th className={th}>Flight</th><th className={cn(th, "text-right")}>Pcs</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
              {rows.map((e, i) => (
                <tr key={i} className={e.planned ? FAINT : undefined}>
                  <td className={cn(td, !e.planned && MUTED)}>{fmtUtc(e.time)}{e.planned ? " (plan)" : ""}</td>
                  <td className={cn(td, "font-sans font-semibold")}>{e.code}</td>
                  <td className={td}>{e.place ?? "—"}</td>
                  <td className={td}>{e.flight ? fmtFlight(e.flight) : "—"}</td>
                  <td className={cn(td, "text-right")}>{e.pieces ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

// ------------------------------ main ------------------------------

function groupLegs(legs: Leg[]): Leg[][] {
  const map = new Map<string, Leg[]>()
  for (const l of legs) {
    const k = `${l.from}>${l.to}`
    const g = map.get(k)
    if (g) g.push(l)
    else map.set(k, [l])
  }
  return [...map.values()]
}

export function AwbFileView({ data }: AwbFileViewProps) {
  const reduce = useReduce()
  const groups = useMemo(() => groupLegs(data.legs), [data.legs])
  const split = groups.some(g => g.length > 1)
  const showLive = !!data.live && data.live.phase === "airborne"
  return (
    <MotionConfig reducedMotion="user">
      <div className="w-full space-y-4">
        {showLive && data.live && <LiveStrip live={data.live} reduce={reduce} />}
        <HeaderCard data={data} reduce={reduce} segments={groups.length} split={split} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.12fr_1fr]">
          <PiecesCard data={data} reduce={reduce} />
          <LegsCard data={data} reduce={reduce} groups={groups} />
        </div>
        <MilestonesCard data={data} reduce={reduce} />
        {data.events.length > 0 && <EventLog data={data} reduce={reduce} />}
        <p className={cn("px-1 text-[11px]", MUTED)}>
          {data.attribution}
          {data.erp.consoleNo ? <> · ERP console {data.erp.consoleNo}{data.erp.eta ? <>, ERP ETA {data.erp.eta}</> : null}</> : null}
        </p>
      </div>
    </MotionConfig>
  )
}

export default AwbFileView
