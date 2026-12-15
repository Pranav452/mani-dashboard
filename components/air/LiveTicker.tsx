"use client"

// Footer row of the live-map card: Live badge + continuously scrolling Cargo-iQ milestone feed (CSS transform).
// Reduced motion -> static, horizontally scrollable list. Also renders the required position attribution.
import { cn } from "@/lib/utils"
import { fmtAwb, type TickerEvent } from "@/lib/air/types"
import { BADGE, codeTone } from "./live-theme"

export interface LiveTickerProps {
  events: TickerEvent[]
  attribution: string
  compact: boolean
}

const CODE_NAME: Record<string, string> = {
  BKD: "Booked", RCS: "Received from shipper", MAN: "Manifested", DEP: "Departed", ARR: "Arrived", RCF: "Received from flight",
  NFD: "Notified for delivery", AWD: "Documents delivered", DLV: "Delivered", TFD: "Transferred", PRE: "Prepared for loading",
}

function Item({ e }: { e: TickerEvent }) {
  return (
    <li
      className="flex shrink-0 items-center gap-2.5 pr-5 text-sm"
      aria-label={`${e.time.slice(11, 16)} UTC, ${CODE_NAME[e.code] ?? e.code}, AWB ${fmtAwb(e.awb)}${e.place ? `, ${e.place}` : ""}${e.flight ? `, ${e.flight}` : ""}`}
    >
      <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">{e.time.slice(11, 16)}</span>
      <span className={cn("inline-flex min-w-10 items-center justify-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold", BADGE[codeTone(e.code)])} title={CODE_NAME[e.code]}>
        {e.code}
      </span>
      <span className="whitespace-nowrap font-mono text-[13px] font-medium text-slate-900 dark:text-slate-100">{fmtAwb(e.awb)}</span>
      <span className="whitespace-nowrap text-[13px] text-slate-500 dark:text-slate-400">{[e.place, e.flight].filter(Boolean).join(" · ")}</span>
      <span className="ml-2.5 h-4 w-px bg-slate-200 dark:bg-zinc-700" aria-hidden />
    </li>
  )
}

export default function LiveTicker({ events, attribution, compact }: LiveTickerProps) {
  const dur = Math.max(30, events.length * 4.2) // ~85 px/s
  return (
    <footer className="flex h-12 shrink-0 items-center border-t border-slate-200 bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950">
      <style>{`
        @keyframes air-ticker { from { transform: translate3d(0,0,0) } to { transform: translate3d(-50%,0,0) } }
        .air-ticker-track { animation: air-ticker var(--air-ticker-dur) linear infinite; }
        .air-ticker:hover .air-ticker-track, .air-ticker:focus-within .air-ticker-track { animation-play-state: paused; }
        .air-ticker-dup { display: flex; }
        @media (prefers-reduced-motion: reduce) {
          .air-ticker { overflow-x: auto !important; }
          .air-ticker-track { animation: none; }
          .air-ticker-dup { display: none; }
        }
      `}</style>
      <div className="flex shrink-0 items-center pl-3 pr-3 md:pl-4">
        <span role="status" aria-label="Live Cargo-iQ milestone feed" className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", BADGE.emerald)}>
          <span className="relative flex h-2 w-2" aria-hidden>
            <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 motion-safe:animate-ping" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          Live{compact ? "" : " · Cargo-iQ"}
        </span>
      </div>
      <div className="air-ticker air-noscroll relative h-full min-w-0 flex-1 overflow-hidden" tabIndex={0} aria-label="Latest milestones (hover or focus to pause)">
        {events.length ? (
          <div className="air-ticker-track flex h-full w-max items-center" style={{ ["--air-ticker-dur" as string]: `${dur}s` }}>
            <ul className="flex h-full items-center">{events.map((e, i) => <Item key={i} e={e} />)}</ul>
            <ul className="air-ticker-dup h-full items-center" aria-hidden>{events.map((e, i) => <Item key={i} e={e} />)}</ul>
          </div>
        ) : (
          <div className="flex h-full items-center pl-2 text-sm text-slate-500 dark:text-slate-400">No milestones in the last hours.</div>
        )}
        <div className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-slate-50 dark:from-zinc-950" aria-hidden />
      </div>
      {attribution && (
        <div className={cn("shrink-0 text-slate-400 dark:text-slate-500", compact ? "w-[78px] pl-1 pr-2 text-right text-[9px] leading-tight" : "pl-2 pr-4 text-[11px]")}>
          {attribution}
        </div>
      )}
    </footer>
  )
}
