'use client'

// Shared primitives for the redesigned dashboard (monochrome: ink / grey + green = good, red = bad).
// Colours are theme tokens (see app/globals.css `--d-*` and Tailwind `d-*` colours) so light AND dark mode
// work everywhere, including portaled dialogs (tokens live on :root / .dark).
import type { CSSProperties, ReactNode } from 'react'
import { Maximize2 } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Props every dashboard section receives: the whole computed state of Dashboard.tsx. */
export type DashCtx = Record<string, any>

/** Colour strings for recharts / inline SVG (CSS variables resolve per theme). */
export const DC = {
  ink: 'var(--d-ink)',
  inkt: 'var(--d-inkt)',
  good: 'var(--d-g)',
  bad: 'var(--d-r)',
  grid: 'var(--d-line)',
  mute: 'var(--d-mu)',
  card: 'var(--d-card)',
  g1: 'var(--d-g1)',
  g2: 'var(--d-g2)',
  g3: 'var(--d-g3)',
  soft: 'var(--d-soft)',
  /** shades for multi-series charts (ink first, then greys) */
  series: ['var(--d-ink)', 'var(--d-g3)', 'var(--d-g2)', 'var(--d-g1)'],
} as const

export type Tone = 'ink' | 'mute' | 'good' | 'bad'
export const toneBg: Record<Tone, string> = { ink: 'bg-d-ink', mute: 'bg-d-g2', good: 'bg-d-g', bad: 'bg-d-r' }
export const toneText: Record<Tone, string> = { ink: 'text-d-tx', mute: 'text-d-mu', good: 'text-d-gt', bad: 'text-d-rt' }

/** Tile layout: cells touch, separated by 1px hairlines, no outer gaps. Rows share height; give charts `flex-1`. */
export function Mosaic({ children, minH = 420, className }: { children: ReactNode; minH?: number; className?: string }) {
  return (
    <section
      className={cn('grid grid-cols-12 gap-px overflow-hidden rounded-2xl border border-d-line bg-d-line', className)}
      style={{ gridAutoRows: `minmax(${minH}px, auto)` }}
    >
      {children}
    </section>
  )
}

const SPAN: Record<number, string> = {
  3: 'col-span-12 md:col-span-6 xl:col-span-3',
  4: 'col-span-12 md:col-span-6 xl:col-span-4',
  5: 'col-span-12 xl:col-span-5',
  6: 'col-span-12 lg:col-span-6',
  7: 'col-span-12 xl:col-span-7',
  8: 'col-span-12 xl:col-span-8',
  12: 'col-span-12',
}

/** One tile of a Mosaic. `span` is out of 12. Content column is flex so inner chart/list can `flex-1`. */
export function Cell({ span, children, className, style }: { span: 3 | 4 | 5 | 6 | 7 | 8 | 12; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-4 bg-d-card p-5 text-d-tx md:p-[22px]', SPAN[span], className)} style={style}>
      {children}
    </div>
  )
}

export function ExpandButton({ onClick, label = 'Full screen' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-d-line text-d-mu transition-colors hover:bg-d-soft hover:text-d-tx focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Maximize2 className="h-3.5 w-3.5" />
    </button>
  )
}

/** Card heading: title + optional sub line; `right` = controls (segmented switch etc); `onExpand` adds the full-screen button. */
export function CellHead({ title, sub, right, onExpand }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; onExpand?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold tracking-tight text-d-tx">{title}</h3>
        {sub && <p className="mt-0.5 text-xs text-d-mu">{sub}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {right}
        {onExpand && <ExpandButton onClick={onExpand} />}
      </div>
    </div>
  )
}

/** Small uppercase label. */
export function Lab({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('text-[11px] font-medium uppercase tracking-[0.08em] text-d-mu', className)}>{children}</span>
}

/** Big headline number. */
export function Big({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('text-[34px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-d-tx', className)}>{children}</span>
}

export function Pill({ tone = 'ink', children, className }: { tone?: 'ink' | 'good' | 'bad'; children: ReactNode; className?: string }) {
  const t = { ink: 'bg-d-soft text-d-tx', good: 'bg-d-gbg text-d-gt', bad: 'bg-d-rbg text-d-rt' }[tone]
  return <span className={cn('inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', t, className)}>{children}</span>
}

/** Segmented switch (Weight / TEU / CBM ...). */
export function Seg<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-0.5 rounded-[10px] bg-d-soft p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-8 rounded-lg px-3.5 text-[13px] font-semibold transition-colors',
            value === o.value ? 'bg-d-card text-d-tx shadow-sm' : 'text-d-mu hover:text-d-tx'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Section title above a Mosaic: "01  Volume  — description". */
