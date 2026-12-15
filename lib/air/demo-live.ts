// Deterministic synthetic live-map payload that moves with real time. Used for the DEMO login and for
// UI previews. Same `now` -> same output; positions follow great circles between real airport coords.
// Consignees are generic demo names (no real parties) and all AWB numbers are fake.
import type {
  AirEvent, AirStatus, Airport, FlightPhase, LegMode, LegSummary, LiveFlight, LiveMapPayload, Position, ProviderHealth, TickerEvent,
} from "./types"

const AP: Record<string, Airport> = {
  BOM: { iata: "BOM", name: "Chhatrapati Shivaji Maharaj Intl", city: "Mumbai", country: "IN", lat: 19.0887, lon: 72.8679 },
  DEL: { iata: "DEL", name: "Indira Gandhi Intl", city: "Delhi", country: "IN", lat: 28.5562, lon: 77.1 },
  BLR: { iata: "BLR", name: "Kempegowda Intl", city: "Bengaluru", country: "IN", lat: 13.1986, lon: 77.7066 },
  KHI: { iata: "KHI", name: "Jinnah Intl", city: "Karachi", country: "PK", lat: 24.9065, lon: 67.1608 },
  LHE: { iata: "LHE", name: "Allama Iqbal Intl", city: "Lahore", country: "PK", lat: 31.5216, lon: 74.4036 },
  DAC: { iata: "DAC", name: "Hazrat Shahjalal Intl", city: "Dhaka", country: "BD", lat: 23.8433, lon: 90.3978 },
  JED: { iata: "JED", name: "King Abdulaziz Intl", city: "Jeddah", country: "SA", lat: 21.6796, lon: 39.1565 },
  IST: { iata: "IST", name: "Istanbul Airport", city: "Istanbul", country: "TR", lat: 41.2753, lon: 28.7519 },
  DOH: { iata: "DOH", name: "Hamad Intl", city: "Doha", country: "QA", lat: 25.2731, lon: 51.6081 },
  DXB: { iata: "DXB", name: "Dubai Intl", city: "Dubai", country: "AE", lat: 25.2532, lon: 55.3657 },
  CDG: { iata: "CDG", name: "Paris Charles de Gaulle", city: "Paris", country: "FR", lat: 49.0097, lon: 2.5479 },
  FRA: { iata: "FRA", name: "Frankfurt am Main", city: "Frankfurt", country: "DE", lat: 50.0379, lon: 8.5622 },
  LIL: { iata: "LIL", name: "Lille-Lesquin", city: "Lille", country: "FR", lat: 50.5633, lon: 3.0869 },
  AMS: { iata: "AMS", name: "Amsterdam Schiphol", city: "Amsterdam", country: "NL", lat: 52.3105, lon: 4.7683 },
  MXP: { iata: "MXP", name: "Milan Malpensa", city: "Milan", country: "IT", lat: 45.6306, lon: 8.7281 },
  LHR: { iata: "LHR", name: "London Heathrow", city: "London", country: "GB", lat: 51.47, lon: -0.4543 },
}

interface Airline { iata: string; icao: string; name: string; provider: string; type: string; regPrefix: string }
const AL: Record<string, Airline> = {
  TK: { iata: "TK", icao: "THY", name: "Turkish Cargo", provider: "Turkish Cargo", type: "B77L", regPrefix: "TC-LJ" },
  LH: { iata: "LH", icao: "GEC", name: "Lufthansa Cargo", provider: "Lufthansa Cargo", type: "B77L", regPrefix: "D-ALF" },
  EK: { iata: "EK", icao: "UAE", name: "Emirates SkyCargo", provider: "Emirates SkyCargo", type: "B77L", regPrefix: "A6-EF" },
  QR: { iata: "QR", icao: "QTR", name: "Qatar Airways Cargo", provider: "Qatar Cargo", type: "B77L", regPrefix: "A7-BF" },
  SV: { iata: "SV", icao: "SVA", name: "Saudia Cargo", provider: "Saudia Cargo", type: "B77L", regPrefix: "HZ-AK" },
  AI: { iata: "AI", icao: "AIC", name: "Air India", provider: "Air India", type: "B788", regPrefix: "VT-AN" },
}

