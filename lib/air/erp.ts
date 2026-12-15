// ---------------------------------------------------------------------------
// ERP (MSSQL, read-only) side of air tracking.
// Scoping: rows come from TBL_CLIENT_KPI_DASHBOARD_PBI filtered to the user's CONCODE list
// (getScope — same rules as Track & Trace). Air rows: CONTMAWB = HAWB, MAWBNO = MAWB, JOBNO = EXPTNO.
// HAWB lines are read from console_jobdtls filtered to the client's own EXPTNOs, so a shared
// console never exposes another client's HAWBs/consignees; we only learn *that* it is shared.
// ---------------------------------------------------------------------------
import { executeQuery, executeSP } from "@/lib/db"
import { getScope } from "@/lib/tracking"
import { normalizeIata } from "./airports"
import { isTruckFlight, normalizeFlight } from "./flight-number"
import type { AirClientOption, AirLeg, AirStatus, AirTrack, HawbLine } from "./types"

const t = (v: unknown) => (v == null ? "" : String(v).trim())
const n = (v: unknown): number | null => { const x = parseFloat(t(v)); return Number.isFinite(x) ? x : null }

/** ERP 'dd/MM/yyyy' → 'yyyy-mm-dd' (null for blanks / 1900). */
export function erpIso(v: unknown): string | null {
  const m = t(v).match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (!m || m[3] === "1900") return null
  return `${m[3]}-${m[2]}-${m[1]}`
}
/** ERP date → UTC ISO at 00:00 (dates carry no time). */
const dayIso = (v: unknown) => { const d = erpIso(v); return d ? `${d}T00:00:00.000Z` : null }

export interface AirlineInfo { prefix: string; iata: string | null; icao: string | null; name: string | null }

let airlineCache: { at: number; map: Map<string, AirlineInfo> } | null = null
export async function airlineInfo(prefix: string): Promise<AirlineInfo> {
  if (!airlineCache || Date.now() - airlineCache.at > 24 * 3600_000) {
    const rows = await executeQuery(`SELECT AWB_PRIFIX, ICAO, IATA, AIRLINE_NAME FROM TBL_EXPT_AIRLINE_LIST`)
    const map = new Map<string, AirlineInfo>()
    for (const r of rows ?? []) {
      const p = t(r.AWB_PRIFIX)
      if (p && !map.has(p)) map.set(p, { prefix: p, iata: t(r.IATA) || null, icao: t(r.ICAO) || null, name: t(r.AIRLINE_NAME) || null })
    }
    if (rows) airlineCache = { at: Date.now(), map }
    else return { prefix, iata: null, icao: null, name: null }
  }
  return airlineCache.map.get(prefix) ?? { prefix, iata: null, icao: null, name: null }
}

export interface ErpAirShipment {
  awb: string
  consoleNo: string | null
  airlineName: string | null
  consignee: string | null
  hawbs: HawbLine[]
  shared: boolean
  origin: string | null
  destination: string | null
  flight: string | null
  flightDate: string | null // yyyy-mm-dd
  erpEta: string | null // yyyy-mm-dd (console ETA, else job ETA)
  atd: string | null
  ata: string | null
  delivery: string | null
  shptStatus: string
  legs: AirLeg[]
  docdt: string
}

