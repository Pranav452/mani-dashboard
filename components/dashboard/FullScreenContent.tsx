'use client'

// Expanded (full-screen) view content for every dashboard card. Pure functions: the dashboard passes its
// state in `data` (+ optional `ctx`). Strict monochrome: ink / greys + green (good) + red (bad) via --d-* tokens.
import type { ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { format } from 'date-fns'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, LabelList, Line, LineChart, Pie, PieChart,
  ReferenceLine, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis,
} from 'recharts'
import { cn } from '@/lib/utils'
import { parseDateValue } from '@/lib/dashboard-logic'
import { SlowestShipmentsView } from '@/components/SlowestShipmentsView'
import { SlowestShipmentsTable } from '@/components/SlowestShipmentsTable'
import { ContainerStatusView } from '@/components/ContainerStatusView'
import { ContainerStatusTable } from '@/components/ContainerStatusTable'
import { HawbTrackingTable } from '@/components/HawbTrackingTable'
import { AirLanesTable } from '@/components/AirLanesTable'
import { DC, DashTooltip, Lab, Pill, axisProps, gridProps, type DashCtx } from '@/components/dashboard/ui'

import { DotRouteMap } from '@/components/dashboard/DotRouteMap'

// ---------------------------------------------------------------- titles

const TITLES: Record<string, string> = {
  'deliveries': 'Deliveries Overview',
  'volume-analysis': 'Shipment Volume Analysis',
  'tonnage-origin': 'Tonnage by Origin',
  'top-lanes': 'Top Lanes',
  'transit-legs': 'Transit Legs Breakdown',
  'teu-distribution': 'TEU Distribution',
  'liner-performance': 'Liner Performance',
  'delay-distribution': 'Delay Distribution',
  'carrier-reliability': 'Carrier Reliability',
  'container-size': 'Container Size Impact',
  'week-pattern': 'Week-of-Month Pattern',
  'status-breakdown': 'Shipment Status Breakdown',
  'mode-insights': 'Mode Insights',
  'map': 'Shipment Routing Map',
  'slowest-shipments': 'Slowest Shipments Details',
  'container-status': 'Container Delivery Status',
  'air-routings': 'Air Line Routings',
  'hawb-tracking': 'HAWB & Order Tracking',
  'airline-performance': 'Airline Performance Details',
  'transshipment': 'Transshipment Analysis',
}

const DESCRIPTIONS: Record<string, string> = {
  'deliveries': 'Comprehensive delivery metrics and KPIs',
  'volume-analysis': 'Detailed volume trends and analysis',
  'tonnage-origin': 'Tonnage breakdown by origin port',
  'top-lanes': 'Top shipping lanes by volume',
  'transit-legs': 'Detailed transit leg analysis',
  'teu-distribution': 'TEU distribution across origins and modes',
  'liner-performance': 'Detailed liner performance metrics',
  'delay-distribution': 'Delay severity distribution analysis',
  'carrier-reliability': 'Carrier reliability and on-time performance',
  'container-size': 'Impact of container size on delays',
  'week-pattern': 'Weekly pattern analysis',
  'status-breakdown': 'Current shipment status breakdown',
  'mode-insights': 'Mode distribution and insights',
  'map': 'Interactive shipment routing visualization',
  'slowest-shipments': 'Containers and orders with longest transit times, grouped by container number',
  'container-status': 'Track container performance with status indicators for planned vs actual transit days',
  'air-routings': 'Detailed view of all flight paths and volumes',
  'hawb-tracking': 'Comprehensive list of all House Air Waybills and tracking statuses',
  'airline-performance': 'Detailed performance metrics for all airlines',
  'transshipment': 'Direct vs transshipped sea shipments by carrier, lane and job',
}

export function getFullScreenTitle(type: string): string {
  return TITLES[type] || 'Full Screen View'
}

export function getFullScreenDescription(type: string): string {
  return DESCRIPTIONS[type] || ''
}

// ---------------------------------------------------------------- helpers

