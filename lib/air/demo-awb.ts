// Deterministic synthetic AWB files + air list for the DEMO login and UI previews.
// Never real names: consignees are generic ("Demo Consignee 1"), AWBs are fake but carry a valid mod-7 check digit.
// Server-side helper (pulls airports.json) — do not import from client components.

import type {
  AirEvent, AirLeg, AirListPayload, AirListRow, AirListStatus, AirStatus, Airport, AwbFile, HawbLine, LegSummary, LiveFlight, Milestone,
} from "./types"
import { airportDistanceKm, getAirport } from "./airports"

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/** 3-digit prefix + 7-digit serial + mod-7 check digit, e.g. ("235", 4471882) -> "23544718822". */
export function awbWithCheck(prefix: string, serial7: number): string {
  const s = Math.abs(Math.trunc(serial7)) % 10_000_000
  return `${prefix}${String(s).padStart(7, "0")}${s % 7}`
}

/** The film's AWB (235-4471 8822): delivered BOM → IST → MXP, transfer 3h 45m, RCF +42 min, split truck leg. */
export const DEMO_FILM_AWB = awbWithCheck("235", 4471882)
/** Airborne on its second leg right now (has a `live` flight), shared console, running late. */
export const DEMO_LIVE_AWB = awbWithCheck("235", 5321602)

// ------------------------------ seeded rng ------------------------------
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length]
const between = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))

// ------------------------------ catalogue ------------------------------
interface AirlineDef { iata: string; icao: string; name: string; hub: string }
const AIRLINES: Record<string, AirlineDef> = {
  "235": { iata: "TK", icao: "THY", name: "Turkish Cargo", hub: "IST" },
  "065": { iata: "SV", icao: "SVA", name: "Saudia Cargo", hub: "JED" },
  "157": { iata: "QR", icao: "QTR", name: "Qatar Airways Cargo", hub: "DOH" },
  "176": { iata: "EK", icao: "UAE", name: "Emirates SkyCargo", hub: "DXB" },
}
const PREFIXES = ["235", "235", "235", "065", "157", "176"] as const
const ORIGINS = ["BOM", "DEL", "MAA", "BLR", "AMD", "HYD", "KHI"] as const
const DESTS = ["MXP", "CDG", "FRA", "AMS", "LIL", "BRU", "MAD", "LHR"] as const
const CONSIGNEES = Array.from({ length: 8 }, (_, i) => `Demo Consignee ${i + 1}`)

type Stage = "booked" | "received" | "airborne1" | "transfer" | "airborne2" | "arrived" | "delivered"

interface Scenario {
  awb: string
  airline: AirlineDef
  origin: string
  hub: string
  dest: string
  f1: string
  f2: string
  truck: string | null // flight of a parallel road-feeder leg hub -> dest (split shipment), if any
  truckPieces: number
  hawbs: HawbLine[]
  shared: boolean
  stage: Stage
  progress: number // within airborne stages
  late1: number // min, leg-1 arrival delay
  late2: number // min, leg-2 arrival delay
  rcfExtra: number // min, extra RCF delay after arrival
  consoleNo: string
}

function volKg(cbm: number) { return Math.round(cbm * 1_000_000 / 6000 * 10) / 10 }

function hawbLine(hawb: string, job: string, pieces: number, grossKg: number, cbm: number, consignee: string): HawbLine {
  const v = volKg(cbm)
  return { hawb, job, pieces, grossKg, volumeCbm: Math.round(cbm * 1000) / 1000, volumetricKg: v, chargeableKg: Math.max(grossKg, Math.round(v)), consignee }
}

