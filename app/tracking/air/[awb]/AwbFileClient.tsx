"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, type FormEvent, type ReactNode } from "react"
import useSWR from "swr"
import { AlertCircle, ChevronRight, Radio, Search } from "lucide-react"
import type { AwbFile } from "@/lib/air/types"
import { fmtAwb } from "@/lib/air/types"
import { cn } from "@/lib/utils"
import { AwbFileView } from "@/components/air/AwbFileView"
import { AirShipmentList, HttpError, jsonFetcher } from "@/components/air/AirShipmentList"
import { AirPageShell } from "@/components/air/AirPageShell"
import { AwbFileSkeleton, CARD, MUTED, awbCheckOk, normalizeAwb } from "@/components/air/awb-shared"

export default function AwbFileClient({ awb: raw }: { awb: string }) {
  const awb = normalizeAwb(raw)
  const { data, error, mutate } = useSWR<AwbFile>(awb ? `/api/air/awb/${awb}` : null, jsonFetcher, {
    refreshInterval: 120_000, // refreshWhenHidden stays false: only while the tab is visible
    keepPreviousData: true,
    shouldRetryOnError: (e: unknown) => !(e instanceof HttpError && e.status < 500),
  })
  const notFound = !awb || (error instanceof HttpError && (error.status === 404 || error.status === 400))

  let body: ReactNode
  if (notFound) {
    body = (
      <>
        <div className={cn(CARD, "flex items-start gap-3 p-6")}>
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
          <div>
            <div className="font-mono text-lg font-semibold">{awb ? fmtAwb(awb) : raw}</div>
            <p className="mt-1 text-sm font-medium">
              {awb ? "No air shipment with this AWB in your account." : "That doesn't look like an air waybill number."}
            </p>
            <p className={cn("mt-1 text-sm", MUTED)}>
              {awb && !awbCheckOk(awb) ? "The check digit doesn't match — please double-check the number. " : ""}
              An AWB has 11 digits, e.g. 235-4471 8822. Pick one of your shipments below.
            </p>
          </div>
        </div>
        <AirShipmentList initialAll />
      </>
    )
  } else if (error && !data) {
    body = (
      <div className={cn(CARD, "flex items-start gap-3 p-6")}>
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
        <div>
          <p className="text-sm font-medium">Couldn&apos;t load this AWB right now.</p>
          <p className={cn("mt-1 text-sm", MUTED)}>
            {error instanceof HttpError ? `The server answered ${error.status}.` : "Network error."} We&apos;ll keep trying in the background.
          </p>
          <button type="button" onClick={() => mutate()} className="mt-3 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 dark:bg-white dark:text-slate-900">
            Retry
          </button>
        </div>
      </div>
    )
  } else if (!data) {
    body = <AwbFileSkeleton />
  } else {
    body = <AwbFileView key={data.awb} data={data} />
  }

  return (
    <AirPageShell>
      <SubHeader awb={awb} />
      {body}
    </AirPageShell>
  )
}

/** Breadcrumb back to Track & Trace / live map + an "open AWB" box (any format → /tracking/air/<11 digits>). */
export function SubHeader({ awb, title }: { awb?: string | null; title?: string }) {
  const router = useRouter()
  const [q, setQ] = useState("")
  const [bad, setBad] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = normalizeAwb(q)
    if (!n) { setBad(true); return }
    setBad(false)
    setQ("")
    router.push(`/tracking/air/${n}`)
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <nav aria-label="Breadcrumb" className={cn("flex min-w-0 items-center gap-1.5 text-sm", MUTED)}>
        <Link href="/tracking" className="hover:text-slate-900 dark:hover:text-slate-100">Track &amp; Trace</Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" />
        <Link href="/tracking/air/list" className="hover:text-slate-900 dark:hover:text-slate-100">Air shipments</Link>
        {(awb || title) && (
          <>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            <span className={cn("truncate font-medium text-slate-900 dark:text-slate-100", awb && "font-mono")}>{awb ? fmtAwb(awb) : title}</span>
          </>
        )}
      </nav>
      <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
        <Link
          href="/tracking/air"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-slate-300 dark:hover:bg-zinc-800"
        >
          <Radio className="h-4 w-4 text-emerald-500" /> Live map
        </Link>
        <form onSubmit={submit} className="relative flex min-w-0 flex-1 items-center sm:w-[300px] sm:flex-none" role="search">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
          <input
            value={q} onChange={e => { setQ(e.target.value); setBad(false) }} placeholder="Open AWB, e.g. 235-4471 8822" aria-label="Open AWB" aria-invalid={bad}
            inputMode="numeric" enterKeyHint="go"
            className={cn("h-9 w-full rounded-md border bg-white pl-9 pr-3 font-mono text-sm outline-none placeholder:font-sans placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-300 dark:bg-zinc-950 dark:focus-visible:ring-zinc-600",
              bad ? "border-red-400" : "border-slate-200 dark:border-zinc-700")}
          />
          {bad && <span role="alert" className="absolute right-3 text-[11px] text-red-500">11 digits</span>}
        </form>
      </div>
    </div>
  )
}
