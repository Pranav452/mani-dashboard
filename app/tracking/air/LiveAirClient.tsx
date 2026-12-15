"use client"

import dynamic from "next/dynamic"
import { useSearchParams } from "next/navigation"
import useSWR from "swr"
import type { LiveMapPayload } from "@/lib/air/types"
import LiveAirFrame, { LiveMapCardSkeleton } from "@/components/air/LiveAirFrame"

// Canvas map + panels live in their own chunk.
const LiveMapView = dynamic(() => import("@/components/air/LiveMapView"), { ssr: false, loading: () => <LiveMapCardSkeleton /> })

async function fetcher(url: string): Promise<LiveMapPayload> {
  const r = await fetch(url, { headers: { accept: "application/json" } })
  if (!r.ok) {
    let msg = `Request failed (${r.status})`
    try { const j = await r.json(); if (j?.error) msg = String(j.error) } catch {}
    throw new Error(msg)
  }
  return r.json()
}

export default function LiveAirClient({ workspace }: { workspace?: string }) {
  // `/tracking/air?f=<11-digit AWB>` (the list's "On map" button) selects that MAWB once the payload has it
  const f = useSearchParams().get("f")
  const focusAwb = f && /^\d{11}$/.test(f.replace(/\D/g, "")) ? f.replace(/\D/g, "") : null
  const { data, error, isLoading } = useSWR<LiveMapPayload, Error>("/api/air/live", fetcher, {
    refreshInterval: () => (document.visibilityState === "visible" ? 60_000 : 0),
    keepPreviousData: true,
    revalidateOnFocus: true,
    dedupingInterval: 20_000,
  })
  return (
    <LiveAirFrame>
      <LiveMapView data={data} error={error?.message} loading={isLoading} workspace={workspace} focusAwb={focusAwb} />
    </LiveAirFrame>
  )
}
