"use client"

// Live air map card: header (stats/filters) + canvas map + selected-flight panel + flight list + Cargo-iQ ticker.
// Fills its container; the page wraps it in the app chrome (LiveAirFrame).
import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { CircleCheck, Plane, TriangleAlert, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { LiveFlight, LiveMapPayload } from "@/lib/air/types"
import LiveMap, { type LiveMapInsets } from "./LiveMap"
import FlightPanel, { PANEL_W, SHEET_FRACTION } from "./FlightPanel"
import LiveTopBar from "./LiveTopBar"
import LiveTicker from "./LiveTicker"
import FlightList, { LIST_W } from "./FlightList"
import { FILTER_LABEL, matchFilter, segmentOf, type LiveFilter } from "./live-theme"

export interface LiveMapViewProps {
  data: LiveMapPayload | undefined
  error?: string
  loading: boolean
  /** Signed-in account (company) name shown in the header. */
  workspace?: string
  /** 11-digit AWB to select on load (`/tracking/air?f=<awb>`), active or delivered. */
  focusAwb?: string | null
}

const EMPTY: LiveFlight[] = []
const GAP = 12
const LIST_HREF = "/tracking/air/list"

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 1200, h: 700 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

function useIsMobile() {
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches)
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)")
    const on = () => setM(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  return m
}

const SEGMENTS: { key: "active" | "delivered" | "all"; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "delivered", label: "Last 14 days" },
  { key: "all", label: "All" },
]

