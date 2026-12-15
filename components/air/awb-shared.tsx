// Shared pieces for the AWB file view + air list, in mani-dashboard's own theme (Tailwind slate/zinc +
// emerald/amber/red/blue status tones, light + dark). No hooks: safe in server components.
import type { CSSProperties, ReactNode } from "react"
import type { AirStatus } from "@/lib/air/types"
import { cn } from "@/lib/utils"

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const p2 = (n: number) => String(n).padStart(2, "0")

/** "04 Jun 10:20" in UTC (deterministic: no locale / timezone dependence → no hydration drift). */
export function fmtUtc(isoStr: string | null | undefined): string {
  if (!isoStr) return "—"
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return "—"
  return `${p2(d.getUTCDate())} ${MON[d.getUTCMonth()]} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`
}
/** "hh:mm" UTC. */
export function fmtHm(isoStr: string | null | undefined): string {
  if (!isoStr) return "—"
  const d = new Date(isoStr)
  return Number.isNaN(d.getTime()) ? "—" : `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`
}
/** "2026-12-15" (ERP yyyy-mm-dd) -> "15 Dec". */
export function fmtYmd(ymd: string | null | undefined): string {
  if (!ymd) return "—"
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd)
  return m ? `${m[3]} ${MON[+m[2] - 1] ?? ""}` : ymd
}
export const fmtNum = (v: number | null | undefined, dec = 0) =>
  v == null || Number.isNaN(v) ? "—" : v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })

/** Duration "3h 45m" from minutes. */
export function fmtDur(min: number): string {
  const m = Math.round(Math.abs(min))
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60)
  if (d) return h ? `${d}d ${h}h` : `${d}d`
  return h ? `${h}h ${m % 60}m` : `${m}m`
}

/** Delay label: "+42 min" up to 2 h, then "+3h 10m" / "+3d 1h". */
export const fmtLate = (min: number) => (Math.abs(min) <= 120 ? `${Math.abs(min)} min` : fmtDur(min))

/** "TK709" -> "TK 709", "TK1390W" -> "TK 1390W". */
export const fmtFlight = (f: string | null | undefined) => (f ? f.replace(/^([A-Z0-9]{2}[A-Z]?)(\d.*)$/, "$1 $2") : "—")

/** Any user input ("235-53216026", "235-5321 6026", "23553216026") -> 11 digits, or null. */
export function normalizeAwb(raw: string | null | undefined): string | null {
  if (!raw) return null
  let s = String(raw)
  try { s = decodeURIComponent(s) } catch { /* keep raw */ }
  const d = s.replace(/\D/g, "")
  return d.length === 11 ? d : null
}
/** IATA mod-7 check digit valid? (informational only) */
export const awbCheckOk = (awb: string) => /^\d{11}$/.test(awb) && Number(awb.slice(3, 10)) % 7 === Number(awb[10])

// ------------------------------ theme classes ------------------------------
export const CARD = "rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-slate-50"
export const LABEL = "text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400"
export const MUTED = "text-slate-500 dark:text-slate-400"
export const FAINT = "text-slate-400 dark:text-zinc-500"
export const DIVIDE = "border-slate-100 dark:border-zinc-800"

export type Tone = "emerald" | "amber" | "red" | "blue" | "slate"
export const TONE: Record<Tone, string> = {
  emerald: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  red: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  slate: "bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-slate-300",
}

export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn(LABEL, className)}>{children}</div>
}

export function Pill({ children, tone = "slate", className, title, mono }: { children: ReactNode; tone?: Tone; className?: string; title?: string; mono?: boolean }) {
  return (
    <span title={title} className={cn("inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-medium", mono && "font-mono", TONE[tone], className)}>
      {children}
    </span>
  )
}

/** Outline chip (HAWB numbers, small meta). */
export function Chip({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex h-6 items-center whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-slate-300", className)}>
      {children}
    </span>
  )
}

