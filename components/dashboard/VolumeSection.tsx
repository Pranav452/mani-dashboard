'use client'

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { format } from 'date-fns'
import { cn } from '@/lib/utils'
import { cleanNum } from '@/lib/dashboard-logic'
import { Big, Cell, CellHead, DC, DashTooltip, ChartBox, Mosaic, RowItem, RowList, SectionHead, Seg, axisProps, gridProps, type DashCtx } from './ui'

const METRICS = [
  { value: 'weight', label: 'Weight' },
  { value: 'teu', label: 'TEU' },
  { value: 'cbm', label: 'CBM' },
] as const
type Metric = (typeof METRICS)[number]['value']

const UNIT: Record<string, string> = { weight: 't', teu: 'TEU', cbm: 'm³', shipments: '' }

/** "2026-03" | "202603" -> Date (first of month) or null */
function monthDate(s: string): Date | null {
  try {
    if (/^\d{6}$/.test(s)) return new Date(`${s.substring(0, 4)}-${s.substring(4, 6)}-01`)
    if (s.includes('-')) return new Date(s.length === 7 ? `${s}-01` : s)
  } catch {
    /* fall through */
  }
  return null
}
function monthLabel(s: string, fmt: string) {
  const d = monthDate(s)
  if (!d || isNaN(d.getTime())) return s
  return format(d, fmt)
}

export function VolumeSection(props: DashCtx) {
  return (
    <>
      <SectionHead num="01" title="Volume" desc="Weight, TEU and CBM over time" id="sec-01" />
      <Mosaic minH={520}>
        <VolumeCell {...props} />
        <RecentCell {...props} />
      </Mosaic>
    </>
  )
}

