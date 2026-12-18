'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ExpandButton, type DashCtx } from './ui'

/** Tiny dependency-free sparkline (inline SVG, scales to its box). */
function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="h-9" aria-hidden="true" />
  const mx = Math.max(...values)
  const mn = Math.min(...values)
  const pts = values.map((v, i) => `${((i * 120) / (values.length - 1)).toFixed(1)},${(30 - ((v - mn) / (mx - mn || 1)) * 28).toFixed(1)}`).join(' ')
  return (
    <svg viewBox="0 0 120 32" preserveAspectRatio="none" className="block h-9 w-full text-d-tx" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity="0.85" />
    </svg>
  )
}

function Meter({ pct, tone = 'ink' }: { pct: number; tone?: 'ink' | 'good' | 'bad' }) {
  return (
    <div className="flex h-9 items-center" aria-hidden="true">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-d-soft">
        <div className={cn('h-full rounded-full', tone === 'good' ? 'bg-d-g' : tone === 'bad' ? 'bg-d-r' : 'bg-d-ink')} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
    </div>
  )
}

type Tile = {
  key: string
  label: string
  tip?: string
  value: ReactNode
  unit?: string
  delta?: { text: string; good: boolean } | null
  sub?: ReactNode
  viz: ReactNode
  expand?: () => void
  expandLabel?: string
}

function UtcClock() {
  const [t, setT] = useState('')
  useEffect(() => {
    const tick = () => setT(new Date().toISOString().slice(11, 16))
    tick()
    const id = setInterval(tick, 30000)
    return () => clearInterval(id)
  }, [])
  return <span className="font-mono text-xs">{t ? `UTC ${t}` : ''}</span>
}

