import type { Metadata } from "next"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { TrackingTabs } from "@/components/air/TrackingTabs"
import LiveAirClient from "./LiveAirClient"

export const metadata: Metadata = {
  title: "Live air map · Track & Trace",
  description: "Live positions, ETAs and Cargo-iQ milestones for your air shipments.",
}

export default async function LiveAirPage() {
  const session = await getServerSession(authOptions)
  // In this app `email` holds the company's full name.
  const workspace = session?.user?.email || session?.user?.name || undefined
  return (
    <>
      {/* Track & Trace section tabs, pinned under the navbar (h-16). The live frame is a full-height layout owned
          elsewhere, so instead of wrapping it we push its <main> down by the tab bar's height. */}
      <div className="pointer-events-none fixed inset-x-0 top-16 z-30">
        <div className="pointer-events-auto mx-auto max-w-[1400px] px-2 pt-2 md:px-4">
          <TrackingTabs />
        </div>
      </div>
      <div className="[&_main]:pt-[60px] md:[&_main]:pt-[68px]">
        <LiveAirClient workspace={workspace} />
      </div>
    </>
  )
}