function scenario(awb: string): Scenario {
  if (awb === DEMO_FILM_AWB) {
    // Film: 24 pcs 120×80×110 + 18 pcs 100×60×90 -> 5,844 kg volumetric vs 5,210 kg gross.
    return {
      awb, airline: AIRLINES["235"], origin: "BOM", hub: "IST", dest: "MXP", f1: "TK721", f2: "TK1873", truck: "TK6905W", truckPieces: 12,
      hawbs: [
        hawbLine("LKS 24-1187", "AE/24/1187", 14, 2190, 14 * 1.056, "Demo Consignee 1"),
        hawbLine("LKS 24-1188", "AE/24/1188", 10, 1560, 10 * 1.056, "Demo Consignee 1"),
        hawbLine("LKS 24-1189", "AE/24/1189", 18, 1460, 18 * 0.54, "Demo Consignee 2"),
      ],
      shared: false, stage: "delivered", progress: 1, late1: 0, late2: 0, rcfExtra: 42, consoleNo: "AEC/24/0412",
    }
  }
  const r = rng(hash(awb))
  const prefix = AIRLINES[awb.slice(0, 3)] ? awb.slice(0, 3) : "235"
  const airline = AIRLINES[prefix]
  const live = awb === DEMO_LIVE_AWB
  const origin = live ? "DEL" : pick(r, ORIGINS)
  const dest = live ? "CDG" : pick(r, DESTS)
  const nH = live ? 2 : between(r, 1, 3)
  const hawbs: HawbLine[] = []
  for (let i = 0; i < nH; i++) {
    const n = between(r, 1000, 9899)
    const pcs = between(r, 4, 28)
    const cbmPc = 0.18 + r() * 0.9
    const kgPc = 40 + Math.floor(r() * 120)
    hawbs.push(hawbLine(`LKS 24-${n}`, `AE/24/${n}`, pcs, pcs * kgPc, pcs * cbmPc, pick(r, CONSIGNEES)))
  }
  const stages: Stage[] = ["delivered", "delivered", "delivered", "arrived", "airborne2", "transfer", "airborne1", "received", "booked"]
  const totalPcs = hawbs.reduce((s, h) => s + (h.pieces ?? 0), 0)
  const truck = !live && r() < 0.3 && totalPcs > 6
  return {
    awb, airline, origin, hub: airline.hub, dest,
    f1: `${airline.iata}${between(r, 200, 799)}`,
    f2: `${airline.iata}${between(r, 1000, 1999)}`,
    truck: truck ? `${airline.iata}${between(r, 6000, 6999)}W` : null,
    truckPieces: truck ? Math.max(1, Math.floor(totalPcs / 3)) : 0,
    hawbs,
    shared: live ? true : r() < 0.35,
    stage: live ? "airborne2" : pick(r, stages),
    progress: live ? 0.58 : 0.2 + r() * 0.6,
    late1: live ? 26 : pick(r, [0, 0, 0, 5, -10, 22]),
    late2: live ? 34 : pick(r, [0, 0, -5, 8, 40]),
    rcfExtra: pick(r, [0, 0, 0, 42, 10]),
    consoleNo: `AEC/24/${String(between(r, 100, 999)).padStart(4, "0")}`,
  }
}

// ------------------------------ geometry ------------------------------
const rad = Math.PI / 180
function flightMin(a: string, b: string): number {
  const km = airportDistanceKm(a, b) ?? 3000
  return Math.round((km / 820 * 60 + 35) / 5) * 5
}
function gcPoint(a: Airport, b: Airport, f: number) {
  const p1 = a.lat * rad, l1 = a.lon * rad, p2 = b.lat * rad, l2 = b.lon * rad
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2))
  if (d < 1e-9) return { lat: a.lat, lon: a.lon, track: 0 }
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d)
  const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2)
  const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2)
  const z = A * Math.sin(p1) + B * Math.sin(p2)
  const lat = Math.atan2(z, Math.hypot(x, y)), lon = Math.atan2(y, x)
  const brg = Math.atan2(Math.sin(l2 - lon) * Math.cos(p2), Math.cos(lat) * Math.sin(p2) - Math.sin(lat) * Math.cos(p2) * Math.cos(l2 - lon))
  return { lat: lat / rad, lon: lon / rad, track: Math.round(((brg / rad) + 360) % 360) }
}

const iso = (t: number) => new Date(t).toISOString()
const ymd = (t: number) => iso(t).slice(0, 10)
const disp = (f: string | null) => (f ? f.replace(/^([A-Z0-9]{2}[A-Z]?)(\d.*)$/, "$1 $2") : null)
const round5 = (t: number) => Math.round(t / (5 * MIN)) * 5 * MIN

// ------------------------------ timeline ------------------------------
interface Point { code: string; place: string; sched: number; act: number; flight: string | null; pieces: number | null; node: boolean; legIndex: number | null }

