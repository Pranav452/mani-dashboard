// Etihad Cargo (EY, AWB prefix 607) — etihadcargo.com track & trace JSON.
// Times are station-LOCAL wall clock (verified: EY0341 MAA 03:58 -> AUH 06:59 = 4h31, matching journeyTime).
// Needs Origin/Referer + a browser UA or the connection is reset.
import type { AirEvent, AirLeg, AirProvider } from "../types"
import { normalizeIata } from "../airports"
import { isTruckFlight, normalizeFlight } from "../flight-number"
import { deriveStatus } from "./status"
import { BROWSER_UA, finishEvents, guardedFetch, inferTruckArrivals, latestBookingsOnly, num, readJson, trackEach, wallToUtc } from "./util"

const NAME = "Etihad Cargo"
const ENDPOINT = "https://www.etihadcargo.com/ada-services/eycargo-trackntrace/v1/track-and-trace"

interface EyLine {
  flightNum?: string | null
  isTruck?: boolean | null
  flightOrigin?: string | null
  flightDest?: string | null
  flightDate?: string | null
  departureDate?: string | null
  departureTime?: string | null
  typeOfDepartureTime?: string | null // A = actual, S = scheduled, E = estimated
  arrivalDate?: string | null
  arrivalTime?: string | null
  typeOfArrivalTime?: string | null
  pieces?: string | number | null
  weight?: string | number | null
}
interface EySegment {
  flightNum?: string | null
  isTruck?: boolean | null
  status?: string | null
  statusCode?: string | null
  eventDate?: string | null
  eventTime?: string | null
  flightDate?: string | null
  departureTime?: string | null
  origin?: string | null
  dest?: string | null
  airportCode?: string | null
  numPieces?: string | number | null
}
interface EyAwb {
  pieces?: string | number | null
  weight?: string | number | null
  origin?: string | null
  destination?: string | null
  latestStatusDescription?: string | null
  routing?: { line?: EyLine[] | EyLine | null } | null
  segments?: { segment?: EySegment[] | EySegment | null } | null
}

/** First actual `code` event at `place` on `flight` within [ref+fromH, ref+toH] hours (any time if no ref).
 *  The same truck flight number (EY6081T) is reused daily, so unanchored matching would grab another day's run. */
function near(events: AirEvent[], code: string, place: string, flight: string | null, ref: string | null, fromH: number, toH: number): string | null {
  const r = ref ? Date.parse(ref) : NaN
  const t = events
    .filter((e) => !e.planned && e.code === code && e.place === place && e.time && (flight == null || e.flight === flight))
    .map((e) => e.time as string)
    .filter((t) => Number.isNaN(r) || (Date.parse(t) >= r + fromH * 3_600_000 && Date.parse(t) <= r + toH * 3_600_000))
    .sort()
  return t[0] ?? null
}

const arr = <T,>(v: T[] | T | null | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : [])

async function trackOne(awb: string) {
  const res = await guardedFetch(NAME, ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": BROWSER_UA,
      Origin: "https://www.etihadcargo.com",
      Referer: "https://www.etihadcargo.com/en/e-services/shipment-tracking",
    },
    body: JSON.stringify({ shipmentPrefix: awb.slice(0, 3), masterDocumentNumber: awb.slice(3), language: "en" }),
  })
  if (res.status === 404) return null
  const json = await readJson<{ response?: { awb?: EyAwb | null } | null }>(NAME, res)
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status}`)
  const a = json.response?.awb
  const segs = arr(a?.segments?.segment)
  const lines = arr(a?.routing?.line)
  if (!a || (!segs.length && !lines.length)) return null

  // ---- events ----
  const raw: AirEvent[] = []
  for (const s of segs) {
    const code = (s.status ?? "").trim().toUpperCase()
    if (!code) continue
    const place = normalizeIata(s.airportCode) ?? normalizeIata(s.origin)
    raw.push({
      code,
      place,
      time: wallToUtc(place, s.eventDate, s.eventTime),
      flight: normalizeFlight(s.flightNum),
      pieces: num(s.numPieces),
      planned: false,
    })
  }
  const events = finishEvents(latestBookingsOnly(raw))

  // ---- legs (routing = airline's consolidated itinerary) ----
  const legs: AirLeg[] = []
  for (const l of lines) {
    const from = normalizeIata(l.flightOrigin)
    const to = normalizeIata(l.flightDest)
    if (!from || !to) continue
    const flight = normalizeFlight(l.flightNum)
    const dep = wallToUtc(from, l.departureDate, l.departureTime)
    const arrv = wallToUtc(to, l.arrivalDate, l.arrivalTime)
    const depActual = (l.typeOfDepartureTime ?? "").toUpperCase() === "A"
    const arrActual = (l.typeOfArrivalTime ?? "").toUpperCase() === "A"
    // Scheduled departure: the latest booking (BKD) row for this flight/date carries flightDate + departureTime.
    const bkd = segs
      .filter((s) => (s.status ?? "").toUpperCase() === "BKD" && normalizeFlight(s.flightNum) === flight && (!l.flightDate || s.flightDate === l.flightDate))
      .map((s) => ({ s, t: wallToUtc(normalizeIata(s.airportCode) ?? from, s.eventDate, s.eventTime) ?? "" }))
      .sort((x, y) => y.t.localeCompare(x.t))[0]?.s
    const std = (bkd ? wallToUtc(from, bkd.flightDate, bkd.departureTime) : null) ?? (depActual ? null : dep)
    legs.push({
      flight,
      from,
      to,
      std,
      atd: depActual ? dep : near(events, "DEP", from, flight, std, -12, 72),
      sta: arrActual ? null : arrv,
      ata: arrActual ? arrv : near(events, "ARR", to, flight, depActual ? dep : std, 0, 96),
      pieces: num(l.pieces),
      kg: num(l.weight),
      mode: l.isTruck || isTruckFlight(flight) ? "truck" : "air",
    })
  }
  inferTruckArrivals(legs.filter((l) => l.atd), events) // an undeparted truck run cannot have arrived

  const origin = normalizeIata(a.origin) ?? legs[0]?.from ?? null
  const destination = normalizeIata(a.destination) ?? (legs.length ? legs[legs.length - 1].to : null)
  return {
    awb,
    provider: NAME,
    ok: true,
    status: deriveStatus(events, legs, destination),
    statusText: a.latestStatusDescription?.trim() || null,
    origin,
    destination,
    pieces: num(a.pieces),
    weight: num(a.weight),
    legs,
    events,
    fetchedAt: new Date().toISOString(),
  }
}

export const etihadProvider: AirProvider = {
  name: NAME,
  prefixes: ["607"],
  batchSize: 1,
  track: (awbs) => trackEach(NAME, awbs, trackOne),
}
