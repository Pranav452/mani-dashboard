// ---------------------------------------------------------------------------
// Air live-tracking contracts (server + client). Pure types: safe to import anywhere.
// All timestamps are ISO-8601 UTC strings ("2026-12-15T10:35:00.000Z") unless noted.
// AWB numbers are 11 digits without dash ("23553216026"); format for display with fmtAwb().
// ---------------------------------------------------------------------------

export type LegMode = "air" | "truck"

/** One transport segment of a MAWB, normalized from any airline provider. */
export interface AirLeg {
  flight: string | null // normalized "TK709", "TK1390W" (truck feeders keep their letter suffix), null if unknown
  from: string // IATA
  to: string // IATA
  std: string | null // scheduled departure (UTC ISO)
  atd: string | null // actual departure
  sta: string | null // scheduled / latest estimated arrival
  ata: string | null // actual arrival
  ataEstimated?: boolean // ata is only an upper bound (truck leg evidenced by NFD/AWD/DLV, no ARR message)
  pieces: number | null
  kg: number | null
  mode: LegMode
}

/** A Cargo-iQ / IATA status message (BKD RCS MAN DEP ARR RCF NFD AWD DLV ...). */
export interface AirEvent {
  code: string
  place: string | null // IATA
  time: string | null // UTC ISO
  flight: string | null
  pieces: number | null
  planned?: boolean // true = forecast milestone, not yet happened
}

export type AirStatus = "BOOKED" | "RECEIVED" | "DEPARTED" | "IN_TRANSIT" | "ARRIVED" | "DELIVERED" | "UNKNOWN"

/** Normalized result of one airline MAWB lookup (what providers return and what is cached). */
export interface AirTrack {
  awb: string // 11 digits
  provider: string // "Turkish Cargo", "Saudia Cargo", "ERP"
  ok: boolean
  status: AirStatus
  statusText: string | null // airline's own wording, e.g. "In Transit"
  origin: string | null // IATA
  destination: string | null // IATA
  pieces: number | null // MAWB level
  weight: number | null // MAWB level, kg
  legs: AirLeg[]
  events: AirEvent[] // chronological
  fetchedAt: string
  error?: string
}

export interface AirProvider {
  name: string
  prefixes: string[] // AWB prefixes this adapter handles, e.g. ["235"]
  batchSize: number // max AWBs per upstream call (1 = one call each)
  /** Look up AWBs (11 digits each). Missing keys in the returned map = not found.
   *  Throw ProviderBlockedError on 403 / bot wall so the caller can mark the provider degraded. */
  track(awbs: string[]): Promise<Map<string, AirTrack>>
}

export class ProviderBlockedError extends Error {
  constructor(provider: string, detail?: string) {
    super(`${provider} blocked the request${detail ? `: ${detail}` : ""}`)
    this.name = "ProviderBlockedError"
  }
}

// ------------------------------ API payloads ------------------------------

export interface Airport {
  iata: string
  name: string
  city: string
  country: string // ISO-2
  lat: number
  lon: number
}

export interface Position {
  lat: number
  lon: number
  altFt: number | null
  gsKt: number | null // ground speed, knots
  track: number | null // heading, degrees true
  reg: string | null
  type: string | null // ICAO aircraft type, e.g. "B77L"
  source: "adsb.lol" | "adsb.fi" | "opensky" | "estimated"
  at: string // UTC ISO of the fix
}

// ground = at transit hub / on a truck; delivered = DLV within the last 14 days (faded marker at destination)
export type FlightPhase = "airborne" | "scheduled" | "landed" | "ground" | "delivered"

export interface LegSummary {
  from: string
  to: string
  flight: string | null
  mode: LegMode
  state: "done" | "active" | "next"
}

/** One active MAWB on the live map, positioned at its current (or next) leg. */
export interface LiveFlight {
  id: string // `${awb}:${legIndex}`
  awb: string
  hawbs: string[] // only the signed-in client's HAWBs
  airline: { iata: string | null; icao: string | null; name: string | null }
  flight: string | null // display form "TK 709"
  callsign: string | null // "THY709"
  from: string // IATA of the current leg
  to: string
  route: string[] // full MAWB routing, e.g. ["KHI","IST","CDG","LIL"]
  legs: LegSummary[]
  legIndex: number
  phase: FlightPhase
  std: string | null
  atd: string | null
  sta: string | null
  ata: string | null
  position: Position | null // live fix (or "estimated" from schedule) when airborne
  progress: number // 0..1 along the current leg's great circle
  totalKm: number
  remainingKm: number | null
  eta: { airline: string | null; computed: string | null; best: string | null } // current-leg arrival
  finalEta: string | null // arrival at the MAWB's final destination (best estimate)
  erpEta: string | null // ERP console ETA, yyyy-mm-dd
  delayed: boolean // finalEta later than ERP ETA (or leg running late)
  delayMin: number | null // + late / - early vs schedule for the current leg
  cargo: { pieces: number | null; chargeableKg: number | null; grossKg: number | null; consignee: string | null }
  lastEvent: AirEvent | null
  provider: string
  status: AirStatus
  deliveredAt: string | null // phase "delivered": DLV time (UTC ISO) or ERP delivery date
}

