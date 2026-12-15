// Saudia Cargo (SV, AWB prefix 065) — CHAMP Traxon "cvtnt" track & trace HTML fragment.
// No JSON is available; the fragment is parsed with a small tolerant attribute scanner (no DOM).
// Times: leg rows carry epoch-ms UTC clocks; milestone rows carry data-utc="12 Dec 2026 - 11:11" (UTC).
import { ProviderBlockedError, type AirEvent, type AirLeg, type AirProvider, type AirTrack } from "../types"
import { normalizeIata } from "../airports"
import { isTruckFlight, normalizeFlight } from "../flight-number"
import { deriveStatus } from "./status"

const NAME = "Saudia Cargo"
const ENDPOINT = "https://cvtnt.champ.aero/showSearchResults"
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const TIMEOUT_MS = 20_000

// ------------------------------ tiny HTML helpers ------------------------------

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
}

/** Attribute value from a single opening tag, or null. */
function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)
  if (!m) return null
  const v = decode(m[1] ?? m[2] ?? "").trim()
  return v === "" ? null : v
}

function hasClass(tag: string, cls: string): boolean {
  const c = attr(tag, "class")
  return !!c && c.split(/\s+/).includes(cls)
}

/** All opening tags `<name ...>` in `html` with their offsets. */
function openTags(html: string, name = "[a-z][a-z0-9]*"): { tag: string; index: number; end: number }[] {
  const re = new RegExp(`<(?:${name})\\b[^>]*>`, "gi")
  const out: { tag: string; index: number; end: number }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) out.push({ tag: m[0], index: m.index, end: m.index + m[0].length })
  return out
}

const stripTags = (s: string) => decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()

/** Text content of the first element with class `cls` (up to its first closing tag). */
function textOfClass(html: string, cls: string): string | null {
  for (const t of openTags(html)) {
    if (!hasClass(t.tag, cls)) continue
    const close = html.indexOf("</", t.end)
    return stripTags(html.slice(t.end, close < 0 ? undefined : close)) || null
  }
  return null
}