/** Legs from EXPT_MASTER (flightno → flightno1 → flightno2, transit points transport1/2) or console_master. */
function legsFromErp(e: Record<string, unknown> | undefined, c: Record<string, unknown> | undefined, origin: string | null, dest: string | null): AirLeg[] {
  const legs: AirLeg[] = []
  const add = (flight: unknown, from: string | null, to: string | null, std: string | null, sta: string | null) => {
    const f = normalizeFlight(t(flight))
    if (!from || !to || from === to) return
    legs.push({ flight: f, from, to, std, atd: null, sta, ata: null, pieces: null, kg: null, mode: isTruckFlight(f) ? "truck" : "air" })
  }
  if (e && t(e.flightno || e.actualflightno)) {
    const tr1 = normalizeIata(t(e.transport1)), tr2 = normalizeIata(t(e.transport2))
    const fin = normalizeIata(t(e.mawbdest)) ?? dest
    const f1 = t(e.flightno1), f2 = t(e.flightno2)
    const firstTo = f1 ? (tr1 ?? tr2 ?? fin) : (tr1 ?? fin)
    add(t(e.actualflightno) || t(e.flightno), normalizeIata(t(e.expt_ldgport)) ?? origin, firstTo, dayIso(e.actualflightdt || e.flightdt), null)
    if (f1) add(f1, tr1, f2 ? (tr2 ?? fin) : fin, dayIso(e.etdport1), dayIso(e.etaport1))
    if (f2) add(f2, tr2, fin, dayIso(e.etdport2), dayIso(e.etaport2))
    if (legs.length) return legs
  }
  if (c) {
    const tr = normalizeIata(t(c.transcity))
    const o = normalizeIata(t(c.sentfrom)) ?? origin, d = normalizeIata(t(c.destination)) ?? dest
    if (tr && tr !== d) { add(t(c.actualflightno) || t(c.flightno), o, tr, dayIso(c.actualflightdt || c.flightdt), null); add(null, tr, d, null, dayIso(c.eta)) }
    else add(t(c.actualflightno) || t(c.flightno), o, d, dayIso(c.actualflightdt || c.flightdt), dayIso(c.eta))
  }
  return legs
}

/**
 * CONCODEs the user may see, optionally narrowed to one client. Admin (ROLETYPE 'SA') logins get every
 * client group via getScope; a `client` outside the user's scope yields [] (→ nothing, never widening).
 */
export async function airScope(cmpid: string | number, client?: string | null): Promise<string[]> {
  const codes = await getScope(cmpid)
  const c = t(client).toUpperCase()
  if (!c) return codes
  return codes.includes(c) ? [c] : []
}

// Live-map window: not delivered, or delivered within the last 14 days (faded markers); job within 90 days.
const DLV_DATE = `CASE WHEN A.DELIVERY LIKE '[0-3][0-9]/[01][0-9]/[12][0-9][0-9][0-9]' AND ISDATE(SUBSTRING(A.DELIVERY,7,4)+SUBSTRING(A.DELIVERY,4,2)+LEFT(A.DELIVERY,2)) = 1 THEN CONVERT(DATETIME, A.DELIVERY, 103) END`
const ACTIVE_SQL = `A.DOCDT >= CONVERT(VARCHAR(8), DATEADD(DD, -90, GETDATE()), 112)
  AND (ISNULL(A.DELIVERY,'') = '' OR ${DLV_DATE} >= DATEADD(DD, -14, GETDATE()))`
const YEAR_SQL = `A.DOCDT >= CONVERT(VARCHAR(8), DATEADD(MM, -12, GETDATE()), 112)`

/**
 * Load the client's air shipments (grouped per MAWB) with legs, own HAWB lines and console facts —
 * one DB round trip. `awb` = a specific MAWB or HAWB (12-month window); otherwise the active set.
 */
