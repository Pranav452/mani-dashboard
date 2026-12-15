import { NextRequest, NextResponse, after } from "next/server"
import { airUser, noStore } from "../session"
import { airListPayload, refreshAwbs } from "@/lib/air/live"
import type { AirListFilter } from "@/lib/air/erp"
import { demoAirList } from "@/lib/air/demo-awb"

export const dynamic = "force-dynamic"
export const maxDuration = 60

// Paginated (20/page) list of every air MAWB of the signed-in client (12 months); search, status and
// client filters in SQL. Only the visible page's stale, undelivered rows are refreshed (after the response).
export async function GET(req: NextRequest) {
  const user = await airUser()
  if (!user) return NextResponse.json({ message: "Unauthorized" }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const page = Math.max(1, Number(sp.get("page")) || 1)
  const q = (sp.get("q") ?? "").trim().slice(0, 40)
  const fp = sp.get("filter")
  const filter: AirListFilter = fp === "transit" || fp === "delivered" ? fp : "all"
  const client = (sp.get("client") ?? "").trim().toUpperCase().slice(0, 20) || null
  try {
    if (user.role === "DEMO") return NextResponse.json(demoAirList(page, q, filter), { headers: noStore })
    if (!user.cmpid) return NextResponse.json({ message: "Account has no client scope" }, { status: 403 })
    const { payload, stale } = await airListPayload(user.cmpid, { page, q, filter, client })
    if (stale.length) after(() => refreshAwbs(stale))
    return NextResponse.json(payload, { headers: noStore })
  } catch (e) {
    console.error("[air] list error:", e)
    return NextResponse.json({ message: "Failed to load air shipments" }, { status: 500 })
  }
}
