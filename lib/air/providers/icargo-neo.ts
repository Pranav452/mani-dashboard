// IBS iCargo Neo customer portals (Air India 098, China Airlines 297, ...) — portalgateway GraphQL.
// The portal SPA itself starts with an anonymous `loginAsAnonymousUser` GraphQL mutation (no captcha);
// its response sets the ICO-NEO-PORTAL-Authorization session cookie (only when loginProfile is selected).
// We do the same server-side, cache the cookies per portal until shortly before the token expiry, and
// re-login once on 401. The gateway only accepts the portal's own operation names (combined documents
// are rejected), so each AWB costs 2 queries: GetBookingDetails + GetShipmentActivityByAwb.
// All times are station-LOCAL wall clock (verified: AI0143 DEL 12:49 -> CDG 19:23 ≈ 10h; CI5637 DEL -> LUX 8h35).
import type { AirEvent, AirLeg, AirProvider } from "../types"
import { airportDistanceKm, normalizeIata } from "../airports"
import { isTruckFlight, normalizeFlight } from "../flight-number"
import { deriveStatus } from "./status"
import { BROWSER_UA, finishEvents, guardedFetch, inferTruckArrivals, latestBookingsOnly, num, readJson, trackEach, wallToUtc } from "./util"

export interface ICargoNeoConfig {
  name: string
  prefixes: string[]
  base: string // "https://aicargoportal.airindia.com"
  /** Portal supports the *_postfix (A/S/E) fields on activity items (Air India yes, China Airlines no). */
  activityPostfix: boolean
}

interface Booking {
  flight_carrier_code?: string | null
  flight_number?: string | null
  segment_origin?: string | null
  segment_destination?: string | null
  departure_date?: string | null
  departure_time?: string | null
  departure_time_type_postfix?: string | null
  arrival_date?: string | null
  arrival_time?: string | null
  arrival_time_type_postfix?: string | null
  pieces?: number | null
}
interface Activity {
  event?: string | null
  pieces?: number | null
  airport_code?: string | null
  event_time?: string | null // "15 Dec 2026, 13:09:00" local
  weight?: number | null
  departure_time?: string | null
  departure_time_postfix?: string | null
  arrival_time?: string | null
  arrival_time_postfix?: string | null
  flight?: { flight_carrier_code?: string | null; flight_number?: string | null; origin?: string | null; destination?: string | null } | null
}
type Gql<T> = { data?: T | null; errors?: { message?: string; error_code?: string }[] | null }

const Q_BOOKING =
  "query GetBookingDetails($shipmentKey: String!) {\n GetBookingDetails(shipmentKey: $shipmentKey) { arrival_date arrival_time arrival_time_type_postfix departure_date departure_time departure_time_type_postfix flight_carrier_code flight_number pieces segment_destination segment_origin }\n}"
const qActivity = (postfix: boolean) =>
  `query GetShipmentActivityByAwb($shipmentNumber: String!) {\n GetShipmentActivityByAwb(shipmentNumber: $shipmentNumber) { items { event pieces airport_code event_time weight arrival_time departure_time flight { flight_carrier_code flight_number flight_date origin destination }${postfix ? " departure_time_postfix arrival_time_postfix" : ""} } }\n}`
const Q_LOGIN =
  "mutation loginAsAnonymousUser { loginAsAnonymousUser { security { id_token exp } loginProfile { company_code user_id } } }"