function build(sc: Scenario, now: number) {
  const f1 = flightMin(sc.origin, sc.hub), f2 = flightMin(sc.hub, sc.dest)
  const transfer = 225 // 3h 45m
  const ageFor: Record<Stage, number> = {
    booked: -20 * 60,
    received: -6 * 60,
    airborne1: f1 * sc.progress,
    transfer: f1 + sc.late1 + transfer * 0.5,
    airborne2: f1 + transfer + f2 * sc.progress,
    arrived: f1 + transfer + f2 + sc.late2 + 60,
    delivered: 0,
  }
  let T: number
  if (sc.stage === "delivered") {
    const days = sc.awb === DEMO_FILM_AWB ? 9 : 4 + (hash(sc.awb) % 40)
    T = Math.floor((now - days * DAY) / DAY) * DAY + 25 * MIN // 00:25 UTC (05:55 BOM)
  } else {
    T = round5(now - ageFor[sc.stage] * MIN)
  }
  const m = (x: number) => T + x * MIN
  const schedArr1 = m(f1), actArr1 = schedArr1 + sc.late1 * MIN
  const schedDep2 = schedArr1 + transfer * MIN, actDep2 = Math.max(schedDep2, actArr1 + 90 * MIN)
  const schedArr2 = schedDep2 + f2 * MIN, actArr2 = actDep2 + (f2 + sc.late2) * MIN
  const rcfSched = schedArr2 + 105 * MIN, rcfAct = actArr2 + (105 + sc.rcfExtra) * MIN
  const nfdSched = rcfSched + 60 * MIN, nfdAct = rcfAct + 18 * MIN
  let dlvSched = nfdSched + 16 * HOUR, dlvAct = nfdAct + (15 * 60 + 20) * MIN
  const total = sc.hawbs.reduce((s, h) => s + (h.pieces ?? 0), 0)
  const airPcs = total - sc.truckPieces
  let truck: { std: number; sta: number; ata: number } | null = null
  if (sc.truck) {
    const km = airportDistanceKm(sc.hub, sc.dest) ?? 1500
    const std = actArr1 + 4 * HOUR
    const sta = round5(std + (km / 55) * HOUR)
    const ata = sta - 50 * MIN
    truck = { std, sta, ata }
    dlvSched = Math.max(dlvSched, sta + 3 * HOUR)
    dlvAct = Math.max(dlvAct, ata + 130 * MIN)
  }
  const pts: Point[] = [
    { code: "BKD", place: sc.origin, sched: m(-(44 * 60 + 41)), act: m(-(44 * 60 + 41)), flight: sc.f1, pieces: total, node: true, legIndex: 0 },
    { code: "RCS", place: sc.origin, sched: m(-(11 * 60 + 15)), act: m(-(11 * 60 + 15)), flight: sc.f1, pieces: total, node: true, legIndex: 0 },
    { code: "MAN", place: sc.origin, sched: m(-(4 * 60 + 45)), act: m(-(4 * 60 + 45)), flight: sc.f1, pieces: total, node: true, legIndex: 0 },
    { code: "DEP", place: sc.origin, sched: T, act: T, flight: sc.f1, pieces: total, node: true, legIndex: 0 },
    { code: "ARR", place: sc.hub, sched: schedArr1, act: actArr1, flight: sc.f1, pieces: total, node: true, legIndex: 0 },
    { code: "RCF", place: sc.hub, sched: schedArr1 + 60 * MIN, act: actArr1 + 55 * MIN, flight: sc.f1, pieces: total, node: false, legIndex: 0 },
    { code: "MAN", place: sc.hub, sched: schedDep2 - 120 * MIN, act: actDep2 - 120 * MIN, flight: sc.f2, pieces: airPcs, node: false, legIndex: 1 },
    { code: "DEP", place: sc.hub, sched: schedDep2, act: actDep2, flight: sc.f2, pieces: airPcs, node: true, legIndex: 1 },
    { code: "ARR", place: sc.dest, sched: schedArr2, act: actArr2, flight: sc.f2, pieces: airPcs, node: true, legIndex: 1 },
    { code: "RCF", place: sc.dest, sched: rcfSched, act: rcfAct, flight: sc.f2, pieces: airPcs, node: true, legIndex: 1 },
    { code: "NFD", place: sc.dest, sched: nfdSched, act: nfdAct, flight: sc.f2, pieces: airPcs, node: true, legIndex: 1 },
    { code: "AWD", place: sc.dest, sched: nfdSched + 30 * MIN, act: nfdAct + 25 * MIN, flight: null, pieces: airPcs, node: false, legIndex: null },
    { code: "DLV", place: sc.dest, sched: dlvSched, act: dlvAct, flight: null, pieces: total, node: true, legIndex: null },
  ]
  if (truck && sc.truck) {
    pts.push(
      { code: "DEP", place: sc.hub, sched: truck.std, act: truck.std, flight: sc.truck, pieces: sc.truckPieces, node: false, legIndex: 2 },
      { code: "ARR", place: sc.dest, sched: truck.sta, act: truck.ata, flight: sc.truck, pieces: sc.truckPieces, node: false, legIndex: 2 },
    )
  }
  return { T, f1, f2, schedArr1, actArr1, schedDep2, actDep2, schedArr2, actArr2, truck, pts: pts.sort((a, b) => a.act - b.act), total, airPcs }
}

