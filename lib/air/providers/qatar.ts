// Qatar Airways Cargo (QR, AWB prefix 157) — qrcargo.com Salesforce Aura Apex action.
// The Aura framework id (fwuid) is scraped from the public tracking page and cached ~1 h; on a
// framework-mismatch reply it is refetched once. Times are station-LOCAL wall clock
// (verified: QR0621 LHE 02:50 -> DOH 04:54 = 4h04).
import { ProviderBlockedError, type AirEvent, type AirLeg, type AirProvider, type AirTrack } from "../types"
import { normalizeIata } from "../airports"
import { isTruckFlight, normalizeFlight } from "../flight-number"
import { deriveStatus } from "./status"
import { BROWSER_UA, cleanAwbs, failedTrack, finishEvents, firstActual, guardedFetch, inferTruckArrivals, num, readJson, wallToUtc } from "./util"

const NAME = "Qatar Airways Cargo"
const BASE = "https://www.qrcargo.com"
const PAGE = `${BASE}/s/track-your-shipment`
const AURA = `${BASE}/s/sfsites/aura?r=1&aura.ApexAction.execute=1`
const FW_TTL_MS = 60 * 60_000
const BATCH = 5

interface QrFlight {
  flightNumber?: string | null
  segmentOfDeparture?: string | null
  segmetnOfArrival?: string | null // sic
  segmentOfArrival?: string | null
  departedDateTime?: string | null
  arrivalDate?: string | null
  flightStatus?: string | null
  operationType?: string | null // PAX / FRT / TRK
  pieces?: string | null
  weight?: string | null
}
interface QrMvt {
  eventAirport?: string | null
  eventDate?: string | null // "Tue, 15 Dec 2026"
  eventTime?: string | null // "15:37"
  movementDetails?: string | null // "Departed from DOH on QR0037/15-Dec-2026"
  movementStatus?: string | null
  shipmentPieces?: string | null
}
interface QrShipment {
  docPrefix?: string | null
  docNumber?: string | null
  origin?: string | null
  destination?: string | null
  pieces?: string | null
  weight?: string | null
  shipmentUpdate?: string | null
  shipmentUpdate1?: string | null
  cargoTrackingFlightList?: QrFlight[] | null
  cargoTrackingMvtStausList?: QrMvt[] | null // sic
}

let aura: { fwuid: string; app: string | null; at: number } | null = null

async function auraContext(force = false) {
  if (!force && aura && Date.now() - aura.at < FW_TTL_MS) return aura
  const res = await guardedFetch(NAME, PAGE, { headers: { "User-Agent": BROWSER_UA, Accept: "text/html" } })
  if (!res.ok) throw new Error(`${NAME} page HTTP ${res.status}`)
  const html = await res.text()
  const fwuid = /fwuid(?:%22%3A%22|"\s*:\s*")([A-Za-z0-9_-]+)/.exec(html)?.[1]
  if (!fwuid) {
    if (/captcha|challenge/i.test(html)) throw new ProviderBlockedError(NAME, "captcha page")
    throw new Error(`${NAME}: Aura fwuid not found on tracking page`)
  }
  const app = /siteforce:communityApp(?:%22%3A%22|"\s*:\s*")([A-Za-z0-9_-]+)/.exec(html)?.[1] ?? null
  aura = { fwuid, app, at: Date.now() }
  return aura
}

async function callAura(awbs: string[], ctx: { fwuid: string; app: string | null }): Promise<{ text: string; ok: boolean }> {
  const message = {
    actions: [{
      id: "1;a",
      descriptor: "aura://ApexActionController/ACTION$execute",
      callingDescriptor: "UNKNOWN",
      params: {
        namespace: "",
        classname: "QCG_CTRL_TrackShipment",
        method: "QCG_getAwbDetailsMS",
        params: { awbs: awbs.map((a) => ({ documentType: "MAWB", documentPrefix: a.slice(0, 3), documentNumber: a.slice(3) })) },
        cacheable: false,
        isContinuation: false,
      },
    }],
  }
  const context = {
    mode: "PROD", fwuid: ctx.fwuid, app: "siteforce:communityApp",
    loaded: ctx.app ? { "APPLICATION@markup://siteforce:communityApp": ctx.app } : {},
    dn: [], globals: {}, uad: true,
  }
  const body = new URLSearchParams({
    message: JSON.stringify(message),
    "aura.context": JSON.stringify(context),
    "aura.pageURI": "/s/track-your-shipment",
    "aura.token": "null",
  })
  const res = await guardedFetch(NAME, AURA, {
    method: "POST",
    headers: {
      "User-Agent": BROWSER_UA,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      Accept: "*/*",
      Origin: BASE,
      Referer: PAGE,
    },
    body,
  })
  return { text: await res.text(), ok: res.ok }
}

/** "QR0037/15-Dec-2026" / "QR 0621/11-Dec-2026" inside the movement text. */
function flightFromText(t: string | null | undefined): string | null {
  const m = t ? /\b([A-Z0-9]{2})\s?-?\s?(\d{1,5}\s?[A-Z]?)\s*\//.exec(t) : null
  return m ? normalizeFlight(m[1] + m[2]) : null
}