export function makeICargoNeoProvider(cfg: ICargoNeoConfig): AirProvider {
  const gql = `${cfg.base}/portalgateway/graphql`
  const baseHeaders = {
    "Content-Type": "application/json",
    Accept: "*/*",
    "User-Agent": BROWSER_UA,
    Origin: cfg.base,
    Referer: `${cfg.base}/icargoneoportal/app/main/`,
  }
  let session: { cookie: string; exp: number } | null = null

  async function login(): Promise<string> {
    const res = await guardedFetch(cfg.name, gql, {
      method: "POST",
      headers: baseHeaders,
      body: JSON.stringify({ operationName: "loginAsAnonymousUser", variables: {}, query: Q_LOGIN }),
    })
    const j = await readJson<Gql<{ loginAsAnonymousUser?: { security?: { exp?: number | null } | null } | null }>>(cfg.name, res)
    const cookies = res.headers.getSetCookie?.() ?? []
    const cookie = cookies.map((c) => c.split(";")[0]).join("; ")
    if (!res.ok || !/ICO-NEO-PORTAL-Authorization=/i.test(cookie)) {
      throw new Error(`${cfg.name}: anonymous portal login failed (HTTP ${res.status})`)
    }
    const expSec = num(j.data?.loginAsAnonymousUser?.security?.exp) ?? 3600 // seconds remaining
    session = { cookie, exp: Date.now() + Math.max(60, Math.min(expSec, 6 * 3600) - 300) * 1000 }
    return cookie
  }

  async function query<T>(op: string, q: string, variables: Record<string, string>): Promise<T | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const cookie = session && Date.now() < session.exp && attempt === 0 ? session.cookie : await login()
      const res = await guardedFetch(cfg.name, gql, {
        method: "POST",
        headers: { ...baseHeaders, Cookie: cookie, "trigger-point": "portal-tracking" },
        body: JSON.stringify({ operationName: op, query: q, variables }),
      })
      if (res.status === 401) {
        await res.body?.cancel().catch(() => {})
        session = null
        continue
      }
      const j = await readJson<Gql<T>>(cfg.name, res)
      if (!res.ok) throw new Error(`${cfg.name} ${op} HTTP ${res.status}${j.errors?.[0]?.message ? `: ${j.errors[0].message}` : ""}`)
      return j.data ?? null
    }
    throw new Error(`${cfg.name}: portal session rejected`)
  }

  async function trackOne(awb: string) {
    const b = await query<{ GetBookingDetails?: Booking[] | null }>("GetBookingDetails", Q_BOOKING, { shipmentKey: awb })
    const bookings = b?.GetBookingDetails ?? []
    const a = await query<{ GetShipmentActivityByAwb?: { items?: Activity[] | null } | null }>(
      "GetShipmentActivityByAwb", qActivity(cfg.activityPostfix), { shipmentNumber: awb },
    )
    const items = a?.GetShipmentActivityByAwb?.items ?? []
    if (!bookings.length && !items.length) return null

    const fl = (c?: string | null, n?: string | null) => (n ? normalizeFlight(`${c ?? ""}${n}`) : null)
    const raw: AirEvent[] = []
    for (const it of items) {
      const code = (it.event ?? "").trim().toUpperCase()
      if (!code) continue
      const place = normalizeIata(it.airport_code)
      raw.push({ code, place, time: wallToUtc(place, it.event_time), flight: fl(it.flight?.flight_carrier_code, it.flight?.flight_number), pieces: num(it.pieces), planned: false })
    }
    const events = finishEvents(latestBookingsOnly(raw))

    // Actual movement clocks carried on DEP/ARR activity rows (more precise than the logging time).
    const moveTime = (code: "DEP" | "ARR", place: string, flight: string | null): string | null => {
      const ts = items
        .filter((it) => (it.event ?? "").toUpperCase() === code && normalizeIata(it.airport_code) === place && fl(it.flight?.flight_carrier_code, it.flight?.flight_number) === flight)
        .map((it) => {
          const pf = ((code === "DEP" ? it.departure_time_postfix : it.arrival_time_postfix) ?? "A").toUpperCase()
          const mv = pf === "A" ? wallToUtc(place, code === "DEP" ? it.departure_time : it.arrival_time) : null
          return mv ?? wallToUtc(place, it.event_time)
        })
        .filter((x): x is string => !!x)
        .sort()
      return ts[0] ?? null
    }

    const legs: AirLeg[] = []
    for (const bk of bookings) {
      const from = normalizeIata(bk.segment_origin)
      const to = normalizeIata(bk.segment_destination)
      if (!from || !to) continue
      const flight = fl(bk.flight_carrier_code, bk.flight_number)
      const dep = wallToUtc(from, bk.departure_date, bk.departure_time)
      const arr = wallToUtc(to, bk.arrival_date, bk.arrival_time)
      const depA = (bk.departure_time_type_postfix ?? "").toUpperCase() === "A"
      const arrA = (bk.arrival_time_type_postfix ?? "").toUpperCase() === "A"
      legs.push({
        flight,
        from,
        to,
        std: depA ? null : dep,
        atd: depA ? dep : moveTime("DEP", from, flight),
        sta: arrA ? null : arr,
        ata: arrA ? arr : moveTime("ARR", to, flight),
        pieces: num(bk.pieces),
        kg: null,
        // No vehicle type in the portal data: a letter suffix, or a hop under ~300 km (e.g. CI4452 LUX->LIL), is a road feeder.
        mode: isTruckFlight(flight) || (airportDistanceKm(from, to) ?? Infinity) < 300 ? "truck" : "air",
      })
    }
    legs.sort((x, y) => (x.atd ?? x.std ?? "").localeCompare(y.atd ?? y.std ?? ""))
    inferTruckArrivals(legs, events)

    const rcs = [...items].reverse().find((it) => (it.event ?? "").toUpperCase() === "RCS" && it.flight?.destination)
    const origin = normalizeIata(rcs?.flight?.origin) ?? legs[0]?.from ?? null
    const destination = normalizeIata(rcs?.flight?.destination) ?? (legs.length ? legs[legs.length - 1].to : null)
    const latest = [...events].reverse().find((e) => !e.planned && e.code !== "BKD")
    const kg = num(items.find((it) => (it.event ?? "").toUpperCase() === "RCS")?.weight) ?? num(items[0]?.weight)
    return {
      awb,
      provider: cfg.name,
      ok: true,
      status: deriveStatus(events, legs, destination),
      statusText: latest ? `${latest.code}${latest.place ? ` ${latest.place}` : ""}` : null,
      origin,
      destination,
      pieces: Math.max(0, ...bookings.map((x) => num(x.pieces) ?? 0)) || num(items[0]?.pieces),
      weight: kg,
      legs,
      events,
      fetchedAt: new Date().toISOString(),
    }
  }

  return {
    name: cfg.name,
    prefixes: cfg.prefixes,
    batchSize: 1,
    track: (awbs) => trackEach(cfg.name, awbs, trackOne),
  }
}
