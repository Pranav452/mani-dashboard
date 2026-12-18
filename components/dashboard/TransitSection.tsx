'use client'

import { Bar, BarChart, CartesianGrid, Cell as RCell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { cn } from '@/lib/utils'
import { Cell, CellHead, ChartBox, DashTooltip, DC, Lab, Mosaic, RowItem, RowList, SectionHead, StatGrid, axisProps, gridProps, type DashCtx } from './ui'

const fmtDays = (d: number) => `${d >= 0 ? '+' : ''}${d.toFixed(1)}d`
const fmtPct = (p: number) => `${p >= 0 ? '+' : ''}${p.toFixed(1)}%`

function Delta({ has, days, pct }: { has: boolean; days: number; pct: number }) {
  if (!has) return <span className="text-d-mu">N/A</span>
  const tone = days > 0 ? 'text-d-rt' : days < 0 ? 'text-d-gt' : 'text-d-mu'
  return (
    <span className={cn('block leading-tight tabular-nums', tone)}>
      <span className="block text-xs font-semibold">{fmtDays(days)}</span>
      <span className="block text-[11px] font-normal opacity-80">{fmtPct(pct)}</span>
    </span>
  )
}

/** Delay bucket → fill: early = green, on time = ink, late buckets = reds with growing opacity. */
function delayFill(category: string): { fill: string; opacity: number } {
  if (category.includes('Early')) return { fill: DC.good, opacity: 1 }
  if (category.includes('On Time')) return { fill: DC.ink, opacity: 1 }
  if (category.includes('1-3')) return { fill: DC.bad, opacity: 0.45 }
  if (category.includes('4-7')) return { fill: DC.bad, opacity: 0.65 }
  if (category.includes('8-14')) return { fill: DC.bad, opacity: 0.85 }
  if (category.includes('15+')) return { fill: DC.bad, opacity: 1 }
  return { fill: DC.g2, opacity: 1 }
}

export function TransitSection(props: DashCtx) {
  const { kpis, delayDistribution, slowestShipments, setFullScreenCard } = props
  const L = kpis.legs
  const C = kpis.changes

  // ---- journey bar (cargo ready → ATD → ATA → delivery) ----
  const journey: { label: string; days: number; bg: string; fg: string }[] = []
  if (L.cargoToATD > 0) journey.push({ label: 'Pickup', days: L.cargoToATD, bg: DC.g2, fg: DC.inkt })
  if (L.depToArrival > 0) journey.push({ label: 'In transit', days: L.depToArrival, bg: DC.ink, fg: DC.inkt })
  if (L.ataToDelivery > 0) journey.push({ label: 'Delivery', days: L.ataToDelivery, bg: DC.g3, fg: DC.inkt })

  const legRows: { name: string; note: string; days: number; d?: any }[] = [
    { name: 'Pickup → Arrival', note: 'Cargo receipt to arrival', days: L.pickupToArrival, d: C.pickupToArrival },
    { name: 'Pickup → Delivery', note: 'Cargo receipt to delivery', days: L.pickupToDelivery, d: C.pickupToDelivery },
    { name: 'Departure → Arrival', note: 'ATD to ATA', days: L.depToArrival, d: C.depToArrival },
    { name: 'Departure → Delivery', note: 'ATD to delivery', days: L.depToDelivery, d: C.depToDelivery },
  ]
  if (L.cargoToATD > 0) legRows.push({ name: 'Cargo → ATD', note: 'Cargo receipt to departure', days: L.cargoToATD })
  if (L.ataToDelivery > 0) legRows.push({ name: 'ATA → Delivery', note: 'Arrival to delivery', days: L.ataToDelivery })

  // ---- delay distribution ----
  const hasDelay = !!delayDistribution && delayDistribution.length > 0
  const delayTotal = hasDelay ? delayDistribution.reduce((s: number, r: any) => s + (Number(r.Shipment_Count) || 0), 0) : 0
  const delayLate = hasDelay
    ? delayDistribution.filter((r: any) => String(r.Delay_Category || '').includes('Late')).reduce((s: number, r: any) => s + (Number(r.Shipment_Count) || 0), 0)
    : 0

  // ---- on-time ring ----
  const pct = Math.min(Math.max(Number(kpis.onTimePct) || 0, 0), 100)
  const R = 42
  const CIRC = 2 * Math.PI * R
  const hasOnTime = kpis.onTimeBase > 0
  const lateCount = hasOnTime ? kpis.onTimeBase - kpis.onTimeShipments : null
  const minT = kpis.minTransit > 0 ? kpis.minTransit : null
  const maxT = kpis.maxTransit > 0 ? kpis.maxTransit : null
  const avgT = Number(kpis.avgTransit) || 0
  const rangeOk = minT != null && maxT != null && maxT > minT
  const pos = (v: number) => (rangeOk ? Math.min(100, Math.max(0, ((v - minT!) / (maxT! - minT!)) * 100)) : 50)

  return (
    <>
      <SectionHead num="02" title="Transit" desc="Where the days go, and who is late" />
      <Mosaic minH={470}>
        {/* Journey legs */}
        <Cell span={hasDelay ? 5 : 7}>
          <CellHead
            title="Journey legs"
            sub="Average days · change vs last month and year"
            onExpand={() => setFullScreenCard({ type: 'transit-legs', data: { kpis } })}
          />
          {journey.length > 0 && (
            <div>
              <div className="flex h-[34px] gap-0.5 overflow-hidden rounded-lg">
                {journey.map((j) => (
                  <div
                    key={j.label}
                    title={`${j.label}: ${j.days.toFixed(1)} d`}
                    className="flex min-w-0 items-center justify-center overflow-hidden whitespace-nowrap text-xs font-semibold"
                    style={{ flex: j.days, background: j.bg, color: j.fg }}
                  >
                    {j.days.toFixed(1)} d
                  </div>
                ))}
              </div>
              <div className="mt-1.5 flex gap-0.5 text-[11px] text-d-mu">
                {journey.map((j) => (
                  <span key={j.label} className="min-w-0 truncate" style={{ flex: j.days }} title={j.label}>{j.label}</span>
                ))}
              </div>
            </div>
          )}
          <div className="-mb-2 flex justify-end gap-3 text-[11px] text-d-mu">
            <span className="w-[84px] text-right">vs last month</span>
            <span className="w-[84px] text-right">vs last year</span>
          </div>
          <RowList>
            {legRows.map((r) => (
              <RowItem key={r.name}>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.name}</div>
                  <div className="truncate text-[11px] text-d-mu">{r.note}</div>
                </div>
                <b className="w-14 shrink-0 text-right font-semibold tabular-nums">{Number(r.days).toFixed(1)} d</b>
                <span className="w-[84px] shrink-0 text-right">
                  {r.d ? <Delta has={r.d.hasMom} days={r.d.momDays} pct={r.d.momPct} /> : <span className="text-d-mu">–</span>}
                </span>
                <span className="w-[84px] shrink-0 text-right">
                  {r.d ? <Delta has={r.d.hasYoy} days={r.d.yoyDays} pct={r.d.yoyPct} /> : <span className="text-d-mu">–</span>}
                </span>
              </RowItem>
            ))}
          </RowList>
        </Cell>

        {/* Delay distribution */}
        {hasDelay && (
          <Cell span={4}>
            <CellHead
              title="Delay distribution"
              sub={`How late, when late · ${delayTotal.toLocaleString('en-US')} shipments`}
              onExpand={() => setFullScreenCard({ type: 'delay-distribution', data: { delayDistribution } })}
            />
            <ChartBox minH={220}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={delayDistribution} margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="Delay_Category" interval={0} {...axisProps} tick={{ ...axisProps.tick, fontSize: 10 }} />
                  <YAxis {...axisProps} width={44} />
                  <Tooltip
                    cursor={{ fill: 'var(--d-soft)' }}
                    content={
                      <DashTooltip
                        render={({ payload, label }) => (
                          <>
                            <div className="mb-1 font-semibold">{label}</div>
                            <div className="tabular-nums"><b>{payload[0].value}</b> shipments · {payload[0].payload.Percentage}% of total</div>
                          </>
                        )}
                      />
                    }
                  />
                  <Bar dataKey="Shipment_Count" radius={[6, 6, 0, 0]} maxBarSize={56}>
                    {delayDistribution.map((e: any, i: number) => {
                      const f = delayFill(String(e.Delay_Category || ''))
                      return <RCell key={i} fill={f.fill} fillOpacity={f.opacity} />
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartBox>
            <StatGrid
              items={[
                { label: 'Late', value: delayLate.toLocaleString('en-US'), tone: delayLate > 0 ? 'bad' : undefined },
                { label: 'Late share', value: delayTotal > 0 ? `${((delayLate / delayTotal) * 100).toFixed(1)}%` : 'N/A' },
                { label: 'Measured', value: delayTotal.toLocaleString('en-US') },
              ]}
            />
          </Cell>
        )}

        {/* On-time rate */}
        <Cell span={3}>
          <CellHead title="On-time rate" sub="ATA ≤ ETA" />
          <div className="relative mx-auto aspect-square w-full max-w-[200px]">
            <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label={hasOnTime ? `${pct.toFixed(0)} percent on time` : 'No on-time data'}>
              <circle cx="50" cy="50" r={R} fill="none" stroke="var(--d-soft)" strokeWidth={9} />
              {hasOnTime && (
                <circle cx="50" cy="50" r={R} fill="none" stroke="var(--d-g)" strokeWidth={9} strokeLinecap="round" strokeDasharray={`${(pct / 100) * CIRC} ${CIRC}`} />
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[40px] font-semibold leading-none tracking-[-0.04em] tabular-nums text-d-tx">{hasOnTime ? `${pct.toFixed(1)}%` : 'N/A'}</span>
              <span className="mt-1 text-xs text-d-mu">of {kpis.onTimeBase ?? 0} measured</span>
            </div>
          </div>
          <div className="flex flex-1 flex-col justify-end gap-3">
            <StatGrid
              items={[
                { label: 'Late', value: lateCount ?? 'N/A', tone: lateCount ? 'bad' : undefined },
                { label: 'With transit data', value: kpis.transitShipmentCount ?? 0 },
              ]}
            />
            <Lab>Transit range · days</Lab>
            <div className="relative mb-0.5 mt-2 h-2 rounded-full bg-d-soft">
              {rangeOk && <div className="absolute inset-y-0 rounded-full bg-d-g1" style={{ left: 0, right: 0 }} />}
              {rangeOk && <span className="absolute -top-[3px] h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-d-card bg-d-g" style={{ left: '0%' }} />}
              {rangeOk && <span className="absolute -top-[3px] h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-d-card bg-d-ink" style={{ left: `${pos(avgT)}%` }} />}
              {rangeOk && <span className="absolute -top-[3px] h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-d-card bg-d-r" style={{ left: '100%' }} />}
            </div>
            <div className="flex justify-between gap-2 text-xs">
              <span className="font-semibold text-d-gt">{minT ?? 'N/A'} fastest</span>
              <span className="font-semibold text-d-tx">{avgT.toFixed(1)} avg</span>
              <button type="button" className="font-semibold text-d-rt hover:underline" title="View slowest shipments" onClick={() => setFullScreenCard({ type: 'slowest-shipments', data: { slowestShipments } })}>{maxT ?? 'N/A'} slowest</button>
            </div>
          </div>
        </Cell>
      </Mosaic>
    </>
  )
}
