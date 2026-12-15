"use client"

// App chrome for the live air map: the standard Navbar + a full-height content slot (the map card).
import type { ReactNode } from "react"
import { Navbar } from "@/components/Navbar"

export default function LiveAirFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-slate-50">
      <Navbar />
      <main className="min-h-0 flex-1 p-2 md:p-4">
        <div className="mx-auto h-full max-w-[1400px]">{children}</div>
      </main>
    </div>
  )
}

/** Card-shaped skeleton shown while the map chunk / first payload loads. */
export function LiveMapCardSkeleton() {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900" aria-busy="true" aria-label="Loading live air map">
      <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-4 py-2.5 dark:border-zinc-800">
        <span className="text-base font-semibold">Live air map</span>
        <div className="ml-auto hidden gap-2 md:mx-auto md:flex">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-7 w-28 animate-pulse rounded-full bg-slate-100 dark:bg-zinc-800" />)}
        </div>
      </div>
      <div className="relative min-h-0 flex-1 bg-slate-50 dark:bg-zinc-950">
        <div
          className="absolute inset-0 opacity-70"
          style={{ backgroundImage: "radial-gradient(rgba(148,163,184,0.5) 1.4px, transparent 1.5px)", backgroundSize: "16px 16px", maskImage: "radial-gradient(ellipse at 55% 45%, #000 15%, transparent 70%)" }}
          aria-hidden
        />
      </div>
      <div className="h-12 shrink-0 border-t border-slate-200 bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950" />
    </div>
  )
}