export function statusLook(status: AirStatus, delayed = false): { label: string; tone: Tone } {
  if (delayed && status !== "DELIVERED") return { label: "Delayed", tone: "red" }
  switch (status) {
    case "DELIVERED": return { label: "Delivered", tone: "emerald" }
    case "ARRIVED": return { label: "Arrived", tone: "emerald" }
    case "IN_TRANSIT": return { label: "In transit", tone: "blue" }
    case "DEPARTED": return { label: "Departed", tone: "blue" }
    case "RECEIVED": return { label: "Received", tone: "slate" }
    case "BOOKED": return { label: "Booked", tone: "slate" }
    default: return { label: "Unknown", tone: "slate" }
  }
}
export function StatusPill({ status, delayed, title, className }: { status: AirStatus; delayed?: boolean; title?: string; className?: string }) {
  const s = statusLook(status, delayed)
  return <Pill tone={s.tone} title={title} className={className}>{s.label}</Pill>
}

export function CheckIcon({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className={cn("flex-none text-emerald-500", className)}>
      <circle cx="8" cy="8" r="8" fill="currentColor" />
      <path d="M4.4 8.1l2.4 2.5 4.8-5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Top-view plane glyph, nose pointing +x (rotate as needed). Uses currentColor. */
export function PlaneIcon({ size = 16, rotate = 0, className }: { size?: number; rotate?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-11 -11 22 22" aria-hidden="true" className={cn("flex-none", className)} style={{ transform: `rotate(${rotate}deg)` }}>
      <path fill="currentColor" d="M10 0Q9-1.4 6-1.5L2-1.5-2-9.5-4.2-9.5-2.2-1.5-7-1.4-9-4.5-10.4-4.5-9.4 0-10.4 4.5-9 4.5-7 1.4-2.2 1.5-4.2 9.5-2 9.5 2 1.5 6 1.5Q9 1.4 10 0Z" />
    </svg>
  )
}

// ------------------------------ skeleton ------------------------------
function Bar({ w, h = 12, r = 6, style, className }: { w: number | string; h?: number; r?: number; style?: CSSProperties; className?: string }) {
  return <div className={cn("animate-pulse bg-slate-100 dark:bg-zinc-800", className)} style={{ width: w, height: h, borderRadius: r, ...style }} />
}

/** Skeleton of the AWB file (used by loading.tsx and the client loading state). */
export function AwbFileSkeleton() {
  return (
    <div className="w-full space-y-4" aria-busy="true" aria-label="Loading AWB file">
      <div className={cn(CARD, "flex flex-wrap items-center gap-x-14 gap-y-5 p-6")}>
        <div><Bar w={44} h={10} /><Bar w={230} h={30} style={{ marginTop: 12 }} /></div>
        <div><Bar w={70} h={10} /><div className="mt-3 flex gap-2"><Bar w={96} h={24} r={12} /><Bar w={96} h={24} r={12} /></div></div>
        <div><Bar w={64} h={10} /><Bar w={200} h={24} style={{ marginTop: 12 }} /></div>
        <div className="ml-auto flex flex-col items-end gap-3"><Bar w={88} h={24} r={12} /><Bar w={170} h={12} /></div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.12fr_1fr]">
        {[0, 1].map(i => (
          <div key={i} className={cn(CARD, "p-6")} style={{ minHeight: 300 }}>
            <Bar w={140} h={14} />
            <div className="mt-8 space-y-5">{[0, 1, 2, 3].map(j => <Bar key={j} w={`${92 - j * 9}%`} h={12} />)}</div>
          </div>
        ))}
      </div>
      <div className={cn(CARD, "p-6")} style={{ minHeight: 196 }}>
        <Bar w={180} h={14} />
        <div className="relative mt-12 flex justify-between px-6">
          <div className="absolute left-6 right-6 top-[9px] h-1 rounded bg-slate-100 dark:bg-zinc-800" />
          {Array.from({ length: 8 }, (_, i) => <Bar key={i} w={22} h={22} r={11} className="relative border-[3px] border-white dark:border-zinc-900" />)}
        </div>
      </div>
    </div>
  )
}
