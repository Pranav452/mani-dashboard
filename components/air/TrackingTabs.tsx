"use client"

// Track & Trace section switcher: Sea / Containers · Air shipments · Live air map (with in-transit badge).
// Segmented control in the app's own style; prefetched links, navigate on mousedown (NextFaster).

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import type { MouseEvent } from "react"
import useSWR from "swr"
import { Plane, Radio, Ship } from "lucide-react"
import { cn } from "@/lib/utils"

type TabKey = "sea" | "air" | "live"

const TABS: { key: TabKey; href: string; label: string; short: string; Icon: typeof Ship }[] = [
  { key: "sea", href: "/tracking", label: "Sea / Containers", short: "Sea", Icon: Ship },
  { key: "air", href: "/tracking/air/list", label: "Air shipments", short: "Air", Icon: Plane },
  { key: "live", href: "/tracking/air", label: "Live air map", short: "Live map", Icon: Radio },
]

function activeTab(pathname: string): TabKey | null {
  if (pathname === "/tracking/air") return "live"
  if (pathname.startsWith("/tracking/air/")) return "air"
  if (pathname === "/tracking" || pathname.startsWith("/tracking/")) return "sea"
  return null
}

const summaryFetcher = async (url: string): Promise<{ inTransit: number }> => {
  const r = await fetch(url, { headers: { accept: "application/json" } })
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

/** Pulsing "live" dot. */
export function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex h-2 w-2", className)} aria-hidden="true">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
    </span>
  )
}

export function TrackingTabs({ className }: { className?: string }) {
  const pathname = usePathname() ?? ""
  const router = useRouter()
  const active = activeTab(pathname)
  // refreshInterval only ticks while the tab is visible (SWR default refreshWhenHidden: false)
  const { data } = useSWR("/api/air/summary", summaryFetcher, { refreshInterval: 60_000, revalidateOnFocus: false })
  const inTransit = data?.inTransit ?? null

  const onDown = (e: MouseEvent, href: string, isActive: boolean) => {
    if (isActive || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    router.push(href)
  }

  return (
    <nav aria-label="Track & Trace sections" className={cn("-mx-1 overflow-x-auto px-1 [scrollbar-width:none]", className)}>
      <div className="inline-flex min-w-max items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        {TABS.map(({ key, href, label, short, Icon }) => {
          const isActive = active === key
          return (
            <Link
              key={key} href={href} prefetch
              aria-current={isActive ? "page" : undefined}
              onMouseDown={e => onDown(e, href, isActive)}
              className={cn(
                "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors sm:px-3.5",
                isActive
                  ? "bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-900"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-zinc-800 dark:hover:text-slate-100",
              )}
            >
              {key === "live" ? <LiveDot /> : <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
              <span className="sm:hidden">{short}</span>
              <span className="hidden sm:inline">{label}</span>
              {key === "live" && inTransit != null && inTransit > 0 && (
                <span
                  className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                    isActive ? "bg-emerald-500 text-white" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300")}
                  title={`${inTransit} air shipment${inTransit === 1 ? "" : "s"} in transit`}
                >
                  {inTransit}
                </span>
              )}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

export default TrackingTabs