export interface TickerEvent {
  code: string
  awb: string
  flight: string | null
  place: string | null
  time: string // UTC ISO
}

export interface ProviderHealth {
  name: string
  state: "ok" | "degraded" | "fallback"
  detail?: string
}

export interface LiveMapPayload {
  generatedAt: string
  stats: { active: number; airborne: number; landingSoon: number; delayed: number; delivered: number } // delivered = last 14 days
  flights: LiveFlight[]
  airports: Record<string, Airport>
  ticker: TickerEvent[] // newest first, max ~24
  providers: ProviderHealth[]
  attribution: string // "Positions: adsb.lol (ODbL)"
}

export interface HawbLine {
  hawb: string
  job: string
  pieces: number | null
  grossKg: number | null
  chargeableKg: number | null
  volumeCbm: number | null
  volumetricKg: number | null // cbm * 1,000,000 / 6000
  consignee: string | null
}

/** Cargo-iQ timeline node for the AWB file view. */
export interface Milestone {
  code: string // BKD RCS MAN DEP ARR RCF NFD DLV
  place: string | null
  time: string | null // UTC ISO; planned time if not done yet
  flight: string | null
  done: boolean
  lateMin: number | null // >0 late, <=0 on time; null = no plan to compare
  legIndex: number | null
}

export interface AwbFile {
  awb: string
  airline: { iata: string | null; icao: string | null; name: string | null }
  status: AirStatus
  statusText: string | null
  provider: string
  providerState: ProviderHealth["state"]
  fetchedAt: string | null
  route: string[]
  airports: Record<string, Airport>
  hawbs: HawbLine[] // only the signed-in client's HAWBs
  totals: { pieces: number; grossKg: number; chargeableKg: number; volumeCbm: number; volumetricKg: number }
  shared: boolean // console also carries other clients' cargo (MAWB-level counts are hidden then)
  legs: (AirLeg & { delayMin: number | null })[]
  milestones: Milestone[]
  events: AirEvent[] // full raw event log (pieces stripped when shared)
  erp: { consoleNo: string | null; flight: string | null; etd: string | null; eta: string | null; origin: string | null; destination: string | null }
  finalEta: string | null
  delayed: boolean
  live: LiveFlight | null // set when this MAWB is currently airborne / in progress
  attribution: string
}

/** Status shown in the air list, airline-sourced when a snapshot exists (ERP otherwise). */
export type AirListStatus = "AIRBORNE" | "IN_TRANSIT" | "ARRIVED" | "BOOKED" | "DELIVERED"

export interface AirListRow {
  awb: string
  hawbs: string[] // only the signed-in client's HAWBs
  consignee: string | null // the client's own consignee name (CONNAME)
  airline: string | null
  origin: string | null
  destination: string | null
  flight: string | null // current (or last) flight, display form "QR 37"
  etd: string | null // yyyy-mm-dd (ERP)
  eta: string | null // ERP ETA yyyy-mm-dd
  liveEta: string | null // airline final-destination ETA / ATA (UTC ISO), null if no airline data
  delayMin: number | null // current leg vs schedule (airline data only)
  delayed: boolean // liveEta later than ERP ETA, or leg > 60 min late
  listStatus: AirListStatus
  status: AirStatus // raw snapshot / ERP status
  statusText: string | null
  delivered: boolean
  deliveredAt: string | null
  source: string // provider name, or "ERP"
  checkedAt: string | null // last airline refresh (UTC ISO)
  refreshing: boolean // stale snapshot being refreshed in the background (poll again shortly)
  onMap: boolean // shown on the live map (in transit, or delivered within 14 days)
}

export interface AirClientOption { code: string; name: string }

export interface AirListPayload {
  rows: AirListRow[]
  total: number
  page: number
  pageSize: number
  counts: { all: number; inTransit: number; delivered: number } // within the current client filter + search
  clients: AirClientOption[] // consignees in scope (length > 1 → show a client filter; admins see all clients)
}

export const fmtAwb = (awb: string) =>
  /^\d{11}$/.test(awb) ? `${awb.slice(0, 3)}-${awb.slice(3, 7)} ${awb.slice(7)}` : awb
