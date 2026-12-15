import { NextResponse, after } from "next/server"
import { airUser, noStore } from "../session"
import { liveMapPayload, refreshAwbs } from "@/lib/air/live"
import { demoLivePayload } from "@/lib/air/demo-live"

export const dynamic = "force-dynamic"
export const maxDuration = 60

// Live map payload for the signed-in client: active MAWBs, current legs, live positions, ticker.
// Airline data comes from the MSSQL cache; stale snapshots are refreshed after the response.
export async function GET() {
  const user = await airUser()
  if (!user) return NextResponse.json({ message: "Unauthorized" }, { status: 401 })
  try {
    if (user.role === "DEMO") return NextResponse.json(demoLivePayload(), { headers: noStore })
    if (!user.cmpid) return NextResponse.json({ message: "Account has no client scope" }, { status: 403 })
    const { payload, stale } = await liveMapPayload(user.cmpid)
    if (stale.length) after(() => refreshAwbs(stale))
    return NextResponse.json(payload, { headers: noStore })
  } catch (e) {
    console.error("[air] live map error:", e)
    return NextResponse.json({ message: "Failed to load live air map" }, { status: 500 })
  }
}
