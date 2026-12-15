// Lufthansa Cargo (LH, AWB prefix 020) — public shipment-details JSON behind lufthansa-cargo.com tracking.
// All times carry an explicit UTC offset ("2026-10-24T01:37:00+05:30"), so no zone lookup is needed.
import type { AirEvent, AirLeg, AirProvider } from "../types"
import { normalizeIata } from "../airports"
import { isTruckFlight, normalizeFlight } from "../flight-number"
import { deriveStatus } from "./status"
import { BROWSER_UA, finishEvents, firstActual, guardedFetch, inferTruckArrivals, isoToUtc, num, readJson, trackEach } from "./util"

const NAME = "Lufthansa Cargo"
const ENDPOINT = "https://api-external.lufthansa-cargo.com/stp/shipments-details/"

interface LhAirport { airportCode?: string | null }
interface LhFlightRef {
  flightDate?: string | null
  flightDesignator?: { carrierCode?: string | null; flightNumber?: string | null; suffix?: string | null } | null
  originAirport?: LhAirport | null
  destinationAirport?: LhAirport | null
}
interface LhPieces { piecesCount?: number | null; piecesWeight?: number | null }
interface LhCargoEvent { eventDateTime?: string | null; pieceInformation?: LhPieces | null }
interface LhStatus {
  cargoEventType?: string | null
  stationAirport?: LhAirport | null
  flight?: LhFlightRef | null
  actualCargoEvent?: LhCargoEvent | null
  planedCargoEvent?: LhCargoEvent | null // sic
  milestoneStatus?: string | null
}
interface LhFlightInfo {
  flightNumber?: string | null
  flightDate?: string | null
  aircraftType?: string | null
  originAirport?: LhAirport | null
  destinationAirport?: LhAirport | null
  scheduledDepartureTime?: string | null
  estimatedDepartureTime?: string | null
  actualDepartureTime?: string | null
  scheduledArrivalTime?: string | null
  estimatedArrivalTime?: string | null
  actualArrivalTime?: string | null
}
interface LhBookingSegment { flight?: LhFlightRef | null; piecesInformation?: LhPieces | null }
interface LhResponse {
  awbDetails?: {
    originAirport?: LhAirport | null
    destinationAirport?: LhAirport | null
    latestEvent?: string | null
    piecesInformation?: LhPieces | null
  } | null
  bookingDetailsInformation?: {
    lastBookingDetails?: { bookingSegments?: LhBookingSegment[] | null } | null
    bookingDetailsAtGoodsAcceptance?: { bookingSegments?: LhBookingSegment[] | null } | null
  } | null
  flightInformation?: LhFlightInfo[] | null
  statusHistories?: LhStatus[] | null
  milestonePlan?: { vertices?: LhStatus[] | null } | null
}

const refFlight = (f: LhFlightRef | null | undefined) =>
  f?.flightDesignator
    ? normalizeFlight(`${f.flightDesignator.carrierCode ?? ""}${f.flightDesignator.flightNumber ?? ""}${f.flightDesignator.suffix ?? ""}`)
    : null

function toEvent(s: LhStatus, forcePlanned = false): AirEvent | null {
  const code = (s.cargoEventType ?? "").trim().toUpperCase()
  if (!code) return null
  const actual = forcePlanned ? null : isoToUtc(s.actualCargoEvent?.eventDateTime)
  const planned = isoToUtc(s.planedCargoEvent?.eventDateTime)
  if (!actual && !planned) return null
  return {
    code,
    place: normalizeIata(s.stationAirport?.airportCode),
    time: actual ?? planned,
    flight: refFlight(s.flight),
    pieces: num((actual ? s.actualCargoEvent : s.planedCargoEvent)?.pieceInformation?.piecesCount),
    planned: !actual,
  }
}

