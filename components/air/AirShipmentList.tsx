"use client"

// Paginated air MAWB list for the signed-in client (server-side paging/search: GET /api/air/list?page=&q=&all=).
// App theme (light + dark), Track & Trace table look. Row click -> /tracking/air/<awb> (prefetch on hover, navigate on mousedown).

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, type MouseEvent } from "react"
import { ArrowRight, ChevronLeft, ChevronRight, Search } from "lucide-react"
import useSWR, { preload } from "swr"
import type { AirListPayload, AirListRow } from "@/lib/air/types"
import { fmtAwb } from "@/lib/air/types"
import { cn } from "@/lib/utils"
import { CARD, Chip, FAINT, MUTED, Pill, StatusPill, fmtFlight, fmtYmd } from "./awb-shared"

export interface AirShipmentListProps {
  /** Start on "All" instead of "In transit". */
  initialAll?: boolean
  /** Pre-filled search text. */
  initialQuery?: string
  /** Hide the card title row (when the page already has a title). */
  hideTitle?: boolean
  className?: string
}

const PAGE_SIZE = 20

export class HttpError extends Error {
  status: number
  constructor(status: number, msg: string) { super(msg); this.status = status }
}
export async function jsonFetcher<T = unknown>(url: string): Promise<T> {
  const r = await fetch(url, { headers: { accept: "application/json" } })
  if (!r.ok) throw new HttpError(r.status, `${r.status} ${r.statusText}`)
  return r.json() as Promise<T>
}

/** Prefetches are best-effort: swallow their rejection (useSWR surfaces real errors when the key is used). */
const quiet = (p: unknown) => { if (p && typeof (p as Promise<unknown>).catch === "function") (p as Promise<unknown>).catch(() => {}) }

const listKey = (page: number, q: string, all: boolean) => {
  const sp = new URLSearchParams({ page: String(page) })
  if (q) sp.set("q", q)
  if (all) sp.set("all", "1")
  return `/api/air/list?${sp.toString()}`
}

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v)
  useEffect(() => { const id = setTimeout(() => setD(v), ms); return () => clearTimeout(id) }, [v, ms])
  return d
}

// literal (not interpolated) so Tailwind picks the class up
const LG_COLS = "lg:grid-cols-[minmax(150px,1.1fr)_minmax(140px,1.3fr)_minmax(110px,0.9fr)_minmax(120px,0.9fr)_90px_120px_120px]"