function VolumeCell(props: DashCtx) {
  const { kpis, monthlyTrend, monthlyTrendWithPrev, trendMetric, setTrendMetric, compareEnabled, setCompareEnabled, metricConfig, formatNumber, setFullScreenCard, isAirMode } = props
  const trend: { date: string; val: number }[] = monthlyTrend || []
  const metricKey = (trendMetric || 'weight') as string
  const unit = UNIT[metricKey] ?? ''

  const total: number =
    metricKey === 'teu' ? kpis?.teu ?? 0 : metricKey === 'cbm' ? kpis?.cbm ?? 0 : metricKey === 'shipments' ? kpis?.shipments ?? 0 : kpis?.weight ?? 0

  const last = trend.length ? trend[trend.length - 1].val : 0
  const prevVal = trend.length > 1 ? trend[trend.length - 2].val : 0
  const hasDelta = trend.length > 1 && prevVal > 0
  const deltaPct = hasDelta ? ((last - prevVal) / prevVal) * 100 : 0

  let peak: { date: string; val: number } | null = null
  trend.forEach((t) => {
    if (!peak || t.val > peak.val) peak = t
  })
  const peakPt = peak as { date: string; val: number } | null

  const last6 = trend.slice(-6)
  const max6 = Math.max(1, ...last6.map((t) => t.val))
  const gid = 'vol-g'

  return (
    <Cell span={8}>
      <CellHead
        title={`${isAirMode ? 'Air freight' : 'Shipment'} volume`}
        sub="Monthly totals · this period against the one before"
        right={<Seg<Metric> label="Metric" options={[...METRICS]} value={(['weight', 'teu', 'cbm'].includes(metricKey) ? metricKey : 'weight') as Metric} onChange={(v) => setTrendMetric(v)} />}
        onExpand={() => setFullScreenCard({ type: 'volume-analysis', data: { monthlyTrend, monthlyTrendWithPrev, trendMetric, metricConfig, compareEnabled } })}
      />

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Big>
          {formatNumber(total)}
          {unit && <span className="ml-1.5 text-sm font-medium tracking-normal text-d-mu">{unit}</span>}
        </Big>
        {hasDelta && (
          <span className={cn('text-sm font-semibold tabular-nums', deltaPct >= 0 ? 'text-d-gt' : 'text-d-rt')}>
            {deltaPct >= 0 ? '▲' : '▼'} {Math.abs(deltaPct).toFixed(1)}%
          </span>
        )}
        {hasDelta && <span className="text-[13px] text-d-mu">last month vs the month before</span>}
        <div className="ml-auto flex items-center gap-4">
          {peakPt && peakPt.val > 0 && (
            <span className="hidden text-xs text-d-mu sm:inline">
              Peak {monthLabel(peakPt.date, 'MMM yyyy')} · {formatNumber(peakPt.val)}
              {unit && ` ${unit}`}
            </span>
          )}
          <label className="flex cursor-pointer items-center gap-2 text-xs text-d-mu">
            Compare previous
            <button
              type="button"
              role="switch"
              aria-checked={!!compareEnabled}
              aria-label="Toggle compare previous period"
              onClick={() => setCompareEnabled((v: boolean) => !v)}
              className={cn('relative h-5 w-9 rounded-full transition-colors', compareEnabled ? 'bg-d-ink' : 'bg-d-g1')}
            >
              <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-d-card shadow-sm transition-all', compareEnabled ? 'right-0.5' : 'left-0.5')} />
            </button>
          </label>
        </div>
      </div>

      <ChartBox minH={280}>
        {trend.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-d-mu">No volume data for this selection</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={monthlyTrendWithPrev} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={DC.g3} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={DC.g3} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="date" {...axisProps} dy={8} tickFormatter={(v) => monthLabel(String(v), 'MMM')} />
              <YAxis {...axisProps} width={44} tickFormatter={(v) => formatNumber(v)} />
              <Tooltip
                cursor={{ stroke: DC.g2, strokeDasharray: '4 4' }}
                content={
                  <DashTooltip
                    render={({ payload, label }) => (
                      <>
                        <div className="mb-1 font-semibold">{monthLabel(String(label), 'MMM yyyy')}</div>
                        {payload.map((p: any, i: number) => (
                          <div key={i} className="flex items-center gap-2 tabular-nums">
                            <span className="h-2 w-2 rounded-full" style={{ background: p.dataKey === 'prev' ? DC.g2 : DC.ink }} />
                            {p.dataKey === 'prev' ? 'Previous month' : METRICS.find((m) => m.value === metricKey)?.label || 'Value'}: <b>{formatNumber(p.value)}</b>
                          </div>
                        ))}
                      </>
                    )}
                  />
                }
              />
              {compareEnabled && <Area type="monotone" dataKey="prev" stroke={DC.g2} strokeWidth={1.5} strokeDasharray="4 5" fill="none" connectNulls dot={false} activeDot={{ r: 4, strokeWidth: 0 }} isAnimationActive={false} />}
              <Area type="monotone" dataKey="val" stroke={DC.ink} strokeWidth={2.2} fill={`url(#${gid})`} dot={false} activeDot={{ r: 5, strokeWidth: 0, fill: DC.ink }} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </ChartBox>

      {last6.length > 0 && (
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[10px] border border-d-line bg-d-line sm:grid-cols-6">
          {last6.map((t, i) => (
            <div key={t.date} className="min-w-0 bg-d-card px-3 py-2.5">
              <div className="truncate text-[11px] text-d-mu">{monthLabel(t.date, 'MMM yyyy')}</div>
              <div className="mb-2 mt-0.5 truncate text-[15px] font-semibold tabular-nums text-d-tx">{formatNumber(t.val)}</div>
              <div className="h-1 overflow-hidden rounded-full bg-d-soft">
                <div className={cn('h-full rounded-full', i === last6.length - 1 ? 'bg-d-ink' : 'bg-d-g2')} style={{ width: `${Math.max(2, (t.val / max6) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </Cell>
  )
}

function RecentCell(props: DashCtx) {
  const { recentShipments, searchQuery, termShipments, handleRowClick } = props
  const rows: any[] = recentShipments || []
  const searching = !!searchQuery
  const shown = searching ? rows : rows.slice(0, 8)

  return (
    <Cell span={4}>
      <CellHead
        title={`Recent ${termShipments}`}
        sub={searching ? `${rows.length} matching · scroll for all` : 'Newest 8 · opens the shipment drawer'}
      />
      {shown.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-sm text-d-mu">Nothing to show</div>
      ) : (
        // absolute inner scroller: a long search result never stretches the row, rows fill the cell otherwise
        <div className="relative min-h-[320px] flex-1">
          <div className="absolute inset-0 overflow-y-auto">
            <RowList className="min-h-full">
              {shown.map((row: any, idx: number) => {
                const mode = row._mode === 'SEA-AIR' ? 'S+A' : row._mode || '—'
                return (
                  <RowItem key={`${row.JOBNO ?? 'r'}-${idx}`} onClick={() => handleRowClick(row)} className="min-h-12">
                    <span className="flex h-6 w-9 shrink-0 items-center justify-center rounded-md border border-d-line font-mono text-[10px] font-medium text-d-mu">{mode}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{row.CONNAME || 'Unknown'}</div>
                      <div className="truncate font-mono text-[11px] text-d-mu">
                        {row.JOBNO}
                        {row.POL ? ` · ${row.POL}` : ''}
                      </div>
                    </div>
                    <b className="shrink-0 font-semibold tabular-nums">{(cleanNum(row.CONT_GRWT) / 1000).toFixed(1)} t</b>
                  </RowItem>
                )
              })}
            </RowList>
          </div>
        </div>
      )}
    </Cell>
  )
}
