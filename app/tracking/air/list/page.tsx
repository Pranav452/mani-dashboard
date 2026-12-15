import type { Metadata } from "next"
import { AirShipmentList } from "@/components/air/AirShipmentList"
import { AirPageShell } from "@/components/air/AirPageShell"
import { TrackingTabs } from "@/components/air/TrackingTabs"
import { SubHeader } from "../[awb]/AwbFileClient"

export const metadata: Metadata = { title: "Air shipments · Track & Trace" }

export default function AirListPage() {
  return (
    <AirPageShell>
      <TrackingTabs />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Air shipments</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Every air MAWB carrying your cargo in the last 12 months, in transit first — open one for flights, live ETA and Cargo-iQ milestones.</p>
        </div>
        <SubHeader crumbs={false} />
      </div>
      <AirShipmentList />
    </AirPageShell>
  )
}