export async function loadAirShipments(cmpid: string | number, opts: { awb?: string; limit?: number; client?: string | null } = {}): Promise<ErpAirShipment[]> {
  const codes = await airScope(cmpid, opts.awb ? null : opts.client)
  if (codes.length === 0) return []
  const limit = Math.min(Math.max(opts.limit ?? 80, 1), 300)
  const where = opts.awb ? `${YEAR_SQL} AND (A.MAWBNO = @p1 OR A.CONTMAWB = @p1)` : ACTIVE_SQL
  const sets = await executeSP(
    `SET NOCOUNT ON;
     DECLARE @A TABLE (MAWBNO VARCHAR(20), HAWB VARCHAR(60), JOBNO VARCHAR(30), CONNAME VARCHAR(200), POL VARCHAR(10), POD VARCHAR(10),
                       ETD VARCHAR(12), ATD VARCHAR(12), ETA VARCHAR(12), ATA VARCHAR(12), DELIVERY VARCHAR(12), SHPTSTATUS VARCHAR(30), DOCDT VARCHAR(10));
     INSERT INTO @A
     SELECT DISTINCT TOP (${limit * 6}) LTRIM(RTRIM(A.MAWBNO)), LTRIM(RTRIM(A.CONTMAWB)), LTRIM(RTRIM(A.JOBNO)), LTRIM(RTRIM(A.CONNAME)),
            CASE WHEN A.POL = '600' THEN 'MAA' ELSE LTRIM(RTRIM(A.POL)) END, LTRIM(RTRIM(A.POD)),
            A.ETD, A.ATD, A.ETA, A.ATA, A.DELIVERY, UPPER(LTRIM(RTRIM(A.SHPTSTATUS))), A.DOCDT
       FROM TBL_CLIENT_KPI_DASHBOARD_PBI A
      WHERE A.MODE = 'AIR' AND LEN(LTRIM(RTRIM(A.MAWBNO))) = 11 AND ${where}
        AND A.CONCODE IN (SELECT VALUE FROM DBO.FN_SPLIT(@p0, ',') WHERE VALUE <> '')
      ORDER BY A.DOCDT DESC;
     DECLARE @C TABLE (consoleno VARCHAR(30), mawbno VARCHAR(20));
     INSERT INTO @C SELECT C.consoleno, C.mawbno FROM console_master C
      WHERE C.mode = 'a' AND C.mawbno IN (SELECT DISTINCT MAWBNO FROM @A)
        AND C.consoleno = (SELECT MAX(C2.consoleno) FROM console_master C2 WHERE C2.mode = 'a' AND C2.mawbno = C.mawbno);
     SELECT * FROM @A ORDER BY DOCDT DESC;
     SELECT C.consoleno, C.mawbno, C.airline, C.flightno, C.flightdt, C.actualflightno, C.actualflightdt, C.sentfrom, C.destination, C.transcity, C.eta
       FROM console_master C INNER JOIN @C X ON X.consoleno = C.consoleno;
     SELECT E.exptno, E.expt_ldgport, E.flightno, E.flightdt, E.actualflightno, E.actualflightdt, E.flightno1, E.transport1, E.etdport1, E.etaport1,
            E.flightno2, E.transport2, E.etdport2, E.etaport2, E.mawbdest
       FROM EXPT_MASTER E WHERE E.exptno IN (SELECT DISTINCT JOBNO FROM @A);
     SELECT J.consoleno, J.exptno, J.hawbno, J.noofpkgs, J.weight, J.chblwt, J.volume
       FROM console_jobdtls J INNER JOIN @C X ON X.consoleno = J.consoleno
      WHERE J.exptno IN (SELECT DISTINCT JOBNO FROM @A);
     SELECT J.consoleno, N = COUNT(*) FROM console_jobdtls J INNER JOIN @C X ON X.consoleno = J.consoleno GROUP BY J.consoleno;`,
    [codes.join(","), opts.awb ?? ""]
  )
  if (!sets) throw new Error("ERP air query failed")
  const [rows = [], consoles = [], expts = [], jobs = [], counts = []] = sets as unknown as Record<string, unknown>[][]

  const byAwb = new Map<string, Record<string, unknown>[]>()
  for (const r of rows) { const k = t(r.MAWBNO); if (!byAwb.has(k)) byAwb.set(k, []); byAwb.get(k)!.push(r) }
  const consoleOf = new Map(consoles.map((c) => [t(c.mawbno), c]))
  const exptOf = new Map(expts.map((e) => [t(e.exptno), e]))
  const countOf = new Map(counts.map((c) => [t(c.consoleno), Number(c.N) || 0]))

  const out: ErpAirShipment[] = []
  for (const [awb, rs] of byAwb) {
    if (out.length >= limit) break
    const r = rs[0]
    const c = consoleOf.get(awb)
    const consoleNo = c ? t(c.consoleno) : null
    const jobNos = [...new Set(rs.map((x) => t(x.JOBNO)))]
    const mine = jobs.filter((j) => t(j.consoleno) === consoleNo && jobNos.includes(t(j.exptno)))
    const hawbs: HawbLine[] = mine.length
      ? mine.map((j) => {
          const cbm = n(j.volume)
          return {
            hawb: t(j.hawbno), job: t(j.exptno), pieces: n(j.noofpkgs), grossKg: n(j.weight), chargeableKg: n(j.chblwt),
            volumeCbm: cbm, volumetricKg: cbm != null ? Math.round((cbm * 1_000_000) / 6000 * 10) / 10 : null,
            consignee: t(rs.find((x) => t(x.JOBNO) === t(j.exptno))?.CONNAME) || null,
          }
        })
      : [...new Map(rs.map((x) => [t(x.HAWB), x])).values()].map((x) => ({
          hawb: t(x.HAWB), job: t(x.JOBNO), pieces: null, grossKg: null, chargeableKg: null, volumeCbm: null, volumetricKg: null, consignee: t(x.CONNAME) || null,
        }))
    const origin = normalizeIata(c ? t(c.sentfrom) : "") ?? normalizeIata(t(r.POL))
    const destination = normalizeIata(c ? t(c.destination) : "") ?? normalizeIata(t(r.POD))
    const shipped = (consoleNo && countOf.get(consoleNo)) || 0
    out.push({
      awb, consoleNo, airlineName: c ? t(c.airline) || null : null,
      consignee: t(r.CONNAME) || null, hawbs,
      shared: !!consoleNo && shipped > mine.length,
      origin, destination,
      flight: normalizeFlight(c ? t(c.actualflightno) || t(c.flightno) : ""),
      flightDate: erpIso(c ? c.actualflightdt || c.flightdt : r.ETD),
      erpEta: erpIso(c?.eta) ?? erpIso(r.ETA),
      atd: erpIso(r.ATD), ata: erpIso(r.ATA), delivery: erpIso(r.DELIVERY),
      shptStatus: t(r.SHPTSTATUS),
      legs: legsFromErp(exptOf.get(t(r.JOBNO)), c, origin, destination),
      docdt: t(r.DOCDT),
    })
  }
  return out
}

