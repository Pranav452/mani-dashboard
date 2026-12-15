// ---------------------------------------------------------------------------
// Air live tracking: ERP shipments + cached airline snapshots + live ADS-B positions → API payloads.
// Never calls an airline per page view: airline data is served from the MSSQL cache and refreshed
// lazily (stale-while-revalidate) after the response via next/server `after()`.
//   TTL: delivered = never; in transit 2 h (45 min when a leg departs/arrives within ±3 h); failures 30 min.
// ---------------------------------------------------------------------------
import { getAirport } from "./airports"
import { readAirCache, writeAirTrack, markAirFailure, type AirCacheEntry } from "./cache"
import { airlineByIata, airlineInfo, erpTrack, loadAirShipments, type ErpAirShipment } from "./erp"
import { bearingDeg, distanceKm, distanceToRouteKm, interpolate, progressAlong } from "./geo"
import { positionFor, POSITION_ATTRIBUTION, type BBox } from "./positions"
import { providerForAwb } from "./providers"
import {
  ProviderBlockedError, type AirEvent, type AirLeg, type AirTrack, type Airport, type AwbFile, type LegSummary,
  type LiveFlight, type LiveMapPayload, type Milestone, type Position, type ProviderHealth, type TickerEvent,
} from "./types"

const H = 3600_000, MIN = 60_000
const TTL_OK = 2 * H, TTL_SOON = 45 * MIN, TTL_FAIL = 30 * MIN, BLOCK_MS = 60 * MIN
const MAX_REFRESH_PER_REQUEST = 20

const blockedUntil = new Map<string, number>() // provider name → ms
const refreshing = new Set<string>()

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN)

// ----------------------------- refresh -------------------------------------
function soonActivity(t: AirTrack | null, now: number): boolean {
  return !!t?.legs.some((l) =>
    (!l.atd && Math.abs(ms(l.std) - now) < 3 * H) || (l.atd && !l.ata && Math.abs(ms(l.sta) - now) < 3 * H))
}

export function isStale(e: AirCacheEntry | undefined, now = Date.now()): boolean {
  if (!e) return true
  if (!e.ok) return now - e.checkedAt > TTL_FAIL
  if (e.track?.status === "DELIVERED") return false
  return now - e.checkedAt > (soonActivity(e.track, now) ? TTL_SOON : TTL_OK)
}

/** Refresh airline snapshots (batched per provider). Safe to call from after(); never throws. */
export async function refreshAwbs(awbs: string[]): Promise<void> {
  const now = Date.now()
  const todo = [...new Set(awbs)].filter((a) => !refreshing.has(a)).slice(0, MAX_REFRESH_PER_REQUEST)
  const groups = new Map<string, { p: NonNullable<ReturnType<typeof providerForAwb>>; awbs: string[] }>()
  for (const awb of todo) {
    const p = providerForAwb(awb)
    if (!p || (blockedUntil.get(p.name) ?? 0) > now) continue
    if (!groups.has(p.name)) groups.set(p.name, { p, awbs: [] })
    groups.get(p.name)!.awbs.push(awb)
    refreshing.add(awb)
  }
  await Promise.all([...groups.values()].map(async ({ p, awbs: list }) => {
    try {
      for (let i = 0; i < list.length; i += p.batchSize) {
        const chunk = list.slice(i, i + p.batchSize)
        try {
          const res = await p.track(chunk)
          for (const awb of chunk) {
            const t = res.get(awb)
            if (t?.ok) await writeAirTrack(t)
            else await markAirFailure(awb, p.name, t?.error ?? "Not found at airline")
          }
        } catch (e) {
          if (e instanceof ProviderBlockedError) {
            blockedUntil.set(p.name, Date.now() + BLOCK_MS)
            console.warn(`[air] ${e.message}; provider paused 60 min`)
            for (const awb of list.slice(i)) await markAirFailure(awb, p.name, "Airline site temporarily unavailable")
            return
          }
          console.warn(`[air] ${p.name} lookup failed:`, (e as Error).message)
          for (const awb of chunk) await markAirFailure(awb, p.name, "Airline lookup failed")
        }
      }
    } finally {
      for (const a of list) refreshing.delete(a)
    }
  }))
}

