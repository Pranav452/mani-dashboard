import { NextRequest, NextResponse, after } from "next/server"
import { airUser, noStore } from "../session"
import { liveMapPayload, refreshAwbs } from "@/lib/air/live"
import { demoLivePayload } from "@/lib/air/demo-live"

export const dynamic = "force-dynamic"
export const maxDuration = 60

// Live map payload for the signed-in client: active MAWBs (+ delivered in the last 14 days), current legs,
// live positions, ticker. Optional ?client=<CONCODE> narrows within the user's scope (admins: any client).
// Airline data comes from the MSSQL cache; stale snapshots are refreshed after the response.
export async function GET(req: NextRequest) {
  const user = await airUser()
  if (!user) return NextResponse.json({ message: "Unauthorized" }, { status: 401 })
  try {
    if (user.role === "DEMO") return NextResponse.json(demoLivePayload(), { headers: noStore })
    if (!user.cmpid) return NextResponse.json({ message: "Account has no client scope" }, { status: 403 })
    const client = (req.nextUrl.searchParams.get("client") ?? "").trim().toUpperCase().slice(0, 20) || null
    const { payload, stale } = await liveMapPayload(user.cmpid, client)
    if (stale.length) after(() => refreshAwbs(stale))
    return NextResponse.json(payload, { headers: noStore })
  } catch (e) {
    console.error("[air] live map error:", e)
    return NextResponse.json({ message: "Failed to load live air map" }, { status: 500 })
  }
}
