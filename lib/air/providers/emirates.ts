// Emirates SkyCargo (EK, AWB prefix 176) — eskycargo.emirates.com guest token + order search.
// The guest token is anonymous (client_id "mercator", empty secret) and cached until shortly before expiry.
// The itinerary carries both local and UTC clocks; the UTC ones are used directly.
// The summary view only returns the LATEST milestone, so DEP/ARR events are synthesized from leg actuals
// (and planned DEP/ARR from schedule/estimate for legs not yet flown).
import type { AirEvent, AirLeg, AirProvider, AirTrack } from "../types"
import { normalizeIata } from "../airports"
import { isTruckFlight, normalizeFlight } from "../flight-number"
import { deriveStatus } from "./status"
import { BROWSER_UA, cleanAwbs, failedTrack, finishEvents, guardedFetch, inferTruckArrivals, num, readJson, utcText, wallToUtc } from "./util"

const NAME = "Emirates SkyCargo"
const BASE = "https://eskycargo.emirates.com"
const TOKEN_URL = `${BASE}/api/uaa/guest/oauth/token?productName=offerandorder`
const SEARCH_URL = `${BASE}/api/order/services/cargo/v1/orders/actions/search?view=summary`
const BATCH = 10

const HEADERS = {
  "User-Agent": BROWSER_UA,
  Origin: BASE,
  Referer: `${BASE}/app/offerandorder/`,
  Accept: "application/json, text/plain, */*",
  "x-referer": "https://EK",
}

interface EkClock { schedule?: string | null; estimated?: string | null; actual?: string | null }
interface EkLeg {
  boardPoint?: { code?: string | null } | null
  offPoint?: { code?: string | null } | null
  transportInfo?: {
    carrier?: string | null
    number?: string | null
    extensionNumber?: string | null
    vehicle?: { type?: { code?: string | null } | null; mode?: { code?: string | null } | null } | null
  } | null
  departureDateTimeUTC?: EkClock | null
  arrivalDateTimeUTC?: EkClock | null
  departureDateTimeLocal?: EkClock | null
  arrivalDateTimeLocal?: EkClock | null
  legNumber?: number | null
  quantity?: { piece?: number | null; weight?: { value?: number | null } | null } | null
  movementStatus?: { code?: string | null } | null
}
interface EkMilestone {
  code?: { code?: string | null; description?: string | null } | null
  station?: { code?: string | null } | null
  statusDate?: { achieved?: string | null } | null // station-local
  statusData?: { quantity?: { piece?: number | null } | null; itinerary?: { transportInfo?: { carrier?: string | null; number?: string | null } | null } | null } | null
}
interface EkOrderItem {
  productInfo?: {
    airCapacity?: {
      documentInfo?: { documentNumber?: string | null; documentPrefix?: string | null } | null
      origin?: { code?: string | null } | null
      destination?: { code?: string | null } | null
      cargoInfo?: { quantityInfo?: { piece?: number | null; weight?: { value?: number | null; unit?: { code?: string | null } | null } | null }[] | null } | null
      offerItinerary?: { itinerary?: EkLeg[] | null } | null
    } | null
  } | null
  fulfillmentInfo?: { serviceInfo?: { milestone?: EkMilestone[] | null } | null } | null
}

let token: { value: string; exp: number } | null = null

async function getToken(force = false): Promise<string> {
  if (!force && token && Date.now() < token.exp) return token.value
  const res = await guardedFetch(NAME, TOKEN_URL, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/x-www-form-urlencoded" },
    body: "tenant=EK&client_id=mercator&client_secret=",
  })
  const j = await readJson<{ access_token?: string; expires_in?: number }>(NAME, res)
  if (!res.ok || !j.access_token) throw new Error(`${NAME}: guest token HTTP ${res.status}`)
  const ttl = Math.max(60, (num(j.expires_in) ?? 600) - 60) * 1000
  token = { value: j.access_token, exp: Date.now() + ttl }
  return token.value
}

async function search(awbs: string[], tok: string): Promise<Response> {
  return guardedFetch(NAME, SEARCH_URL, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
    body: JSON.stringify({
      orderFilter: { airCapacity: { documentNumbers: awbs, includeItinerary: true } },
      pageRequest: { page: 1, pageSize: BATCH },
    }),
  })
}

const clock = (utc: EkClock | null | undefined, local: EkClock | null | undefined, station: string, k: keyof EkClock) =>
  utcText(utc?.[k]) ?? wallToUtc(station, local?.[k])