/** Fallback AirTrack built from ERP data only (dates, no times). */
export function erpTrack(s: ErpAirShipment): AirTrack {
  const delivered = !!s.delivery || s.shptStatus === "DELIVERED"
  const status: AirStatus = delivered ? "DELIVERED" : s.ata ? "ARRIVED" : s.atd || s.shptStatus === "DEPARTED" ? "IN_TRANSIT"
    : s.shptStatus === "RECEPT" ? "RECEIVED" : "BOOKED"
  const legs = s.legs.map((l, i) => ({
    ...l,
    atd: i === 0 && s.atd ? l.std ?? `${s.atd}T00:00:00.000Z` : null,
    ata: delivered || (s.ata && i === s.legs.length - 1) ? l.sta ?? (s.ata ? `${s.ata}T00:00:00.000Z` : null) : null,
  }))
  return {
    awb: s.awb, provider: "ERP", ok: true, status, statusText: s.shptStatus || null,
    origin: s.origin, destination: s.destination, pieces: null, weight: null, legs, events: [],
    fetchedAt: new Date().toISOString(),
  }
}

// ------------------------- paginated MAWB list -----------------------------
export const AIR_PAGE_SIZE = 20
export type AirListFilter = "all" | "transit" | "delivered"

export interface AirListRaw {
  awb: string; hawbs: string[]; consignee: string | null; airline: string | null; origin: string | null; destination: string | null
  flight: string | null; etd: string | null; eta: string | null; delivery: string | null; shptStatus: string; cacheStatus: string
  cacheText: string | null; done: boolean; docdt: string // yyyymmdd
}
export interface AirListResult {
  rows: AirListRaw[]; total: number; page: number; pageSize: number
  counts: { all: number; inTransit: number; delivered: number }; clients: AirClientOption[]
}

const clientCache = new Map<string, { at: number; list: AirClientOption[] }>()

/**
 * Every air MAWB of the client for the last 12 months, grouped per MAWB, search + status filter in SQL,
 * 20/page. Order: not delivered first, then most recent job. Delivered = ERP delivery date / status or
 * the cached airline status. One DB round trip (counts, page, client list).
 */