const STATUS_TEXT: Record<AirStatus, string> = {
  BOOKED: "Booked", RECEIVED: "Received from shipper", DEPARTED: "Departed", IN_TRANSIT: "In Transit",
  ARRIVED: "Arrived", DELIVERED: "Delivered", UNKNOWN: "Unknown",
}

function statusOf(done: (code: string, place: string) => boolean, sc: Scenario): AirStatus {
  if (done("DLV", sc.dest)) return "DELIVERED"
  if (done("ARR", sc.dest)) return "ARRIVED"
  if (done("ARR", sc.hub)) return "IN_TRANSIT"
  if (done("DEP", sc.origin)) return "DEPARTED"
  if (done("RCS", sc.origin)) return "RECEIVED"
  return "BOOKED"
}

/** Synthetic AWB file. Same AWB + same `now` -> same output. */
export function demoAwbFile(awb: string = DEMO_FILM_AWB, now: Date = new Date()): AwbFile {
  const clean = String(awb).replace(/\D/g, "")
  const sc = scenario(/^\d{11}$/.test(clean) ? clean : DEMO_FILM_AWB)
  const nowMs = now.getTime()
  const b = build(sc, nowMs)
  const isDone = (t: number) => t <= nowMs
  const done = (code: string, place: string) => b.pts.some(p => p.code === code && p.place === place && isDone(p.act))

  const status = statusOf(done, sc)
  const airports: Record<string, Airport> = {}
  for (const c of [sc.origin, sc.hub, sc.dest]) { const a = getAirport(c); if (a) airports[c] = a }

  const legs: AwbFile["legs"] = []
  const leg = (flight: string, from: string, to: string, std: number, atd: number, sta: number, ata: number, pieces: number, mode: AirLeg["mode"]) => {
    const departed = isDone(atd), arrived = isDone(ata)
    const kgShare = Math.round(sc.hawbs.reduce((s, h) => s + (h.grossKg ?? 0), 0) * pieces / Math.max(1, b.total))
    const delay = Math.round((ata - sta) / MIN)
    legs.push({
      flight, from, to, mode, pieces, kg: kgShare,
      std: iso(std), atd: departed ? iso(atd) : null,
      sta: iso(departed ? ata : sta), ata: arrived ? iso(ata) : null,
      delayMin: departed ? delay : null,
    })
  }
  leg(sc.f1, sc.origin, sc.hub, b.T, b.T, b.schedArr1, b.actArr1, b.total, "air")
  leg(sc.f2, sc.hub, sc.dest, b.schedDep2, b.actDep2, b.schedArr2, b.actArr2, b.airPcs, "air")
  if (b.truck && sc.truck) leg(sc.truck, sc.hub, sc.dest, b.truck.std, b.truck.std, b.truck.sta, b.truck.ata, sc.truckPieces, "truck")

  const milestones: Milestone[] = b.pts.filter(p => p.node).map(p => {
    const d = isDone(p.act)
    return {
      code: p.code, place: p.place, flight: p.flight, done: d, legIndex: p.legIndex,
      time: iso(d ? p.act : Math.max(p.sched, p.act)),
      lateMin: d ? Math.round((p.act - p.sched) / MIN) : null,
    }
  })
  // nodes in Cargo-iQ order (actual-time sort can put a late leg-1 ARR after the planned DEP of leg 2)
  const ORDER = ["BKD", "RCS", "MAN", "DEP", "ARR", "DEP2", "ARR2", "RCF", "NFD", "DLV"]
  const key = (x: Milestone) => (x.code === "DEP" && x.place === sc.hub ? "DEP2" : x.code === "ARR" && x.place === sc.dest ? "ARR2" : x.code)
  milestones.sort((a, b2) => ORDER.indexOf(key(a)) - ORDER.indexOf(key(b2)))

  const events: AirEvent[] = b.pts.map(p => {
    const d = isDone(p.act)
    return { code: p.code, place: p.place, time: iso(d ? p.act : Math.max(p.sched, p.act)), flight: p.flight, pieces: sc.shared ? null : p.pieces, ...(d ? {} : { planned: true }) }
  })

  const hw = sc.hawbs
  const totals = {
    pieces: hw.reduce((s, h) => s + (h.pieces ?? 0), 0),
    grossKg: hw.reduce((s, h) => s + (h.grossKg ?? 0), 0),
    volumeCbm: Math.round(hw.reduce((s, h) => s + (h.volumeCbm ?? 0), 0) * 1000) / 1000,
    volumetricKg: Math.round(hw.reduce((s, h) => s + (h.volumetricKg ?? 0), 0)),
    chargeableKg: 0,
  }
  totals.chargeableKg = Math.max(totals.grossKg, totals.volumetricKg)

  const finalEta = iso(b.actArr2)
  const curLeg = status === "DEPARTED" ? legs[0] : legs[1]
  const delayed = status !== "DELIVERED" && status !== "ARRIVED" && (curLeg?.delayMin ?? 0) > 15

  let live: LiveFlight | null = null
  if (sc.stage === "airborne1" || sc.stage === "airborne2") {
    const li = sc.stage === "airborne1" ? 0 : 1
    const L = legs[li]
    const from = getAirport(L.from), to = getAirport(L.to)
    const atd = Date.parse(L.atd ?? L.std ?? iso(nowMs)), eta = Date.parse(L.sta ?? iso(nowMs))
    const progress = Math.min(0.98, Math.max(0.02, (nowMs - atd) / Math.max(1, eta - atd)))
    const pos = from && to ? gcPoint(from, to, progress) : null
    const totalKm = Math.round(airportDistanceKm(L.from, L.to) ?? 0)
    const legsSum: LegSummary[] = legs.map((x, i) => ({ from: x.from, to: x.to, flight: x.flight, mode: x.mode, state: i < li ? "done" : i === li ? "active" : "next" }))
    const lastDone = [...events].reverse().find(e => !e.planned) ?? null
    live = {
      id: `${sc.awb}:${li}`, awb: sc.awb, hawbs: hw.map(h => h.hawb),
      airline: { iata: sc.airline.iata, icao: sc.airline.icao, name: sc.airline.name },
      flight: disp(L.flight), callsign: L.flight ? L.flight.replace(/^[A-Z0-9]{2}/, sc.airline.icao) : null,
      from: L.from, to: L.to, route: [sc.origin, sc.hub, sc.dest], legs: legsSum, legIndex: li, phase: "airborne",
      std: L.std, atd: L.atd, sta: L.sta, ata: null,
      position: pos ? { lat: pos.lat, lon: pos.lon, altFt: 36000 + (hash(sc.awb) % 4) * 1000, gsKt: 455 + (hash(sc.awb) % 50), track: pos.track, reg: "TC-LJO", type: "B77L", source: "estimated", at: iso(nowMs) } : null,
      progress, totalKm, remainingKm: Math.round(totalKm * (1 - progress)),
      eta: { airline: L.sta, computed: L.sta, best: L.sta }, finalEta, erpEta: ymd(b.schedArr2),
      delayed, delayMin: L.delayMin,
      cargo: { pieces: totals.pieces, chargeableKg: totals.chargeableKg, grossKg: totals.grossKg, consignee: hw[0]?.consignee ?? null },
      lastEvent: lastDone, provider: sc.airline.name, status, deliveredAt: null,
    }
  }

  return {
    awb: sc.awb,
    airline: { iata: sc.airline.iata, icao: sc.airline.icao, name: sc.airline.name },
    status, statusText: STATUS_TEXT[status],
    provider: sc.airline.name, providerState: "ok", fetchedAt: iso(nowMs - 4 * MIN),
    route: [sc.origin, sc.hub, sc.dest], airports,
    hawbs: hw, totals, shared: sc.shared, legs, milestones, events,
    erp: { consoleNo: sc.consoleNo, flight: disp(sc.f1), etd: ymd(b.T), eta: ymd(b.schedArr2), origin: sc.origin, destination: sc.dest },
    finalEta, delayed, live,
    attribution: live ? `Milestones: ${sc.airline.name} (Cargo-iQ) · Positions: estimated from schedule` : `Milestones: ${sc.airline.name} (Cargo-iQ)`,
  }
}