interface LegDef { from: string; to: string; flight: string; mode: LegMode }
interface FlightDef {
  airline: string
  awb: string // 11 digits
  legs: LegDef[]
  offsetH: number // phase of this flight's cycle
  lateMin: number // applied to every actual time (+ late, - early)
  consignee: string // masked
  hawbs: string[]
  pieces: number
  chargeableKg: number
  grossKg: number
  cruiseFt: number
  estimated?: boolean // no ADS-B coverage -> schedule-estimated position
}

const L = (from: string, to: string, flight: string, mode: LegMode = "air"): LegDef => ({ from, to, flight, mode })

const DEFS: FlightDef[] = [
  { airline: "TK", awb: "23553216026", legs: [L("KHI", "IST", "TK709"), L("IST", "CDG", "TK6411"), L("CDG", "LIL", "TK1390W", "truck")], offsetH: 0.4, lateMin: 0, consignee: "Demo Consignee 1", hawbs: ["MPK-241187", "MPK-241188"], pieces: 42, chargeableKg: 5844, grossKg: 5210, cruiseFt: 35000 },
  { airline: "LH", awb: "02062194436", legs: [L("BOM", "FRA", "LH8023")], offsetH: 2.1, lateMin: -4, consignee: "Demo Consignee 2", hawbs: ["MPB-240931"], pieces: 18, chargeableKg: 2310, grossKg: 1980, cruiseFt: 37000 },
  { airline: "EK", awb: "17688203312", legs: [L("BOM", "DXB", "EK507"), L("DXB", "AMS", "EK9381")], offsetH: 5.3, lateMin: 6, consignee: "Demo Consignee 3", hawbs: ["MPB-241002", "MPB-241003", "MPB-241004"], pieces: 64, chargeableKg: 8120, grossKg: 7455, cruiseFt: 36000 },
  { airline: "QR", awb: "15744730162", legs: [L("DEL", "DOH", "QR8191"), L("DOH", "MXP", "QR8505")], offsetH: 8.7, lateMin: 0, consignee: "Demo Consignee 4", hawbs: ["MPD-240775"], pieces: 12, chargeableKg: 960, grossKg: 812, cruiseFt: 38000, estimated: true },
  { airline: "SV", awb: "06544718822", legs: [L("DAC", "JED", "SV3801"), L("JED", "FRA", "SV917")], offsetH: 11.9, lateMin: 25, consignee: "Demo Consignee 5", hawbs: ["MPC-240412", "MPC-240413"], pieces: 120, chargeableKg: 14650, grossKg: 13980, cruiseFt: 34000 },
  { airline: "TK", awb: "23544730175", legs: [L("DEL", "IST", "TK6523"), L("IST", "AMS", "TK6403")], offsetH: 3.6, lateMin: 2, consignee: "Demo Consignee 6", hawbs: ["MPD-240889"], pieces: 26, chargeableKg: 3420, grossKg: 3105, cruiseFt: 35000 },
  { airline: "EK", awb: "17688120046", legs: [L("BLR", "DXB", "EK565"), L("DXB", "CDG", "EK9253")], offsetH: 14.2, lateMin: 0, consignee: "Demo Consignee 7", hawbs: ["MPN-240321", "MPN-240322"], pieces: 33, chargeableKg: 4102, grossKg: 3880, cruiseFt: 37000 },
  { airline: "LH", awb: "02062305515", legs: [L("DEL", "FRA", "LH8161")], offsetH: 7.2, lateMin: -2, consignee: "Demo Consignee 8", hawbs: ["MPD-240990"], pieces: 9, chargeableKg: 744, grossKg: 690, cruiseFt: 39000 },
  { airline: "QR", awb: "15733182052", legs: [L("DAC", "DOH", "QR641"), L("DOH", "LHR", "QR8001")], offsetH: 16.8, lateMin: 0, consignee: "Demo Consignee 1", hawbs: ["MPC-240555"], pieces: 48, chargeableKg: 6230, grossKg: 5874, cruiseFt: 36000, estimated: true },
  { airline: "AI", awb: "09811028744", legs: [L("BOM", "LHR", "AI131")], offsetH: 10.1, lateMin: 0, consignee: "Demo Consignee 2", hawbs: ["MPB-241120"], pieces: 15, chargeableKg: 1320, grossKg: 1104, cruiseFt: 39000 },
  { airline: "TK", awb: "23544692206", legs: [L("LHE", "IST", "TK715"), L("IST", "MXP", "TK6417")], offsetH: 19.4, lateMin: 0, consignee: "Demo Consignee 4", hawbs: ["MPL-240061", "MPL-240062"], pieces: 21, chargeableKg: 2875, grossKg: 2604, cruiseFt: 35000 },
]

