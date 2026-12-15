// Turkish Cargo (TK, AWB prefix 235) — public shipment-tracking JSON used by turkishcargo.com.
// All date-times in the response are station-LOCAL wall clock; converted to UTC with localToUtc().
import { ProviderBlockedError, type AirEvent, type AirLeg, type AirProvider, type AirTrack } from "../types"
import { localToUtc, normalizeIata } from "../airports"
import { isTruckFlight, normalizeFlight } from "../flight-number"
import { deriveStatus } from "./status"

const NAME = "Turkish Cargo"
const ENDPOINT = "https://www.turkishcargo.com/api/proxy/onlineServices/shipmentTracking"
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const TIMEOUT_MS = 20_000

interface TkBooking {
  carrierCode?: string | null
  flightNumber?: string | null
  originCode?: string | null
  destinationCode?: string | null
  etd?: string | null
  eta?: string | null
  pieces?: number | null
  weight?: number | null
}

interface TkEvent {
  status?: string | null
  station?: string | null
  actualDatetime?: string | null
  flightNo?: string | null
  flightDetails?: string | null
  actualPieces?: number | null
  plannedPieces?: number | null
  vehicleType?: string | null
}

interface TkShipment {
  shipmentPrefix?: string | null
  masterDocumentNumber?: string | null
  originCode?: string | null
  destinationCode?: string | null
  pieces?: number | null
  weight?: number | null
  actualStatus?: string | null
  bookingFlightDetails?: TkBooking[] | null
  trackingDiagramDetails?: TkEvent[] | null
  trackingHistoryDetails?: TkEvent[] | null
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
}
const TK_DATE_RE = /(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/

/** "03-Dec-2026 06:10:00" (wall clock at `station`) -> UTC ISO, or null. */
function tkTime(station: string | null | undefined, raw: string | null | undefined): string | null {
  if (!raw) return null
  const m = TK_DATE_RE.exec(raw)
  if (!m) return null
  const mo = MONTHS[m[2].toUpperCase()]
  if (!mo) return null
  try {
    return localToUtc(station, +m[3], mo, +m[1], +m[4], +m[5], m[6] ? +m[6] : 0)
  } catch {
    return null
  }
}

/** "TK0709,03-Dec-2026 10:41:00(A)" -> actual time at `station` (only when marked (A) or unmarked). */
function flightDetailsTime(station: string | null, details: string | null | undefined): string | null {
  if (!details) return null
  const comma = details.indexOf(",")
  const rest = comma >= 0 ? details.slice(comma + 1) : details
  if (/\((?!A\))[A-Z]\)/i.test(rest)) return null // (E)stimated / (S)cheduled etc.
  return tkTime(station, rest)
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)

