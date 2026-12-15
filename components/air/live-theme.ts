// App-native palette for the live air map (matches /tracking: slate/zinc neutrals, emerald = ok,
// amber = warning / landing soon, red = delayed only, blue = in transit / airborne).
import type { LiveFlight } from "@/lib/air/types"

export const ACCENT = { blue: "#3b82f6", blueDark: "#60a5fa", red: "#ef4444", amber: "#f59e0b", emerald: "#10b981" } as const

/** Accent for a flight: red only when it is flagged delayed, otherwise blue. */
export const flightAccent = (f: Pick<LiveFlight, "delayed">, dark = false) => (f.delayed ? ACCENT.red : dark ? ACCENT.blueDark : ACCENT.blue)

/** Canvas colours (resolved per theme; the canvas cannot read Tailwind classes). */
export interface MapPalette {
  bg: string
  dot: [number, number, number] // land dot base rgb
  dotHi: [number, number, number] // shimmer peak rgb
  dotAlpha: number
  grid: string
  arc: string // solid base of the active leg / done legs
  arcDash: string // flowing dashes
  arcNext: string
  airport: string
  airportRing: string
  chipBg: string
  chipBorder: string
  chipText: string
  plane: string
  planeOutline: string
  label: string
  labelSel: string
  ground: { landed: string; ground: string; scheduled: string }
}

export const MAP_LIGHT: MapPalette = {
  bg: "#f8fafc",
  dot: [196, 206, 219],
  dotHi: [163, 177, 197],
  dotAlpha: 1,
  grid: "rgba(100,116,139,0.07)",
  arc: "rgba(148,163,184,0.45)",
  arcDash: "rgba(100,116,139,0.85)",
  arcNext: "rgba(148,163,184,0.55)",
  airport: "#334155",
  airportRing: "#ffffff",
  chipBg: "rgba(255,255,255,0.95)",
  chipBorder: "#e2e8f0",
  chipText: "#334155",
  plane: "#334155",
  planeOutline: "#ffffff",
  label: "#64748b",
  labelSel: "#0f172a",
  ground: { landed: ACCENT.emerald, ground: ACCENT.amber, scheduled: "#94a3b8" },
}

export const MAP_DARK: MapPalette = {
  bg: "#09090b",
  dot: [63, 63, 70],
  dotHi: [86, 86, 96],
  dotAlpha: 1,
  grid: "rgba(255,255,255,0.04)",
  arc: "rgba(113,113,122,0.5)",
  arcDash: "rgba(161,161,170,0.8)",
  arcNext: "rgba(113,113,122,0.6)",
  airport: "#e2e8f0",
  airportRing: "#09090b",
  chipBg: "rgba(24,24,27,0.95)",
  chipBorder: "#3f3f46",
  chipText: "#e2e8f0",
  plane: "#e2e8f0",
  planeOutline: "#09090b",
  label: "#94a3b8",
  labelSel: "#f8fafc",
  ground: { landed: ACCENT.emerald, ground: ACCENT.amber, scheduled: "#71717a" },
}

/** Badge classes in the style of /tracking's StatusPill. */
export const BADGE = {
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  emerald: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  red: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  slate: "bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-slate-300",
} as const

/** Cargo-iQ code -> badge tone. */
export const codeTone = (code: string): keyof typeof BADGE =>
  ["DLV", "RCF", "ARR", "NFD", "AWD"].includes(code) ? "emerald" : code === "DEP" ? "blue" : "slate"

// ------------------------------ filters ------------------------------
/** One shared filter for the status chips (top bar) and the Active / Last 14 days / All segment on the map. */
export type LiveFilter = "all" | "active" | "delivered" | "airborne" | "landing" | "delayed"

export const FILTER_LABEL: Record<LiveFilter, string> = {
  all: "All", active: "Active", delivered: "Delivered · 14 days", airborne: "Airborne", landing: "Landing < 4 h", delayed: "Delayed",
}

/** `nowMs` should be the payload's generatedAt so filtering stays pure between renders. */
export function matchFilter(f: LiveFlight, filter: LiveFilter, nowMs: number): boolean {
  const delivered = f.phase === "delivered"
  switch (filter) {
    case "all": return true
    case "delivered": return delivered
    case "active": return !delivered
    case "airborne": return f.phase === "airborne"
    case "landing": return f.phase === "airborne" && !!f.eta.best && Date.parse(f.eta.best) - nowMs < 4 * 3_600_000
    case "delayed": return !delivered && f.delayed
  }
}

/** The map segment a filter belongs to (sub-filters of active count as "active"). */
export const segmentOf = (f: LiveFilter): "all" | "active" | "delivered" => (f === "all" || f === "delivered" ? f : "active")
