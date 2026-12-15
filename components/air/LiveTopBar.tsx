"use client"

// Header row of the live-map card: back link, title + account, status chips, data-source health, UTC clock.
import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowLeft, List } from "lucide-react"
import { cn } from "@/lib/utils"
import type { LiveMapPayload, ProviderHealth } from "@/lib/air/types"
import type { LiveFilter } from "./live-theme"

export interface LiveTopBarProps {
  stats: LiveMapPayload["stats"] | undefined
  providers: ProviderHealth[]
  /** Signed-in account (company) name. */
  workspace?: string
  compact: boolean
  listOpen: boolean
  onToggleList: () => void
  /** last poll failed but older data is still shown */
  stale?: boolean
  /** shared map/list filter; clicking a status chip toggles it */
  filter: LiveFilter
  onFilter: (f: LiveFilter) => void
}

function Clock() {
  const [t, setT] = useState<string | null>(null)
  useEffect(() => {
    const tick = () => setT(new Date().toISOString().slice(11, 19))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <span className="whitespace-nowrap font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400" aria-label="Current UTC time">
      UTC {t ?? "--:--:--"}
    </span>
  )
}

function Chip({ k, v, dot, pressed, onClick }: { k: string; v: number | undefined; dot: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      title={pressed ? `Showing ${k.toLowerCase()} only — click to show all` : `Show ${k.toLowerCase()} only`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
        pressed
          ? "border-slate-900 bg-slate-900 text-white shadow-inner dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
          : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-slate-300 dark:hover:bg-zinc-800",
      )}
    >
      <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} aria-hidden />
      <span className="whitespace-nowrap">{k}</span>
      <span className={cn("font-semibold tabular-nums", pressed ? "" : "text-slate-900 dark:text-slate-50")}>{v ?? "–"}</span>
    </button>
  )
}

const STATE: Record<ProviderHealth["state"], { dot: string; text: string; cls: string }> = {
  ok: { dot: "bg-emerald-500", text: "OK", cls: "text-emerald-600 dark:text-emerald-400" },
  degraded: { dot: "bg-amber-500", text: "Degraded", cls: "text-amber-600 dark:text-amber-400" },
  fallback: { dot: "bg-red-500", text: "Fallback", cls: "text-red-600 dark:text-red-400" },
}

function Health({ providers }: { providers: ProviderHealth[] }) {
  const [open, setOpen] = useState(false)
  if (!providers.length) return null
  const bad = providers.filter((p) => p.state !== "ok").length
  const summary = bad ? `${bad} of ${providers.length} data sources degraded` : "All data sources OK"
  return (
    <div className="relative shrink-0" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={`Data sources: ${summary}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className="inline-flex h-7 items-center gap-1 rounded-full border border-slate-200 px-2.5 text-xs font-medium text-slate-500 focus-visible:outline-2 focus-visible:outline-ring dark:border-zinc-700 dark:text-slate-400"
      >
        {providers.map((p) => <span key={p.name} className={cn("h-1.5 w-1.5 rounded-full", STATE[p.state].dot)} />)}
        <span className="ml-1 hidden lg:inline">{bad ? "Sources degraded" : "Sources OK"}</span>
      </button>
      {open && (
        <div role="tooltip" className="absolute right-0 top-9 z-50 w-72 rounded-lg border border-slate-200 bg-white p-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Data sources</div>
          <ul className="mt-2 space-y-1.5">
            {providers.map((p) => (
              <li key={p.name} className="text-xs">
                <div className="flex items-center gap-2">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", STATE[p.state].dot)} />
                  <span className="flex-1 truncate text-slate-900 dark:text-slate-100">{p.name}</span>
                  <span className={cn("font-medium", STATE[p.state].cls)}>{STATE[p.state].text}</span>
                </div>
                {p.detail && <div className="pl-4 text-[11px] text-slate-500 dark:text-slate-400">{p.detail}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export default function LiveTopBar({ stats, providers, workspace, compact, listOpen, onToggleList, stale, filter, onFilter }: LiveTopBarProps) {
  const chip = (key: LiveFilter, k: string, v: number | undefined, dot: string) => (
    <Chip k={k} v={v} dot={dot} pressed={filter === key} onClick={() => onFilter(filter === key ? "all" : key)} />
  )
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 px-3 py-2.5 md:gap-3 md:px-4 dark:border-zinc-800">
      <Link
        href="/tracking"
        aria-label="Back to Track & Trace"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-ring dark:text-slate-400 dark:hover:bg-zinc-800 dark:hover:text-slate-100"
      >
        <ArrowLeft className="h-4 w-4" />
      </Link>
      <div className="flex min-w-0 shrink-0 items-center gap-2">
        <h1 className="whitespace-nowrap text-base font-semibold text-slate-900 dark:text-slate-50">Live air map</h1>
        {workspace && !compact && (
          <span className="max-w-[220px] truncate rounded-full border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-500 dark:border-zinc-700 dark:text-slate-400" title={workspace}>
            {workspace}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={onToggleList}
        aria-pressed={listOpen}
        aria-label={listOpen ? "Hide flight list" : "Show flight list"}
        className={cn(
          "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
          listOpen
            ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
            : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-slate-300 dark:hover:bg-zinc-800",
        )}
      >
        <List className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Flights</span>
      </button>

      <div className="air-noscroll flex min-w-0 flex-1 items-center gap-2 overflow-x-auto md:justify-center" role="group" aria-label="Live statistics — click to filter the map">
        {chip("active", "Active", stats?.active, "bg-slate-500")}
        {chip("airborne", "Airborne", stats?.airborne, "bg-blue-500")}
        {chip("landing", "Landing < 4 h", stats?.landingSoon, "bg-amber-500")}
        {chip("delayed", "Delayed", stats?.delayed, "bg-red-500")}
        {chip("delivered", "Delivered 14 d", stats?.delivered, "bg-emerald-500/60")}
        {stale && <span className="inline-flex shrink-0 items-center rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">Reconnecting…</span>}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <Health providers={providers} />
        {!compact && <Clock />}
      </div>
    </header>
  )
}