export function AirShipmentList({ initialAll = false, initialQuery = "", hideTitle, className = "" }: AirShipmentListProps) {
  const router = useRouter()
  const [qInput, setQInput] = useState(initialQuery)
  const q = useDebounced(qInput.trim(), 300)
  const [all, setAll] = useState(initialAll)
  // page resets to 1 whenever the query or filter changes (state keyed by the filter, no reset effect)
  const filterKey = `${all ? 1 : 0}|${q}`
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const setPage = (fn: (p: number) => number) => setPageState({ key: filterKey, page: fn(page) })

  const key = listKey(page, q, all)
  const { data, error, isLoading, mutate } = useSWR<AirListPayload>(key, jsonFetcher, { keepPreviousData: true })
  const pages = data ? Math.max(1, Math.ceil(data.total / (data.pageSize || PAGE_SIZE))) : 1

  // prefetch the next page
  useEffect(() => {
    if (data && page < pages) quiet(preload(listKey(page + 1, q, all), jsonFetcher))
  }, [data, page, pages, q, all])

  const stale = isLoading && !!data // keepPreviousData: old page stays visible, dimmed
  const navigated = useRef<string | null>(null)
  const href = (r: AirListRow) => `/tracking/air/${r.awb}`
  const onEnter = (r: AirListRow) => {
    router.prefetch(href(r))
    quiet(preload(`/api/air/awb/${r.awb}`, jsonFetcher))
  }
  const onDown = (e: MouseEvent, r: AirListRow) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    navigated.current = r.awb
    router.push(href(r))
  }
  const onClick = (e: MouseEvent, r: AirListRow) => {
    if (navigated.current === r.awb) { e.preventDefault(); navigated.current = null }
  }

  return (
    <section className={cn(CARD, "min-w-0 overflow-hidden", className)} aria-label="Air shipments">
      <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5">
        {!hideTitle && (
          <h2 className="text-base font-semibold">
            Air shipments {data && <span className={cn("text-sm font-normal", MUTED)}>· {data.total}</span>}
          </h2>
        )}
        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          <label className="relative flex min-w-0 flex-1 items-center sm:w-[300px] sm:flex-none">
            <span className="sr-only">Search AWB, HAWB or flight</span>
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
            <input
              value={qInput} onChange={e => setQInput(e.target.value)} type="search" inputMode="search" placeholder="AWB, HAWB or flight"
              className="h-9 w-full rounded-md border border-slate-200 bg-white pl-9 pr-3 font-mono text-sm outline-none placeholder:font-sans placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-300 dark:border-zinc-700 dark:bg-zinc-950 dark:focus-visible:ring-zinc-600"
            />
          </label>
          <div role="radiogroup" aria-label="Filter" className="inline-flex rounded-md border border-slate-200 p-0.5 text-sm dark:border-zinc-700">
            {([[false, "In transit"], [true, "All"]] as const).map(([v, label]) => (
              <button
                key={label} type="button" role="radio" aria-checked={all === v} onClick={() => setAll(v)}
                className={cn("h-8 rounded px-3 font-medium transition-colors",
                  all === v ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-zinc-800")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* desktop header */}
      <div className={cn("hidden gap-x-4 border-y border-slate-200 bg-slate-50 px-5 py-2.5 text-xs font-medium text-slate-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-slate-400 lg:grid", LG_COLS)}>
        <span>MAWB</span><span>HAWB</span><span>Airline</span><span>Route</span><span>Flight</span><span>ETD → ETA</span><span className="text-right">Status</span>
      </div>

      <div className={cn("border-t border-slate-200 transition-opacity dark:border-zinc-800 lg:border-t-0", stale && "opacity-60")} aria-busy={isLoading || stale}>
        {error && !data ? (
          <div className={cn("px-5 py-10 text-center text-sm", MUTED)}>
            Couldn&apos;t load air shipments{error instanceof HttpError ? ` (${error.status})` : ""}. <button type="button" className="font-medium text-slate-900 underline dark:text-slate-100" onClick={() => mutate()}>Retry</button>
          </div>
        ) : !data ? (
          <SkeletonRows />
        ) : data.rows.length === 0 ? (
          <div className={cn("px-5 py-10 text-center text-sm", MUTED)}>
            {q ? <>No air shipments match <span className="font-mono text-slate-900 dark:text-slate-100">{q}</span>.</> : all ? "No air shipments yet." : "Nothing in transit right now."}
            {!all && <> <button type="button" className="font-medium text-slate-900 underline dark:text-slate-100" onClick={() => setAll(true)}>Show all</button></>}
          </div>
        ) : (
          <ul className="m-0 list-none divide-y divide-slate-100 p-0 dark:divide-zinc-800">
            {data.rows.map(r => (
              <li key={r.awb}>
                <Link
                  href={href(r)} prefetch={false}
                  onMouseEnter={() => onEnter(r)} onFocus={() => onEnter(r)} onMouseDown={e => onDown(e, r)} onClick={e => onClick(e, r)}
                  className={cn("group block px-4 py-3 text-sm transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none dark:hover:bg-zinc-800/50 dark:focus-visible:bg-zinc-800/50 sm:px-5 lg:grid lg:items-center lg:gap-x-4", LG_COLS)}
                >
                  <Row r={r} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && data && (
        <div className="px-4 pt-2 text-xs text-amber-600 dark:text-amber-400 sm:px-5">
          Couldn&apos;t refresh — showing previous results. <button type="button" className="underline" onClick={() => mutate()}>Retry</button>
        </div>
      )}
      {data && data.total > 0 && (
        <div className={cn("flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs dark:border-zinc-800 sm:px-5", MUTED)}>
          <span className="tabular-nums">
            {(data.page - 1) * data.pageSize + 1}–{Math.min(data.total, data.page * data.pageSize)} of {data.total}
          </span>
          <div className="flex items-center gap-1.5">
            <PageBtn disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} label="Previous page"><ChevronLeft className="h-4 w-4" /></PageBtn>
            <span className="min-w-[54px] text-center font-mono text-slate-900 dark:text-slate-100">{page} / {pages}</span>
            <PageBtn disabled={page >= pages} onClick={() => setPage(p => Math.min(pages, p + 1))} label="Next page"><ChevronRight className="h-4 w-4" /></PageBtn>
          </div>
        </div>
      )}
    </section>
  )
}

function PageBtn({ disabled, onClick, label, children }: { disabled: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick} aria-label={label}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 transition-colors enabled:hover:bg-slate-50 disabled:opacity-40 dark:border-zinc-700 dark:text-slate-300 dark:enabled:hover:bg-zinc-800"
    >
      {children}
    </button>
  )
}

function Row({ r }: { r: AirListRow }) {
  const hawbs = r.hawbs.slice(0, 2)
  const more = r.hawbs.length - hawbs.length
  const route = (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium">
      {r.origin ?? "—"} <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 text-slate-400" /> {r.destination ?? "—"}
    </span>
  )
  const dates = (
    <span className={cn("whitespace-nowrap font-mono text-xs tabular-nums", MUTED)}>
      {fmtYmd(r.etd)} <span className={FAINT}>→</span> <span className="text-slate-900 dark:text-slate-100">{fmtYmd(r.eta)}</span>
    </span>
  )
  const chips = (
    <>
      {hawbs.map(h => <Chip key={h} className="h-[22px] px-2 text-[11px]">{h}</Chip>)}
      {more > 0 && <Pill className="h-[22px] px-2 text-[11px]">+{more}</Pill>}
    </>
  )
  return (
    <>
      {/* mobile / tablet stacked */}
      <div className="lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono font-medium">{fmtAwb(r.awb)}</span>
          <StatusPill status={r.status} title={r.statusText ?? undefined} />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          {route}
          <span className={MUTED}>{fmtFlight(r.flight)}</span>
          {dates}
        </div>
        {r.hawbs.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{chips}</div>}
      </div>
      {/* desktop grid cells (parent is the grid) */}
      <span className="hidden whitespace-nowrap font-mono font-medium lg:block">{fmtAwb(r.awb)}</span>
      <span className="hidden min-w-0 flex-wrap gap-1 lg:flex" title={r.hawbs.join(", ")}>
        {chips}
        {r.hawbs.length === 0 && <span className={FAINT}>—</span>}
      </span>
      <span className="hidden truncate text-slate-700 dark:text-slate-300 lg:block">{r.airline ?? "—"}</span>
      <span className="hidden lg:block">{route}</span>
      <span className="hidden whitespace-nowrap text-slate-700 dark:text-slate-300 lg:block">{fmtFlight(r.flight)}</span>
      <span className="hidden lg:block">{dates}</span>
      <span className="hidden justify-end lg:flex"><StatusPill status={r.status} title={r.statusText ?? undefined} /></span>
    </>
  )
}

function SkeletonRows() {
  return (
    <ul className="m-0 list-none divide-y divide-slate-100 p-0 dark:divide-zinc-800" aria-label="Loading">
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="flex items-center gap-4 px-4 py-[14px] sm:px-5">
          <span className="h-3.5 w-[120px] animate-pulse rounded bg-slate-100 dark:bg-zinc-800" />
          <span className="hidden h-5 w-[90px] animate-pulse rounded-full bg-slate-100 dark:bg-zinc-800 sm:block" />
          <span className="h-3.5 w-20 animate-pulse rounded bg-slate-100 dark:bg-zinc-800" />
          <span className="ml-auto h-[22px] w-[84px] animate-pulse rounded-full bg-slate-100 dark:bg-zinc-800" />
        </li>
      ))}
    </ul>
  )
}

export default AirShipmentList