async function trackOne(awb: string) {
  const res = await guardedFetch(NAME, ENDPOINT + awb, {
    headers: {
      Accept: "application/json",
      "User-Agent": BROWSER_UA,
      Origin: "https://www.lufthansa-cargo.com",
      Referer: "https://www.lufthansa-cargo.com/",
    },
  })
  if (res.status === 404 || res.status === 204) return null
  const j = await readJson<LhResponse>(NAME, res)
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status}`)
  if (!j.awbDetails && !j.statusHistories?.length && !j.flightInformation?.length) return null

  // ---- events: actual history + not-yet-completed plan milestones ----
  const evs: AirEvent[] = []
  for (const s of j.statusHistories ?? []) {
    const e = toEvent(s)
    if (e) evs.push(e)
  }
  const have = new Set(evs.filter((e) => !e.planned).map((e) => `${e.code}|${e.place}|${e.flight}`))
  for (const v of j.milestonePlan?.vertices ?? []) {
    if ((v.milestoneStatus ?? "").toUpperCase() === "COMPLETED") continue
    const e = toEvent(v, true)
    if (e && !have.has(`${e.code}|${e.place}|${e.flight}`)) evs.push(e)
  }
  const events = finishEvents(evs)

  // ---- legs: booking order, timings from flightInformation ----
  const infos = j.flightInformation ?? []
  const segs =
    j.bookingDetailsInformation?.lastBookingDetails?.bookingSegments ??
    j.bookingDetailsInformation?.bookingDetailsAtGoodsAcceptance?.bookingSegments ??
    []
  const used = new Set<LhFlightInfo>()
  const legs: AirLeg[] = []
  const build = (flight: string | null, from: string | null, to: string | null, info: LhFlightInfo | undefined, pcs: LhPieces | null | undefined) => {
    if (!from || !to) return
    if (info) used.add(info)
    const truck = /truck|road feeder|\bRFS\b/i.test(info?.aircraftType ?? "") || isTruckFlight(flight)
    legs.push({
      flight,
      from,
      to,
      std: isoToUtc(info?.scheduledDepartureTime),
      atd: isoToUtc(info?.actualDepartureTime) ?? firstActual(events, ["DEP"], from, flight),
      sta: isoToUtc(info?.estimatedArrivalTime) ?? isoToUtc(info?.scheduledArrivalTime),
      ata: isoToUtc(info?.actualArrivalTime) ?? firstActual(events, ["ARR", "RCF"], to, flight),
      pieces: num(pcs?.piecesCount),
      kg: num(pcs?.piecesWeight),
      mode: truck ? "truck" : "air",
    })
  }
  for (const s of segs) {
    const flight = refFlight(s.flight)
    const info = infos.find((i) => !used.has(i) && normalizeFlight(i.flightNumber) === flight && (!s.flight?.flightDate || !i.flightDate || i.flightDate === s.flight.flightDate))
    build(flight, normalizeIata(s.flight?.originAirport?.airportCode), normalizeIata(s.flight?.destinationAirport?.airportCode), info, s.piecesInformation)
  }
  for (const i of infos) {
    if (!used.has(i)) build(normalizeFlight(i.flightNumber), normalizeIata(i.originAirport?.airportCode), normalizeIata(i.destinationAirport?.airportCode), i, null)
  }
  if (!segs.length) legs.sort((a, b) => (a.std ?? a.atd ?? "").localeCompare(b.std ?? b.atd ?? ""))
  inferTruckArrivals(legs, events)

  const d = j.awbDetails
  const destination = normalizeIata(d?.destinationAirport?.airportCode) ?? (legs.length ? legs[legs.length - 1].to : null)
  return {
    awb,
    provider: NAME,
    ok: true,
    status: deriveStatus(events, legs, destination),
    statusText: d?.latestEvent?.trim() || null,
    origin: normalizeIata(d?.originAirport?.airportCode) ?? legs[0]?.from ?? null,
    destination,
    pieces: num(d?.piecesInformation?.piecesCount),
    weight: num(d?.piecesInformation?.piecesWeight),
    legs,
    events,
    fetchedAt: new Date().toISOString(),
  }
}

export const lufthansaProvider: AirProvider = {
  name: NAME,
  prefixes: ["020"],
  batchSize: 1,
  track: (awbs) => trackEach(NAME, awbs, trackOne),
}
