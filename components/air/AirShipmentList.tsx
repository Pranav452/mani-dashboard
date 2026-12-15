"use client"

// Every air MAWB of the signed-in client (12 months), server-side paged / searched / filtered:
//   GET /api/air/list?page&q&filter=all|transit|delivered&client=<code>  →  AirListPayload (20 rows/page)
// State lives in the URL (page, q, filter, client) so back/forward and shared links work.
// App theme (light + dark). Desktop: table; phone: cards.

import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import useSWR, { preload } from "swr"
import { ArrowRight, ChevronLeft, ChevronRight, FileText, Map as MapIcon, RefreshCw, Search, X } from "lucide-react"
import type { AirListPayload, AirListRow, AirListStatus } from "@/lib/air/types"
import { fmtAwb } from "@/lib/air/types"
import { cn } from "@/lib/utils"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { CARD, Chip, FAINT, MUTED, Pill, fmtFlight, fmtUtc, fmtYmd } from "./awb-shared"

export interface AirShipmentListProps {
  /** Keep page / q / filter / client in the URL (default). Set false when embedded in another page (e.g. AWB 404). */
  syncUrl?: boolean
  className?: string
}

export type AirFilter = "all" | "transit" | "delivered"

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

const PAGE_SIZE = 20
const ALL_CLIENTS = "__all"

function listKey(page: number, q: string, filter: AirFilter, client: string) {
  const sp = new URLSearchParams({ page: String(page), filter })
  if (q) sp.set("q", q)
  if (client) sp.set("client", client)
  return `/api/air/list?${sp.toString()}`
}

function readFilter(v: string | null): AirFilter {
  return v === "transit" || v === "delivered" ? v : "all"
}

// ------------------------------ status / eta cells ------------------------------

const STATUS: Record<AirListStatus, { label: string; cls: string; pulse?: boolean }> = {
  AIRBORNE: { label: "Airborne", cls: "bg-blue-600 text-white dark:bg-blue-500", pulse: true },
  IN_TRANSIT: { label: "In transit", cls: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400" },
  ARRIVED: { label: "Arrived", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400" },
  BOOKED: { label: "Booked", cls: "bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-slate-300" },
  DELIVERED: { label: "Delivered", cls: "bg-emerald-50 text-emerald-700/80 dark:bg-emerald-950/40 dark:text-emerald-500/80" },
}

function ListStatusChip({ r }: { r: AirListRow }) {
  const s = STATUS[r.listStatus] ?? STATUS.IN_TRANSIT
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium", s.cls)} title={r.statusText ?? undefined}>
      {s.pulse && (
        <span className="relative inline-flex h-1.5 w-1.5" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75 motion-reduce:hidden" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
        </span>
      )}
      {s.label}
    </span>
  )
}

function DelayChip({ r }: { r: AirListRow }) {
  if (r.delivered) return null
  const m = r.delayMin
  if (r.delayed) return <Pill tone="red" className="h-5 px-2 text-[11px] font-semibold">{m != null && m > 0 ? `Delayed +${m} min` : "Delayed"}</Pill>
  if (m != null && m > 15) return <Pill tone="amber" className="h-5 px-2 text-[11px] font-semibold">+{m} min</Pill>
  return null
}

/** Airline ETA/ATA (UTC) vs ERP ETA; delivered rows show the delivery date. */
function EtaCell({ r }: { r: AirListRow }) {
  if (r.delivered) {
    return (
      <div>
        <div className="whitespace-nowrap font-mono text-[13px] tabular-nums">{r.deliveredAt ? (r.deliveredAt.length > 10 ? fmtUtc(r.deliveredAt) : fmtYmd(r.deliveredAt)) : "—"}</div>
        <div className={cn("text-[11px]", MUTED)}>delivered</div>
      </div>
    )
  }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {r.liveEta
          ? <span className="whitespace-nowrap font-mono text-[13px] tabular-nums" title={`Airline ETA, ${r.source}`}>{fmtUtc(r.liveEta)} <span className={cn("font-sans text-[10px]", FAINT)}>UTC</span></span>
          : <span className="whitespace-nowrap font-mono text-[13px] tabular-nums" title="ERP ETA (no airline data yet)">{fmtYmd(r.eta)}</span>}
        <DelayChip r={r} />
      </div>
      <div className={cn("whitespace-nowrap text-[11px]", MUTED)}>
        {r.liveEta ? <>ERP ETA {fmtYmd(r.eta)}</> : <>ERP ETA · no airline data yet</>}
      </div>
    </div>
  )
}