// ------------------------------ list ------------------------------
const LIST_SIZE = 57
let listAwbs: string[] | null = null
function allAwbs(): string[] {
  if (listAwbs) return listAwbs
  const r = rng(20241187)
  const out = [DEMO_LIVE_AWB, DEMO_FILM_AWB]
  while (out.length < LIST_SIZE) {
    const a = awbWithCheck(pick(r, PREFIXES), between(r, 1_000_000, 9_899_999))
    if (!out.includes(a)) out.push(a)
  }
  return (listAwbs = out)
}

export type DemoAirListFilter = "all" | "transit" | "delivered"

function demoRow(a: string, now: Date): AirListRow {
  const f = demoAwbFile(a, now)
  const delivered = f.status === "DELIVERED"
  const dlv = f.milestones.find(m => m.code === "DLV" && m.done)?.time ?? null
  const arr = f.legs[f.legs.length - 1]
  const cur = f.legs.find(l => l.atd && !l.ata) ?? f.legs.find(l => !l.atd) ?? arr
  const listStatus: AirListStatus = delivered ? "DELIVERED"
    : f.live?.phase === "airborne" ? "AIRBORNE"
    : f.status === "ARRIVED" ? "ARRIVED"
    : f.status === "BOOKED" || f.status === "RECEIVED" ? "BOOKED"
    : "IN_TRANSIT"
  const liveEta = f.finalEta
  const erpEtaEnd = f.erp.eta ? Date.parse(`${f.erp.eta}T23:59:59Z`) : NaN
  const late = cur?.delayMin ?? null
  const delayed = !delivered && ((liveEta != null && Number.isFinite(erpEtaEnd) && Date.parse(liveEta) > erpEtaEnd) || (late ?? 0) > 60 || f.delayed)
  return {
    awb: f.awb, hawbs: f.hawbs.map(h => h.hawb), consignee: f.hawbs[0]?.consignee ?? null, airline: f.airline.name,
    origin: f.route[0] ?? null, destination: f.route[f.route.length - 1] ?? null,
    flight: cur?.flight ? cur.flight.replace(/^([A-Z0-9]{2}[A-Z]?)(\d.*)$/, "$1 $2") : f.erp.flight,
    etd: f.erp.etd, eta: f.erp.eta, liveEta, delayMin: late, delayed,
    listStatus, status: f.status, statusText: f.statusText, delivered, deliveredAt: dlv,
    source: f.provider, checkedAt: f.fetchedAt, refreshing: false,
    onMap: !delivered ? listStatus !== "BOOKED" : dlv != null && now.getTime() - Date.parse(dlv) < 14 * DAY,
  }
}