// ------------------------------ tracks -------------------------------------
interface Resolved { ship: ErpAirShipment; track: AirTrack; state: ProviderHealth["state"]; provider: string; fetchedAt: string | null }

function resolveTrack(ship: ErpAirShipment, e: AirCacheEntry | undefined): Resolved {
  const p = providerForAwb(ship.awb)
  const good = e?.track && e.track.ok && e.track.legs.length > 0 ? e.track : null
  if (good) {
    const blocked = p ? (blockedUntil.get(p.name) ?? 0) > Date.now() : false
    return { ship, track: good, state: e!.ok && !blocked ? "ok" : "degraded", provider: good.provider, fetchedAt: good.fetchedAt }
  }
  return { ship, track: erpTrack(ship), state: p ? "degraded" : "fallback", provider: p ? `${p.name} → ERP` : "ERP", fetchedAt: null }
}

/** Load cache for shipments; list the stale ones (caller schedules refreshAwbs(stale) via after()). */
export async function resolveAll(ships: ErpAirShipment[]): Promise<{ resolved: Resolved[]; stale: string[] }> {
  const cache = await readAirCache(ships.map((s) => s.awb))
  const now = Date.now()
  const stale = ships.filter((s) => providerForAwb(s.awb) && isStale(cache.get(s.awb), now)).map((s) => s.awb)
  return { resolved: ships.map((s) => resolveTrack(s, cache.get(s.awb))), stale }
}

// ---------------------------- live flight ----------------------------------
const FALLBACK_ICAO: Record<string, string> = { TK: "THY", SV: "SVA", QR: "QTR", EK: "UAE", EY: "ETD", AI: "AIC", CI: "CAL", LH: "DLH", AF: "AFR", KL: "KLM", "7L": "AZG" }

/** ICAO callsign candidates for a flight: unpadded first ("SVA127"), then zero-padded forms some
 *  airlines broadcast ("QTR037" for QR37). Letter-suffixed numbers are trucks → none. */
async function callsignsFor(flight: string | null): Promise<string[]> {
  if (!flight) return []
  const m = flight.match(/^([A-Z0-9]{2})(\d{1,4})$/)
  if (!m) return []
  const [, carrier, digits] = m
  let icao = (await airlineByIata(carrier))?.icao ?? FALLBACK_ICAO[carrier] ?? null
  if (carrier === "LH") icao = digits.startsWith("8") ? "GEC" : "DLH" // LH freighters fly as GEC
  if (!icao) return []
  return [...new Set([digits, digits.padStart(3, "0"), digits.padStart(4, "0")].map((d) => `${icao}${d}`))]
}

const displayFlight = (f: string | null) => (f ? f.replace(/^([A-Z0-9]{2})(\d)/, "$1 $2") : null)

function boxFor(a: Airport, b: Airport): BBox {
  return { lamin: Math.min(a.lat, b.lat) - 6, lamax: Math.max(a.lat, b.lat) + 6, lomin: Math.min(a.lon, b.lon) - 8, lomax: Math.max(a.lon, b.lon) + 8 }
}

/** Index of the leg the shipment is on now (or will be next); -1 = nothing to show. */
function currentLegIndex(track: AirTrack, now: number): number {
  const legs = track.legs
  if (!legs.length) return -1
  if (track.provider === "ERP") {
    // ERP legs carry dates only: a leg dated before today counts as flown.
    const today = new Date(now).toISOString().slice(0, 10)
    const i = legs.findIndex((l) => !l.ata && (!l.std || l.std.slice(0, 10) >= today))
    return i < 0 ? legs.length - 1 : i
  }
  const airborne = legs.findIndex((l) => l.atd && !l.ata)
  if (airborne >= 0) return airborne
  const next = legs.findIndex((l) => !l.ata && !l.atd)
  return next >= 0 ? next : legs.length - 1
}

