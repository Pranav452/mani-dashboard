'use client'

import { Bar, BarChart, CartesianGrid, Cell as RCell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Cell, CellHead, ChartBox, DashTooltip, DC, HBarRows, Lab, Mosaic, RowItem, RowList, SectionHead, StatGrid, axisProps, gridProps, type DashCtx, type Tone } from './ui'
import { cn } from '@/lib/utils'

export function CarriersSection(props: DashCtx) {
  const { kpis, linerOnTimePerformance, carrierStats, clientStats, setFullScreenCard, isSeaMode, isAirMode } = props

  const hasReliability = Array.isArray(linerOnTimePerformance) && linerOnTimePerformance.length > 0
  const liners: any[] = isSeaMode ? (kpis?.liner?.topLiners ?? []).slice(0, 8) : []
  const best = kpis?.liner?.bestLiner
  const worst = kpis?.liner?.worstLiner
  const maxTransit = Math.max(1, ...liners.map((l) => Number(l.avgTransit) || 0))
  const carriers: any[] = (carrierStats ?? []).slice(0, 7)
  const clients: any[] = clientStats ?? []
  const maxTons = Math.max(1, ...clients.map((c) => Number(c.tons) || 0))
  const term = isAirMode ? 'Airline' : 'Liner'

  const showLinerCell = !!isSeaMode
  const showRel = hasReliability

  return (
    <>
      <SectionHead num="04" title="Carriers & clients" desc="Reliability, volume and who ships most" />

      {(showRel || showLinerCell) && (
        <Mosaic minH={420}>
          {showRel && (
            <Cell span={showLinerCell ? 8 : 12}>
              <CellHead
                title={`${term} on-time performance`}
                sub="Which carriers are reliable vs problematic"
                onExpand={() => setFullScreenCard({ type: 'carrier-reliability', data: { linerOnTimePerformance } })}
              />
              <div className="grid flex-1 auto-rows-fr grid-cols-1 gap-px overflow-hidden rounded-[10px] border border-d-line bg-d-line sm:grid-cols-2 lg:grid-cols-3">
                {linerOnTimePerformance.slice(0, 9).map((l: any, i: number) => {
                  const pct = parseFloat(l.OnTime_Percentage || 0)
                  const tone: Tone = pct >= 90 ? 'good' : pct < 80 ? 'bad' : 'ink'
                  const barBg = tone === 'good' ? 'bg-d-g' : tone === 'bad' ? 'bg-d-r' : 'bg-d-ink'
                  const txt = tone === 'good' ? 'text-d-gt' : tone === 'bad' ? 'text-d-rt' : 'text-d-tx'
                  return (
                    <div key={`rel-${i}`} className="flex min-h-[96px] min-w-0 flex-col justify-between gap-2.5 bg-d-card p-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-d-tx" title={l.LINER_NAME}>{l.LINER_NAME}</span>
                        <span className="shrink-0 text-[11px] text-d-mu">{l.Total_Shipments} shp</span>
                      </div>
                      <div className={cn('text-[32px] font-semibold leading-none tracking-[-0.04em] tabular-nums', txt)}>
                        {pct.toFixed(pct % 1 === 0 ? 0 : 1)}<span className="text-base">%</span>
                      </div>
                      <div>
                        <div className="h-[5px] overflow-hidden rounded-full bg-d-soft">
                          <div className={cn('h-full rounded-full', barBg)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
                        </div>
                        <div className="mt-1.5 flex justify-between gap-2 text-[11px] text-d-mu">
                          <span>On time {l.OnTime_Shipments}</span>
                          <span>Late {l.Late_Shipments}</span>
                          <span>Avg {parseFloat(l.Avg_Delay_Days || 0).toFixed(1)} d</span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </Cell>
          )}

          {showLinerCell && (
            <Cell span={showRel ? 4 : 12}>
              <CellHead title={`Top ${term.toLowerCase()}s by avg transit`} sub="Days · best in green, worst in red" />
              <StatGrid
                cols={2}
                items={[
                  {
                    label: 'Best',
                    tone: 'good',
                    value: best ? best.liner : 'N/A',
                    sub: best ? `${Number(best.avgTransit).toFixed(1)} d · ${best.shipments} shp` : undefined,
                  },
                  {
                    label: 'Worst',
                    tone: 'bad',
                    value: worst ? worst.liner : 'N/A',
                    sub: worst ? `${Number(worst.avgTransit).toFixed(1)} d · ${worst.shipments} shp` : undefined,
                  },
                ]}
              />
              <HBarRows
                valueWidth={56}
                nameWidth={96}
                rows={liners.map((l, i) => ({
                  key: `${l.liner}-${i}`,
                  name: String(l.liner),
                  value: `${Number(l.avgTransit).toFixed(1)} d`,
                  pct: ((Number(l.avgTransit) || 0) / maxTransit) * 100,
                  tone: (i === 0 ? 'good' : i === liners.length - 1 && liners.length > 1 ? 'bad' : 'mute') as Tone,
                }))}
              />
            </Cell>
          )}
        </Mosaic>
      )}

      <Mosaic minH={380}>
        <Cell span={6}>
          <CellHead title="Top carriers by volume" sub="Loads · sea = shipping line, air = airline (MAWB prefix)" />
          <ChartBox minH={260}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={carriers} margin={{ top: 22, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="name" {...axisProps} interval={0} tickFormatter={(v: string) => (String(v).length > 10 ? String(v).slice(0, 9) + '…' : v)} />
                <YAxis {...axisProps} allowDecimals={false} />
                <Tooltip
                  cursor={{ fill: 'var(--d-soft)' }}
                  content={<DashTooltip render={({ payload, label }) => (<><div className="font-semibold">{label}</div><div className="tabular-nums">{payload[0].value} loads</div></>)} />}
                />
                <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={56} animationDuration={300}>
                  {carriers.map((_, i) => (
                    <RCell key={i} fill={i === 0 ? DC.ink : DC.g2} />
                  ))}
                  <LabelList dataKey="value" position="top" style={{ fill: 'var(--d-tx)', fontSize: 11, fontWeight: 600 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
        </Cell>

        <Cell span={6}>
          <CellHead title="Top clients by volume" sub="Shipments and tonnage" />
          <RowList>
            {clients.map((c, i) => (
              <RowItem key={c.name + i}>
                <span className="w-[18px] shrink-0 font-mono text-[11px] text-d-mu">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium" title={c.name}>{c.name}</div>
                  <div className="text-[11px] text-d-mu">{c.shipments} shipments</div>
                </div>
                <div className="hidden h-2 w-[120px] shrink-0 overflow-hidden rounded-full bg-d-soft sm:block">
                  <div className="h-full rounded-full bg-d-ink" style={{ width: `${Math.max(2, ((Number(c.tons) || 0) / maxTons) * 100)}%` }} />
                </div>
                <b className="w-[78px] shrink-0 text-right font-semibold tabular-nums">{Number(c.tons).toFixed(1)} t</b>
              </RowItem>
            ))}
          </RowList>
          {clients.length === 0 && <Lab>No client data</Lab>}
        </Cell>
      </Mosaic>
    </>
  )
}
