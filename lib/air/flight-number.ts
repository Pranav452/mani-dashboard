// Flight-number normalization shared by all airline adapters.
// "TK0709" -> "TK709", "SV 9025T" -> "SV9025T", "TK-1390W" -> "TK1390W", "null"/"" -> null.

const FLIGHT_RE = /^([A-Z0-9]{2}[A-Z]?)(\d{1,5})([A-Z]?)$/

/** Carrier code + digits without leading zeros + optional trailing letter suffix, or null if unparseable. */
export function normalizeFlight(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const s = String(raw).toUpperCase().replace(/[\s\-_.]/g, "")
  if (!s || s === "NULL" || s === "UNDEFINED") return null
  const m = FLIGHT_RE.exec(s)
  if (!m) return null
  const carrier = m[1]
  if (!/[A-Z]/.test(carrier)) return null // all-digit "carrier" = just a number
  const num = m[2].replace(/^0+/, "") || "0"
  return `${carrier}${num}${m[3]}`
}

/** Road feeder service: a trailing letter suffix (TK1390W, SV9025T) or no flight at all. */
export function isTruckFlight(f: string | null | undefined): boolean {
  const n = normalizeFlight(f)
  if (!n) return true
  return /\d[A-Z]$/.test(n)
}