function stripShared<T extends { pieces: number | null }>(x: T, shared: boolean): T {
  return shared ? { ...x, pieces: null, ...("kg" in x ? { kg: null } : {}) } : x
}

export async function buildLiveFlight(r: Resolved, now = Date.now()): Promise<LiveFlight | null> {
  const { ship, track } = r
  if (track.status === "DELIVERED" || ship.delivery) return null
  const idx = currentLegIndex(track, now)
  if (idx < 0) return null
  const leg = track.legs[idx]
  const A = getAirport(leg.from), B = getAirport(leg.to)
  if (!A || !B) return null
  const isErp = track.provider === "ERP"
  const totalKm = Math.round(distanceKm(A, B))
  const callsigns = leg.mode === "air" ? await callsignsFor(leg.flight) : []
  let callsign = callsigns[0] ?? null
  const std = ms(leg.std), sta = ms(leg.sta), atd = ms(leg.atd)

  // Should we look for a live fix? Departed and not arrived, or within the departure window.
  const today = new Date(now).toISOString().slice(0, 10)
  const window = isErp
    ? (leg.std?.slice(0, 10) ?? "") >= new Date(now - 24 * H).toISOString().slice(0, 10) && (leg.std?.slice(0, 10) ?? "9") <= today
    : (!!leg.atd && !leg.ata && (Number.isNaN(sta) || now < sta + 3 * H)) || (!leg.atd && !Number.isNaN(std) && now > std - 45 * MIN && now < (Number.isNaN(sta) ? std + 18 * H : sta + 2 * H))
  let position: Position | null = null
  if (callsigns.length && window) {
    for (const cs of callsigns) {
      const fix = await positionFor(cs, cs === callsigns[0] ? boxFor(A, B) : undefined)
      // Flight numbers repeat daily: only accept an airborne fix that sits on this leg's route.
      if (fix && (fix.altFt ?? 0) > 500 && (fix.gsKt ?? 200) > 60 && distanceToRouteKm(fix, A, B) < 450) { position = fix; callsign = cs; break }
    }
  }

  let phase: LiveFlight["phase"]
  if (leg.ata) phase = "landed"
  else if (position) phase = "airborne"
  else if (leg.mode === "truck") phase = "ground"
  else if (leg.atd && !isErp && !Number.isNaN(atd) && !Number.isNaN(sta) && now < sta + 30 * MIN) {
    // Departed per airline, no ADS-B fix (oceanic/no coverage): estimate along the great circle by time.
    phase = "airborne"
    const f = Math.min(0.995, Math.max(0.005, (now - atd) / (sta - atd)))
    const p = interpolate(A, B, f), ahead = interpolate(A, B, Math.min(1, f + 0.01))
    position = { lat: p.lat, lon: p.lon, altFt: null, gsKt: null, track: Math.round(bearingDeg(p, ahead)), reg: null, type: null, source: "estimated", at: new Date(now).toISOString() }
  } else if (leg.atd && !isErp) phase = "landed" // arrival message pending
  else phase = idx > 0 ? "ground" : "scheduled"

  const progress = position ? progressAlong(position, A, B) : phase === "landed" ? 1
    : leg.mode === "truck" && !Number.isNaN(atd) && !Number.isNaN(sta) ? Math.min(1, Math.max(0, (now - atd) / (sta - atd))) : 0
  const remainingKm = position ? Math.round(distanceKm(position, B)) : phase === "landed" ? 0 : null

  const airlineEta = leg.ata ? null : leg.sta
  let computed: string | null = null
  if (position && position.source !== "estimated" && (position.gsKt ?? 0) > 100 && remainingKm != null) {
    computed = new Date(now + (remainingKm / (position.gsKt! * 1.852)) * H + 20 * MIN).toISOString()
  }
  const best = leg.ata ?? computed ?? airlineEta
  let delayMin: number | null = null
  if (!isErp) {
    if (computed && !Number.isNaN(sta)) delayMin = Math.round((ms(computed) - sta) / MIN)
    else if (leg.ata && !Number.isNaN(sta)) delayMin = Math.round((ms(leg.ata) - sta) / MIN)
    else if (leg.atd && !Number.isNaN(std)) delayMin = Math.round((atd - std) / MIN)
  }
  const last = track.legs[track.legs.length - 1]
  const finalEta = idx === track.legs.length - 1 ? best : isErp ? null : last.ata ?? last.sta
  const delayed = (!!finalEta && !!ship.erpEta && finalEta.slice(0, 10) > ship.erpEta) || (delayMin ?? 0) > 60

  const info = await airlineInfo(ship.awb.slice(0, 3))
  const lastEvent = [...track.events].reverse().find((e) => !e.planned && e.time) ?? null
  const legs: LegSummary[] = track.legs.map((l, i) => ({
    from: l.from, to: l.to, flight: displayFlight(l.flight), mode: l.mode,
    state: i < idx || l.ata ? "done" : i === idx ? "active" : "next",
  }))
  const own = ship.hawbs
  const sum = (k: "pieces" | "chargeableKg" | "grossKg") => (own.some((h) => h[k] != null) ? own.reduce((s, h) => s + (h[k] ?? 0), 0) : null)
  return {
    id: `${ship.awb}:${idx}`, awb: ship.awb, hawbs: own.map((h) => h.hawb),
    airline: { iata: info.iata, icao: info.icao, name: info.name ?? ship.airlineName },
    flight: displayFlight(leg.flight), callsign, from: leg.from, to: leg.to,
    route: routeOf(track), legs, legIndex: idx, phase,
    std: leg.std, atd: leg.atd, sta: leg.sta, ata: leg.ata, position,
    progress, totalKm, remainingKm,
    eta: { airline: airlineEta, computed, best }, finalEta, erpEta: ship.erpEta, delayed, delayMin,
    cargo: { pieces: sum("pieces"), chargeableKg: sum("chargeableKg"), grossKg: sum("grossKg"), consignee: ship.consignee },
    lastEvent: lastEvent ? stripShared(lastEvent, ship.shared) : null,
    provider: r.provider, status: track.status,
  }
}