const epochIso = (v: string | null): string | null => {
  if (!v || !/^\d{10,14}$/.test(v)) return null
  const d = new Date(+v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** First `isUTC` element with a data-sacc-clock epoch in `html`. */
function firstUtcClock(html: string): string | null {
  for (const t of openTags(html, "span")) {
    if (hasClass(t.tag, "isUTC")) {
      const iso = epochIso(attr(t.tag, "data-sacc-clock"))
      if (iso) return iso
    }
  }
  return null
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
}

/** "12 Dec 2026 - 11:11" (UTC) -> ISO. */
function msUtc(v: string | null): string | null {
  if (!v) return null
  const m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})\D+(\d{1,2}):(\d{2})/.exec(v)
  if (!m) return null
  const mo = MONTHS[m[2].toUpperCase()]
  if (!mo) return null
  const d = new Date(Date.UTC(+m[3], mo - 1, +m[1], +m[4], +m[5]))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const firstInt = (s: string | null): number | null => {
  const m = s ? /(\d[\d,]*)/.exec(s) : null
  return m ? parseInt(m[1].replace(/,/g, ""), 10) : null
}

function parseWeightKg(s: string | null): number | null {
  if (!s) return null
  const m = /(\d[\d,]*(?:\.\d+)?)/.exec(s)
  if (!m) return null
  const n = parseFloat(m[1].replace(/,/g, ""))
  if (!Number.isFinite(n)) return null
  return /\blbs?\b/i.test(s) ? Math.round(n * 0.45359237 * 10) / 10 : n
}

/** Value of the `.sacc-fact` whose label is `label` (e.g. "Pieces", "Weight"). */
function factValue(html: string, label: string): string | null {
  const re = new RegExp(`sacc-fact-label[^>]*>\\s*${label}\\s*<\\/span>\\s*<span[^>]*sacc-fact-value[^>]*>([^<]*)<`, "i")
  const m = re.exec(html)
  return m ? stripTags(m[1]) || null : null
}

// ------------------------------ parser ------------------------------

interface RawLeg extends AirLeg {
  legStatus: string | null
}

/** Parse one cvtnt result fragment. Returns null when the AWB is not found (no `.sacc-result`). */
export function parseSaudiaHtml(html: string, awb: string, fetchedAt = new Date().toISOString()): AirTrack | null {
  const tags = openTags(html, "div")
  const resultTag = tags.find((t) => hasClass(t.tag, "sacc-result"))
  if (!resultTag) return null
  const body = html.slice(resultTag.index)

  // ---- facts ----
  const pieces = firstInt(factValue(body, "Pieces"))
  const weight = parseWeightKg(factValue(body, "Weight"))
  let origin: string | null = null
  let destination: string | null = null
  const routeAt = body.indexOf("sacc-fact-route")
  if (routeAt >= 0) {
    const close = body.indexOf("</div>", routeAt)
    const seg = body.slice(routeAt, close < 0 ? routeAt + 2000 : close)
    const codes = (seg.match(/>\s*([A-Z0-9]{3})\s*</g) ?? []).map((x) => x.replace(/[<>\s]/g, ""))
    origin = normalizeIata(codes[0])
    destination = normalizeIata(codes[codes.length - 1])
  }
  let statusText: string | null = null
  const smAt = body.indexOf("sacc-status-msg")
  if (smAt >= 0) {
    const end = body.indexOf("</p>", smAt)
    statusText = stripTags(body.slice(body.indexOf(">", smAt) + 1, end < 0 ? smAt + 4000 : end)) || null
  }

  // ---- milestones ----
  const events: AirEvent[] = []
  const msTags = openTags(body, "div").filter((t) => hasClass(t.tag, "sacc-ms-row"))
  msTags.forEach((t, i) => {
    const kind = (attr(t.tag, "data-kind") ?? "").toLowerCase()
    if (kind === "missed") return // unfulfilled plan
    const code = (attr(t.tag, "data-code") ?? "").toUpperCase()
    if (!code) return
    const chunk = body.slice(t.end, i + 1 < msTags.length ? msTags[i + 1].index : t.end + 3000)
    const msg = textOfClass(chunk, "sacc-ms-msg")
    events.push({
      code,
      place: normalizeIata(attr(t.tag, "data-station")),
      time: msUtc(attr(t.tag, "data-utc")),
      flight: normalizeFlight(attr(t.tag, "data-flight")),
      pieces: msg ? (/^\s*(\d[\d,]*)\s+pieces?\b/i.test(msg) ? firstInt(msg) : null) : null,
      planned: kind === "planned",
    })
  })
  events.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""))
  const actual = events.filter((e) => !e.planned)
  const firstActual = (codes: string[], place: string, flight: string | null) => {
    for (const c of codes) {
      const t = actual
        .filter((e) => e.code === c && e.place === place && (flight == null || e.flight === flight))
        .map((e) => e.time)
        .filter((x): x is string => !!x)[0]
      if (t) return t
    }
    return null
  }

  // ---- legs ----
  const legTags = tags.filter((t) => t.index >= resultTag.index && hasClass(t.tag, "sacc-leg-row"))
  const legsEndAt = (() => {
    const cands = ["sacc-flights-key", "sacc-ms-scroll", "sacc-cols2"].map((m) => html.indexOf(m, legTags[legTags.length - 1]?.end ?? 0))
    const ok = cands.filter((n) => n >= 0)
    return ok.length ? Math.min(...ok) : -1
  })()
  const legs: RawLeg[] = []
  legTags.forEach((t, i) => {
    const from = normalizeIata(attr(t.tag, "data-org"))
    const to = normalizeIata(attr(t.tag, "data-dst"))
    if (!from || !to) return
    const end = i + 1 < legTags.length ? legTags[i + 1].index : legsEndAt > t.end ? legsEndAt : t.end + 8000
    const row = html.slice(t.end, end)
    const arrAt = row.indexOf("sacc-leg-arr")
    const depPart = arrAt >= 0 ? row.slice(0, arrAt) : row
    const arrPart = arrAt >= 0 ? row.slice(arrAt) : ""
    const rawFlight = attr(t.tag, "data-flight") ?? textOfClass(row, "sacc-leg-flight")
    const flight = normalizeFlight(rawFlight)
    const legStatus = (attr(t.tag, "data-leg-status") ?? "").toLowerCase() || null
    const std = firstUtcClock(depPart)
    const sta = arrPart ? firstUtcClock(arrPart) : null
    const truck = (attr(t.tag, "data-truck") ?? "").toLowerCase() === "true" || isTruckFlight(flight)
    let atd = firstActual(["DEP"], from, flight)
    let ata = firstActual(["ARR", "RCF"], to, flight)
    if (legStatus === "flown" || legStatus === "airborne") atd = atd ?? std
    if (legStatus === "flown") ata = ata ?? sta
    legs.push({
      flight,
      from,
      to,
      std,
      atd,
      sta,
      ata,
      pieces: firstInt(textOfClass(row, "sacc-leg-pcs")),
      kg: null,
      mode: truck ? "truck" : "air",
      legStatus,
    })
  })
  const cleanLegs: AirLeg[] = legs.map(({ legStatus: _ls, ...l }) => l)

  const dest = destination ?? (cleanLegs.length ? cleanLegs[cleanLegs.length - 1].to : null)
  return {
    awb,
    provider: NAME,
    ok: true,
    status: deriveStatus(events, cleanLegs, dest),
    statusText,
    origin: origin ?? (cleanLegs[0]?.from ?? null),
    destination: dest,
    pieces,
    weight,
    legs: cleanLegs,
    events,
    fetchedAt,
  }
}

async function fetchOne(awb: string): Promise<AirTrack | null> {
  const q = `${awb.slice(0, 3)}-${awb.slice(3)}`
  const res = await fetch(`${ENDPOINT}?q=${encodeURIComponent(q)}&t=UTC&lang=en`, {
    headers: { Accept: "text/html,*/*;q=0.8", "User-Agent": UA },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (res.status === 403 || res.status === 429) throw new ProviderBlockedError(NAME, `HTTP ${res.status}`)
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status}`)
  const html = await res.text()
  if (!/sacc-result/.test(html) && /captcha|cf-challenge|challenge-platform|access denied/i.test(html)) {
    throw new ProviderBlockedError(NAME, "bot challenge")
  }
  return parseSaudiaHtml(html, awb)
}

export const saudiaProvider: AirProvider = {
  name: NAME,
  prefixes: ["065"],
  batchSize: 1,
  async track(awbs) {
    const clean = [...new Set(awbs.map((a) => a.replace(/\D/g, "")).filter((a) => /^\d{11}$/.test(a)))]
    const out = new Map<string, AirTrack>()
    for (const awb of clean) {
      try {
        const t = await fetchOne(awb)
        if (t) out.set(awb, t)
      } catch (e) {
        if (e instanceof ProviderBlockedError) throw e
        out.set(awb, {
          awb, provider: NAME, ok: false, status: "UNKNOWN", statusText: null, origin: null, destination: null,
          pieces: null, weight: null, legs: [], events: [], fetchedAt: new Date().toISOString(),
          error: e instanceof Error ? e.message : String(e),
        })
      }
    }
    return out
  },
}
