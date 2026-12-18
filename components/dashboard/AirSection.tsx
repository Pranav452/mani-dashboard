'use client'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cleanNum } from '@/lib/dashboard-logic'
import { Cell, CellHead, Mosaic, SectionHead, HBarRows, RowList, RowItem, Pill, Lab, Big, type DashCtx, type Tone } from './ui'

const fmt = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${(v / 1000).toFixed(1)}K` : new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(v))

function statusTone(s: string): 'ink' | 'good' | 'bad' {
  const v = s.toLowerCase()
  if (/(deliver|on[ -]?time|arrived|complete)/.test(v)) return 'good'
  if (/(delay|hold|late|exception|fail)/.test(v)) return 'bad'
  return 'ink'
}

export function AirSection(props: DashCtx) {
  const { isAirMode, airMetrics, laneStats = [], hawbStatusFilter, setHawbStatusFilter, chartData = [], setFullScreenCard, co2Summary = [], kpis, termFiles } = props
  if (!isAirMode) return null

  const airlines: any[] = airMetrics?.topAirlines || []
  const used = airlines.slice(0, 10)
  const maxUsed = Math.max(1, ...used.map((a) => a.shipments || 0))
  const transit = airlines.filter((a) => a.avgTransit != null).slice(0, 8)
  const worst = airMetrics?.worstAirline?.avgTransit || Math.max(1, ...transit.map((a) => a.avgTransit || 0))
  const minT = Math.min(...transit.map((a) => a.avgTransit))
  const maxT = Math.max(...transit.map((a) => a.avgTransit))
  const tone = (a: any): Tone => (transit.length > 1 && a.avgTransit === minT ? 'good' : transit.length > 1 && a.avgTransit === maxT ? 'bad' : 'ink')

  const co2 = co2Summary.find((r: any) => r.MODE === 'AIR')?.Total_CO2_Tonnes || kpis?.co2 || 0
  const lanes: any[] = laneStats.slice(0, 7)

  const airRows = chartData.filter((r: any) => r._mode === 'AIR')
  const statuses: string[] = Array.from(new Set<string>(airRows.map((r: any) => r.SHPTSTATUS || 'In Transit'))).sort()
  const rows = airRows.filter((r: any) => hawbStatusFilter === 'ALL' || (r.SHPTSTATUS || 'In Transit') === hawbStatusFilter)

  const hawbOf = (row: any) => {
    const raw = String(row.CONTMAWB || row.MAWB || 'Pending')
    if (raw === 'Pending') return raw
    if (raw.includes(',')) return Array.from(new Set(raw.split(',').map((p) => p.trim()))).join(', ')
    if (raw.length % 2 === 0) {
      const h = raw.length / 2
      if (raw.substring(0, h) === raw.substring(h)) return raw.substring(0, h)
    }
    return raw
  }

  return (
    <>
      <SectionHead num="07" title="Air freight" desc="Airlines, routings and house air waybills" id="sec-07" />
      <Mosaic minH={430}>
        <Cell span={4}>
          <CellHead title="Airlines used" sub="Air waybills · top 10" />
          {used.length ? (
            <HBarRows rows={used.map((a) => ({ name: a.airline, value: String(a.shipments), pct: ((a.shipments || 0) / maxUsed) * 100 }))} />
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-d-mu">No airline data</div>
          )}
        </Cell>
        <Cell span={4}>
          <CellHead title="Airline transit times" sub="Average days · best green, worst red" />
          {transit.length ? (
            <HBarRows rows={transit.map((a) => ({ name: a.airline, value: `${a.avgTransit.toFixed(1)} d`, pct: (a.avgTransit / worst) * 100, tone: tone(a) }))} />
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-d-mu">No transit data</div>
          )}
        </Cell>
        <Cell span={4}>
          <div className="flex items-end justify-between gap-3">
            <div>
              <Lab>Air freight CO₂</Lab>
              <div className="mt-2 flex items-baseline gap-2"><Big>{fmt(co2)}</Big><span className="text-sm text-d-mu">metric tons</span></div>
            </div>
            {kpis?.shipments != null && <Pill>{kpis.shipments} {termFiles || 'AWBs'}</Pill>}
          </div>
          <CellHead title="Air line routings" sub="Flights per lane" onExpand={() => setFullScreenCard({ type: 'air-routings', data: { laneStats } })} />
          <RowList>
            {lanes.length === 0 && <div className="flex flex-1 items-center justify-center text-sm text-d-mu">No routings</div>}
            {lanes.map((lane, i) => {
              const [o, d] = String(lane.name).split(' → ')
              return (
                <RowItem key={i}>
                  <span className="w-24 shrink-0 truncate font-mono font-semibold" title={o}>{o || 'Unknown'}</span>
                  <span className="text-d-mu">→</span>
                  <span className="min-w-0 flex-1 truncate font-mono font-semibold" title={d}>{d || 'Unknown'}</span>
                  <span className="shrink-0 text-xs tabular-nums text-d-mu">{lane.shipments} flights</span>
                </RowItem>
              )
            })}
          </RowList>
        </Cell>
      </Mosaic>

      <Mosaic minH={300}>
        <Cell span={12}>
          <CellHead
            title="HAWB & order tracking"
            sub="Up to 50 rows · filter by status"
            right={
              <Select value={hawbStatusFilter} onValueChange={setHawbStatusFilter}>
                <SelectTrigger className="h-8 w-[150px] border-d-line bg-d-card text-xs text-d-tx"><SelectValue placeholder="Filter by status" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  {statuses.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            }
            onExpand={() => setFullScreenCard({ type: 'hawb-tracking', data: { chartData } })}
          />
          <div className="max-h-[360px] min-h-0 flex-1 overflow-auto rounded-[10px] border border-d-line">
            <table className="w-full min-w-[680px] text-left text-[13px]">
              <thead className="sticky top-0 z-10 bg-d-card">
                <tr className="border-b border-d-line">
                  {['HAWB / MAWB', 'Order no.', 'Origin → destination', 'Weight (t)', 'Status'].map((h, i) => (
                    <th key={h} className={`px-3.5 py-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-d-mu ${i === 3 ? 'text-right' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 50).map((row: any, i: number) => {
                  const status = String(row.SHPTSTATUS || 'In Transit')
                  return (
                    <tr key={i} className="border-b border-d-line last:border-b-0 hover:bg-d-soft">
                      <td className="max-w-[220px] truncate px-3.5 py-3 font-mono text-xs font-medium text-d-tx">{hawbOf(row)}</td>
                      <td className="px-3.5 py-3 font-mono text-xs text-d-tx">{row.ORDERNO || 'N/A'}</td>
                      <td className="px-3.5 py-3 text-d-tx">{row.POL} <span className="text-d-mu">→</span> {row.POD}</td>
                      <td className="px-3.5 py-3 text-right tabular-nums text-d-tx">{(cleanNum(row.CONT_GRWT) / 1000).toFixed(2)}</td>
                      <td className="px-3.5 py-3"><Pill tone={statusTone(status)}>{status}</Pill></td>
                    </tr>
                  )
                })}
                {rows.length === 0 && (
                  <tr><td colSpan={5} className="px-3.5 py-10 text-center text-d-mu">No Air Waybill data available for the selected filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Cell>
      </Mosaic>
    </>
  )
}
