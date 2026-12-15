import { NextRequest, NextResponse, after } from "next/server"
import { airUser, noStore } from "../../session"
import { awbFile, refreshAwbs } from "@/lib/air/live"
import { demoAwbFile } from "@/lib/air/demo-awb"

export const dynamic = "force-dynamic"
export const maxDuration = 60

// AWB file (MAWB or HAWB) — only if it belongs to the signed-in client's scope (404 otherwise,
// indistinguishable from "does not exist", so other clients' numbers can't be probed).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ awb: string }> }) {
  const user = await airUser()
  if (!user) return NextResponse.json({ message: "Unauthorized" }, { status: 401 })
  const raw = decodeURIComponent((await params).awb ?? "").toUpperCase().replace(/[\s-]/g, "")
  if (!/^[A-Z0-9]{6,20}$/.test(raw)) return NextResponse.json({ message: "Invalid AWB" }, { status: 400 })
  try {
    if (user.role === "DEMO") {
      return /^\d{11}$/.test(raw) ? NextResponse.json(demoAwbFile(raw), { headers: noStore }) : NextResponse.json({ message: "Not found" }, { status: 404 })
    }
    if (!user.cmpid) return NextResponse.json({ message: "Account has no client scope" }, { status: 403 })
    const res = await awbFile(user.cmpid, raw, { awaitFresh: true })
    if (!res) return NextResponse.json({ message: "No air shipment with this number in your account" }, { status: 404 })
    if (res.stale.length) after(() => refreshAwbs(res.stale))
    return NextResponse.json(res.file, { headers: noStore })
  } catch (e) {
    console.error("[air] awb file error:", e)
    return NextResponse.json({ message: "Failed to load AWB" }, { status: 500 })
  }
}