interface DeliveredDef { airline: string; awb: string; legs: LegDef[]; daysAgo: number; hourUtc: number; consignee: string; hawbs: string[]; pieces: number; chargeableKg: number; grossKg: number }
const DELIVERED: DeliveredDef[] = [
  { airline: "TK", awb: "23544471882", legs: [L("BOM", "IST", "TK721"), L("IST", "MXP", "TK6417")], daysAgo: 1, hourUtc: 9.5, consignee: "Demo Consignee 4", hawbs: ["MPB-240874"], pieces: 34, chargeableKg: 4120, grossKg: 3870 },
  { airline: "EK", awb: "17688123361", legs: [L("DEL", "DXB", "EK511"), L("DXB", "AMS", "EK9381")], daysAgo: 3, hourUtc: 14.2, consignee: "Demo Consignee 2", hawbs: ["MPD-240702", "MPD-240703"], pieces: 52, chargeableKg: 6904, grossKg: 6311 },
]

// ------------------------------ geo ------------------------------
const RAD = Math.PI / 180
const R_KM = 6371
function distKm(a: Airport, b: Airport): number {
  const p1 = a.lat * RAD, p2 = b.lat * RAD, dp = p2 - p1, dl = (b.lon - a.lon) * RAD
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}
function gcPoint(a: Airport, b: Airport, t: number): { lat: number; lon: number } {
  const v = (p: Airport) => [Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)]
  const A = v(a), B = v(b)
  const om = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])))
  if (om < 1e-9) return { lat: a.lat, lon: a.lon }
  const s0 = Math.sin((1 - t) * om) / Math.sin(om), s1 = Math.sin(t * om) / Math.sin(om)
  const x = s0 * A[0] + s1 * B[0], y = s0 * A[1] + s1 * B[1], z = s0 * A[2] + s1 * B[2]
  return { lat: Math.asin(z) / RAD, lon: Math.atan2(y, x) / RAD }
}
function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * RAD, p2 = lat2 * RAD, dl = (lon2 - lon1) * RAD
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

// ------------------------------ schedule ------------------------------
const H = 3_600_000, MIN = 60_000
const PRE = 3 * H // scheduled window before first departure
const POST = 1.5 * H // landed at final destination before the cycle restarts
const iso = (ms: number) => new Date(ms).toISOString()
const fmtFlight = (f: string) => f.replace(/^([A-Z0-9]{2})0*(\d+)([A-Z]?)$/, (_, a: string, n: string, s: string) => `${a} ${n.padStart(3, "0")}${s}`)

interface LegTimes { std: number; sta: number; atd: number; ata: number; km: number }

