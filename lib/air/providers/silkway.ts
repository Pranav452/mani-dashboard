// Silk Way West Airlines (7L, AWB prefix 501; the ERP labels it "Karat") — sww.enxt.solutions JSON.
// The API returns only the routing (flight + flight DATE + per-segment status), no clock times and no
// event log: legs get null times and one undated event per segment (its latest status) so deriveStatus works.
import type { AirEvent, AirLeg, AirProvider } from "../types"
import { normalizeIata } from "../airports"
import { normalizeFlight } from "../flight-number"
import { deriveStatus } from "./status"
import { BROWSER_UA, guardedFetch, num, readJson, trackEach } from "./util"

const NAME = "Silk Way West"
const ENDPOINT = "https://sww.enxt.solutions/api/TrackAndTrace/"

interface SwwRoute {
  origin?: number | null
  destination?: number | null
  carrier?: number | null
  flightNr?: string | null
  flightDate?: string | null
  pieces?: number | null
  actualWeight?: number | null
  flightStatus?: string | null
}
interface SwwResponse {
  prefix?: string | null
  serial?: string | null
  actualWeight?: number | null
  pieces?: number | null
  routes?: SwwRoute[] | null
  airports?: { id?: number | null; iataCode?: string | null }[] | null
  carriers?: { id?: number | null; airlineCode?: string | null }[] | null
}

// Codes reported at the segment's departure station; everything else at its arrival station.
const AT_ORIGIN = new Set(["BKD", "RCS", "FOH", "MAN", "PRE", "DEP", "DIS", "OFLD", "FWB"])

async function trackOne(awb: string) {
  const res = await guardedFetch(NAME, `${ENDPOINT}${awb.slice(0, 3)}-${awb.slice(3)}`, {
    headers: { Accept: "application/json", "User-Agent": BROWSER_UA },
  })
  if (res.status === 404 || res.status === 204) return null
  const j = await readJson<SwwResponse>(NAME, res)
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status}`)
  if (!j.routes?.length) return null

  const ap = new Map((j.airports ?? []).map((a) => [a.id, normalizeIata(a.iataCode)]))
  const cr = new Map((j.carriers ?? []).map((c) => [c.id, (c.airlineCode ?? "").trim()]))
  const legs: AirLeg[] = []
  const events: AirEvent[] = []
  for (const r of j.routes) {
    const from = ap.get(r.origin ?? null) ?? null
    const to = ap.get(r.destination ?? null) ?? null
    if (!from || !to) continue
    const carrier = cr.get(r.carrier ?? null) ?? ""
    const flight = r.flightNr ? normalizeFlight(`${carrier || "7L"}${r.flightNr}`) : null
    legs.push({
      flight,
      from,
      to,
      std: null,
      atd: null,
      sta: null,
      ata: null,
      pieces: num(r.pieces),
      kg: num(r.actualWeight),
      mode: flight ? "air" : "truck", // the final road leg comes without carrier / flight number
    })
    const code = (r.flightStatus ?? "").trim().toUpperCase()
    if (code) events.push({ code, place: AT_ORIGIN.has(code) ? from : to, time: null, flight, pieces: num(r.pieces), planned: false })
  }
  const destination = legs.length ? legs[legs.length - 1].to : null
  return {
    awb,
    provider: NAME,
    ok: true,
    status: deriveStatus(events, legs, destination),
    statusText: events.length ? events[events.length - 1].code : null,
    origin: legs[0]?.from ?? null,
    destination,
    pieces: num(j.pieces),
    weight: num(j.actualWeight),
    legs,
    events,
    fetchedAt: new Date().toISOString(),
  }
}

export const silkWayProvider: AirProvider = {
  name: NAME,
  prefixes: ["501"],
  batchSize: 1,
  track: (awbs) => trackEach(NAME, awbs, trackOne),
}