export function SectionHead({ num, title, desc, id }: { num: string; title: string; desc?: string; id?: string }) {
  return (
    <div id={id} className="mt-3 flex scroll-mt-40 items-baseline gap-3.5">
      <span className="font-mono text-xs text-d-mu">{num}</span>
      <h2 className="text-xl font-semibold tracking-tight text-d-tx">{title}</h2>
      {desc && <span className="hidden text-[13px] text-d-mu sm:inline">{desc}</span>}
    </div>
  )
}

/** Hairline stat grid (e.g. Late / Avg delay / Measured). */
export function StatGrid({ items, cols }: { items: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone }[]; cols?: number }) {
  const n = cols ?? items.length
  return (
    <div className="grid gap-px overflow-hidden rounded-[10px] border border-d-line bg-d-line" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      {items.map((it, i) => (
        <div key={i} className="min-w-0 bg-d-card px-3 py-2.5">
          <Lab>{it.label}</Lab>
          <div className={cn('mt-0.5 truncate text-xl font-semibold tabular-nums', it.tone ? toneText[it.tone] : 'text-d-tx')}>{it.value}</div>
          {it.sub && <div className="truncate text-[11px] text-d-mu">{it.sub}</div>}
        </div>
      ))}
    </div>
  )
}

/** Ranked horizontal bars. Rows share the height (flex-1) so the card never has an empty bottom. */
export function HBarRows({ rows, valueWidth = 64, nameWidth = 112, onRowClick }: { rows: { key?: string; name: string; value: string; pct: number; tone?: Tone }[]; valueWidth?: number; nameWidth?: number; onRowClick?: (i: number) => void }) {
  return (
    <div className="flex flex-1 flex-col justify-between gap-1">
      {rows.map((r, i) => (
        <div key={r.key ?? r.name + i} className={cn('flex min-h-7 flex-1 items-center gap-3 text-[13px]', onRowClick && 'cursor-pointer')} onClick={onRowClick ? () => onRowClick(i) : undefined}>
          <span className="shrink-0 truncate text-d-tx" style={{ width: nameWidth }} title={r.name}>{r.name}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-d-soft">
            <div className={cn('h-full rounded-full', toneBg[r.tone ?? 'ink'])} style={{ width: `${Math.max(2, Math.min(100, r.pct))}%` }} />
          </div>
          <b className="shrink-0 text-right font-semibold tabular-nums text-d-tx" style={{ width: valueWidth }}>{r.value}</b>
        </div>
      ))}
    </div>
  )
}

/** Divided list: children are <RowItem>. flex-1 rows stretch to the cell height. */
export function RowList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-1 flex-col', className)}>{children}</div>
}
export function RowItem({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={cn('flex min-h-10 flex-1 items-center gap-3 border-t border-d-line text-[13px] text-d-tx first:border-t-0', onClick && 'cursor-pointer hover:bg-d-soft', className)}
    >
      {children}
    </div>
  )
}

/** Chart area that fills the remaining height of its cell; recharts <ResponsiveContainer height="100%"> goes inside. */
export function ChartBox({ children, minH = 220, className }: { children: ReactNode; minH?: number; className?: string }) {
  return (
    <div className={cn('relative flex-1', className)} style={{ minHeight: minH }}>
      <div className="absolute inset-0">{children}</div>
    </div>
  )
}

/** Recharts tooltip surface in the new style. Use as <Tooltip content={<DashTooltip render={(p) => ...} />} /> */
export function DashTooltip({ active, payload, label, render }: { active?: boolean; payload?: any[]; label?: any; render?: (p: { payload: any[]; label: any }) => ReactNode }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg border border-d-line bg-d-card px-3 py-2 text-xs text-d-tx shadow-lg">
      {render ? render({ payload, label }) : (
        <>
          <div className="mb-1 font-semibold">{label}</div>
          {payload.map((p, i) => (
            <div key={i} className="flex items-center gap-2 tabular-nums"><span className="h-2 w-2 rounded-full" style={{ background: p.color || p.fill }} />{p.name}: <b>{p.value}</b></div>
          ))}
        </>
      )}
    </div>
  )
}

/** Shared recharts axis styling. */
export const axisProps = { tick: { fill: 'var(--d-mu)', fontSize: 11 }, axisLine: false as const, tickLine: false as const }
export const gridProps = { stroke: 'var(--d-line)', strokeDasharray: '0', vertical: false as const }
