import type { AirEvent, AirLeg, AirStatus } from "../types"

const ARRIVAL_CODES = new Set(["NFD", "AWD", "ARR", "RCF"])
const RANK: Record<AirStatus, number> = {
  UNKNOWN: 0, BOOKED: 1, RECEIVED: 2, DEPARTED: 3, IN_TRANSIT: 4, ARRIVED: 5, DELIVERED: 6,
}

/**
 * Overall MAWB status from actual (non-planned) Cargo-iQ events. Highest milestone wins:
 * DLV -> DELIVERED; NFD/AWD/ARR/RCF at the final destination -> ARRIVED; any DEP -> DEPARTED when the
 * only departures are from the origin and nothing has arrived anywhere yet, else IN_TRANSIT;
 * RCS/FOH -> RECEIVED; BKD -> BOOKED; otherwise UNKNOWN.
 * `destination` defaults to the last leg's arrival airport.
 */
export function deriveStatus(events: AirEvent[], legs: AirLeg[], destination?: string | null): AirStatus {
  const dest = destination ?? (legs.length ? legs[legs.length - 1].to : null)
  const origin = legs.length ? legs[0].from : null
  const actual = events.filter((e) => !e.planned)
  const deps = actual.filter((e) => e.code === "DEP")
  const anyArrival = actual.some((e) => ARRIVAL_CODES.has(e.code))

  let best = "UNKNOWN" as AirStatus
  for (const e of actual) {
    const code = e.code
    let s: AirStatus = "UNKNOWN"
    if (code === "DLV") s = "DELIVERED"
    else if (ARRIVAL_CODES.has(code) && dest && e.place === dest) s = "ARRIVED"
    else if (code === "DEP") s = "IN_TRANSIT"
    else if (code === "RCS" || code === "FOH") s = "RECEIVED"
    else if (code === "BKD") s = "BOOKED"
    if (RANK[s] > RANK[best]) best = s
  }
  if (best === "IN_TRANSIT" && origin && !anyArrival && deps.every((e) => e.place === origin)) best = "DEPARTED"
  // Leg-level fallback: an actual arrival time on the final leg also means arrived.
  if (RANK[best] < RANK.ARRIVED && dest && legs.some((l) => l.to === dest && l.ata)) best = "ARRIVED"
  else if (RANK[best] < RANK.DEPARTED && legs.some((l) => l.atd)) best = "IN_TRANSIT"
  return best
}
