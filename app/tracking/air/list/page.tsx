import type { Metadata } from "next"
import { AirShipmentList } from "@/components/air/AirShipmentList"
import { AirPageShell } from "@/components/air/AirPageShell"
import { SubHeader } from "../[awb]/AwbFileClient"

export const metadata: Metadata = { title: "Air shipments · Track & Trace" }

export default function AirListPage() {
  return (
    <AirPageShell>
      <SubHeader />
      <div>
        <h1 className="text-2xl font-bold">Air shipments</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Every MAWB carrying your cargo — open one for the full AWB file and Cargo-iQ milestones.</p>
      </div>
      <AirShipmentList />
    </AirPageShell>
  )
}