function parseShipment(s: QrShipment, awb: string): AirTrack | null {
  const flights = s.cargoTrackingFlightList ?? []
  const mvts = s.cargoTrackingMvtStausList ?? []
  if (!flights.length && !mvts.length) return null

  const events: AirEvent[] = finishEvents(
    mvts
      .filter((m) => m.movementStatus)
      .map((m) => {
        const place = normalizeIata(m.eventAirport)
        return {
          code: (m.movementStatus ?? "").trim().toUpperCase(),
          place,
          time: wallToUtc(place, m.eventDate, m.eventTime),
          flight: flightFromText(m.movementDetails),
          pieces: num(m.shipmentPieces),
          planned: false,
        }
      }),
  )

  const legs: AirLeg[] = []
  for (const f of flights) {
    const from = normalizeIata(f.segmentOfDeparture)
    const to = normalizeIata(f.segmetnOfArrival ?? f.segmentOfArrival)
    if (!from || !to) continue
    const flight = normalizeFlight(f.flightNumber)
    // Times are station-local wall clock (verified: QR621 LHE 02:50 PKT -> DOH 04:54 AST is the real 4h04 block;
    // createdDate stamps are Doha time, e.g. RCS 23:30 PKT created 21:30 AST = same instant). DEP is the off-block
    // time from the FSU, so the ADS-B track appears ~15-30 min later (taxi + climb) - that is not a tz error.
    // Qatar also echoes the actual departure in std/departedDateTime (no separate schedule), so std == atd.
    const std = wallToUtc(from, f.departedDateTime)
    let sta = wallToUtc(to, f.arrivalDate)
    // The arrival date is sometimes the departure date even for overnight legs: roll it forward.
    if (std && sta) {
      for (let i = 0; i < 2 && sta < std; i++) sta = new Date(Date.parse(sta) + 86_400_000).toISOString()
    }
    const st = (f.flightStatus ?? "").toLowerCase()
    const departed = /depart|arriv|deliver|receiv/.test(st)
    legs.push({
      flight,
      from,
      to,
      std,
      atd: firstActual(events, ["DEP"], from, flight) ?? (departed ? std : null),
      sta,
      ata: firstActual(events, ["ARR", "RCF"], to, flight),
      pieces: num(f.pieces),
      kg: num(f.weight),
      mode: (f.operationType ?? "").toUpperCase() === "TRK" || isTruckFlight(flight) ? "truck" : "air",
    })
  }
  legs.sort((a, b) => (a.std ?? "").localeCompare(b.std ?? ""))
  inferTruckArrivals(legs, events)

  const destination = normalizeIata(s.destination) ?? (legs.length ? legs[legs.length - 1].to : null)
  return {
    awb,
    provider: NAME,
    ok: true,
    status: deriveStatus(events, legs, destination),
    statusText: s.shipmentUpdate1?.trim() || s.shipmentUpdate?.trim() || null,
    origin: normalizeIata(s.origin) ?? legs[0]?.from ?? null,
    destination,
    pieces: num(s.pieces),
    weight: num(s.weight),
    legs,
    events,
    fetchedAt: new Date().toISOString(),
  }
}

const OUT_OF_SYNC = /clientOutOfSync|invalidSession|markup:\/\/aura:/

async function fetchBatch(awbs: string[]): Promise<Map<string, AirTrack>> {
  let r = await callAura(awbs, await auraContext())
  if (!r.ok || OUT_OF_SYNC.test(r.text) || /^\s*</.test(r.text)) {
    r = await callAura(awbs, await auraContext(true)) // framework id rotated: refetch once
  }
  if (/^\s*</.test(r.text)) throw new ProviderBlockedError(NAME, "HTML response")
  const json = await readJson<{ actions?: { state?: string; error?: unknown; returnValue?: { returnValue?: { cargoTrackingSOs?: QrShipment[] } } }[] }>(
    NAME,
    new Response(r.text, { headers: { "content-type": "application/json" } }),
  )
  const action = json.actions?.[0]
  if (!action || action.state !== "SUCCESS") throw new Error(`${NAME}: Aura action ${action?.state ?? "missing"}`)
  const out = new Map<string, AirTrack>()
  for (const s of action.returnValue?.returnValue?.cargoTrackingSOs ?? []) {
    const awb = `${s.docPrefix ?? ""}${s.docNumber ?? ""}`.replace(/\D/g, "")
    if (!awbs.includes(awb)) continue
    try {
      const t = parseShipment(s, awb)
      if (t) out.set(awb, t)
    } catch (e) {
      out.set(awb, failedTrack(awb, NAME, e))
    }
  }
  return out
}

export const qatarProvider: AirProvider = {
  name: NAME,
  prefixes: ["157"],
  batchSize: BATCH,
  async track(awbs) {
    const clean = cleanAwbs(awbs)
    const out = new Map<string, AirTrack>()
    for (let i = 0; i < clean.length; i += BATCH) {
      const part = await fetchBatch(clean.slice(i, i + BATCH))
      part.forEach((v, k) => out.set(k, v))
    }
    return out
  },
}
