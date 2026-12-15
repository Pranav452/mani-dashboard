// Airline MAWB snapshots cached in the dashboard-owned table dbo.MD_TRACKING_LIVE_CACHE
// (same table as sea Track & Trace; air keys are 'AWB' + 11 digits so they never collide).
// RAW holds the last GOOD normalized AirTrack JSON; a failed refresh only bumps CHECKED_AT/OK/SUMMARY
// so the previous good snapshot keeps being served. Falls back to process memory if a write fails.
import { executeQuery } from "@/lib/db"
import type { AirTrack } from "./types"

export interface AirCacheEntry {
  awb: string
  track: AirTrack | null // last good snapshot
  ok: boolean // last check succeeded
  checkedAt: number // ms
  note: string | null
}

const key = (awb: string) => `AWB${awb}`
const memory = new Map<string, AirCacheEntry>()

/**
 * Truck feeder arrivals are usually keyed in at the destination warehouse together with the NFD (arrival
 * notice), often days after the truck really arrived. So a truck leg's ata that is not backed by an ARR/RCF
 * clearly before the first NFD/AWD/DLV there (> 30 min earlier) is only an upper bound ("arrived by"):
 * flag it ataEstimated so no delay is computed from it. Applied on read, so older snapshots are fixed too.
 */
export function flagInferredTruckArrivals(track: AirTrack): void {
  for (const l of track.legs ?? []) {
    if (l.mode !== "truck" || !l.ata || l.ataEstimated) continue
    const times = (codes: string[]) => (track.events ?? [])
      .filter((e) => !e.planned && e.place === l.to && codes.includes(e.code) && e.time).map((e) => Date.parse(e.time as string))
    const notice = Math.min(...times(["NFD", "AWD", "DLV"]))
    if (!Number.isFinite(notice)) continue
    if (!times(["ARR", "RCF"]).some((t) => t < notice - 30 * 60_000)) l.ataEstimated = true
  }
}

export async function readAirCache(awbs: string[]): Promise<Map<string, AirCacheEntry>> {
  const out = new Map<string, AirCacheEntry>()
  if (awbs.length === 0) return out
  const rows = await executeQuery(
    `SELECT NUMBER, OK, CHECKED_AT = CONVERT(VARCHAR(19), CHECKED_AT, 126), SUMMARY, RAW
       FROM dbo.MD_TRACKING_LIVE_CACHE WHERE NUMBER IN (SELECT VALUE FROM DBO.FN_SPLIT(@p0, ',') WHERE VALUE <> '')`,
    [awbs.map(key).join(",")]
  )
  for (const r of rows ?? []) {
    const awb = String(r.NUMBER).trim().slice(3)
    let track: AirTrack | null = null
    try { track = r.RAW ? (JSON.parse(r.RAW) as AirTrack) : null } catch { track = null }
    out.set(awb, { awb, track, ok: !!r.OK, checkedAt: new Date(r.CHECKED_AT + "Z").getTime(), note: r.SUMMARY ?? null })
  }
  for (const awb of awbs) {
    const m = memory.get(awb)
    const db = out.get(awb)
    if (m && (!db || db.checkedAt < m.checkedAt)) out.set(awb, { ...m, track: m.track ?? db?.track ?? null })
  }
  for (const e of out.values()) if (e.track) flagInferredTruckArrivals(e.track)
  return out
}

/** Store a successful snapshot. */
export async function writeAirTrack(track: AirTrack): Promise<void> {
  const entry: AirCacheEntry = { awb: track.awb, track, ok: true, checkedAt: Date.now(), note: track.statusText }
  memory.set(track.awb, entry)
  const lastLeg = track.legs[track.legs.length - 1]
  const eta = (lastLeg?.ata ?? lastLeg?.sta)?.slice(0, 10) ?? null
  const res = await executeQuery(
    `UPDATE dbo.MD_TRACKING_LIVE_CACHE SET CARRIER = @p1, STATUS = @p2, LIVE_ETA = CONVERT(DATETIME, @p3, 120), ETA_CHANGED = 0,
            SUMMARY = @p4, SOURCE = @p5, OK = 1, CHECKED_AT = GETUTCDATE(), RAW = @p6 WHERE NUMBER = @p0;
     IF @@ROWCOUNT = 0
       INSERT INTO dbo.MD_TRACKING_LIVE_CACHE (NUMBER, CARRIER, STATUS, LIVE_ETA, ETA_CHANGED, SUMMARY, SOURCE, OK, CHECKED_AT, RAW)
       VALUES (@p0, @p1, @p2, CONVERT(DATETIME, @p3, 120), 0, @p4, @p5, 1, GETUTCDATE(), @p6);
     SELECT OK = 1;`,
    [key(track.awb), track.awb.slice(0, 3), track.status, eta, (track.statusText ?? "").slice(0, 400), track.provider.slice(0, 50), JSON.stringify(track).slice(0, 400_000)]
  )
  if (res) memory.delete(track.awb)
}

/** Record a failed check without discarding the previous good snapshot. */
export async function markAirFailure(awb: string, provider: string, note: string): Promise<void> {
  const prev = memory.get(awb)
  memory.set(awb, { awb, track: prev?.track ?? null, ok: false, checkedAt: Date.now(), note })
  const res = await executeQuery(
    `UPDATE dbo.MD_TRACKING_LIVE_CACHE SET OK = 0, CHECKED_AT = GETUTCDATE(), SUMMARY = @p2, SOURCE = @p1 WHERE NUMBER = @p0;
     IF @@ROWCOUNT = 0
       INSERT INTO dbo.MD_TRACKING_LIVE_CACHE (NUMBER, CARRIER, STATUS, SUMMARY, SOURCE, OK, CHECKED_AT, RAW)
       VALUES (@p0, SUBSTRING(@p0, 4, 3), NULL, @p2, @p1, 0, GETUTCDATE(), NULL);
     SELECT OK = 1;`,
    [key(awb), provider.slice(0, 50), note.slice(0, 400)]
  )
  if (res && !prev?.track) memory.delete(awb)
}
