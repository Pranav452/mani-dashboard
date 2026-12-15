import { NextRequest, NextResponse } from "next/server"
import { airUser, noStore } from "../session"
import { listAirShipments } from "@/lib/air/erp"
import { demoAirList } from "@/lib/air/demo-awb"

export const dynamic = "force-dynamic"

// Paginated (20/page) air MAWB list for the signed-in client; search + filter in SQL.
export async function GET(req: NextRequest) {
  const user = await airUser()
  if (!user) return NextResponse.json({ message: "Unauthorized" }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const page = Math.max(1, Number(sp.get("page")) || 1)
  const q = (sp.get("q") ?? "").trim().slice(0, 40)
  const all = sp.get("all") === "1"
  try {
    if (user.role === "DEMO") return NextResponse.json(demoAirList(page, q, all), { headers: noStore })
    if (!user.cmpid) return NextResponse.json({ message: "Account has no client scope" }, { status: 403 })
    return NextResponse.json(await listAirShipments(user.cmpid, { page, q, all }), { headers: noStore })
  } catch (e) {
    console.error("[air] list error:", e)
    return NextResponse.json({ message: "Failed to load air shipments" }, { status: 500 })
  }
}