function RowActions({ r, onEnter }: { r: AirListRow; onEnter: () => void }) {
  return (
    <div className="flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
      {r.onMap && (
        <Link
          href={`/tracking/air?f=${r.awb}`} prefetch={false}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-slate-300 dark:hover:bg-zinc-800"
        >
          <MapIcon className="h-3.5 w-3.5" /> On map
        </Link>
      )}
      <Link
        href={`/tracking/air/${r.awb}`} prefetch={false} onMouseEnter={onEnter} onFocus={onEnter}
        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-2.5 text-xs font-semibold text-white hover:opacity-90 dark:bg-white dark:text-slate-900"
      >
        <FileText className="h-3.5 w-3.5" /> Open file
      </Link>
    </div>
  )
}

function Refreshing() {
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px]", MUTED)}>
      <RefreshCw className="h-3 w-3 animate-spin motion-reduce:animate-none" /> refreshing from airline…
    </span>
  )
}

function Hawbs({ r, max = 2 }: { r: AirListRow; max?: number }) {
  const shown = r.hawbs.slice(0, max)
  const more = r.hawbs.length - shown.length
  if (!r.hawbs.length) return <span className={FAINT}>—</span>
  return (
    <span className="flex flex-wrap gap-1" title={r.hawbs.join(", ")}>
      {shown.map(h => <Chip key={h} className="h-[22px] px-2 text-[11px]">{h}</Chip>)}
      {more > 0 && <Pill className="h-[22px] px-2 text-[11px]">+{more}</Pill>}
    </span>
  )
}

// ------------------------------ list ------------------------------

export function AirShipmentList(props: AirShipmentListProps) {
  // useSearchParams needs a Suspense boundary on statically rendered pages
  return (
    <Suspense fallback={<section className={cn(CARD, "overflow-hidden", props.className)}><div className="h-[68px]" /><SkeletonRows /></section>}>
      <AirShipmentListInner {...props} />
    </Suspense>
  )
}