export async function listAirShipments(
  cmpid: string | number,
  f: { page: number; q: string; filter: AirListFilter; client?: string | null },
): Promise<AirListResult> {
  const page = Math.max(1, Math.floor(f.page || 1))
  const [scope, codes] = await Promise.all([getScope(cmpid), airScope(cmpid, f.client)])
  const empty: AirListResult = { rows: [], total: 0, page, pageSize: AIR_PAGE_SIZE, counts: { all: 0, inTransit: 0, delivered: 0 }, clients: [] }
  if (codes.length === 0) return empty
  const q = t(f.q).toUpperCase().replace(/[\s-]/g, "").slice(0, 30)
  const statusWhere = f.filter === "transit" ? "WHERE DONE = 0" : f.filter === "delivered" ? "WHERE DONE = 1" : ""
  const ck = String(cmpid)
  const cached = clientCache.get(ck)
  const needClients = !cached || Date.now() - cached.at > 10 * 60_000
  const sets = await executeSP(
    `SET NOCOUNT ON;
     DECLARE @F TABLE (MAWBNO VARCHAR(20), DOCDT VARCHAR(10), POL VARCHAR(10), POD VARCHAR(10), ETD VARCHAR(12), ETA VARCHAR(12),
                       DELIVERY VARCHAR(12), SHPTSTATUS VARCHAR(30), AIRLINENAME VARCHAR(100), CONNAME VARCHAR(200), HAWBS VARCHAR(MAX),
                       FLIGHT VARCHAR(30), L_STATUS VARCHAR(20), L_TEXT VARCHAR(400), DONE INT);
     WITH base AS (
       SELECT MAWBNO = LTRIM(RTRIM(A.MAWBNO)), HAWB = LTRIM(RTRIM(A.CONTMAWB)), A.POL, A.POD, A.ETD, A.ETA, A.DELIVERY,
              SHPTSTATUS = UPPER(LTRIM(RTRIM(A.SHPTSTATUS))), A.AIRLINENAME, CONNAME = LTRIM(RTRIM(A.CONNAME)), A.DOCDT
         FROM TBL_CLIENT_KPI_DASHBOARD_PBI A
        WHERE A.MODE = 'AIR' AND LEN(LTRIM(RTRIM(A.MAWBNO))) = 11 AND ${YEAR_SQL}
          AND A.CONCODE IN (SELECT VALUE FROM DBO.FN_SPLIT(@p0, ',') WHERE VALUE <> '')
     ), m AS (
       SELECT MAWBNO, DOCDT = MAX(DOCDT), POL = MAX(POL), POD = MAX(POD), ETD = MAX(ETD), ETA = MAX(ETA), DELIVERY = MAX(ISNULL(DELIVERY, '')),
              SHPTSTATUS = MAX(SHPTSTATUS), AIRLINENAME = MAX(AIRLINENAME), CONNAME = MAX(CONNAME),
              HAWBS = STUFF((SELECT DISTINCT ',' + b2.HAWB FROM base b2 WHERE b2.MAWBNO = base.MAWBNO FOR XML PATH('')), 1, 1, '')
         FROM base GROUP BY MAWBNO
     )
     INSERT INTO @F
     SELECT m.MAWBNO, m.DOCDT, m.POL, m.POD, m.ETD, m.ETA, m.DELIVERY, m.SHPTSTATUS, m.AIRLINENAME, m.CONNAME, m.HAWBS,
            C.flightno, L.STATUS, LEFT(L.SUMMARY, 400),
            DONE = CASE WHEN m.DELIVERY <> '' OR m.SHPTSTATUS = 'DELIVERED' OR ISNULL(L.STATUS, '') = 'DELIVERED' THEN 1 ELSE 0 END
       FROM m
       OUTER APPLY (SELECT TOP 1 flightno = COALESCE(NULLIF(LTRIM(RTRIM(actualflightno)),''), flightno) FROM console_master
                     WHERE mode = 'a' AND mawbno = m.MAWBNO ORDER BY consoleno DESC) C
       LEFT JOIN dbo.MD_TRACKING_LIVE_CACHE L ON L.NUMBER = 'AWB' + m.MAWBNO
      WHERE (@p1 = '' OR m.MAWBNO LIKE '%' + @p1 + '%' OR m.HAWBS LIKE '%' + @p1 + '%'
             OR REPLACE(REPLACE(C.flightno, '-', ''), ' ', '') LIKE '%' + @p1 + '%');
     SELECT ALLN = COUNT(*), TRN = ISNULL(SUM(1 - DONE), 0), DLN = ISNULL(SUM(DONE), 0) FROM @F;
     SELECT * FROM (SELECT TOTAL = COUNT(*) OVER (), PN = ROW_NUMBER() OVER (ORDER BY DONE, DOCDT DESC, MAWBNO), * FROM @F ${statusWhere}) p
      WHERE PN > @p2 AND PN <= @p2 + ${AIR_PAGE_SIZE} ORDER BY PN;
     ${needClients ? `SELECT CODE = LTRIM(RTRIM(A.CONCODE)), NAME = MAX(LTRIM(RTRIM(A.CONNAME))) FROM TBL_CLIENT_KPI_DASHBOARD_PBI A
      WHERE A.MODE = 'AIR' AND ${YEAR_SQL} AND A.CONCODE IN (SELECT VALUE FROM DBO.FN_SPLIT(@p3, ',') WHERE VALUE <> '')
      GROUP BY LTRIM(RTRIM(A.CONCODE)) ORDER BY 2;` : ""}`,
    [codes.join(","), q, (page - 1) * AIR_PAGE_SIZE, scope.join(",")]
  )
  if (!sets) throw new Error("ERP air list query failed")
  const [countRows = [], rows = [], clientRows] = sets as unknown as Record<string, unknown>[][]
  let clients = cached?.list ?? []
  if (needClients && clientRows) {
    clients = clientRows.map((r) => ({ code: t(r.CODE), name: t(r.NAME) || t(r.CODE) })).filter((c) => c.code)
    clientCache.set(ck, { at: Date.now(), list: clients })
  }
  const c0 = countRows[0] ?? {}
  return {
    rows: rows.map((r) => ({
      awb: t(r.MAWBNO), hawbs: t(r.HAWBS).split(",").filter(Boolean), consignee: t(r.CONNAME) || null, airline: t(r.AIRLINENAME) || null,
      origin: normalizeIata(t(r.POL)), destination: normalizeIata(t(r.POD)), flight: normalizeFlight(t(r.FLIGHT)),
      etd: erpIso(r.ETD), eta: erpIso(r.ETA), delivery: erpIso(r.DELIVERY), shptStatus: t(r.SHPTSTATUS),
      cacheStatus: t(r.L_STATUS), cacheText: t(r.L_TEXT) || null, done: Number(r.DONE) === 1, docdt: t(r.DOCDT),
    })),
    total: Number(rows[0]?.TOTAL) || 0, page, pageSize: AIR_PAGE_SIZE,
    counts: { all: Number(c0.ALLN) || 0, inTransit: Number(c0.TRN) || 0, delivered: Number(c0.DLN) || 0 },
    clients,
  }
}

