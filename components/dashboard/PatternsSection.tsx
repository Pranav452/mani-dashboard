'use client'

import { format } from 'date-fns'
import { Bar, BarChart, CartesianGrid, Cell as RCell, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  Mosaic, Cell, CellHead, Lab, Big, StatGrid, RowList, RowItem, ChartBox, DashTooltip, DC, axisProps, gridProps, SectionHead,
  type DashCtx,
} from './ui'

const n0 = (v: any) => {
  const x = parseFloat(v)
  return Number.isFinite(x) ? x : 0
}

/** Status colour: delivered = green, in transit = ink, delayed/exception = red, rest greys. */
function statusFill(name: string, idx: number): string {
  const s = String(name || '').toLowerCase()
  if (s.includes('deliver')) return DC.good
  if (s.includes('delay') || s.includes('exception') || s.includes('late') || s.includes('hold') || s.includes('cancel')) return DC.bad
  if (s.includes('transit')) return DC.ink
  const greys = [DC.g3, DC.g2, DC.g1]
  return greys[idx % greys.length]
}

export function PatternsSection(props: DashCtx) {
  const {
    shipmentStatusBreakdown, statusStats, modeStats, modeMonthly, totalModes,
    containerSizeImpact, weekOfMonthPattern, transshipment, setFullScreenCard, isSeaMode,
  } = props

  const hasStatus = !!shipmentStatusBreakdown && shipmentStatusBreakdown.length > 0
  const modes: { name: string; value: number }[] = modeStats || []
  const hasMode = modes.length > 0
  const hasSize = !!isSeaMode && !!containerSizeImpact && containerSizeImpact.length > 0
  const hasWeek = !!isSeaMode && !!weekOfMonthPattern && weekOfMonthPattern.length > 0
  const hasTrans = !!transshipment && transshipment.total > 0

  // ---- Row 1 ----
  const statusRows: any[] = hasStatus ? shipmentStatusBreakdown : []
  const statusTotal = statusRows.reduce((a, s) => a + n0(s.Count), 0)
  const containerStatus: any[] = (statusStats || []).filter((s: any) => s && s.value > 0)

  const modeTotal = Math.max(totalModes || 0, 1)
  const modeColor = (i: number) => DC.series[i % DC.series.length]

  // ---- Row 2 spans ----
  const row2 = [hasSize, hasWeek, hasTrans].filter(Boolean).length
  const span2 = (row2 === 1 ? 12 : row2 === 2 ? 6 : 4) as 4 | 6 | 12

  const laneRows: any[] = hasTrans ? (transshipment.byLane || []).slice(0, 8) : []
  const carrierRows: any[] = hasTrans ? (transshipment.byCarrier || []).slice(0, 8) : []

  return (
    <>
      <SectionHead num="05" title="Status & patterns" desc="What is moving, and when it slips" id="sec-05" />

      {(hasStatus || hasMode) && (
        <Mosaic minH={430}>
          {hasStatus && (
            <Cell span={hasMode ? 5 : 12}>
              <CellHead
                title="Current status"
                sub="Shipments and TEU by status"
                onExpand={() => setFullScreenCard({ type: 'status-breakdown', data: { shipmentStatusBreakdown } })}
              />
              <div className="flex items-baseline gap-2.5">
                <Big>{statusTotal.toLocaleString()}</Big>
                <span className="text-[13px] text-d-mu">shipments in selection</span>
              </div>
              <div className="flex h-[30px] gap-0.5 overflow-hidden rounded-lg">
                {statusRows.map((s, i) => (
                  <div
                    key={i}
                    title={`${s.Status}: ${n0(s.Percentage).toFixed(1)}%`}
                    style={{ flex: Math.max(n0(s.Count), 0.0001), background: statusFill(s.Status, i) }}
                  />
                ))}
              </div>
              <RowList>
                {statusRows.map((s, i) => (
                  <RowItem key={i}>
                    <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: statusFill(s.Status, i) }} />
                    <span className="min-w-0 flex-1 truncate" title={s.Status}>{s.Status}</span>
                    <span className="shrink-0 text-d-mu">{n0(s.Total_TEU).toFixed(1)} TEU</span>
                    <b className="w-12 shrink-0 text-right font-semibold tabular-nums">{s.Count}</b>
                    <span className="w-12 shrink-0 text-right tabular-nums text-d-mu">{n0(s.Percentage).toFixed(1)}%</span>
                  </RowItem>
                ))}
              </RowList>
              {containerStatus.length > 0 && (
                <StatGrid
                  cols={Math.min(containerStatus.length, 4)}
                  items={containerStatus.slice(0, 4).map((s: any) => ({ label: `Container · ${s.name}`, value: s.value.toLocaleString() }))}
                />
              )}
            </Cell>
          )}

          {hasMode && (
            <Cell span={hasStatus ? 7 : 12}>
              <CellHead title="Mode insights" sub="Shipments per month, by mode" />
              <div
                className="grid gap-px overflow-hidden rounded-[10px] border border-d-line bg-d-line"
                style={{ gridTemplateColumns: `repeat(${Math.min(modes.length, 3)}, minmax(0, 1fr))` }}
              >
                {modes.map((m, i) => (
                  <div key={m.name} className="min-w-0 bg-d-card px-3.5 py-3">
                    <div className="flex items-center gap-2 text-xs text-d-mu">
                      <span className="h-[3px] w-3.5 shrink-0 rounded-sm" style={{ background: modeColor(i) }} />
                      <span className="truncate">{m.name}</span>
                    </div>
                    <div className="mt-1 truncate text-2xl font-semibold tabular-nums tracking-tight text-d-tx">
                      {m.value.toLocaleString()}{' '}
                      <span className="text-xs font-medium text-d-mu">{Math.round((m.value / modeTotal) * 100)}%</span>
                    </div>
                  </div>
                ))}
              </div>
              <ChartBox minH={240}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={modeMonthly || []} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis
                      dataKey="month"
                      {...axisProps}
                      tickFormatter={(v: string) => {
                        try { return format(new Date(v + '-01'), 'MMM') } catch { return v }
                      }}
                    />
                    <YAxis {...axisProps} allowDecimals={false} />
                    <Tooltip content={<DashTooltip />} cursor={{ stroke: 'var(--d-line)' }} />
                    {modes.map((m, i) => (
                      <Line
                        key={m.name}
                        type="monotone"
                        dataKey={m.name}
                        stroke={modeColor(i)}
                        strokeWidth={2.2}
                        dot={false}
                        activeDot={{ r: 5, strokeWidth: 0 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </ChartBox>
              <div className="flex flex-wrap gap-4 text-xs text-d-mu">
                {modes.map((m, i) => (
                  <span key={m.name} className="inline-flex items-center gap-1.5">
                    <span className="h-[3px] w-3.5 rounded-sm" style={{ background: modeColor(i) }} />
                    {m.name}
                  </span>
                ))}
              </div>
            </Cell>
          )}
        </Mosaic>
      )}

      {row2 > 0 && (
        <Mosaic minH={430}>
          {hasSize && (
            <Cell span={span2}>
              <CellHead
                title="Container size impact"
                sub="On-time % by size · sea"
                onExpand={() => setFullScreenCard({ type: 'container-size', data: { containerSizeImpact } })}
              />
              <ChartBox minH={240}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={containerSizeImpact} margin={{ top: 20, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="Container_Size" {...axisProps} />
                    <YAxis {...axisProps} domain={[0, 100]} unit="%" />
                    <Tooltip
                      cursor={{ fill: 'var(--d-soft)' }}
                      content={
                        <DashTooltip
                          render={({ payload, label }) => {
                            const d = payload[0].payload
                            return (
                              <>
                                <div className="mb-1 font-semibold">{label}</div>
                                <div className="tabular-nums"><b>{n0(d.OnTime_Percentage).toFixed(1)}%</b> on-time</div>
                                <div className="text-d-mu">{d.Total_Shipments} shipments</div>
                                <div className="text-d-mu">Avg delay: {n0(d.Avg_Delay_Days).toFixed(1)} days</div>
                              </>
                            )
                          }}
                        />
                      }
                    />
                    <Bar dataKey="OnTime_Percentage" radius={[6, 6, 0, 0]} maxBarSize={56}>
                      {containerSizeImpact.map((e: any, i: number) => (
                        <RCell key={i} fill={n0(e.OnTime_Percentage) >= 80 ? DC.ink : DC.bad} />
                      ))}
                      <LabelList
                        dataKey="OnTime_Percentage"
                        position="top"
                        formatter={(v: any) => `${n0(v).toFixed(0)}%`}
                        style={{ fill: 'var(--d-tx)', fontSize: 11, fontWeight: 600 }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartBox>
              <div className="text-xs text-d-mu">Ink at 80% or above, red below</div>
            </Cell>
          )}

          {hasWeek && (
            <Cell span={span2}>
              <CellHead
                title="Week-of-month pattern"
                sub="On-time % by week"
                onExpand={() => setFullScreenCard({ type: 'week-pattern', data: { weekOfMonthPattern } })}
              />
              <ChartBox minH={240}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={weekOfMonthPattern} margin={{ top: 12, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="Week_Of_Month" {...axisProps} />
                    <YAxis {...axisProps} unit="%" domain={['dataMin - 5', 'dataMax + 5']} tickFormatter={(v: number) => String(Math.round(v))} />
                    <Tooltip
                      cursor={{ stroke: 'var(--d-line)' }}
                      content={
                        <DashTooltip
                          render={({ payload, label }) => {
                            const d = payload[0].payload
                            return (
                              <>
                                <div className="mb-1 font-semibold">{label}</div>
                                <div className="tabular-nums"><b>{n0(d.OnTime_Percentage).toFixed(1)}%</b> on-time</div>
                                <div className="text-d-mu">{d.Total_Shipments} shipments</div>
                              </>
                            )
                          }}
                        />
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey="OnTime_Percentage"
                      stroke={DC.ink}
                      strokeWidth={2.4}
                      dot={{ r: 4.5, fill: DC.ink, stroke: DC.card, strokeWidth: 2 }}
                      activeDot={{ r: 6, strokeWidth: 0 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </ChartBox>
              <StatGrid
                cols={Math.min(weekOfMonthPattern.length, 4)}
                items={weekOfMonthPattern.slice(0, 4).map((w: any) => ({
                  label: String(w.Week_Of_Month),
                  value: `${n0(w.OnTime_Percentage).toFixed(0)}%`,
                  sub: `${w.Total_Shipments} shp`,
                  tone: n0(w.OnTime_Percentage) >= 80 ? ('good' as const) : ('bad' as const),
                }))}
              />
            </Cell>
          )}

          {hasTrans && (
            <Cell span={span2}>
              <CellHead
                title="Transshipment"
                sub="Direct vs transshipped · sea only"
                onExpand={() => setFullScreenCard({ type: 'transshipment', data: { transshipment } })}
              />
              <div className="flex items-baseline gap-2.5">
                <Big>{transshipment.transPct.toFixed(0)}%</Big>
                <span className="text-[13px] text-d-mu">
                  transshipped
                  {transshipment.trans.avgDays > 0 && transshipment.direct.avgDays > 0 &&
                    ` · ${transshipment.trans.avgDays - transshipment.direct.avgDays >= 0 ? '+' : ''}${(transshipment.trans.avgDays - transshipment.direct.avgDays).toFixed(1)} days`}
                </span>
              </div>
              <div className="flex h-3.5 gap-0.5 overflow-hidden rounded-full">
                <div className="bg-d-r" style={{ flex: Math.max(transshipment.transPct, 0.0001) }} />
                <div className="bg-d-ink" style={{ flex: Math.max(100 - transshipment.transPct, 0.0001) }} />
              </div>
              <div className="flex justify-between text-xs text-d-mu">
                <span><b className="text-d-rt">{transshipment.trans.count.toLocaleString()}</b> transshipped</span>
                <span><b className="text-d-tx">{transshipment.direct.count.toLocaleString()}</b> direct</span>
              </div>
              <RowList>
                {[
                  { label: 'Transshipped', value: `${transshipment.trans.count}`, sub: `${transshipment.transPct.toFixed(1)}% of sea` },
                  { label: 'Direct', value: `${transshipment.direct.count}`, sub: `${(100 - transshipment.transPct).toFixed(1)}% of sea` },
                  { label: 'Avg transit · transshipped', value: `${transshipment.trans.avgDays.toFixed(1)} d`, sub: `${transshipment.trans.teu.toFixed(0)} TEU` },
                  { label: 'Avg transit · direct', value: `${transshipment.direct.avgDays.toFixed(1)} d`, sub: `${transshipment.direct.teu.toFixed(0)} TEU` },
                ].map((r) => (
                  <RowItem key={r.label}>
                    <span className="min-w-0 flex-1 truncate text-d-mu">{r.label}</span>
                    <b className="shrink-0 font-semibold tabular-nums">{r.value}</b>
                    <span className="w-24 shrink-0 truncate text-right text-[11px] text-d-mu">{r.sub}</span>
                  </RowItem>
                ))}
              </RowList>
            </Cell>
          )}
        </Mosaic>
      )}

      {hasTrans && (carrierRows.length > 0 || laneRows.length > 0) && (
        <Mosaic minH={390}>
          {carrierRows.length > 0 && (
            <Cell span={laneRows.length > 0 ? 6 : 12}>
              <CellHead title="Transshipped by carrier" sub="Transshipped vs direct · top 8" />
              <div className="flex flex-1 flex-col justify-between gap-1">
                {carrierRows.map((r) => {
                  const tot = Math.max(r.total, 1)
                  return (
                    <div key={r.name} className="flex min-h-[30px] flex-1 items-center gap-3 text-[13px]">
                      <span className="w-[110px] shrink-0 truncate text-d-tx" title={r.name}>{r.name}</span>
                      <div className="flex h-2 flex-1 gap-px overflow-hidden rounded-full bg-d-soft">
                        <div className="h-full bg-d-r" style={{ width: `${(r.trans / tot) * 100}%` }} />
                        <div className="h-full bg-d-ink" style={{ width: `${(r.direct / tot) * 100}%` }} />
                      </div>
                      <b className="w-20 shrink-0 text-right font-semibold tabular-nums">{r.trans} / {r.total}</b>
                    </div>
                  )
                })}
              </div>
              <div className="flex gap-4 text-xs text-d-mu">
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-d-r" />Transshipped</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-d-ink" />Direct</span>
              </div>
            </Cell>
          )}
          {laneRows.length > 0 && (
            <Cell span={carrierRows.length > 0 ? 6 : 12}>
              <CellHead title="Top transshipped lanes" sub="Transshipped / total · share" />
              <RowList>
                {laneRows.map((l) => (
                  <RowItem key={l.name}>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs" title={l.name}>{l.name}</span>
                    <span className="shrink-0 tabular-nums text-d-mu">{l.trans} / {l.total}</span>
                    <b className="w-12 shrink-0 text-right font-semibold tabular-nums text-d-rt">{l.transPct.toFixed(0)}%</b>
                  </RowItem>
                ))}
              </RowList>
              <Lab className="sr-only">Lanes</Lab>
            </Cell>
          )}
        </Mosaic>
      )}
    </>
  )
}