function parseItem(item: EkOrderItem, awb: string): AirTrack | null {
  const ac = item.productInfo?.airCapacity
  if (!ac) return null
  const legs: AirLeg[] = []
  const events: AirEvent[] = []
  const itin = [...(ac.offerItinerary?.itinerary ?? [])].sort((a, b) => (a.legNumber ?? 0) - (b.legNumber ?? 0))
  for (const l of itin) {
    const from = normalizeIata(l.boardPoint?.code)
    const to = normalizeIata(l.offPoint?.code)
    if (!from || !to) continue
    const ti = l.transportInfo
    const flight = normalizeFlight(`${ti?.carrier ?? ""}${ti?.number ?? ""}${ti?.extensionNumber ?? ""}`)
    const truck = (ti?.vehicle?.mode?.code ?? "").toUpperCase() === "T" || (ti?.vehicle?.type?.code ?? "").toUpperCase() === "RFS" || isTruckFlight(flight)
    const leg: AirLeg = {
      flight,
      from,
      to,
      std: clock(l.departureDateTimeUTC, l.departureDateTimeLocal, from, "schedule"),
      atd: clock(l.departureDateTimeUTC, l.departureDateTimeLocal, from, "actual"),
      sta: clock(l.arrivalDateTimeUTC, l.arrivalDateTimeLocal, to, "estimated") ?? clock(l.arrivalDateTimeUTC, l.arrivalDateTimeLocal, to, "schedule"),
      ata: clock(l.arrivalDateTimeUTC, l.arrivalDateTimeLocal, to, "actual"),
      pieces: num(l.quantity?.piece),
      kg: num(l.quantity?.weight?.value),
      mode: truck ? "truck" : "air",
    }
    legs.push(leg)
    const etd = clock(l.departureDateTimeUTC, l.departureDateTimeLocal, from, "estimated") ?? leg.std
    events.push({ code: "DEP", place: from, time: leg.atd ?? etd, flight, pieces: leg.pieces, planned: !leg.atd })
    events.push({ code: "ARR", place: to, time: leg.ata ?? leg.sta, flight, pieces: leg.pieces, planned: !leg.ata })
  }
  let statusText: string | null = null
  const milestones: AirEvent[] = []
  for (const m of item.fulfillmentInfo?.serviceInfo?.milestone ?? []) {
    const code = (m.code?.code ?? "").trim().toUpperCase()
    if (!code) continue
    const place = normalizeIata(m.station?.code)
    const ti = m.statusData?.itinerary?.transportInfo
    milestones.push({
      code,
      place,
      time: wallToUtc(place, m.statusDate?.achieved),
      flight: ti ? normalizeFlight(`${ti.carrier ?? ""}${ti.number ?? ""}`) : null,
      pieces: num(m.statusData?.quantity?.piece),
      planned: false,
    })
    statusText = m.code?.description?.trim() || statusText
  }
  // A synthesized DEP/ARR duplicating one of the airline's own milestones (same code + place) yields to it.
  const real = new Set(milestones.map((e) => `${e.code}|${e.place}`))
  const evs = finishEvents([...events.filter((e) => e.time && !real.has(`${e.code}|${e.place}`)), ...milestones])
  inferTruckArrivals(legs, evs)

  const q = ac.cargoInfo?.quantityInfo?.[0]
  const destination = normalizeIata(ac.destination?.code) ?? (legs.length ? legs[legs.length - 1].to : null)
  return {
    awb,
    provider: NAME,
    ok: true,
    status: deriveStatus(evs, legs, destination),
    statusText,
    origin: normalizeIata(ac.origin?.code) ?? legs[0]?.from ?? null,
    destination,
    pieces: num(q?.piece),
    weight: num(q?.weight?.value),
    legs,
    events: evs,
    fetchedAt: new Date().toISOString(),
  }
}

async function fetchBatch(awbs: string[]): Promise<Map<string, AirTrack>> {
  let res = await search(awbs, await getToken())
  if (res.status === 401) {
    await res.body?.cancel().catch(() => {})
    res = await search(awbs, await getToken(true))
  }
  const j = await readJson<{ data?: { order?: { orderItems?: { orderItem?: EkOrderItem[] | null } | null }[] | null } | null }>(NAME, res)
  if (res.status === 404) return new Map()
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status}`)
  const out = new Map<string, AirTrack>()
  for (const o of j.data?.order ?? []) {
    for (const item of o.orderItems?.orderItem ?? []) {
      const di = item.productInfo?.airCapacity?.documentInfo
      const awb = `${di?.documentPrefix ?? ""}${di?.documentNumber ?? ""}`.replace(/\D/g, "")
      if (!awbs.includes(awb) || out.has(awb)) continue
      try {
        const t = parseItem(item, awb)
        if (t) out.set(awb, t)
      } catch (e) {
        out.set(awb, failedTrack(awb, NAME, e))
      }
    }
  }
  return out
}

export const emiratesProvider: AirProvider = {
  name: NAME,
  prefixes: ["176"],
  batchSize: BATCH,
  async track(awbs) {
    const clean = cleanAwbs(awbs)
    const out = new Map<string, AirTrack>()
    for (let i = 0; i < clean.length; i += BATCH) {
      const part = await fetchBatch(clean.slice(i, i + BATCH))
      part.forEach((v, k) => out.set(k, v))
    }
    return out
  },
}
