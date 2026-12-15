"use client"

// Live air map card: header (stats) + canvas map + selected-flight panel + flight list + Cargo-iQ ticker.
// Fills its container; the page wraps it in the app chrome (LiveAirFrame).
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { Plane, TriangleAlert } from "lucide-react"
import type { LiveMapPayload } from "@/lib/air/types"
import LiveMap, { type LiveMapInsets } from "./LiveMap"
import FlightPanel, { PANEL_W, SHEET_FRACTION } from "./FlightPanel"
import LiveTopBar from "./LiveTopBar"
import LiveTicker from "./LiveTicker"
import FlightList, { LIST_W } from "./FlightList"

export interface LiveMapViewProps {
  data: LiveMapPayload | undefined
  error?: string
  loading: boolean
  /** Signed-in account (company) name shown in the header. */
  workspace?: string
}

const EMPTY: LiveMapPayload["flights"] = []
const GAP = 12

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

export default function LiveMapView({ data, error, loading, workspace }: LiveMapViewProps) {
  // Deep link: /tracking/air?f=<flight id or AWB> preselects a flight (rendered client-only).
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : (new URLSearchParams(window.location.search).get("f")?.replace(/[^\d:]/g, "") || null))
  const [listOpen, setListOpen] = useState(false)
  const mobile = useIsMobile()
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === "dark"
  const [mapRef, mapSize] = useElementSize<HTMLDivElement>()
  const flights = data?.flights ?? EMPTY

  // Keep the selection across polls. Ids are `${awb}:${legIndex}`, so follow the AWB when its leg changes.
  const selected = useMemo(() => {
    if (!selectedId) return null
    return flights.find((f) => f.id === selectedId) ?? flights.find((f) => f.awb === selectedId.split(":")[0]) ?? null
  }, [flights, selectedId])
  // Adjust during render when a new payload arrives (React's "derive state from props" pattern, no effect).
  const [seenFlights, setSeenFlights] = useState(flights)
  if (seenFlights !== flights) {
    setSeenFlights(flights)
    if (selectedId && data) setSelectedId(selected ? selected.id : null)
  }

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
    top: 0,
    bottom: mobile && selected ? sheetH : 0,
    right: !mobile && selected ? PANEL_W + GAP * 2 : 0,
    left: !mobile && listOpen ? LIST_W + GAP * 2 : 0,
  }), [mobile, selected, sheetH, listOpen])

  const showEmpty = !!data && flights.length === 0
  const showError = !!error && !data
  const showLoading = !data && !error && loading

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
      />

      <div ref={mapRef} className="relative min-h-0 flex-1">
        <LiveMap data={data} selectedId={selected?.id ?? null} onSelect={select} insets={insets} dark={dark} />

        {(showEmpty || showError || showLoading) && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6">
            <div
              className="pointer-events-auto max-w-sm rounded-xl border border-slate-200 bg-white px-6 py-5 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
              role={showError ? "alert" : "status"}
            >
              {showError
                ? <TriangleAlert className="mx-auto mb-2 h-8 w-8 text-red-500" />
                : <Plane className={`mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600 ${showLoading ? "animate-pulse" : ""}`} />}
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {showError ? "Could not load live positions" : showLoading ? "Loading live air shipments…" : "No active air shipments right now"}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {showError ? error : showLoading ? "Positions, ETAs and Cargo-iQ milestones." : "Flights appear here as soon as one of your MAWBs is booked or in the air."}
              </div>
            </div>
          </div>
        )}

        <FlightList
          flights={flights}
          selectedId={selected?.id ?? null}
          onSelect={pick}
          open={listOpen}
          onClose={() => setListOpen(false)}
          variant={mobile ? "sheet" : "drawer"}
          top={mobile ? 0 : GAP}
          bottom={mobile ? 0 : GAP}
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
