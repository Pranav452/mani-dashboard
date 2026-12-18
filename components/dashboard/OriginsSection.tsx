'use client'

import { Cell, CellHead, HBarRows, Mosaic, RowItem, RowList, SectionHead, type DashCtx } from './ui'

type TeuItem = { name: string; mode: string; value: number }

/** Greedy row split so the treemap reads as rows of proportional tiles. */
function buildRows(items: TeuItem[]): TeuItem[][] {
  const n = items.length
  const perRow = n <= 3 ? n : n <= 8 ? 3 : 4
  const rows: TeuItem[][] = []
  for (let i = 0; i < n; i += perRow) rows.push(items.slice(i, i + perRow))
  return rows
}

export function OriginsSection(props: DashCtx) {
  const { originStats, laneStats, originModeTEU, kpis, isAirMode, isSeaMode, airMetrics, setFullScreenCard } = props

  const origins: { name: string; val: number }[] = (originStats || []).slice(0, 8)
  const maxOrigin = Math.max(1, ...origins.map((o) => o.val))
  const lanes: { name: string; weight: number }[] = (laneStats || []).slice(0, 8)
  const totalW = Number(kpis?.weight) || 0

  const hasTeu = !!isSeaMode && !!originModeTEU && originModeTEU.length > 0
  const hasAir = !!isAirMode && !!airMetrics && airMetrics.airlines.length > 0
  const third = hasTeu || hasAir
  const span = third ? 4 : 6

  // TEU treemap
  let teuRows: TeuItem[][] = []
  let teuTotal = 0
  let teuMax = 1
  if (hasTeu) {
    const items: TeuItem[] = originModeTEU
      .map((it: any) => ({ name: String(it.ORIGIN ?? 'Unknown'), mode: String(it.MODE ?? ''), value: Number(it.Total_TEU) || 0 }))
      .filter((it: TeuItem) => it.value > 0)
      .sort((a: TeuItem, b: TeuItem) => b.value - a.value)
    teuTotal = items.reduce((s, t) => s + t.value, 0)
    teuMax = Math.max(1, ...items.map((t) => t.value))
    teuRows = buildRows(items)
  }

  // Airlines
  const airlines: any[] = hasAir ? airMetrics.topAirlines : []
  const maxAir = Math.max(1, ...airlines.map((a) => a.avgTransit || 0))

  return (
    <>
      <SectionHead num="03" title="Origins & lanes" desc="Where freight starts and where it flows" />
      <Mosaic minH={450}>
        <Cell span={span}>
          <CellHead
            title="Tonnage by origin"
            sub="Top 8 ports of loading · tons"
            onExpand={() => setFullScreenCard({ type: 'tonnage-origin', data: { originStats } })}
          />
          <HBarRows
            nameWidth={84}
            valueWidth={60}
            rows={origins.map((o, i) => ({
              name: o.name,
              value: `${o.val.toLocaleString('en-US')} t`,
              pct: (o.val / maxOrigin) * 100,
              tone: i === 0 ? 'ink' : 'mute',
            }))}
          />
        </Cell>

        <Cell span={span}>
          <CellHead
            title="Top lanes"
            sub="By weight · share of total"
            onExpand={() => setFullScreenCard({ type: 'top-lanes', data: { laneStats } })}
          />
          <RowList>
            {lanes.map((l, i) => (
              <RowItem key={l.name + i}>
                <span className="w-5 shrink-0 font-mono text-[11px] text-d-mu">{String(i + 1).padStart(2, '0')}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={l.name}>{l.name}</span>
                <span className="shrink-0 tabular-nums text-d-mu">{l.weight.toFixed(1)} t</span>
                <b className="w-12 shrink-0 text-right font-semibold tabular-nums">{totalW > 0 ? `${((l.weight / totalW) * 100).toFixed(1)}%` : '–'}</b>
              </RowItem>
            ))}
          </RowList>
        </Cell>

        {hasTeu && (
          <Cell span={4}>
            <CellHead
              title="TEU by origin & mode"
              sub={`Share of ${teuTotal.toLocaleString('en-US', { maximumFractionDigits: 1 })} TEU · sea`}
              onExpand={() => setFullScreenCard({ type: 'teu-distribution', data: { originModeTEU } })}
            />
            <div className="flex min-h-[340px] flex-1 flex-col gap-0.5">
              {teuRows.map((row, ri) => (
                <div key={ri} className="flex min-h-0 gap-0.5" style={{ flex: row.reduce((s, t) => s + t.value, 0) }}>
                  {row.map((t, ti) => {
                    const a = Math.round(18 + (t.value / teuMax) * 82)
                    return (
                      <div
                        key={ti}
                        title={`${t.name} · ${t.mode}: ${t.value.toFixed(1)} TEU`}
                        className="flex min-w-0 flex-col justify-between overflow-hidden rounded-md px-3 py-2.5"
                        style={{
                          flex: t.value,
                          background: `color-mix(in srgb, var(--d-ink) ${a}%, var(--d-card))`,
                          color: a > 48 ? 'var(--d-inkt)' : 'var(--d-tx)',
                        }}
                      >
                        <div className="truncate text-xs font-semibold">{t.name}</div>
                        <div>
                          <div className="truncate text-[11px] opacity-75">{t.mode}</div>
                          <div className="truncate text-[11px] font-semibold tabular-nums">{t.value.toLocaleString('en-US', { maximumFractionDigits: 1 })} TEU</div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </Cell>
        )}

        {!hasTeu && hasAir && (
          <Cell span={4}>
            <CellHead title="Airline performance" sub="Avg transit days · best in green, worst in red" />
            <HBarRows
              nameWidth={96}
              valueWidth={56}
              rows={airlines.map((a, i) => ({
                key: a.airline + i,
                name: a.airline,
                value: `${Number(a.avgTransit).toFixed(1)} d`,
                pct: ((a.avgTransit || 0) / maxAir) * 100,
                tone: i === 0 ? 'good' : i === airlines.length - 1 && airlines.length > 1 ? 'bad' : 'mute',
              }))}
            />
          </Cell>
        )}
      </Mosaic>
    </>
  )
}