function routeOf(t: AirTrack): string[] {
  const out: string[] = []
  for (const l of t.legs) {
    if (out[out.length - 1] !== l.from) out.push(l.from)
    if (out[out.length - 1] !== l.to) out.push(l.to)
  }
  // Parallel split legs (A→B twice) would duplicate nodes: keep first occurrence order.
  return out.filter((c, i) => out.indexOf(c) === i)
}

function airportsFor(codes: Iterable<string>): Record<string, Airport> {
  const out: Record<string, Airport> = {}
  for (const c of codes) { const a = getAirport(c); if (a) out[c] = a }
  return out
}

function providerHealth(rs: Resolved[]): ProviderHealth[] {
  const m = new Map<string, ProviderHealth>()
  for (const r of rs) {
    const name = providerForAwb(r.ship.awb)?.name ?? "ERP"
    const prev = m.get(name)
    const rank = { ok: 0, fallback: 1, degraded: 2 } as const
    if (!prev || rank[r.state] > rank[prev.state]) m.set(name, { name, state: r.state, ...(r.state !== "ok" ? { detail: r.provider } : {}) })
  }
  return [...m.values()]
}

const CARGO_IQ = new Set(["BKD", "RCS", "MAN", "DEP", "ARR", "RCF", "NFD", "AWD", "DLV", "TFD", "RCT"])

