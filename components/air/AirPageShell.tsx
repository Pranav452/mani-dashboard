"use client"

// App chrome for the air sub-pages (same frame as /tracking's PremiumPageShell: Navbar, slate-50 / zinc-950 page, Footer).
import type { ReactNode } from "react"
import { Navbar } from "@/components/Navbar"
import { Footer } from "@/components/footer"

export function AirPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-slate-50">
      <Navbar />
      <main className="mx-auto max-w-[1200px] space-y-4 px-3 py-5 sm:px-4 md:px-6">{children}</main>
      <Footer />
    </div>
  )
}

export default AirPageShell