const num = (v: any) => {
  const n = typeof v === 'number' ? v : parseFloat(v)
  return Number.isFinite(n) ? n : 0
}
const fmt = (v: any, d = 1) => num(v).toLocaleString(undefined, { maximumFractionDigits: d })
const trunc = (s: any, n = 28) => {
  const t = String(s ?? '')
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}
/** Ink at decreasing strength, mixed into the card colour: a monochrome ramp for multi-slice charts. */
const shade = (i: number, n: number) => {
  const p = n <= 1 ? 100 : Math.round(100 - (i / (n - 1)) * 72)
  return `color-mix(in srgb, var(--d-ink) ${p}%, var(--d-card))`
}
const axisBig = { ...axisProps, tick: { fill: 'var(--d-mu)', fontSize: 12 } }
const cursor = { fill: 'var(--d-soft)' }
const legendStyle = { fontSize: 12, color: 'var(--d-mu)' }
const labelStyle = { fill: 'var(--d-tx)', fontSize: 12, fontWeight: 600 }
const axisTitle = (value: string, angle = -90) => ({ value, angle, position: 'insideLeft' as const, style: { fill: 'var(--d-mu)', fontSize: 12, fontWeight: 500, textAnchor: 'middle' as const } })

/** Fills the body: charts use height 100% of this. */
function Fill({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('h-full min-h-[420px] w-full min-w-0', className)}>{children}</div>
}

/** Tall category charts: height grows with rows, scrolls inside instead of squeezing/overlapping labels. */
function ScrollChart({ rows, rowH = 38, children }: { rows: number; rowH?: number; children: ReactNode }) {
  return (
    <div className="h-full min-h-[420px] w-full overflow-y-auto overflow-x-hidden">
      <div style={{ height: Math.max(rows * rowH + 56, 0), minHeight: '100%' }}>{children}</div>
    </div>
  )
}

const labelWidth = (rows: any[], key: string, max = 260) =>
  Math.min(max, Math.max(80, 16 + rows.reduce((m, r) => Math.max(m, String(r?.[key] ?? '').length), 0) * 6.6))

function Empty({ text = 'No data for the current filters' }: { text?: string }) {
  return <div className="flex h-full min-h-[240px] items-center justify-center text-sm text-d-mu">{text}</div>
}

