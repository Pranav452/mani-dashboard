import { NextResponse } from "next/server"
import { airUser } from "../session"
import { airInTransitCount } from "@/lib/air/erp"

export const dynamic = "force-dynamic"

// Badge count for the "Live Air" nav item / Track & Trace tab: air MAWBs in transit (cheap COUNT, cached 60 s).
export async function GET() {
  const user = await airUser()
  if (!user) return NextResponse.json({ message: "Unauthorized" }, { status: 401 })
  const headers = { "Cache-Control": "private, max-age=30" }
  try {
    if (user.role === "DEMO") return NextResponse.json({ inTransit: 6 }, { headers })
    if (!user.cmpid) return NextResponse.json({ inTransit: 0 }, { headers })
    return NextResponse.json(await airInTransitCount(user.cmpid), { headers })
  } catch (e) {
    console.error("[air] summary error:", e)
    return NextResponse.json({ inTransit: 0 }, { headers })
  }
}