function schedule(d: FlightDef): { legs: LegTimes[]; period: number } {
  let t = PRE
  const legs: LegTimes[] = d.legs.map((l, i) => {
    const km = distKm(AP[l.from], AP[l.to])
    const dur = l.mode === "truck" ? (km / 65 + 1) * H : (km / 830 + 0.45) * H
    const std = t, sta = t + dur
    const next = d.legs[i + 1]
    t = sta + (next ? (next.mode === "truck" ? 4 * H : 3.2 * H) : 0)
    return { std, sta, atd: std + d.lateMin * MIN, ata: sta + d.lateMin * MIN, km }
  })
  return { legs, period: t + POST + Math.max(0, d.lateMin) * MIN }
}

const PROVIDERS: ProviderHealth[] = [
  { name: "Turkish Cargo", state: "ok" },
  { name: "Lufthansa Cargo", state: "ok" },
  { name: "Emirates SkyCargo", state: "ok" },
  { name: "Qatar Cargo", state: "fallback", detail: "Airline site unavailable — positions estimated from schedule" },
  { name: "Saudia Cargo", state: "degraded", detail: "Slow responses (last OK 12 min ago)" },
  { name: "Air India", state: "ok" },
]

export function demoLivePayload(now: Date = new Date()): LiveMapPayload {
  const nowMs = now.getTime()
  const flights: LiveFlight[] = []
  const ticker: TickerEvent[] = []
  const used = new Set<string>()

  DEFS.forEach((d, fi) => {
    const al = AL[d.airline]
    const { legs: lt, period } = schedule(d)
    const off = d.offsetH * H
    const cycleStart = Math.floor((nowMs - off) / period) * period + off
    const e = nowMs - cycleStart // elapsed within this cycle
    const abs = (rel: number) => cycleStart + rel

    // --- where are we? ---
    let legIndex = 0, phase: FlightPhase = "scheduled", progress = 0
    if (e >= lt[0].atd) {
      legIndex = lt.length - 1; phase = "landed"; progress = 1
      for (let j = 0; j < lt.length; j++) {
        const L0 = lt[j], next = lt[j + 1]
        if (e < L0.atd) break
        if (e < L0.ata) { legIndex = j; progress = (e - L0.atd) / (L0.ata - L0.atd); phase = d.legs[j].mode === "truck" ? "ground" : "airborne"; break }
        if (next && e < next.atd) {
          const half = L0.ata + (next.atd - L0.ata) / 2
          if (e < half) { legIndex = j; phase = "landed"; progress = 1 } else { legIndex = j + 1; phase = "ground"; progress = 0 }
          break
        }
      }
    }
    const leg = d.legs[legIndex], T = lt[legIndex]
    const A = AP[leg.from], B = AP[leg.to]
    d.legs.forEach((l) => { used.add(l.from); used.add(l.to) })

    const legsSum: LegSummary[] = d.legs.map((l, j) => ({
      from: l.from, to: l.to, flight: fmtFlight(l.flight), mode: l.mode,
      state: j < legIndex || (j === legIndex && phase === "landed") ? "done" : j === legIndex ? "active" : "next",
    }))

    // --- position ---
    let position: Position | null = null
    if (phase === "airborne") {
      const p = gcPoint(A, B, progress)
      const ahead = gcPoint(A, B, Math.min(1, progress + 0.01))
      const prof = progress < 0.08 ? progress / 0.08 : progress > 0.92 ? (1 - progress) / 0.08 : 1
      const wob = Math.sin(nowMs / 97_000 + fi) // tiny live jitter
      position = {
        lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4),
        altFt: d.estimated ? null : Math.round((d.cruiseFt * Math.max(0.05, prof) + (prof === 1 ? wob * 40 : 0)) / 20) * 20,
        gsKt: d.estimated ? null : Math.round(T.km / ((T.ata - T.atd) / H - 0.45) / 1.852 * (0.82 + 0.18 * prof) + wob * 3),
        track: d.estimated ? null : Math.round(bearing(p.lat, p.lon, ahead.lat, ahead.lon)),
        reg: d.estimated ? null : `${al.regPrefix}${String.fromCharCode(65 + (fi % 26))}`,
        type: al.type,
        source: d.estimated ? "estimated" : fi % 2 ? "adsb.fi" : "adsb.lol",
        at: iso(nowMs - 18_000),
      }
    }

    // --- times / ETAs ---
    const atd = e >= T.atd ? iso(abs(T.atd)) : null
    const ata = e >= T.ata ? iso(abs(T.ata)) : null
    const airlineEta = abs(T.ata)
    const liveSkew = ((fi % 3) - 1) * 7 * MIN // computed ETA differs a bit from the airline's
    const computed = phase === "airborne" && !d.estimated ? airlineEta + liveSkew : null
    const last = lt[lt.length - 1]
    const finalEta = legIndex === lt.length - 1 ? computed ?? airlineEta : abs(last.ata) + liveSkew
    const erpEta = iso(abs(last.sta)).slice(0, 10)
    const delayed = d.lateMin > 15
    const status: AirStatus = phase === "scheduled" ? "RECEIVED" : phase === "landed" && legIndex === lt.length - 1 ? "ARRIVED" : phase === "airborne" ? "DEPARTED" : "IN_TRANSIT"

    // --- events (happened so far, chronological) ---
    const events: AirEvent[] = []
    const push = (code: string, place: string, rel: number, flight: string | null, pieces: number | null) => {
      if (rel <= e) events.push({ code, place, time: iso(abs(rel)), flight, pieces })
    }
    push("RCS", d.legs[0].from, lt[0].std - 2.6 * H, null, d.pieces)
    push("MAN", d.legs[0].from, lt[0].std - 1.4 * H, fmtFlight(d.legs[0].flight), d.pieces)
    lt.forEach((t, j) => {
      const l = d.legs[j], fl = fmtFlight(l.flight)
      push("DEP", l.from, t.atd, fl, d.pieces)
      push("ARR", l.to, t.ata, fl, d.pieces)
      if (j < lt.length - 1) push("RCF", l.to, t.ata + 1.1 * H, fl, d.pieces)
      else { push("RCF", l.to, t.ata + 0.6 * H, fl, d.pieces); push("NFD", l.to, t.ata + 1.2 * H, fl, d.pieces) }
    })
    events.sort((a, b) => (a.time! < b.time! ? -1 : 1))
    for (const ev of events) ticker.push({ code: ev.code, awb: d.awb, flight: ev.flight, place: ev.place, time: ev.time! })

    flights.push({
      id: `${d.awb}:${legIndex}`,
      awb: d.awb,
      hawbs: d.hawbs,
      airline: { iata: al.iata, icao: al.icao, name: al.name },
      flight: fmtFlight(leg.flight),
      callsign: leg.mode === "air" ? `${al.icao}${leg.flight.replace(/^[A-Z0-9]{2}/, "")}` : null,
      from: leg.from,
      to: leg.to,
      route: [d.legs[0].from, ...d.legs.map((l) => l.to)],
      legs: legsSum,
      legIndex,
      phase,
      std: iso(abs(T.std)),
      atd,
      sta: iso(abs(T.sta)),
      ata,
      position,
      progress: +progress.toFixed(4),
      totalKm: Math.round(T.km),
      remainingKm: phase === "airborne" || (phase === "ground" && progress > 0) ? +(T.km * (1 - progress)).toFixed(1) : null,
      eta: { airline: iso(airlineEta), computed: computed ? iso(computed) : null, best: iso(computed ?? airlineEta) },
      finalEta: iso(finalEta),
      erpEta,
      delayed,
      delayMin: d.lateMin,
      cargo: { pieces: d.pieces, chargeableKg: d.chargeableKg, grossKg: d.grossKg, consignee: d.consignee },
      lastEvent: events.length ? events[events.length - 1] : null,
      provider: al.provider,
      status,
      deliveredAt: null,
    })
  })

  // --- recently delivered MAWBs (last 14 days): faded markers at the destination ---
  DELIVERED.forEach((d) => {
    const al = AL[d.airline]
    // anchored to whole days so they stay put between polls; delivered 1-3 days ago
    const dayStart = Math.floor(nowMs / (24 * H)) * 24 * H
    const dlv = dayStart - d.daysAgo * 24 * H + d.hourUtc * H
    let t = dlv - 6 * H
    const legT = [...d.legs].reverse().map((l) => {
      const km = distKm(AP[l.from], AP[l.to])
      const dur = l.mode === "truck" ? (km / 65 + 1) * H : (km / 830 + 0.45) * H
      const ata = t, atd = t - dur
      t = atd - 3.2 * H
      return { l, atd, ata, km }
    }).reverse()
    const last = legT[legT.length - 1]
    const events: AirEvent[] = []
    legT.forEach(({ l, atd, ata }) => {
      const fl = fmtFlight(l.flight)
      events.push({ code: "DEP", place: l.from, time: iso(atd), flight: fl, pieces: d.pieces }, { code: "ARR", place: l.to, time: iso(ata), flight: fl, pieces: d.pieces })
    })
    events.push({ code: "NFD", place: last.l.to, time: iso(last.ata + 2 * H), flight: null, pieces: d.pieces }, { code: "DLV", place: last.l.to, time: iso(dlv), flight: null, pieces: d.pieces })
    d.legs.forEach((l) => { used.add(l.from); used.add(l.to) })
    flights.push({
      id: `${d.awb}:${d.legs.length - 1}`,
      awb: d.awb,
      hawbs: d.hawbs,
      airline: { iata: al.iata, icao: al.icao, name: al.name },
      flight: fmtFlight(last.l.flight),
      callsign: null,
      from: last.l.from,
      to: last.l.to,
      route: [d.legs[0].from, ...d.legs.map((l) => l.to)],
      legs: d.legs.map((l) => ({ from: l.from, to: l.to, flight: fmtFlight(l.flight), mode: l.mode, state: "done" as const })),
      legIndex: d.legs.length - 1,
      phase: "delivered",
      std: iso(last.atd), atd: iso(last.atd), sta: iso(last.ata), ata: iso(last.ata),
      position: null,
      progress: 1,
      totalKm: Math.round(last.km),
      remainingKm: null,
      eta: { airline: iso(last.ata), computed: null, best: iso(last.ata) },
      finalEta: iso(last.ata),
      erpEta: iso(last.ata).slice(0, 10),
      delayed: false,
      delayMin: 0,
      cargo: { pieces: d.pieces, chargeableKg: d.chargeableKg, grossKg: d.grossKg, consignee: d.consignee },
      lastEvent: events[events.length - 1],
      provider: al.provider,
      status: "DELIVERED",
      deliveredAt: iso(dlv),
    })
  })

  ticker.sort((a, b) => (a.time < b.time ? 1 : -1))
  const airports: Record<string, Airport> = {}
  used.forEach((k) => { airports[k] = AP[k] })
  const airborne = flights.filter((f) => f.phase === "airborne")
  const active = flights.filter((f) => f.phase !== "delivered")
  return {
    generatedAt: now.toISOString(),
    stats: {
      active: active.length,
      airborne: airborne.length,
      landingSoon: airborne.filter((f) => f.eta.best && Date.parse(f.eta.best) - nowMs < 4 * H).length,
      delayed: active.filter((f) => f.delayed).length,
      delivered: flights.length - active.length,
    },
    flights,
    airports,
    ticker: ticker.slice(0, 24),
    providers: PROVIDERS,
    attribution: "Positions: adsb.lol (ODbL)",
  }
}
