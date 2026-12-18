'use client'

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Cell, CellHead, Mosaic, SectionHead, StatGrid, ChartBox, DashTooltip, Big, Lab, DC, axisProps, gridProps, type DashCtx } from './ui'

import { DotRouteMap } from '@/components/dashboard/DotRouteMap'

const fmt = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}K` : new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(v))

export function RoutingSection(props: DashCtx) {
  const { mapMarkers = [], mapRoutes = [], setFullScreenCard, termRouting, monthlyCO2 = [], co2Summary = [] } = props

  const monthMap: Record<string, number> = {}
  monthlyCO2.forEach((r: any) => {
    const m = String(r.Month || '')
    const key = m.length === 6 ? `${m.slice(0, 4)}-${m.slice(4)}` : m
    monthMap[key] = (monthMap[key] || 0) + (r.Total_CO2_Tonnes || 0)
  })
  const data = Object.entries(monthMap).sort(([a], [b]) => a.localeCompare(b)).map(([date, val]) => ({ date, val }))
  const total = data.reduce((s, d) => s + d.val, 0)
  const last = data[data.length - 1]?.val ?? 0
  const prev = data[data.length - 2]?.val ?? 0
  const change = data.length > 1 && prev > 0 ? ((last - prev) / prev) * 100 : null
  const modeT = (m: string) => co2Summary.find((r: any) => String(r.MODE).toUpperCase() === m)?.Total_CO2_Tonnes
  const sea = modeT('SEA')
  const air = modeT('AIR')
  const peak = data.length ? data.reduce((a, b) => (b.val > a.val ? b : a)) : null
  const stats = [
    sea != null && { label: 'Sea', value: `${fmt(sea)} t` },
    air != null && { label: 'Air', value: `${fmt(air)} t` },
    peak && { label: 'Peak month', value: `${fmt(peak.val)} t`, sub: peak.date },
  ].filter(Boolean) as { label: string; value: string; sub?: string }[]

  return (
    <>
      <SectionHead num="06" title="Routing & CO₂" desc="Where freight flows and what it emits" id="sec-06" />
      <Mosaic minH={480}>
        <Cell span={8} className="p-0 md:p-0">
          <div className="flex items-start justify-between gap-3 px-5 pt-5 md:px-[22px] md:pt-[22px]">
            <CellHead title={termRouting || 'Shipment routing'} sub={`${mapMarkers.length} ports · ${mapRoutes.length} routes`} onExpand={() => setFullScreenCard({ type: 'map', data: { mapMarkers, mapRoutes } })} />
          </div>
          <div className="relative flex-1 overflow-hidden" style={{ minHeight: 440 }}>
            {mapMarkers.length > 0 ? (
              <div className="absolute inset-0 [&>div]:!h-full">
                <DotRouteMap markers={mapMarkers} routes={mapRoutes} />
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-d-soft text-sm text-d-mu">No map data</div>
            )}
          </div>
        </Cell>
        <Cell span={4}>
          <CellHead title="CO₂ emissions" sub="Monthly tonnes · from live shipment data" />
          {data.length === 0 ? (
            <div className="flex flex-1 items-center justify-center text-sm text-d-mu">No CO₂ data available</div>
          ) : (
            <>
              <div className="flex items-baseline gap-2.5">
                <Big>{fmt(total)} t</Big>
                {change != null && (
                  <span className={`text-sm font-semibold ${change <= 0 ? 'text-d-gt' : 'text-d-rt'}`}>{change > 0 ? '+' : ''}{change.toFixed(1)}%</span>
                )}
                <Lab className="ml-auto">vs prev month</Lab>
              </div>
              <ChartBox minH={220}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="co2Fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor={DC.g2} stopOpacity={0.3} />
                        <stop offset="1" stopColor={DC.g2} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => String(v).split('-')[1] ?? v} />
                    <YAxis {...axisProps} width={36} tickFormatter={(v) => fmt(Number(v))} />
                    <Tooltip content={<DashTooltip render={({ payload, label }) => (<><div className="mb-1 font-semibold">{label}</div><div className="tabular-nums">{Number(payload[0].value).toFixed(1)} t CO₂</div></>)} />} />
                    <Area type="monotone" dataKey="val" stroke={DC.ink} strokeWidth={2.2} fill="url(#co2Fill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </ChartBox>
              {stats.length > 0 && <StatGrid items={stats} />}
            </>
          )}
        </Cell>
      </Mosaic>
    </>
  )
}
