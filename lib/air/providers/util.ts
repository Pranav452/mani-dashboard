// Small helpers shared by the airline adapters (server-side only).
import { ProviderBlockedError, type AirEvent, type AirLeg, type AirTrack } from "../types"
import { localToUtc } from "../airports"

export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
export const TIMEOUT_MS = 20_000

/** fetch with a 20 s timeout, no Next.js caching; 403/429 -> ProviderBlockedError. */
export async function guardedFetch(provider: string, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS), ...init })
  if (res.status === 403 || res.status === 429) {
    await res.body?.cancel().catch(() => {})
    throw new ProviderBlockedError(provider, `HTTP ${res.status}`)
  }
  return res
}

/** Parse a JSON body; an HTML page (bot wall / captcha) instead of JSON -> ProviderBlockedError. */
export async function readJson<T = unknown>(provider: string, res: Response): Promise<T> {
  const text = await res.text()
  const ctype = res.headers.get("content-type") ?? ""
  if (/text\/html/i.test(ctype) || /^\s*</.test(text)) {
    throw new ProviderBlockedError(provider, /captcha|challenge/i.test(text) ? "captcha page" : "HTML response")
  }
  try {
    return JSON.parse(text.replace(/^\s*while\(1\);/, "")) as T
  } catch {
    throw new Error(`${provider}: invalid JSON (HTTP ${res.status})`)
  }
}

/** Number from a number or numeric string ("2,640.0"), else null. */
export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v === "string" && v.trim()) {
    const n = parseFloat(v.replace(/,/g, ""))
    return Number.isFinite(n) ? n : null
  }
  return null
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
}
const DMY_RE = /(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{4})(?:[,\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
const YMD_RE = /(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/

/** Wall-clock text at `station` -> UTC ISO. Accepts "03-Dec-2026 06:10[:00]", "15 Dec 2026, 13:09:00",
 *  "Tue, 15 Dec 2026" (+ optional separate `time` "15:37"), "2026-12-11" + "19:00". Null if unparseable/no time. */
export function wallToUtc(station: string | null | undefined, date: string | null | undefined, time?: string | null): string | null {
  if (!date) return null
  const s = `${date}${time ? ` ${time}` : ""}`
  let y: number, mo: number, d: number, h: number, mi: number, sec: number
  let m = DMY_RE.exec(s)
  if (m) {
    const mm = MONTHS[m[2].toUpperCase()]
    if (!mm || m[4] == null) return null
    ;[y, mo, d, h, mi, sec] = [+m[3], mm, +m[1], +m[4], +m[5], m[6] ? +m[6] : 0]
  } else if ((m = YMD_RE.exec(s))) {
    if (m[4] == null) return null
    ;[y, mo, d, h, mi, sec] = [+m[1], +m[2], +m[3], +m[4], +m[5], m[6] ? +m[6] : 0]
  } else return null
  try {
    return localToUtc(station, y, mo, d, h, mi, sec)
  } catch {
    return null
  }
}

/** "2026-09-02 06:55:00" already in UTC -> ISO. */
export function utcText(v: string | null | undefined): string | null {
  const m = v ? YMD_RE.exec(v) : null
  if (!m || m[4] == null) return null
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], m[6] ? +m[6] : 0)
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

/** ISO string with offset ("2026-10-24T01:37:00+05:30") -> UTC ISO. */
export function isoToUtc(v: string | null | undefined): string | null {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** Dedupe by (code, place, flight, time) and sort chronologically (null times keep their order, first). */
export function finishEvents(events: AirEvent[]): AirEvent[] {
  const seen = new Set<string>()
  const out = events.filter((e) => {
    const k = `${e.code}|${e.place}|${e.flight}|${e.time}|${e.planned ? 1 : 0}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return out.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""))
}

/** Keep only the newest BKD per flight (booking systems resend the whole itinerary on every change). */
export function latestBookingsOnly(events: AirEvent[]): AirEvent[] {
  const newest = new Map<string, string>()
  for (const e of events) {
    if (e.code !== "BKD") continue
    const k = `${e.flight}|${e.place}`
    if (!newest.has(k) || (e.time ?? "") > (newest.get(k) ?? "")) newest.set(k, e.time ?? "")
  }
  return events.filter((e) => e.code !== "BKD" || (e.time ?? "") === newest.get(`${e.flight}|${e.place}`))
}

/** Earliest actual event time for `codes` (in priority order) at `place` on `flight` (null flight = any). */
export function firstActual(events: AirEvent[], codes: string[], place: string, flight: string | null): string | null {
  for (const c of codes) {
    const t = events
      .filter((e) => !e.planned && e.code === c && e.place === place && e.time && (flight == null || e.flight == null || e.flight === flight))
      .map((e) => e.time as string)
      .sort()[0]
    if (t) return t
  }
  return null
}

/** Truck legs often have no ARR: use the first actual handling event at the destination (not tied to another flight). */
export function inferTruckArrivals(legs: AirLeg[], events: AirEvent[]): void {
  for (const l of legs) {
    if (l.ata || l.mode !== "truck") continue
    const real = firstActual(events, ["ARR", "RCF"], l.to, l.flight)
    if (real) { l.ata = real; continue }
    // NFD/AWD/DLV only bound the arrival ("arrived by"): keep it, flagged, never used for delays.
    l.ata = firstActual(events, ["NFD", "AWD", "DLV"], l.to, l.flight)
    if (l.ata) l.ataEstimated = true
  }
}

export function failedTrack(awb: string, provider: string, e: unknown): AirTrack {
  return {
    awb, provider, ok: false, status: "UNKNOWN", statusText: null, origin: null, destination: null,
    pieces: null, weight: null, legs: [], events: [], fetchedAt: new Date().toISOString(),
    error: e instanceof Error ? e.message : String(e),
  }
}

/** 11-digit AWBs, deduped. */
export const cleanAwbs = (awbs: string[]) =>
  [...new Set(awbs.map((a) => a.replace(/\D/g, "")).filter((a) => /^\d{11}$/.test(a)))]

/** Look AWBs up one at a time (politely, sequentially). Blocked -> rethrow; other errors -> ok:false entry. */
export async function trackEach(
  provider: string,
  awbs: string[],
  one: (awb: string) => Promise<AirTrack | null>,
): Promise<Map<string, AirTrack>> {
  const out = new Map<string, AirTrack>()
  for (const awb of cleanAwbs(awbs)) {
    try {
      const t = await one(awb)
      if (t) out.set(awb, t)
    } catch (e) {
      if (e instanceof ProviderBlockedError) throw e
      out.set(awb, failedTrack(awb, provider, e))
    }
  }
  return out
}