/** Paginated synthetic air list (page is 1-based, 20 rows), same shape as GET /api/air/list. */
export function demoAirList(page: number, q?: string, filter: DemoAirListFilter = "all", now: Date = new Date()): AirListPayload {
  const pageSize = 20
  let rows = allAwbs().map(a => demoRow(a, now))
  const needle = (q ?? "").trim().toUpperCase().replace(/[\s-]/g, "")
  if (needle) {
    rows = rows.filter(r =>
      (/^\d+$/.test(needle) && r.awb.includes(needle)) ||
      r.hawbs.some(h => h.toUpperCase().replace(/[\s-]/g, "").includes(needle)) ||
      (r.flight ?? "").replace(/\s/g, "").toUpperCase().includes(needle) ||
      (r.consignee ?? "").toUpperCase().replace(/[\s-]/g, "").includes(needle),
    )
  }
  const counts = { all: rows.length, inTransit: rows.filter(r => !r.delivered).length, delivered: rows.filter(r => r.delivered).length }
  if (filter === "transit") rows = rows.filter(r => !r.delivered)
  else if (filter === "delivered") rows = rows.filter(r => r.delivered)
  // in transit first, then most recent
  rows.sort((a, b) => Number(a.delivered) - Number(b.delivered) || (b.etd ?? "").localeCompare(a.etd ?? "") || a.awb.localeCompare(b.awb))
  const total = rows.length
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages)
  return { rows: rows.slice((p - 1) * pageSize, p * pageSize), total, page: p, pageSize, counts, clients: [{ code: "DEMO", name: "Demo Client" }] }
}