export async function liveMapPayload(cmpid: string | number): Promise<{ payload: LiveMapPayload; stale: string[] }> {
  const ships = await loadAirShipments(cmpid, { limit: 80 })
  const { resolved, stale } = await resolveAll(ships)
  const now = Date.now()
  // Positions: limited parallelism (cache makes repeats free).
  const flights: LiveFlight[] = []
  for (let i = 0; i < resolved.length; i += 8) {
    const part = await Promise.all(resolved.slice(i, i + 8).map((r) => buildLiveFlight(r, now).catch((e) => { console.warn("[air] flight build failed", r.ship.awb, e); return null })))
    for (const f of part) if (f) flights.push(f)
  }
  const ticker: TickerEvent[] = resolved
    .flatMap((r) => r.track.events.filter((e) => !e.planned && e.time && CARGO_IQ.has(e.code) && ms(e.time) <= now + 5 * MIN)
      .map((e) => ({ code: e.code, awb: r.ship.awb, flight: displayFlight(e.flight), place: e.place, time: e.time! })))
    .sort((a, b) => ms(b.time) - ms(a.time)).slice(0, 24)
  const codes = new Set<string>()
  for (const f of flights) for (const c of f.route) codes.add(c)
  for (const e of ticker) if (e.place) codes.add(e.place)
  const soon = (f: LiveFlight) => f.phase === "airborne" && !!f.eta.best && ms(f.eta.best) - now < 4 * H
  return {
    payload: {
      generatedAt: new Date(now).toISOString(),
      stats: { active: flights.length, airborne: flights.filter((f) => f.phase === "airborne").length, landingSoon: flights.filter(soon).length, delayed: flights.filter((f) => f.delayed).length },
      flights, airports: airportsFor(codes), ticker, providers: providerHealth(resolved), attribution: POSITION_ATTRIBUTION,
    },
    stale,
  }
}

// ------------------------------ AWB file -----------------------------------
function milestonesOf(track: AirTrack): Milestone[] {
  const ev = track.events
  const done = (code: string, place?: string | null, flight?: string | null) =>
    ev.filter((e) => !e.planned && e.code === code && (!place || e.place === place) && (!flight || !e.flight || e.flight === flight))
      .sort((a, b) => ms(a.time) - ms(b.time))[0] ?? null
  const plan = (code: string, place?: string | null) => ev.find((e) => e.planned && e.code === code && (!place || e.place === place)) ?? null
  const lateOf = (actual: string | null, planned: string | null) =>
    actual && planned && !Number.isNaN(ms(actual)) && !Number.isNaN(ms(planned)) ? Math.round((ms(actual) - ms(planned)) / MIN) : null
  const origin = track.legs[0]?.from ?? track.origin
  const dest = track.legs[track.legs.length - 1]?.to ?? track.destination
  const out: Milestone[] = []
  const simple = (code: string, place: string | null, legIndex: number | null) => {
    const d = done(code, place), p = plan(code, place)
    if (!d && !p) return
    out.push({ code, place, time: d?.time ?? p?.time ?? null, flight: d?.flight ?? p?.flight ?? null, done: !!d, lateMin: d && p ? lateOf(d.time, p.time) : null, legIndex })
  }
  const bkd = ev.find((e) => e.code === "BKD")
  out.push({ code: "BKD", place: origin, time: bkd?.time ?? null, flight: bkd?.flight ?? track.legs[0]?.flight ?? null, done: !!bkd || track.legs.length > 0, lateMin: null, legIndex: null })
  simple("RCS", origin, 0)
  simple("MAN", origin, 0)
  // Parallel split legs (same pair) are shown once: the first.
  const seen = new Set<string>()
  track.legs.forEach((l, i) => {
    const k = `${l.from}-${l.to}`
    if (seen.has(k)) return
    seen.add(k)
    const dep = done("DEP", l.from, l.flight), arr = done("ARR", l.to, l.flight)
    const atd = l.atd ?? dep?.time ?? null, ata = l.ata ?? arr?.time ?? null
    out.push({ code: "DEP", place: l.from, time: atd ?? l.std, flight: l.flight, done: !!atd || !!ata, lateMin: lateOf(atd, l.std), legIndex: i })
    out.push({ code: "ARR", place: l.to, time: ata ?? l.sta, flight: l.flight, done: !!ata, lateMin: lateOf(ata, l.sta), legIndex: i })
  })
  for (const code of ["RCF", "NFD", "DLV"]) {
    const d = done(code, dest), p = plan(code, dest)
    out.push({ code, place: dest, time: d?.time ?? p?.time ?? null, flight: d?.flight ?? null, done: !!d || (code !== "DLV" && track.status === "DELIVERED"), lateMin: d && p ? lateOf(d.time, p.time) : null, legIndex: track.legs.length - 1 })
  }
  if (track.status === "DELIVERED") for (const m of out) m.done = m.done || !!m.time
  return out
}