function parseShipment(s: TkShipment, awb: string, fetchedAt: string): AirTrack {
  // ---- events (diagram + history merged, deduped) ----
  const raw = [...(s.trackingDiagramDetails ?? []), ...(s.trackingHistoryDetails ?? [])]
  const truckFlights = new Set<string>()
  const seen = new Set<string>()
  const events: AirEvent[] = []
  // Per-event operational time (from flightDetails) for leg atd/ata.
  const opTimes: { code: string; place: string | null; flight: string | null; op: string | null; time: string | null }[] = []
  for (const r of raw) {
    const code = (r.status ?? "").trim().toUpperCase()
    if (!code) continue
    const place = normalizeIata(r.station)
    const flight = normalizeFlight(r.flightNo)
    if (flight && (r.vehicleType ?? "").toUpperCase() === "T" && code === "BKD") truckFlights.add(flight)
    const op = flight ? flightDetailsTime(place, r.flightDetails) : null
    // BKD rows are one booking message repeated per segment station: convert them all in the origin's
    // zone so the same message keeps one instant.
    const logged = tkTime(code === "BKD" ? normalizeIata(s.originCode) ?? place : place, r.actualDatetime)
    // DEP/ARR: the flight's actual movement time beats the message-logging time.
    const time = (code === "DEP" || code === "ARR") && op ? op : logged
    const key = `${code}|${place}|${flight}|${time}`
    if (seen.has(key)) continue
    seen.add(key)
    events.push({ code, place, time, flight, pieces: num(r.actualPieces) ?? num(r.plannedPieces), planned: false })
    opTimes.push({ code, place, flight, op, time })
  }
  events.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""))

  // ---- legs from bookings, actuals from DEP / ARR / RCF of the same flight ----
  const legs: AirLeg[] = []
  for (const b of s.bookingFlightDetails ?? []) {
    const from = normalizeIata(b.originCode)
    const to = normalizeIata(b.destinationCode)
    if (!from || !to) continue
    const flight = normalizeFlight(`${b.carrierCode ?? ""}${b.flightNumber ?? ""}`)
    const pick = (codes: string[], place: string) => {
      for (const c of codes) {
        const hits = opTimes.filter((e) => e.code === c && e.place === place && flight && e.flight === flight)
        const t = hits.map((e) => e.op ?? e.time).filter((x): x is string => !!x).sort()[0]
        if (t) return t
      }
      return null
    }
    legs.push({
      flight,
      from,
      to,
      std: tkTime(from, b.etd),
      atd: pick(["DEP"], from),
      sta: tkTime(to, b.eta),
      ata: pick(["ARR", "RCF"], to),
      pieces: num(b.pieces),
      kg: num(b.weight),
      mode: isTruckFlight(flight) || (flight != null && truckFlights.has(flight)) ? "truck" : "air",
    })
  }
  // Truck feeders often report no ARR. A real ARR/RCF at the leg's destination is the arrival; failing that,
  // NFD/AWD/DLV only prove the truck arrived *by* then, so the time is kept as an upper bound (ataEstimated)
  // and never used to compute a delay.
  for (const l of legs) {
    if (l.ata || l.mode !== "truck") continue
    const at = (codes: string[]) => events
      .filter((e) => !e.planned && e.place === l.to && codes.includes(e.code) && (!e.flight || e.flight === l.flight))
      .map((e) => e.time)
      .filter((x): x is string => !!x)
      .sort()[0]
    const real = at(["ARR", "RCF"])
    if (real) { l.ata = real; continue }
    const bound = at(["NFD", "AWD", "DLV"])
    if (bound) { l.ata = bound; l.ataEstimated = true }
  }

  const destination = normalizeIata(s.destinationCode) ?? (legs.length ? legs[legs.length - 1].to : null)
  return {
    awb,
    provider: NAME,
    ok: true,
    status: deriveStatus(events, legs, destination),
    statusText: s.actualStatus?.trim() || null,
    origin: normalizeIata(s.originCode) ?? (legs[0]?.from ?? null),
    destination,
    pieces: num(s.pieces),
    weight: num(s.weight),
    legs,
    events,
    fetchedAt,
  }
}

async function fetchBatch(awbs: string[]): Promise<Map<string, AirTrack>> {
  const body = JSON.stringify({
    trackingFilters: awbs.map((a) => ({ shipmentPrefix: a.slice(0, 3), masterDocumentNumber: a.slice(3) })),
  })
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": UA },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (res.status === 403 || res.status === 429) throw new ProviderBlockedError(NAME, `HTTP ${res.status}`)
  const text = await res.text()
  const ctype = res.headers.get("content-type") ?? ""
  if (/text\/html/i.test(ctype) || /^\s*</.test(text)) {
    throw new ProviderBlockedError(NAME, /captcha|challenge/i.test(text) ? "captcha page" : "HTML response")
  }
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status}`)
  let json: { status?: string; result?: { shipmentTrackings?: TkShipment[] | null } | null }
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`${NAME}: invalid JSON`)
  }
  const out = new Map<string, AirTrack>()
  const wanted = new Set(awbs)
  const fetchedAt = new Date().toISOString()
  for (const s of json.result?.shipmentTrackings ?? []) {
    const awb = `${s.shipmentPrefix ?? ""}${s.masterDocumentNumber ?? ""}`.replace(/\D/g, "")
    if (!wanted.has(awb)) continue
    try {
      out.set(awb, parseShipment(s, awb, fetchedAt))
    } catch (e) {
      out.set(awb, {
        awb, provider: NAME, ok: false, status: "UNKNOWN", statusText: null, origin: null, destination: null,
        pieces: null, weight: null, legs: [], events: [], fetchedAt, error: e instanceof Error ? e.message : String(e),
      })
    }
  }
  return out
}

export const turkishProvider: AirProvider = {
  name: NAME,
  prefixes: ["235"],
  batchSize: 10,
  async track(awbs) {
    const clean = [...new Set(awbs.map((a) => a.replace(/\D/g, "")).filter((a) => /^\d{11}$/.test(a)))]
    const out = new Map<string, AirTrack>()
    for (let i = 0; i < clean.length; i += 10) {
      const part = await fetchBatch(clean.slice(i, i + 10))
      part.forEach((v, k) => out.set(k, v))
    }
    return out
  },
}
