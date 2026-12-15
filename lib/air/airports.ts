import type { Airport } from "./types"
import data from "./airports.json"

type Row = readonly [number, number, string, string, string, string | null]

const ROWS = data as unknown as Record<string, Row>

const ALIASES: Record<string, string> = {
  CH2: "CDG", CD6: "CDG", PAR: "CDG", BJS: "PEK", SHA: "PVG", MIL: "MXP", TYO: "NRT",
  LON: "LHR", NYC: "JFK", ROM: "FCO", OSA: "KIX", SEL: "ICN", WAS: "IAD", CHI: "ORD",
  MOW: "SVO", STO: "ARN", RIO: "GIG", SAO: "GRU", BUE: "EZE", "600": "MAA",
}

const AIRPORTS = new Map<string, Airport>()
const TZ = new Map<string, string>()
for (const [iata, r] of Object.entries(ROWS)) {
  AIRPORTS.set(iata, { iata, lat: r[0], lon: r[1], name: r[2], city: r[3], country: r[4] })
  if (r[5]) TZ.set(iata, r[5])
}

export function normalizeIata(code: string | null | undefined): string | null {
  if (!code) return null
  const c = code.trim().toUpperCase()
  if (c.length !== 3) return null
  return ALIASES[c] ?? c
}

export function getAirport(code: string | null | undefined): Airport | null {
  const c = normalizeIata(code)
  return c ? AIRPORTS.get(c) ?? null : null
}

export function airportTz(code: string | null | undefined): string | null {
  const c = normalizeIata(code)
  return c ? TZ.get(c) ?? null : null
}

const fmtCache = new Map<string, Intl.DateTimeFormat>()

/** Offset (ms) of the zone at the given UTC instant: local wall time minus UTC. */
function tzOffsetMs(tz: string, instant: number): number {
  let fmt = fmtCache.get(tz)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
    })
    fmtCache.set(tz, fmt)
  }
  const p: Record<string, number> = {}
  for (const part of fmt.formatToParts(new Date(instant))) {
    if (part.type !== "literal") p[part.type] = Number(part.value)
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second)
  return asUtc - Math.floor(instant / 1000) * 1000
}

/** Convert a wall-clock time at the airport to a UTC ISO string. */
export function localToUtc(
  code: string | null | undefined,
  y: number, mo: number, d: number, h: number, mi: number, s = 0,
): string {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s)
  const ap = getAirport(code)
  if (!ap) return new Date(wall).toISOString()
  const tz = airportTz(code)
  if (!tz) return new Date(wall - Math.round(ap.lon / 15) * 3600_000).toISOString()
  try {
    const o0 = tzOffsetMs(tz, wall)
    const o1 = tzOffsetMs(tz, wall - o0)
    return new Date(wall - o1).toISOString()
  } catch {
    return new Date(wall - Math.round(ap.lon / 15) * 3600_000).toISOString()
  }
}

/** Great-circle distance in km between two airports (null if either unknown). */
export function airportDistanceKm(a: string, b: string): number | null {
  const A = getAirport(a), B = getAirport(b)
  if (!A || !B) return null
  const rad = Math.PI / 180
  const dLat = (B.lat - A.lat) * rad
  const dLon = (B.lon - A.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(A.lat * rad) * Math.cos(B.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)))
}
