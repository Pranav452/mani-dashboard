// Live aircraft positions from free, keyless open ADS-B feeds (ODbL — the UI shows attribution).
// Order: adsb.lol → adsb.fi → OpenSky (bbox query, only when a route box is known).
// Results (including "not found") are cached in memory for 45 s per callsign so polling clients
// never fan out to the feeds; concurrent lookups for the same callsign share one request.
import type { Position } from "./types"

const TTL_MS = 45_000
const UA = "Mozilla/5.0 (compatible; dashboard-air-tracking/1.0)"
const cache = new Map<string, { at: number; pos: Position | null }>()
const inflight = new Map<string, Promise<Position | null>>()

interface AdsbAc {
  flight?: string; lat?: number; lon?: number; alt_baro?: number | string; alt_geom?: number
  gs?: number; track?: number; true_heading?: number; t?: string; r?: string; seen_pos?: number; seen?: number
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)

function fromAdsb(ac: AdsbAc | undefined, source: Position["source"], nowMs: number): Position | null {
  if (!ac || num(ac.lat) == null || num(ac.lon) == null) return null
  const onGround = ac.alt_baro === "ground"
  const seen = num(ac.seen_pos) ?? num(ac.seen) ?? 0
  if (seen > 600) return null // stale fix (> 10 min)
  return {
    lat: ac.lat!, lon: ac.lon!,
    altFt: onGround ? 0 : num(ac.alt_baro) ?? num(ac.alt_geom),
    gsKt: num(ac.gs), track: num(ac.track) ?? num(ac.true_heading),
    reg: ac.r?.trim() || null, type: ac.t?.trim() || null, source,
    at: new Date(nowMs - seen * 1000).toISOString(),
  }
}

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(6000), cache: "no-store" })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}

async function readsb(base: string, cs: string, source: Position["source"]): Promise<Position | null | undefined> {
  try {
    const j = (await getJson(`${base}/${encodeURIComponent(cs)}`)) as { ac?: AdsbAc[] }
    const list = (j.ac ?? []).filter((a) => (a.flight ?? "").trim().toUpperCase() === cs)
    // Several receivers may report the same callsign: freshest airborne fix wins.
    list.sort((a, b) => (num(a.seen_pos) ?? 99) - (num(b.seen_pos) ?? 99))
    return fromAdsb(list[0], source, Date.now())
  } catch {
    return undefined // feed failed → try the next one
  }
}

export interface BBox { lamin: number; lamax: number; lomin: number; lomax: number }

async function opensky(cs: string, box: BBox): Promise<Position | null | undefined> {
  try {
    const q = new URLSearchParams({ lamin: box.lamin.toFixed(2), lamax: box.lamax.toFixed(2), lomin: box.lomin.toFixed(2), lomax: box.lomax.toFixed(2) })
    const j = (await getJson(`https://opensky-network.org/api/states/all?${q}`)) as { time?: number; states?: unknown[][] }
    const s = (j.states ?? []).find((x) => String(x[1] ?? "").trim().toUpperCase() === cs)
    if (!s) return null
    const lon = num(s[5]), lat = num(s[6])
    if (lat == null || lon == null) return null
    const alt = num(s[7]), vel = num(s[9]), last = num(s[4])
    return {
      lat, lon, altFt: s[8] === true ? 0 : alt != null ? Math.round(alt * 3.28084) : null,
      gsKt: vel != null ? Math.round(vel * 1.943844) : null, track: num(s[10]), reg: null, type: null, source: "opensky",
      at: new Date((last ?? Date.now() / 1000) * 1000).toISOString(),
    }
  } catch {
    return undefined
  }
}

/** Current position for an ICAO callsign (e.g. "THY709"), or null if not seen in the last ~10 min. */
export async function positionFor(callsign: string, box?: BBox): Promise<Position | null> {
  const cs = callsign.trim().toUpperCase()
  const hit = cache.get(cs)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.pos
  const running = inflight.get(cs)
  if (running) return running
  const p = (async () => {
    let pos = await readsb("https://api.adsb.lol/v2/callsign", cs, "adsb.lol")
    if (pos === undefined || pos === null) {
      const fi = await readsb("https://opendata.adsb.fi/api/v2/callsign", cs, "adsb.fi")
      if (fi !== undefined) pos = fi ?? pos
    }
    if ((pos === undefined || pos === null) && box) {
      const os = await opensky(cs, box)
      if (os !== undefined) pos = os ?? pos
    }
    const out = pos ?? null
    cache.set(cs, { at: Date.now(), pos: out })
    if (cache.size > 2000) for (const [k, v] of cache) if (Date.now() - v.at > TTL_MS) cache.delete(k)
    return out
  })().finally(() => inflight.delete(cs))
  inflight.set(cs, p)
  return p
}

export const POSITION_ATTRIBUTION = "Positions: adsb.lol (ODbL)"