/** AWB file for a MAWB or HAWB in the user's scope; null if not theirs. */
export async function awbFile(cmpid: string | number, number: string, opts: { awaitFresh?: boolean } = {}): Promise<{ file: AwbFile; stale: string[] } | null> {
  const ships = await loadAirShipments(cmpid, { awb: number, limit: 1 })
  const ship = ships[0]
  if (!ship) return null
  let { resolved, stale } = await resolveAll([ship])
  // First view of this AWB (nothing cached yet): fetch now, briefly, so the file shows real milestones.
  if (opts.awaitFresh && stale.length && resolved[0].track.provider === "ERP") {
    await Promise.race([refreshAwbs(stale), new Promise((r) => setTimeout(r, 15_000))])
    ;({ resolved, stale } = await resolveAll([ship]))
    stale = []
  }
  const r = resolved[0]
  const t = r.track
  const live = await buildLiveFlight(r).catch(() => null)
  const info = await airlineInfo(ship.awb.slice(0, 3))
  const h = ship.hawbs
  const tot = (k: "pieces" | "grossKg" | "chargeableKg" | "volumeCbm" | "volumetricKg") => Math.round(h.reduce((s, x) => s + (x[k] ?? 0), 0) * 100) / 100
  const legs = t.legs.map((l) => {
    const sta = ms(l.sta), std = ms(l.std)
    const delayMin = l.ata && !Number.isNaN(sta) ? Math.round((ms(l.ata) - sta) / MIN) : l.atd && !Number.isNaN(std) ? Math.round((ms(l.atd) - std) / MIN) : null
    return { ...stripShared(l, ship.shared), delayMin: t.provider === "ERP" ? null : delayMin }
  })
  const last = t.legs[t.legs.length - 1]
  const finalEta = live?.finalEta ?? (t.provider === "ERP" ? null : last?.ata ?? last?.sta ?? null)
  const route = routeOf(t)
  const file: AwbFile = {
    awb: ship.awb,
    airline: { iata: info.iata, icao: info.icao, name: info.name ?? ship.airlineName },
    status: t.status, statusText: t.statusText, provider: r.provider, providerState: r.state, fetchedAt: r.fetchedAt,
    route: route.length ? route : [ship.origin, ship.destination].filter((x): x is string => !!x),
    airports: airportsFor([...route, ship.origin ?? "", ship.destination ?? ""].filter(Boolean)),
    hawbs: h,
    totals: { pieces: tot("pieces"), grossKg: tot("grossKg"), chargeableKg: tot("chargeableKg"), volumeCbm: tot("volumeCbm"), volumetricKg: tot("volumetricKg") },
    shared: ship.shared,
    legs,
    milestones: milestonesOf(t),
    events: t.events.map((e) => stripShared(e, ship.shared)),
    erp: { consoleNo: ship.consoleNo, flight: displayFlight(ship.flight), etd: ship.flightDate, eta: ship.erpEta, origin: ship.origin, destination: ship.destination },
    finalEta,
    delayed: live?.delayed ?? (!!finalEta && !!ship.erpEta && finalEta.slice(0, 10) > ship.erpEta && t.status !== "DELIVERED"),
    live,
    attribution: POSITION_ATTRIBUTION,
  }
  return { file, stale }
}

export type { AirEvent, AirLeg }