export function HeroOverview(props: DashCtx) {
  const { kpis, pulse, transshipment, quickSnapshot, monthlyTrend, trendMetric, formatCompactNumber, hasData, isAirMode, isSeaMode, airMetrics, termShipments, termFiles, setFullScreenCard, slowestShipments } = props

  const trend: number[] = (monthlyTrend || []).slice(-12).map((t: any) => t.val)
  const sparkFor = (metric: string) => (trendMetric === metric ? trend : [])
  const momOf = (arr: number[]) => (arr.length > 1 && arr[arr.length - 2] > 0 ? ((arr[arr.length - 1] - arr[arr.length - 2]) / arr[arr.length - 2]) * 100 : null)
  const deltaFor = (metric: string, goodWhenUp = true) => {
    if (trendMetric !== metric) return null
    const m = momOf(trend)
    if (m === null) return null
    return { text: `${m >= 0 ? '▲' : '▼'} ${Math.abs(m).toFixed(1)}%`, good: goodWhenUp ? m >= 0 : m <= 0 }
  }

  const na = (v: ReactNode) => (hasData ? v : 'N/A')
  const lateCount = kpis.onTimeBase > 0 ? kpis.onTimeBase - kpis.onTimeShipments : null
  const mom = kpis.changes?.depToArrival
  const momDelta = mom?.hasMom ? { text: `${mom.momDays > 0 ? '▲' : mom.momDays < 0 ? '▼' : ''} ${Math.abs(mom.momDays).toFixed(1)} d`.trim(), good: mom.momDays <= 0 } : null
  const exceptions = quickSnapshot?.exceptions ?? 0
  const excPct = hasData && kpis.shipments > 0 ? (exceptions / kpis.shipments) * 100 : 0

  const tiles: Tile[] = [
    {
      key: 'shipments',
      label: `Total ${termShipments}`,
      tip: `Total count of unique ${String(termShipments).toLowerCase()}/jobs in the selected period.`,
      value: kpis.shipments.toLocaleString(),
      unit: termFiles,
      sub: kpis.transitShipmentCount ? `${kpis.transitShipmentCount.toLocaleString()} with transit data` : undefined,
      viz: <Spark values={sparkFor('shipments')} />,
      expand: () => setFullScreenCard({ type: 'container-status', data: { slowestShipments } }),
      expandLabel: 'View container delivery status',
    },
    {
      key: 'weight',
      label: 'Total weight',
      tip: 'Total cargo weight in tons.',
      value: kpis.weight.toFixed(1),
      unit: 'tons',
      delta: deltaFor('weight'),
      sub: kpis.chargeableWeight > 0 ? `Chargeable ${kpis.chargeableWeight.toFixed(1)} t` : 'Gross cargo weight',
      viz: <Spark values={sparkFor('weight')} />,
    },
    isSeaMode
      ? {
          key: 'teu',
          label: 'TEU',
          tip: 'Total Twenty-foot Equivalent Units - standard unit for measuring container capacity.',
          value: kpis.teu.toFixed(0),
          unit: 'units',
          delta: deltaFor('teu'),
          sub: pulse?.avgTeuPerShipment ? `${pulse.avgTeuPerShipment.toFixed(2)} TEU / shipment` : undefined,
          viz: <Spark values={sparkFor('teu')} />,
        }
      : {
          key: 'mawb',
          label: 'MAWB count',
          tip: 'Total count of Master Air Waybills for air freight shipments.',
          value: isAirMode && airMetrics ? airMetrics.mawbCount : '—',
          unit: 'air waybills',
          sub: undefined,
          viz: <Spark values={[]} />,
        },
    {
      key: 'cbm',
      label: 'CBM',
      tip: 'Total Cubic Meters - volume measurement for cargo.',
      value: kpis.cbm.toFixed(1),
      unit: 'm³',
      delta: deltaFor('cbm'),
      sub: 'Cubic volume shipped',
      viz: <Spark values={sparkFor('cbm')} />,
    },
    {
      key: 'transit',
      label: 'Avg transit',
      tip: 'Average transit time from departure to arrival for all shipments. Change is month-over-month (Departure → Arrival).',
      value: kpis.avgTransit.toFixed(1),
      unit: 'days',
      delta: momDelta,
      sub: (
        <>
          Fastest {kpis.minTransit > 0 ? `${kpis.minTransit} d` : 'N/A'} · Slowest {kpis.maxTransit > 0 ? `${kpis.maxTransit} d` : 'N/A'}
        </>
      ),
      viz: <Meter pct={kpis.maxTransit > 0 ? (kpis.avgTransit / kpis.maxTransit) * 100 : 0} />,
      expand: () => setFullScreenCard({ type: 'slowest-shipments', data: { slowestShipments } }),
      expandLabel: 'View slowest shipments',
    },
    {
      key: 'ontime',
      label: 'On-time',
      tip: 'Percentage of shipments that arrived on or before the estimated arrival time (ATA ≤ ETA).',
      value: na(`${kpis.onTimePct.toFixed(1)}`),
      unit: hasData ? '%' : undefined,
      sub: lateCount !== null ? `${lateCount.toLocaleString()} late of ${kpis.onTimeBase.toLocaleString()}` : 'ATA ≤ ETA',
      viz: <Meter pct={kpis.onTimePct} tone="good" />,
    },
    {
      key: 'exceptions',
      label: 'Exceptions',
      tip: 'Count of shipments with exceptions or issues (late departures, delays).',
      value: na(String(exceptions)),
      sub: hasData ? `${excPct.toFixed(1)}% of ${String(termShipments).toLowerCase()}` : undefined,
      viz: <Meter pct={excPct} tone="bad" />,
    },
    {
      key: 'co2',
      label: 'CO₂ emissions',
      tip: 'Total CO₂ emissions in tonnes from live shipment data.',
      value: na(formatCompactNumber(kpis.co2)),
      unit: hasData ? 'tons' : undefined,
      sub: pulse?.co2PerTon ? `${pulse.co2PerTon.toFixed(0)} kg per tonne shipped` : undefined,
      viz: <Spark values={[]} />,
    },
  ]

  const pulseItems: { label: string; value: string; sub: string; bad?: boolean }[] = [
    { label: 'Active clients', value: pulse.clients.toLocaleString(), sub: 'in selection' },
    { label: 'Avg load', value: pulse.avgTonsPerShipment >= 1 ? `${pulse.avgTonsPerShipment.toFixed(1)} t` : `${Math.round(pulse.avgTonsPerShipment * 1000)} kg`, sub: `${pulse.avgTeuPerShipment.toFixed(2)} TEU / shipment` },
    { label: 'Delivered', value: `${pulse.deliveredPct.toFixed(0)}%`, sub: 'of shipments' },
    { label: 'Late departures', value: `${pulse.lateDepPct.toFixed(0)}%`, sub: 'ATD after ETD', bad: pulse.lateDepPct > 30 },
    { label: 'Transshipped', value: transshipment?.total ? `${transshipment.transPct.toFixed(0)}%` : 'n/a', sub: 'of sea shipments' },
    { label: 'Top lane', value: pulse.topLane, sub: `${pulse.topLaneShare.toFixed(0)}% · ${pulse.uniqueLanes} lanes` },
    { label: 'Top carrier', value: pulse.topCarrier, sub: `${pulse.topCarrierShare.toFixed(0)}% share` },
    { label: 'CO₂ intensity', value: pulse.co2PerTon ? `${pulse.co2PerTon.toFixed(0)} kg/t` : 'n/a', sub: 'per tonne shipped' },
  ]

  return (
    <section className="dash flex flex-col gap-6 rounded-2xl border border-d-line bg-d-card p-5 text-d-tx md:p-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="font-mono text-xs uppercase tracking-[0.08em] text-d-mu">Overview</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em] sm:text-[34px] sm:leading-[1.1]">Every {String(termShipments).toLowerCase().replace(/s$/, '')}, at a glance.</h1>
        </div>
        <div className="flex items-center gap-2.5 text-[13px] text-d-mu">
          <span className="relative inline-flex h-2 w-2">
            <span className="absolute inset-0 animate-ping rounded-full bg-d-g opacity-75 motion-reduce:animate-none" />
            <span className="relative h-2 w-2 rounded-full bg-d-g" />
          </span>
          Live · <UtcClock />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-d-line bg-d-line lg:grid-cols-4">
        {tiles.map((k) => (
          <div key={k.key} className="flex min-w-0 flex-col gap-2 bg-d-card px-[18px] pb-3.5 pt-[18px]">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.08em] text-d-mu" title={k.tip}>{k.label}</span>
              <div className="flex shrink-0 items-center gap-2">
                {k.delta && <span className={cn('text-xs font-semibold tabular-nums', k.delta.good ? 'text-d-gt' : 'text-d-rt')}>{k.delta.text}</span>}
                {k.expand && <ExpandButton onClick={k.expand} label={k.expandLabel} />}
              </div>
            </div>
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-3xl font-semibold leading-none tracking-[-0.04em] tabular-nums sm:text-[40px]">{k.value}</span>
              {k.unit && <span className="shrink-0 text-[13px] text-d-mu">{k.unit}</span>}
            </div>
            <div className="mt-auto">{k.viz}</div>
            <div className="truncate text-xs text-d-mu">{k.sub ?? ' '}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4 xl:grid-cols-8">
        {pulseItems.map((p) => (
          <div key={p.label} className="flex min-w-0 flex-col gap-0.5 border-l border-d-line pl-3">
            <span className="truncate text-[11px] uppercase tracking-[0.08em] text-d-mu">{p.label}</span>
            <span className={cn('truncate text-lg font-semibold', p.bad ? 'text-d-rt' : 'text-d-tx')} title={p.value}>{p.value}</span>
            <span className="truncate text-xs text-d-mu">{p.sub}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