function AirShipmentListInner({ syncUrl = true, className }: AirShipmentListProps) {
  const router = useRouter()
  const pathname = usePathname() ?? ""
  const urlParams = useSearchParams()
  const [local, setLocal] = useState(() => new URLSearchParams())
  const params = syncUrl ? urlParams : local

  const page = Math.max(1, Number(params.get("page")) || 1)
  const filter = readFilter(params.get("filter"))
  const client = params.get("client") ?? ""
  const urlQ = params.get("q") ?? ""

  /** Patch the list state; push a history entry for page/filter/client, replace while typing. */
  const update = (patch: Record<string, string | null>, mode: "push" | "replace" = "push") => {
    const next = new URLSearchParams(params.toString())
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === "" || (k === "page" && v === "1") || (k === "filter" && v === "all")) next.delete(k)
      else next.set(k, v)
    }
    if (!syncUrl) { setLocal(next); return }
    const qs = next.toString()
    const url = qs ? `${pathname}?${qs}` : pathname
    if (mode === "push") router.push(url, { scroll: false })
    else router.replace(url, { scroll: false })
  }

  // search box: local text, debounced into the URL (and back in sync on back/forward)
  const [qState, setQState] = useState({ src: urlQ, text: urlQ })
  const qInput = qState.src === urlQ ? qState.text : urlQ
  const updateRef = useRef(update)
  useEffect(() => { updateRef.current = update })
  useEffect(() => {
    const t = qInput.trim()
    if (t === urlQ) return
    const id = setTimeout(() => {
      setQState({ src: t, text: qInput })
      updateRef.current({ q: t, page: null }, "replace")
    }, 300)
    return () => clearTimeout(id)
  }, [qInput, urlQ])

  const key = listKey(page, urlQ, filter, client)
  const { data, error, isLoading, mutate } = useSWR<AirListPayload>(key, jsonFetcher, { keepPreviousData: true })
  const pages = data ? Math.max(1, Math.ceil(data.total / (data.pageSize || PAGE_SIZE))) : 1

  // prefetch the next page
  useEffect(() => {
    if (data && page < pages) quiet(preload(listKey(page + 1, urlQ, filter, client), jsonFetcher))
  }, [data, page, pages, urlQ, filter, client])

  // rows being refreshed from the airline in the background → revalidate once ~20 s later
  const polled = useRef(new Set<string>())
  useEffect(() => {
    if (!data?.rows.some(r => r.refreshing) || polled.current.has(key)) return
    const id = setTimeout(() => { polled.current.add(key); mutate() }, 20_000)
    return () => clearTimeout(id)
  }, [data, key, mutate])

  const stale = isLoading && !!data // keepPreviousData: old page stays visible, dimmed
  const openRow = (r: AirListRow) => router.push(`/tracking/air/${r.awb}`)
  const prefetchRow = (r: AirListRow) => {
    router.prefetch(`/tracking/air/${r.awb}`)
    quiet(preload(`/api/air/awb/${r.awb}`, jsonFetcher))
  }

  const counts = data?.counts
  const clients = useMemo(() => data?.clients ?? [], [data?.clients])
  const clientName = useMemo(() => new Map(clients.map(c => [c.code, c.name])), [clients])
  const filterChips: [AirFilter, string, number | undefined][] = [
    ["all", "All", counts?.all],
    ["transit", "In transit", counts?.inTransit],
    ["delivered", "Delivered", counts?.delivered],
  ]

  return (
    <section className={cn(CARD, "min-w-0 overflow-hidden", className)} aria-label="Air shipments">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3.5 sm:px-5">
        <div role="radiogroup" aria-label="Status filter" className="flex flex-wrap gap-1.5">
          {filterChips.map(([k, label, n]) => {
            const on = filter === k
            return (
              <button
                key={k} type="button" role="radio" aria-checked={on} onClick={() => update({ filter: k, page: null })}
                className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors",
                  on ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-slate-300 dark:hover:bg-zinc-800")}
              >
                {label}
                <span className={cn("tabular-nums text-xs", on ? "opacity-70" : FAINT)}>{n ?? "·"}</span>
              </button>
            )
          })}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 lg:ml-auto lg:w-auto">
          {clients.length > 1 && (
            <Select value={client || ALL_CLIENTS} onValueChange={v => update({ client: v === ALL_CLIENTS ? null : v, page: null })}>
              <SelectTrigger className="h-9 w-full border-slate-200 bg-white text-sm dark:border-zinc-700 dark:bg-zinc-950 sm:w-[220px]" aria-label="Client">
                <SelectValue placeholder="All clients" />
              </SelectTrigger>
              <SelectContent className="max-h-[320px]">
                <SelectItem value={ALL_CLIENTS}>All clients ({clients.length})</SelectItem>
                {clients.map(c => <SelectItem key={c.code} value={c.code}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <label className="relative flex min-w-0 flex-1 items-center lg:w-[280px] lg:flex-none">
            <span className="sr-only">Search AWB, HAWB, flight or consignee</span>
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
            <input
              value={qInput} onChange={e => setQState({ src: urlQ, text: e.target.value })} type="search" inputMode="search"
              placeholder="AWB, HAWB, flight or consignee"
              className="h-9 w-full rounded-md border border-slate-200 bg-white pl-9 pr-8 font-mono text-sm outline-none placeholder:font-sans placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-300 dark:border-zinc-700 dark:bg-zinc-950 dark:focus-visible:ring-zinc-600 [&::-webkit-search-cancel-button]:hidden"
            />
            {qInput && (
              <button type="button" aria-label="Clear search" onClick={() => { setQState({ src: "", text: "" }); update({ q: null, page: null }, "replace") }}
                className="absolute right-2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="h-4 w-4" />
              </button>
            )}
          </label>
        </div>
      </div>

      <div className={cn("border-t border-slate-200 transition-opacity dark:border-zinc-800", stale && "opacity-60")} aria-busy={isLoading || stale}>
        {error && !data ? (
          <div className={cn("px-5 py-10 text-center text-sm", MUTED)}>
            Couldn&apos;t load air shipments{error instanceof HttpError ? ` (${error.status})` : ""}. <button type="button" className="font-medium text-slate-900 underline dark:text-slate-100" onClick={() => mutate()}>Retry</button>
          </div>
        ) : !data ? (
          <SkeletonRows />
        ) : data.rows.length === 0 ? (
          <div className={cn("px-5 py-12 text-center text-sm", MUTED)}>
            {urlQ ? <>No air shipments match <span className="font-mono text-slate-900 dark:text-slate-100">{urlQ}</span>.</>
              : filter === "transit" ? "Nothing in transit right now." : filter === "delivered" ? "No delivered air shipments in the last 12 months." : "No air shipments in the last 12 months."}
            {(urlQ || filter !== "all" || client) && (
              <> <button type="button" className="font-medium text-slate-900 underline dark:text-slate-100" onClick={() => { setQState({ src: "", text: "" }); update({ q: null, filter: null, client: null, page: null }) }}>Show all</button></>
            )}
          </div>
        ) : (
          <>
            {/* desktop table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-slate-400">
                  <tr>
                    {["MAWB", "HAWB · consignee", "Route", "Flight", "ETA", "Status", ""].map((h, i) => (
                      <th key={i} className={cn("whitespace-nowrap px-4 py-2.5 text-xs font-medium", i === 6 && "text-right")}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {data.rows.map(r => (
                    <tr key={r.awb} onClick={() => openRow(r)} onMouseEnter={() => prefetchRow(r)}
                      className="cursor-pointer align-top transition-colors hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                      <td className="px-4 py-3">
                        <div className="whitespace-nowrap font-mono font-medium">{fmtAwb(r.awb)}</div>
                        <div className={cn("text-[11px]", MUTED)} title={r.checkedAt ? `Checked ${fmtUtc(r.checkedAt)} UTC` : undefined}>{r.airline ?? r.source}</div>
                      </td>
                      <td className="max-w-[260px] px-4 py-3">
                        <Hawbs r={r} />
                        {r.consignee && <div className={cn("mt-1 truncate text-xs", MUTED)} title={r.consignee}>{clientName.get(r.consignee) ?? r.consignee}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium">{r.origin ?? "—"} <ArrowRight className="h-3.5 w-3.5 text-slate-400" /> {r.destination ?? "—"}</span>
                        <div className={cn("whitespace-nowrap text-[11px]", MUTED)}>ETD {fmtYmd(r.etd)}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium">{r.flight ? fmtFlight(r.flight.replace(/\s+/g, "")) : <span className={FAINT}>—</span>}</td>
                      <td className="px-4 py-3"><EtaCell r={r} /></td>
                      <td className="px-4 py-3">
                        <ListStatusChip r={r} />
                        {r.refreshing && <div className="mt-1"><Refreshing /></div>}
                      </td>
                      <td className="px-4 py-3"><RowActions r={r} onEnter={() => prefetchRow(r)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* phone / tablet cards */}
            <ul className="m-0 list-none divide-y divide-slate-100 p-0 dark:divide-zinc-800 lg:hidden">
              {data.rows.map(r => (
                <li key={r.awb} className="px-4 py-3.5" onClick={() => openRow(r)}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono font-medium">{fmtAwb(r.awb)}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm">
                        <span className="inline-flex items-center gap-1 font-medium">{r.origin ?? "—"} <ArrowRight className="h-3.5 w-3.5 text-slate-400" /> {r.destination ?? "—"}</span>
                        {r.flight && <span className={MUTED}>{fmtFlight(r.flight.replace(/\s+/g, ""))}</span>}
                        {r.airline && <span className={cn("text-xs", FAINT)}>{r.airline}</span>}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <ListStatusChip r={r} />
                      {r.refreshing && <Refreshing />}
                    </div>
                  </div>
                  <div className="mt-2"><EtaCell r={r} /></div>
                  <div className="mt-2"><Hawbs r={r} max={3} /></div>
                  {r.consignee && <div className={cn("mt-1 truncate text-xs", MUTED)}>{clientName.get(r.consignee) ?? r.consignee}</div>}
                  <div className="mt-3"><RowActions r={r} onEnter={() => prefetchRow(r)} /></div>
                </li>
              ))}
            </ul>
          </>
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
            <PageBtn disabled={page <= 1} onClick={() => update({ page: String(page - 1) })} label="Previous page"><ChevronLeft className="h-4 w-4" /></PageBtn>
            <span className="min-w-[54px] text-center font-mono text-slate-900 dark:text-slate-100">{page} / {pages}</span>
            <PageBtn disabled={page >= pages} onClick={() => update({ page: String(page + 1) })} label="Next page"><ChevronRight className="h-4 w-4" /></PageBtn>
          </div>
        </div>
      )}
    </section>
  )
}

function PageBtn({ disabled, onClick, label, children }: { disabled: boolean; onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick} aria-label={label}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 transition-colors enabled:hover:bg-slate-50 disabled:opacity-40 dark:border-zinc-700 dark:text-slate-300 dark:enabled:hover:bg-zinc-800"
    >
      {children}
    </button>
  )
}

function SkeletonRows() {
  return (
    <ul className="m-0 list-none divide-y divide-slate-100 p-0 dark:divide-zinc-800" aria-label="Loading">
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="flex items-center gap-4 px-4 py-[18px] sm:px-5">
          <span className="h-3.5 w-[120px] animate-pulse rounded bg-slate-100 dark:bg-zinc-800" />
          <span className="hidden h-5 w-[90px] animate-pulse rounded-full bg-slate-100 dark:bg-zinc-800 sm:block" />
          <span className="h-3.5 w-20 animate-pulse rounded bg-slate-100 dark:bg-zinc-800" />
          <span className="hidden h-3.5 w-28 animate-pulse rounded bg-slate-100 dark:bg-zinc-800 md:block" />
          <span className="ml-auto h-[22px] w-[84px] animate-pulse rounded-full bg-slate-100 dark:bg-zinc-800" />
        </li>
      ))}
    </ul>
  )
}

export default AirShipmentList