const summaryCache = new Map<string, { at: number; v: { inTransit: number } }>()
/** Cheap count of the client's air MAWBs in transit (for the nav / tab badge). Cached 60 s. */
export async function airInTransitCount(cmpid: string | number, client?: string | null): Promise<{ inTransit: number }> {
  const codes = await airScope(cmpid, client)
  if (codes.length === 0) return { inTransit: 0 }
  const k = `${cmpid}|${t(client)}`
  const hit = summaryCache.get(k)
  if (hit && Date.now() - hit.at < 60_000) return hit.v
  const rows = await executeQuery(
    `SELECT N = COUNT(DISTINCT LTRIM(RTRIM(A.MAWBNO))) FROM TBL_CLIENT_KPI_DASHBOARD_PBI A
      LEFT JOIN dbo.MD_TRACKING_LIVE_CACHE L ON L.NUMBER = 'AWB' + LTRIM(RTRIM(A.MAWBNO))
     WHERE A.MODE = 'AIR' AND LEN(LTRIM(RTRIM(A.MAWBNO))) = 11 AND ${ACTIVE_SQL}
       AND ISNULL(A.DELIVERY, '') = '' AND UPPER(LTRIM(RTRIM(A.SHPTSTATUS))) <> 'DELIVERED' AND ISNULL(L.STATUS, '') <> 'DELIVERED'
       AND A.CONCODE IN (SELECT VALUE FROM DBO.FN_SPLIT(@p0, ',') WHERE VALUE <> '')`,
    [codes.join(",")]
  )
  const v = { inTransit: Number(rows?.[0]?.N) || 0 }
  summaryCache.set(k, { at: Date.now(), v })
  return v
}

/** Airline row by 2-letter IATA carrier code (for callsigns of legs flown by another carrier). */
export async function airlineByIata(code: string): Promise<AirlineInfo | null> {
  await airlineInfo("000") // ensures the table is loaded
  for (const a of airlineCache?.map.values() ?? []) if (a.iata === code && a.icao) return a
  return null
}