export default function LiveMapView({ data, error, loading, workspace, focusAwb }: LiveMapViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [filter, setFilterState] = useState<LiveFilter>("all")
  const [listOpen, setListOpen] = useState(false)
  const mobile = useIsMobile()
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === "dark"
  const [mapRef, mapSize] = useElementSize<HTMLDivElement>()
  const flights = data?.flights ?? EMPTY
  const nowMs = data ? Date.parse(data.generatedAt) : 0

  // Selection is resolved against ALL flights; ids are `${awb}:${legIndex}`, so follow the AWB when its leg changes.
  const findAwb = (awb: string) => flights.find((f) => f.id.startsWith(`${awb}:`)) ?? null
  const selected = useMemo(() => {
    if (!selectedId) return null
    return flights.find((f) => f.id === selectedId) ?? flights.find((f) => f.id.startsWith(`${selectedId.split(":")[0]}:`)) ?? null
  }, [flights, selectedId])

  // ---- render-time state adjustments (React's "derive state from props" pattern, no effects) ----
  // new payload: re-key the selection, drop it if the MAWB is gone
  const [seenFlights, setSeenFlights] = useState(flights)
  if (seenFlights !== flights) {
    setSeenFlights(flights)
    if (selectedId && data) setSelectedId(selected ? selected.id : null)
  }
  // deep link ?f=<awb>: select once the payload has it
  const [handledFocus, setHandledFocus] = useState<string | null>(null)
  if (focusAwb && data && handledFocus !== focusAwb) {
    setHandledFocus(focusAwb)
    const hit = findAwb(focusAwb)
    if (hit) setSelectedId(hit.id)
  }
  // a selected flight must stay visible: if the filter hides it (deep link, poll moved it to delivered), show All
  if (selected && !matchFilter(selected, filter, nowMs)) setFilterState("all")

  const visible = useMemo(() => flights.filter((f) => matchFilter(f, filter, nowMs)), [flights, filter, nowMs])
  const mapData = useMemo(() => (data ? { ...data, flights: visible } : undefined), [data, visible])
  const activeN = data?.stats.active ?? flights.filter((f) => f.phase !== "delivered").length
  const deliveredN = data?.stats.delivered ?? flights.filter((f) => f.phase === "delivered").length

  /** User-chosen filter: a selection that the new filter would hide is cleared rather than undoing the click. */
  const setFilter = useCallback((f: LiveFilter) => {
    setFilterState(f)
    if (selected && !matchFilter(selected, f, nowMs)) setSelectedId(null)
  }, [selected, nowMs])

  const select = useCallback((id: string | null) => setSelectedId(id), [])
  const pick = useCallback((id: string) => { setSelectedId(id); if (mobile) setListOpen(false) }, [mobile])
  const close = useCallback(() => setSelectedId(null), [])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (listOpen) setListOpen(false)
      else setSelectedId(null)
    }
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  }, [listOpen])

  const sheetH = Math.round(mapSize.h * SHEET_FRACTION)
  const insets: LiveMapInsets = useMemo(() => ({
    top: 44, // filter segment
    bottom: mobile && selected ? sheetH : 0,
    right: !mobile && selected ? PANEL_W + GAP * 2 : 0,
    left: !mobile && listOpen ? LIST_W + GAP * 2 : 0,
  }), [mobile, selected, sheetH, listOpen])

  const seg = segmentOf(filter)
  const subFilter = filter !== seg ? filter : null
  const total = flights.length
  const showError = !!error && !data
  const showLoading = !data && !error && loading
  const showNone = !!data && total === 0
  const showFilteredEmpty = !!data && total > 0 && visible.length === 0
  const showQuietBanner = !!data && activeN === 0 && deliveredN > 0 && visible.length > 0 && filter !== "delivered"

  const listLink = (
    <Button asChild variant="outline" size="sm" className="border-slate-200 dark:border-zinc-700">
      <Link href={LIST_HREF}>Shipment list</Link>
    </Button>
  )

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm select-none dark:border-zinc-800 dark:bg-zinc-900">
      <style>{`
        .air-noscroll { scrollbar-width: none; } .air-noscroll::-webkit-scrollbar { display: none; }
        .air-scroll { scrollbar-width: thin; scrollbar-color: rgba(148,163,184,0.45) transparent; }
      `}</style>
      <LiveTopBar
        stats={data?.stats}
        providers={data?.providers ?? []}
        workspace={workspace}
        compact={mobile}
        listOpen={listOpen}
        onToggleList={() => setListOpen((o) => !o)}
        stale={!!error && !!data}
        filter={filter}
        onFilter={setFilter}
      />

      <div ref={mapRef} className="relative min-h-0 flex-1">
        <LiveMap data={mapData} selectedId={selected?.id ?? null} onSelect={select} insets={insets} dark={dark} />

        {/* filter segment (+ active sub-filter chip, + "nothing in transit" note) */}
        <div className="pointer-events-none absolute z-20 flex max-w-[calc(100%-24px)] flex-col items-start gap-2" style={{ top: GAP, left: insets.left + GAP }}>
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Show shipments" className="inline-flex rounded-lg border border-slate-200 bg-white/95 p-0.5 shadow-sm backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95">
              {SEGMENTS.map((s) => {
                const on = seg === s.key
                const n = s.key === "active" ? activeN : s.key === "delivered" ? deliveredN : total
                return (
                  <button
                    key={s.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFilter(s.key)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      on ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-zinc-800",
                    )}
                  >
                    {s.label}<span className={cn("ml-1.5 tabular-nums", on ? "opacity-70" : "text-slate-400")}>{data ? n : ""}</span>
                  </button>
                )
              })}
            </div>
            {subFilter && (
              <button
                type="button"
                onClick={() => setFilter("active")}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/95 px-2.5 py-1 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-ring dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-slate-200"
                aria-label={`Clear ${FILTER_LABEL[subFilter]} filter`}
              >
                {FILTER_LABEL[subFilter]} only <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {showQuietBanner && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-600 shadow-sm dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-slate-300" role="status">
              <CircleCheck className="h-4 w-4 text-emerald-500" />
              <span>No air shipments in transit — <b className="font-semibold text-slate-900 dark:text-slate-100">{deliveredN}</b> delivered in the last 14 days.</span>
              <Link href={LIST_HREF} className="font-medium text-blue-600 hover:underline dark:text-blue-400">Shipment list</Link>
            </div>
          )}
        </div>

        {(showNone || showFilteredEmpty || showError || showLoading) && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6">
            <div
              className="pointer-events-auto max-w-sm rounded-xl border border-slate-200 bg-white px-6 py-5 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
              role={showError ? "alert" : "status"}
            >
              {showError
                ? <TriangleAlert className="mx-auto mb-2 h-8 w-8 text-red-500" />
                : showFilteredEmpty && activeN === 0 && deliveredN > 0
                  ? <CircleCheck className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
                  : <Plane className={cn("mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600", showLoading && "animate-pulse")} />}
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {showError ? "Could not load live positions"
                  : showLoading ? "Loading live air shipments…"
                    : showNone ? "No air shipments in transit"
                      : activeN === 0 && seg === "active" ? "No air shipments in transit"
                        : "No flights match this filter"}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {showError ? error
                  : showLoading ? "Positions, ETAs and Cargo-iQ milestones."
                    : showNone ? "Nothing in the air and nothing delivered in the last 14 days. Flights appear here as soon as one of your MAWBs is booked."
                      : activeN === 0 && seg === "active" ? `${deliveredN} delivered in the last 14 days.`
                        : `${FILTER_LABEL[filter]}: none right now.`}
              </div>
              {(showNone || showFilteredEmpty) && (
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {showFilteredEmpty && (
                    activeN === 0 && deliveredN > 0
                      ? <Button size="sm" onClick={() => setFilter("delivered")}>Show delivered</Button>
                      : <Button size="sm" onClick={() => setFilter("all")}>Show all</Button>
                  )}
                  {listLink}
                </div>
              )}
            </div>
          </div>
        )}

        <FlightList
          flights={visible}
          selectedId={selected?.id ?? null}
          onSelect={pick}
          open={listOpen}
          onClose={() => setListOpen(false)}
          variant={mobile ? "sheet" : "drawer"}
          top={mobile ? 0 : GAP}
          bottom={mobile ? 0 : GAP}
          title={filter === "all" ? "All flights" : FILTER_LABEL[filter]}
        />

        <FlightPanel
          flight={selected}
          airports={data?.airports ?? {}}
          variant={mobile ? "sheet" : "side"}
          top={GAP}
          bottom={mobile ? 0 : GAP}
          dark={dark}
          onClose={close}
        />
      </div>

      <LiveTicker events={data?.ticker ?? []} attribution={data?.attribution ?? ""} compact={mobile} />
    </div>
  )
}