function Donut({ items, centerLabel, unit = '' }: { items: { name: string; value: number; extra?: string }[]; centerLabel: string; unit?: string }) {
  const rows = items.filter((i) => i.value > 0)
  if (!rows.length) return <Empty />
  const total = rows.reduce((s, r) => s + r.value, 0)
  return (
    <div className="flex h-full min-h-[420px] flex-col gap-6 lg:flex-row">
      <div className="relative min-h-[340px] min-w-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={rows} dataKey="value" nameKey="name" innerRadius="60%" outerRadius="92%" paddingAngle={1} stroke="var(--d-card)" strokeWidth={2} isAnimationActive={false}>
              {rows.map((_, i) => <Cell key={i} fill={shade(i, rows.length)} />)}
            </Pie>
            <RechartsTooltip content={<DashTooltip render={({ payload }) => {
              const p = payload[0]
              return <div className="tabular-nums"><div className="font-semibold">{p.name}</div><div>{fmt(p.value)}{unit} · {((p.value / total) * 100).toFixed(1)}%</div></div>
            }} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-4xl font-semibold tracking-tight tabular-nums text-d-tx">{fmt(total, 0)}</span>
          <Lab>{centerLabel}</Lab>
        </div>
      </div>
      <div className="min-h-0 w-full overflow-y-auto lg:w-[380px] lg:shrink-0">
        {rows.map((r, i) => (
          <div key={r.name + i} className="flex items-center gap-3 border-t border-d-line py-2.5 text-sm first:border-t-0">
            <span className="h-3 w-3 shrink-0 rounded-sm border border-d-line" style={{ background: shade(i, rows.length) }} />
            <span className="min-w-0 flex-1 truncate text-d-tx" title={r.name}>{r.name}</span>
            <span className="shrink-0 font-semibold tabular-nums text-d-tx">{fmt(r.value)}{unit}</span>
            <span className="w-14 shrink-0 text-right tabular-nums text-d-mu">{((r.value / total) * 100).toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Horizontal ranked bars with value labels. */
function HBars({ rows, nameKey, valueKey, unit = '', domain, colorFor, refLine }: { rows: any[]; nameKey: string; valueKey: string; unit?: string; domain?: [number, number]; colorFor?: (r: any) => string; refLine?: number }) {
  if (!rows.length) return <Empty />
  return (
    <ScrollChart rows={rows.length}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 64, bottom: 4, left: 4 }} barCategoryGap="22%">
          <CartesianGrid {...gridProps} horizontal={false} vertical />
          <XAxis type="number" {...axisBig} domain={domain} />
          <YAxis type="category" dataKey={nameKey} width={labelWidth(rows, nameKey)} interval={0} {...axisBig} tick={{ fill: 'var(--d-tx)', fontSize: 12 }} tickFormatter={(v) => trunc(v, 34)} />
          <RechartsTooltip cursor={cursor} content={<DashTooltip render={({ payload, label }) => <div className="tabular-nums"><div className="font-semibold">{label}</div><div>{fmt(payload[0].value)}{unit}</div></div>} />} />
          {refLine != null && <ReferenceLine x={refLine} stroke="var(--d-g2)" strokeDasharray="4 4" />}
          <Bar dataKey={valueKey} radius={[0, 6, 6, 0]} maxBarSize={26} isAnimationActive={false}>
            {rows.map((r, i) => <Cell key={i} fill={colorFor ? colorFor(r) : DC.ink} />)}
            <LabelList dataKey={valueKey} position="right" formatter={(v: any) => `${fmt(v)}${unit}`} style={labelStyle} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ScrollChart>
  )
}

const pctColor = (p: number) => (p >= 80 ? DC.good : p >= 60 ? DC.g2 : DC.bad)

// ---------------------------------------------------------------- chart tab

export function renderFullScreenChart(type: string, data: any, _ctx?: DashCtx): ReactNode {
  if (!data) return <Empty />
  switch (type) {
    case 'volume-analysis': {
      const rows = data.monthlyTrendWithPrev || data.monthlyTrend || []
      if (!rows.length) return <Empty />
      const label = data.metricConfig?.[data.trendMetric]?.label
      return (
        <Fill>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 16, right: 24, bottom: 4, left: 8 }}>
              <defs>
                <linearGradient id="fsVolGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--d-ink)" stopOpacity={0.16} />
                  <stop offset="100%" stopColor="var(--d-ink)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="date" {...axisBig} minTickGap={24} />
              <YAxis {...axisBig} width={64} label={label ? axisTitle(label) : undefined} />
              <RechartsTooltip cursor={{ stroke: 'var(--d-g2)' }} content={<DashTooltip render={({ payload, label: l }) => (
                <div className="tabular-nums"><div className="mb-1 font-semibold">{l}</div>{payload.map((p, i) => <div key={i}>{p.dataKey === 'prev' ? 'Previous' : label || 'Value'}: <b>{fmt(p.value)}</b></div>)}</div>
              )} />} />
              {data.compareEnabled && <Legend wrapperStyle={legendStyle} formatter={(v) => (v === 'prev' ? 'Previous period' : label || 'Current')} />}
              {data.compareEnabled && <Area type="monotone" dataKey="prev" stroke="var(--d-g2)" strokeWidth={2} strokeDasharray="5 4" fill="none" dot={false} isAnimationActive={false} />}
              <Area type="monotone" dataKey="val" stroke="var(--d-ink)" strokeWidth={2.5} fill="url(#fsVolGradient)" dot={{ r: 3, fill: 'var(--d-card)', stroke: 'var(--d-ink)', strokeWidth: 2 }} activeDot={{ r: 5 }} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </Fill>
      )
    }
    case 'tonnage-origin':
      return <HBars rows={data.originStats || []} nameKey="name" valueKey="val" unit=" t" />
    case 'top-lanes': {
      const lanes: any[] = data.laneStats || []
      if (!lanes.length) return <Empty />
      const top = lanes[0]?.weight || 1
      return (
        <div className="mx-auto w-full max-w-5xl">
          {lanes.slice(0, 50).map((lane, idx) => (
            <div key={idx} className="flex items-center gap-4 border-t border-d-line py-3 first:border-t-0">
              <span className="w-8 shrink-0 text-right font-mono text-xs text-d-mu">{String(idx + 1).padStart(2, '0')}</span>
              <span className="w-[220px] min-w-0 shrink-0 truncate text-sm font-medium text-d-tx lg:w-[320px]" title={lane.name}>{lane.name}</span>
              <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-d-soft">
                <div className={cn('h-full rounded-full', idx === 0 ? 'bg-d-ink' : 'bg-d-g2')} style={{ width: `${Math.max(2, Math.min((lane.weight / top) * 100, 100))}%` }} />
              </div>
              <b className="w-24 shrink-0 text-right text-sm tabular-nums text-d-tx">{num(lane.weight).toFixed(1)} t</b>
            </div>
          ))}
        </div>
      )
    }
    case 'transit-legs': {
      const l = data.kpis?.legs || {}
      const rows = [
        { leg: 'Pickup → Arrival', days: num(l.pickupToArrival) },
        { leg: 'Pickup → Delivery', days: num(l.pickupToDelivery) },
        { leg: 'Departure → Arrival', days: num(l.depToArrival) },
        { leg: 'Departure → Delivery', days: num(l.depToDelivery) },
        { leg: 'Cargo receipt → ATD', days: num(l.cargoToATD) },
        { leg: 'ATA → Delivery', days: num(l.ataToDelivery) },
      ]
      return <HBars rows={rows} nameKey="leg" valueKey="days" unit=" d" />
    }
    case 'teu-distribution':
      return <Donut centerLabel="Total TEU" items={(data.originModeTEU || []).map((i: any) => ({ name: `${i.ORIGIN} - ${i.MODE}`, value: num(i.Total_TEU) }))} />
    case 'status-breakdown':
      return <Donut centerLabel="Shipments" items={(data.shipmentStatusBreakdown || []).map((i: any) => ({ name: String(i.Status ?? 'Unknown'), value: num(i.Count) }))} />
    case 'delay-distribution': {
      const rows = data.delayDistribution || []
      if (!rows.length) return <Empty />
      return (
        <Fill>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 28, right: 24, bottom: 8, left: 8 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="Delay_Category" {...axisBig} interval={0} tick={{ fill: 'var(--d-tx)', fontSize: 12 }} />
              <YAxis {...axisBig} width={64} label={axisTitle('Shipment count')} />
              <RechartsTooltip cursor={cursor} content={<DashTooltip render={({ payload, label }) => <div className="tabular-nums"><div className="font-semibold">{label}</div><div>{fmt(payload[0].value, 0)} shipments</div></div>} />} />
              <Bar dataKey="Shipment_Count" radius={[8, 8, 0, 0]} maxBarSize={96} isAnimationActive={false}>
                {rows.map((e: any, i: number) => {
                  const c = String(e.Delay_Category || '')
                  const fill = c.includes('Early') || c.includes('On Time') ? DC.good : c.includes('1-3') ? DC.g3 : c.includes('4-7') ? DC.g2 : DC.bad
                  return <Cell key={i} fill={fill} />
                })}
                <LabelList dataKey="Shipment_Count" position="top" style={labelStyle} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Fill>
      )
    }
    case 'container-size': {
      const rows = data.containerSizeImpact || []
      if (!rows.length) return <Empty />
      return (
        <Fill>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 28, right: 24, bottom: 8, left: 8 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="Container_Size" {...axisBig} interval={0} tick={{ fill: 'var(--d-tx)', fontSize: 12 }} />
              <YAxis {...axisBig} width={64} domain={[0, 100]} unit="%" label={axisTitle('On-time %')} />
              <ReferenceLine y={80} stroke="var(--d-g2)" strokeDasharray="4 4" label={{ value: '80% target', position: 'insideTopRight', fill: 'var(--d-mu)', fontSize: 11 }} />
              <RechartsTooltip cursor={cursor} content={<DashTooltip render={({ payload, label }) => <div className="tabular-nums"><div className="font-semibold">{label}</div><div>{num(payload[0].value).toFixed(1)}% on-time</div><div className="text-d-mu">{payload[0].payload.Total_Shipments} shipments</div></div>} />} />
              <Bar dataKey="OnTime_Percentage" radius={[8, 8, 0, 0]} maxBarSize={96} isAnimationActive={false}>
                {rows.map((e: any, i: number) => <Cell key={i} fill={pctColor(num(e.OnTime_Percentage))} />)}
                <LabelList dataKey="OnTime_Percentage" position="top" formatter={(v: any) => `${num(v).toFixed(1)}%`} style={labelStyle} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Fill>
      )
    }
    case 'week-pattern': {
      const rows = data.weekOfMonthPattern || []
      if (!rows.length) return <Empty />
      return (
        <Fill>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 28, right: 32, bottom: 8, left: 8 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="Week_of_Month" {...axisBig} padding={{ left: 24, right: 24 }} />
              <YAxis {...axisBig} width={64} domain={[0, 100]} unit="%" label={axisTitle('On-time %')} />
              <RechartsTooltip cursor={{ stroke: 'var(--d-g2)' }} content={<DashTooltip render={({ payload, label }) => <div className="tabular-nums"><div className="font-semibold">Week {label}</div><div>{num(payload[0].value).toFixed(1)}% on-time</div><div className="text-d-mu">{payload[0].payload.Total_Shipments} shipments</div></div>} />} />
              <Line type="monotone" dataKey="OnTime_Percentage" stroke="var(--d-ink)" strokeWidth={2.5} dot={{ r: 5, fill: 'var(--d-card)', stroke: 'var(--d-ink)', strokeWidth: 2 }} activeDot={{ r: 7 }} isAnimationActive={false}>
                <LabelList dataKey="OnTime_Percentage" position="top" offset={12} formatter={(v: any) => `${num(v).toFixed(1)}%`} style={labelStyle} />
              </Line>
            </LineChart>
          </ResponsiveContainer>
        </Fill>
      )
    }
    case 'carrier-reliability': {
      const rows = (data.linerOnTimePerformance || []).map((r: any) => ({ ...r, pct: num(r.OnTime_Percentage) }))
      return <HBars rows={rows} nameKey="LINER_NAME" valueKey="pct" unit="%" domain={[0, 100]} colorFor={(r) => pctColor(r.pct)} refLine={80} />
    }
    case 'transshipment': {
      const rows = data.transshipment?.byCarrier || []
      if (!rows.length) return <Empty />
      return (
        <ScrollChart rows={rows.length}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 32, bottom: 4, left: 4 }} barCategoryGap="22%">
              <CartesianGrid {...gridProps} horizontal={false} vertical />
              <XAxis type="number" {...axisBig} />
              <YAxis type="category" dataKey="name" width={labelWidth(rows, 'name')} interval={0} {...axisBig} tick={{ fill: 'var(--d-tx)', fontSize: 12 }} tickFormatter={(v) => trunc(v, 34)} />
              <RechartsTooltip cursor={cursor} />
              <Legend wrapperStyle={legendStyle} verticalAlign="top" />
              <Bar dataKey="trans" name="Transshipped" stackId="a" fill="var(--d-ink)" maxBarSize={26} isAnimationActive={false} />
              <Bar dataKey="direct" name="Direct" stackId="a" fill="var(--d-g2)" maxBarSize={26} radius={[0, 6, 6, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </ScrollChart>
      )
    }
    case 'map':
      return (
        <Fill className="overflow-hidden rounded-xl border border-d-line">
          <DotRouteMap markers={data.mapMarkers} routes={data.mapRoutes} />
        </Fill>
      )
    case 'slowest-shipments':
      return <div className="h-full min-h-0 min-w-0"><SlowestShipmentsView data={data.slowestShipments} /></div>
    case 'container-status':
      return <div className="h-full min-h-0 min-w-0"><ContainerStatusView data={data.slowestShipments} /></div>
    case 'air-routings':
    case 'hawb-tracking':
    case 'airline-performance':
      return null
    default:
      return <Empty text="Chart view not available" />
  }
}

// ---------------------------------------------------------------- details tab

const NUMERIC = /^[-+]?[\d.,]+\s*(%|t|d)?$/

function SimpleTable({ headers, rows, maxH = 'max-h-[calc(94vh-190px)]', cell }: { headers: string[]; rows: ReactNode[][]; maxH?: string; cell?: (v: ReactNode, col: number) => ReactNode }) {
  if (!rows.length) return <div className="py-6 text-sm text-d-mu">No data for the current filters</div>
  const numeric = headers.map((_, c) => rows.every((r) => { const v = r[c]; return v == null || v === '-' || typeof v === 'number' || (typeof v === 'string' && NUMERIC.test(v.trim())) || (typeof v === 'object') }) && rows.some((r) => typeof r[c] === 'number' || (typeof r[c] === 'string' && NUMERIC.test(String(r[c]).trim()))))
  return (
    <div className={cn('min-w-0 overflow-auto rounded-xl border border-d-line', maxH)}>
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-d-soft">
          <tr>
            {headers.map((h, c) => (
              <th key={h} className={cn('whitespace-nowrap border-b border-d-line px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-d-mu', numeric[c] ? 'text-right' : 'text-left')}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-d-line first:border-t-0 hover:bg-d-soft/60">
              {r.map((c, j) => {
                const content = cell ? cell(c, j) : c
                return (
                  <td key={j} className={cn('max-w-[320px] truncate px-4 py-2.5 text-d-tx', numeric[j] ? 'text-right tabular-nums' : 'text-left', j === 0 && 'font-medium')} title={typeof c === 'string' || typeof c === 'number' ? String(c) : undefined}>
                    {content ?? '-'}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2.5">
      <h4 className="text-[13px] font-semibold tracking-tight text-d-tx">{title}</h4>
      {children}
    </div>
  )
}

const dateOut = (v: any) => (v ? format(parseDateValue(v) || new Date(0), 'dd MMM yyyy') : '-')

export function renderFullScreenDetails(type: string, data: any, _ctx?: DashCtx): ReactNode {
  if (!data) return null
  switch (type) {
    case 'carrier-reliability':
      return (
        <SimpleTable
          headers={['Carrier', 'Total', 'On-time', 'Late', 'On-time %']}
          rows={(data.linerOnTimePerformance || []).map((l: any) => [l.LINER_NAME, l.Total_Shipments, l.OnTime_Shipments, l.Late_Shipments, num(l.OnTime_Percentage)])}
          cell={(v, c) => {
            if (c === 2) return <span className="text-d-gt">{v}</span>
            if (c === 3) return <span className="text-d-rt">{v}</span>
            if (c === 4) { const p = Number(v); return <Pill tone={p >= 80 ? 'good' : p < 60 ? 'bad' : 'ink'}>{p.toFixed(1)}%</Pill> }
            return v
          }}
        />
      )
    case 'volume-analysis': {
      const rows = data.monthlyTrendWithPrev || data.monthlyTrend || []
      return <SimpleTable headers={['Period', data.metricConfig?.[data.trendMetric]?.label || 'Value', ...(data.compareEnabled ? ['Previous'] : [])]}
        rows={rows.map((r: any) => [r.date || r.name, fmt(r.val ?? r.value ?? 0), ...(data.compareEnabled ? [fmt(r.prev ?? 0)] : [])])} />
    }
    case 'tonnage-origin':
      return <SimpleTable headers={['Origin (POL)', 'Tonnage (t)']} rows={(data.originStats || []).map((r: any) => [r.name, Number(r.val).toLocaleString()])} />
    case 'top-lanes':
      return <SimpleTable headers={['Lane', 'Weight (t)']} rows={(data.laneStats || []).map((l: any) => [l.name, num(l.weight).toFixed(1)])} />
    case 'transit-legs': {
      const l = data.kpis?.legs || {}
      return <SimpleTable headers={['Leg', 'Avg days']} rows={[
        ['Pickup → Arrival', num(l.pickupToArrival).toFixed(1)],
        ['Pickup → Delivery', num(l.pickupToDelivery).toFixed(1)],
        ['Departure → Arrival', num(l.depToArrival).toFixed(1)],
        ['Departure → Delivery', num(l.depToDelivery).toFixed(1)],
        ['Cargo receipt → ATD', num(l.cargoToATD).toFixed(1)],
        ['ATA → Delivery', num(l.ataToDelivery).toFixed(1)],
      ]} />
    }
    case 'teu-distribution':
      return <SimpleTable headers={['Origin', 'Mode', 'TEU']} rows={(data.originModeTEU || []).map((r: any) => [r.ORIGIN, r.MODE, num(r.Total_TEU).toFixed(1)])} />
    case 'delay-distribution':
      return <SimpleTable headers={['Category', 'Shipments']} rows={(data.delayDistribution || []).map((r: any) => [r.Delay_Category, r.Shipment_Count])} />
    case 'container-size':
      return <SimpleTable headers={['Size', 'Shipments', 'On-Time %']} rows={(data.containerSizeImpact || []).map((r: any) => [r.Container_Size, r.Total_Shipments, `${num(r.OnTime_Percentage).toFixed(1)}%`])} />
    case 'week-pattern':
      return <SimpleTable headers={['Week of month', 'Shipments', 'On-Time %']} rows={(data.weekOfMonthPattern || []).map((r: any) => [r.Week_of_Month, r.Total_Shipments, `${num(r.OnTime_Percentage).toFixed(1)}%`])} />
    case 'status-breakdown':
      return <SimpleTable headers={['Status', 'Count', '% of total', 'TEU']} rows={(data.shipmentStatusBreakdown || []).map((r: any) => [r.Status, r.Count, `${num(r.Percentage).toFixed(1)}%`, num(r.Total_TEU).toFixed(1)])} />
    case 'transshipment': {
      const t = data.transshipment
      if (!t) return null
      const cap = 'max-h-[420px]'
      return (
        <div className="space-y-7">
          <Section title="Summary">
            <SimpleTable maxH={cap} headers={['Type', 'Jobs', 'Avg transit (d)', 'Tons', 'TEU']} rows={[
              ['Transshipped', t.trans.count, t.trans.avgDays.toFixed(1), t.trans.tons.toFixed(1), t.trans.teu.toFixed(0)],
              ['Direct', t.direct.count, t.direct.avgDays.toFixed(1), t.direct.tons.toFixed(1), t.direct.teu.toFixed(0)],
            ]} />
          </Section>
          <Section title="By carrier">
            <SimpleTable maxH={cap} headers={['Carrier', 'Transshipped', 'Direct', '% transshipped']} rows={t.byCarrier.map((c: any) => [c.name, c.trans, c.direct, `${c.transPct.toFixed(0)}%`])} />
          </Section>
          <Section title="By lane">
            <SimpleTable maxH={cap} headers={['Lane', 'Transshipped', 'Direct', '% transshipped']} rows={t.byLane.map((c: any) => [c.name, c.trans, c.direct, `${c.transPct.toFixed(0)}%`])} />
          </Section>
          <Section title="Transshipped jobs">
            <SimpleTable maxH={cap} headers={['Job', 'Client', 'Carrier', 'Lane', 'Vessel', 'ATD', 'ATA']} rows={t.transJobs.slice(0, 300).map((r: any) => [r.JOBNO, r.CONNAME, r._carrier || r.LINER_NAME, `${r.POL || '?'} → ${r.POD || '?'}`, r.VSL_NAME || r.CONT_VESSEL || '-', dateOut(r.ATD), dateOut(r.ATA)])} />
          </Section>
        </div>
      )
    }
    case 'slowest-shipments':
      return <div className="h-full min-h-0 min-w-0"><SlowestShipmentsTable data={data.slowestShipments} /></div>
    case 'container-status':
      return <div className="h-full min-h-0 min-w-0"><ContainerStatusTable data={data.slowestShipments} /></div>
    case 'air-routings':
      return <div className="h-full min-h-0 min-w-0"><AirLanesTable data={data} /></div>
    case 'hawb-tracking':
      return <div className="h-full min-h-0 min-w-0"><HawbTrackingTable data={data.chartData} /></div>
    case 'airline-performance':
      return (
        <SimpleTable
          headers={['Airline', 'Code', 'Shipments', 'MAWBs', 'Weight (t)', 'Avg transit (d)']}
          rows={(data.airlinePerformance || []).map((a: any) => [a.Airline_Name, a.Airline_Code, a.Total_Shipments, a.Total_MAWBs, (num(a.Total_Weight_KG) / 1000).toFixed(2), num(a.Avg_Transit_Days).toFixed(1)])}
        />
      )
    default:
      return null
  }
}
