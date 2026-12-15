"use client"

// Full-bleed canvas live map in the style of the Links Air film ("Live tracking" scene).
// One rAF loop driven by refs (no per-frame React renders); stops when the tab is hidden and only
// redraws on change when the user prefers reduced motion.
import { useEffect, useRef } from "react"
import type { LiveFlight, LiveMapPayload } from "@/lib/air/types"
import { ACCENT, MAP_DARK, MAP_LIGHT, type MapPalette } from "./live-theme"

export interface LiveMapInsets { top: number; right: number; bottom: number; left: number }

export interface LiveMapProps {
  data: LiveMapPayload | undefined
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** Screen area covered by overlays (top bar, panel, ticker) — the camera centres in what is left. */
  insets: LiveMapInsets
  /** Resolved app theme (next-themes). */
  dark: boolean
  className?: string
}

// ------------------------------ geometry ------------------------------
type LL = [number, number] // [lon, lat]
const RAD = Math.PI / 180
const TAU = Math.PI * 2
const GC_N = 64

function gcPoints(a: LL, b: LL, n = GC_N): LL[] {
  const v = ([lo, la]: LL) => [Math.cos(la * RAD) * Math.cos(lo * RAD), Math.cos(la * RAD) * Math.sin(lo * RAD), Math.sin(la * RAD)]
  const A = v(a), B = v(b)
  const om = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])))
  const out: LL[] = []
  let prevLon = a[0]
  for (let i = 0; i <= n; i++) {
    const t = i / n
    let x: number, y: number, z: number
    if (om < 1e-9) { x = A[0]; y = A[1]; z = A[2] } else {
      const s0 = Math.sin((1 - t) * om) / Math.sin(om), s1 = Math.sin(t * om) / Math.sin(om)
      x = s0 * A[0] + s1 * B[0]; y = s0 * A[1] + s1 * B[1]; z = s0 * A[2] + s1 * B[2]
    }
    let lon = Math.atan2(y, x) / RAD
    while (lon - prevLon > 180) lon -= 360 // keep the polyline continuous across the antimeridian
    while (lon - prevLon < -180) lon += 360
    prevLon = lon
    out.push([lon, Math.asin(Math.max(-1, Math.min(1, z))) / RAD])
  }
  return out
}
/** Point at fraction t (0..1) — GC points are equally spaced in angle, so index = distance fraction. */
function arcAt(pts: LL[], t: number): LL {
  const f = Math.max(0, Math.min(1, t)) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), k = f - i
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]
}
/** public/air/landdots.json: Natural Earth land sampled every 0.625° of latitude, 0.625°/cos(lat) of longitude. */
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`
}
const smooth = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x) }
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)

// Film plane glyph (top view, nose +x), size = length in px.
function plane(c: CanvasRenderingContext2D, x: number, y: number, ang: number, size: number, col: string, outline: string | null) {
  c.save(); c.translate(x, y); c.rotate(ang); const s = size / 20; c.scale(s, s)
  c.beginPath()
  c.moveTo(10, 0); c.quadraticCurveTo(9, -1.4, 6, -1.5); c.lineTo(2, -1.5); c.lineTo(-2, -9.5); c.lineTo(-4.2, -9.5); c.lineTo(-2.2, -1.5); c.lineTo(-7, -1.4); c.lineTo(-9, -4.5); c.lineTo(-10.4, -4.5); c.lineTo(-9.4, 0)
  c.lineTo(-10.4, 4.5); c.lineTo(-9, 4.5); c.lineTo(-7, 1.4); c.lineTo(-2.2, 1.5); c.lineTo(-4.2, 9.5); c.lineTo(-2, 9.5); c.lineTo(2, 1.5); c.lineTo(6, 1.5); c.quadraticCurveTo(9, 1.4, 10, 0); c.closePath()
  if (outline) { c.strokeStyle = outline; c.lineWidth = 3 / s; c.stroke() }
  c.fillStyle = col; c.fill(); c.restore()
}

// ------------------------------ scene model ------------------------------
interface LegGeo { pts: LL[]; state: "done" | "active" | "next"; mode: "air" | "truck" }
interface Anim {
  id: string
  label: string
  delayed: boolean
  delivered: boolean // faded static marker at the destination
  apCodes: string[] // airports of its legs (shown for a delivered flight only while it is selected)
  phase: LiveFlight["phase"]
  legs: LegGeo[]
  active: LegGeo | null // leg the flight is on now
  live: boolean // has a position fix (else positioned by progress)
  estimated: boolean
  // position lerp: from (displayed at update) -> to (new fix), over LERP_MS from t0
  fromLL: LL; toLL: LL; fromP: number; toP: number; t0: number; recvAt: number
  trackDeg: number | null; gsKt: number | null
  progRate: number // progress per ms (dead reckoning for schedule-positioned flights)
  ground: LL | null // airport point when not airborne
  groundSlot: number
  cur: LL; curP: number; ang: number // last displayed
}
interface Cam { cx: number; cy: number; s: number; ax: number; ay: number }
const LERP_MS = 1500
const DR_CAP_MS = 90_000

const ORIGIN_PULSE = 1400

export default function LiveMap({ data, selectedId, onSelect, insets, dark, className }: LiveMapProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const api = useRef<{ setData: (d: LiveMapPayload | undefined) => void; setSel: (id: string | null) => void; setInsets: (i: LiveMapInsets) => void; setDark: (d: boolean) => void; fit: () => void } | null>(null)
  const onSelectRef = useRef(onSelect)
  useEffect(() => { onSelectRef.current = onSelect }, [onSelect])
  const initial = useRef({ data, selectedId, insets, dark })

  useEffect(() => {
    const canvas = canvasRef.current!, wrap = wrapRef.current!
    const ctx = canvas.getContext("2d")!
    let W = 1, H = 1, dpr = 1
    let land: Float32Array | null = null
    const landCanvas = document.createElement("canvas")
    const lctx = landCanvas.getContext("2d")!
    let landKey = ""

    let anims = new Map<string, Anim>()
    // `shown` = used by an in-transit flight or anchoring a delivered marker; other airports only appear for the selection
    let airports: { iata: string; ll: LL; origin: boolean; shown: boolean; idx: number }[] = []
    let bounds: { minLon: number; maxLon: number; minLat: number; maxLat: number } | null = null
    let kx = Math.cos(35 * RAD) // horizontal scale (equirectangular with standard parallel)
    let sel: string | null = initial.current.selectedId
    let selT = -1e9 // time selection happened (for rings / field fade-in)
    let ins = initial.current.insets
    let mode: "fit" | "follow" | "user" = sel ? "follow" : "fit"
    let cam: Cam | null = null
    let hits: { id: string; x: number; y: number }[] = []
    let raf = 0, last = 0, dirty = true, disposed = false
    const arcCache = new Map<string, LL[]>()

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    let reduced = mq.matches
    let pal: MapPalette = initial.current.dark ? MAP_DARK : MAP_LIGHT
    let isDark = initial.current.dark
    const accentOf = (a: Anim) => (a.delivered ? ACCENT.emerald : a.delayed ? ACCENT.red : isDark ? ACCENT.blueDark : ACCENT.blue)
    // next/font exposes the Geist families as CSS variables; the canvas needs the resolved names
    const geistMono = getComputedStyle(document.body).getPropertyValue("--font-geist-mono").trim()
    const MONO = `${geistMono ? `${geistMono}, ` : ""}ui-monospace, SFMono-Regular, Menlo, monospace`

    // ---------- projection ----------
    const sx = (c: Cam, lon: number) => (lon - c.cx) * c.s * kx + c.ax
    const sy = (c: Cam, lat: number) => (c.cy - lat) * c.s + c.ay
    const free = () => {
      const l = ins.left, r = W - ins.right, t = ins.top, b = H - ins.bottom
      return { l, r: Math.max(l + 40, r), t, b: Math.max(t + 40, b) }
    }
    const fitCam = (): Cam => {
      const f = free(), fw = f.r - f.l, fh = f.b - f.t
      const ax = (f.l + f.r) / 2, ay = (f.t + f.b) / 2
      if (!bounds) return { cx: 45, cy: 32, s: Math.max(2, W / 200), ax, ay }
      // minimum span keeps regional context when everything sits at one airport (e.g. only delivered markers)
      const lonSpan = Math.max(36, bounds.maxLon - bounds.minLon), latSpan = Math.max(20, bounds.maxLat - bounds.minLat)
      const pad = Math.min(90, Math.min(fw, fh) * 0.14)
      const s = Math.min(34, Math.max(1.2, Math.min((fw - pad * 2) / (lonSpan * kx), (fh - pad * 2) / latSpan)))
      return { cx: (bounds.minLon + bounds.maxLon) / 2, cy: (bounds.minLat + bounds.maxLat) / 2, s, ax, ay }
    }
    const targetCam = (): Cam => {
      const fc = fitCam()
      if (mode === "fit" || !cam) return fc
      const f = free(), ax = (f.l + f.r) / 2, ay = (f.t + f.b) / 2
      if (mode === "follow" && sel) {
        const a = anims.get(sel)
        if (a) return { cx: a.cur[0], cy: a.cur[1], s: Math.min(44, Math.max(fc.s * 1.9, 9)), ax, ay }
        return fc
      }
      return { ...cam, ax, ay }
    }

    // ---------- data ----------
    const arc = (a: LL, b: LL) => {
      const k = `${a[0]},${a[1]}>${b[0]},${b[1]}`
      let p = arcCache.get(k)
      if (!p) { p = gcPoints(a, b); arcCache.set(k, p) }
      return p
    }
    const setData = (d: LiveMapPayload | undefined) => {
      const now = performance.now(), wall = Date.now()
      const next = new Map<string, Anim>()
      const aps = d?.airports ?? {}
      const ll = (iata: string): LL | null => { const a = aps[iata]; return a ? [a.lon, a.lat] : null }
      const usedAp = new Map<string, { origin: boolean; shown: boolean }>()
      const useAp = (iata: string, origin: boolean, shown: boolean) => {
        const o = usedAp.get(iata)
        usedAp.set(iata, { origin: (o?.origin ?? false) || origin, shown: (o?.shown ?? false) || shown })
      }
      const slots = new Map<string, number>()
      let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity
      const grow = ([lo, la]: LL) => { minLon = Math.min(minLon, lo); maxLon = Math.max(maxLon, lo); minLat = Math.min(minLat, la); maxLat = Math.max(maxLat, la) }

      for (const f of d?.flights ?? []) {
        const legs: LegGeo[] = []
        const delivered = f.phase === "delivered"
        const apCodes: string[] = []
        f.legs.forEach((l) => {
          const a = ll(l.from), b = ll(l.to)
          if (a) { useAp(l.from, false, !delivered); apCodes.push(l.from) }
          if (b) { useAp(l.to, false, !delivered); apCodes.push(l.to) }
          if (a && b) legs.push({ pts: arc(a, b), state: l.state, mode: l.mode })
        })
        if (delivered && ll(f.to)) useAp(f.to, false, true)
        if (!delivered && f.route[0] && ll(f.route[0])) useAp(f.route[0], true, true)
        const A = ll(f.from), B = ll(f.to)
        const cur = A && B ? arc(A, B) : null
        const activeLeg = legs[f.legIndex] ?? (cur ? { pts: cur, state: "active" as const, mode: "air" as const } : null)
        const airborne = f.phase === "airborne"
        const truckMoving = f.phase === "ground" && activeLeg?.mode === "truck" && f.progress > 0 && f.progress < 1
        const live = airborne && !!f.position
        let toLL: LL
        let ground: LL | null = null
        if (live) toLL = [f.position!.lon, f.position!.lat]
        else if ((airborne || truckMoving) && activeLeg) toLL = arcAt(activeLeg.pts, f.progress)
        else { ground = (f.phase === "landed" || delivered ? B : A) ?? A ?? B ?? [0, 0]; toLL = ground }
        if (truckMoving) ground = null
        const gKey = ground ? `${ground[0]},${ground[1]}` : ""
        const slot = ground ? (slots.get(gKey) ?? 0) : 0
        if (ground) slots.set(gKey, slot + 1)

        const etaMs = f.eta.best ? Date.parse(f.eta.best) : NaN
        const progRate = (airborne || truckMoving) && etaMs > wall ? Math.max(0, (1 - f.progress) / (etaMs - wall)) : 0
        const prev = anims.get(f.id)
        const label = f.flight ?? f.callsign ?? f.awb
        // unwrap the target longitude next to the previous one so the lerp does not swing round the globe
        if (prev) { while (toLL[0] - prev.cur[0] > 180) toLL = [toLL[0] - 360, toLL[1]]; while (toLL[0] - prev.cur[0] < -180) toLL = [toLL[0] + 360, toLL[1]] }
        const a: Anim = {
          id: f.id, label, delayed: f.delayed, delivered, apCodes, phase: f.phase, legs, active: activeLeg, live, estimated: f.position?.source === "estimated" || (!live && airborne),
          fromLL: prev && !reduced ? prev.cur : toLL, toLL, fromP: prev && !reduced ? prev.curP : f.progress, toP: f.progress, t0: now, recvAt: now,
          trackDeg: f.position?.track ?? null, gsKt: f.position?.gsKt ?? null, progRate,
          ground, groundSlot: slot, cur: prev ? prev.cur : toLL, curP: prev ? prev.curP : f.progress, ang: prev ? prev.ang : 0,
        }
        next.set(f.id, a)
        if (!delivered) legs.forEach((l) => { grow(l.pts[0]); grow(l.pts[l.pts.length - 1]); grow(l.pts[l.pts.length >> 1]) })
        grow(toLL)
      }
      anims = next
      airports = [...usedAp.entries()].map(([iata, u], idx) => ({ iata, ll: ll(iata)!, origin: u.origin, shown: u.shown, idx })).filter((x) => x.ll)
      airports.forEach((x) => { if (x.shown) grow(x.ll) })
      bounds = Number.isFinite(minLon) ? { minLon, maxLon, minLat, maxLat } : null
      if (bounds) kx = Math.cos(Math.max(-60, Math.min(60, Math.round((bounds.minLat + bounds.maxLat) / 2 / 5) * 5)) * RAD)
      if (sel && !anims.has(sel)) sel = null
      if (!cam && bounds) cam = targetCam()
      dirty = true; kick()
    }

    // ---------- land ----------
    fetch("/air/landdots.json").then((r) => r.json()).then((arr: number[]) => {
      if (disposed) return
      land = Float32Array.from(arr); landKey = ""; dirty = true; kick()
    }).catch(() => {})

    const dotSize = (c: Cam) => Math.max(1.3, Math.min(8, 0.625 * c.s * 0.36))
    const renderLand = (c: Cam) => {
      const key = `${W}x${H}@${dpr}|${c.cx.toFixed(4)},${c.cy.toFixed(4)},${c.s.toFixed(4)},${c.ax.toFixed(1)},${c.ay.toFixed(1)},${kx}`
      if (key === landKey || !land) return
      landKey = key
      if (landCanvas.width !== canvas.width || landCanvas.height !== canvas.height) { landCanvas.width = canvas.width; landCanvas.height = canvas.height }
      lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, landCanvas.width, landCanvas.height)
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const d = dotSize(c), h = d / 2
      lctx.beginPath()
      for (let i = 0; i < land.length; i += 2) {
        const x = sx(c, land[i]), y = sy(c, land[i + 1])
        if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue
        lctx.rect(Math.round(x - h), Math.round(y - h), d, d)
      }
      lctx.fillStyle = "#fff"; lctx.fill()
    }

    // ---------- per-frame position ----------
    const update = (a: Anim, now: number): boolean => {
      const k = reduced ? 1 : ease(Math.min(1, (now - a.t0) / LERP_MS))
      const dr = reduced ? 0 : Math.min(now - a.recvAt, DR_CAP_MS)
      if (a.ground) { a.cur = a.toLL; a.curP = a.toP; return false }
      if (a.live) {
        let [lo, la] = [a.fromLL[0] + (a.toLL[0] - a.fromLL[0]) * k, a.fromLL[1] + (a.toLL[1] - a.fromLL[1]) * k]
        if (a.gsKt && a.trackDeg != null && dr > 0) { // dead reckoning along track
          const deg = (a.gsKt * 1.852 * dr) / 3_600_000 / 111.2
          la += deg * Math.cos(a.trackDeg * RAD)
          lo += (deg * Math.sin(a.trackDeg * RAD)) / Math.max(0.2, Math.cos(la * RAD))
        }
        const prev = a.cur
        a.cur = [lo, la]
        a.curP = a.fromP + (a.toP - a.fromP) * k + (a.progRate * dr)
        if (a.trackDeg != null) a.ang = (a.trackDeg - 90) * RAD
        else { const dx = (lo - prev[0]) * kx, dy = -(la - prev[1]); if (Math.hypot(dx, dy) > 1e-7) a.ang = Math.atan2(dy, dx) }
      } else if (a.active) {
        a.curP = Math.min(1, a.fromP + (a.toP - a.fromP) * k + a.progRate * dr)
        a.cur = arcAt(a.active.pts, a.curP)
        const ah = arcAt(a.active.pts, Math.min(1, a.curP + 0.01)), bh = arcAt(a.active.pts, Math.max(0, a.curP - 0.01))
        a.ang = Math.atan2(-(ah[1] - bh[1]), (ah[0] - bh[0]) * kx)
      }
      return k < 1
    }

    // ---------- drawing ----------
    const path = (c: Cam, pts: LL[], t0 = 0, t1 = 1) => {
      const n = pts.length - 1, i0 = Math.floor(t0 * n), i1 = Math.ceil(t1 * n)
      const p0 = arcAt(pts, t0)
      ctx.beginPath(); ctx.moveTo(sx(c, p0[0]), sy(c, p0[1]))
      for (let i = i0 + 1; i < i1; i++) ctx.lineTo(sx(c, pts[i][0]), sy(c, pts[i][1]))
      const p1 = arcAt(pts, t1); ctx.lineTo(sx(c, p1[0]), sy(c, p1[1]))
    }
    const chip = (x: number, y: number, text: string, right: boolean) => {
      ctx.font = `500 11px ${MONO}`
      const w = ctx.measureText(text).width + 12
      const bx = right ? x + 11 : x - 11 - w
      ctx.beginPath(); ctx.roundRect(bx, y - 10, w, 20, 6)
      ctx.fillStyle = pal.chipBg; ctx.fill(); ctx.strokeStyle = pal.chipBorder; ctx.lineWidth = 1; ctx.stroke()
      ctx.fillStyle = pal.chipText; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, bx + w / 2, y + 0.5)
    }

    /** Screen position of a flight marker; ground markers fan out round their airport (spiral, so many fit). */
    const markerXY = (c: Cam, a: Anim): [number, number] => {
      const x = sx(c, a.cur[0]), y = sy(c, a.cur[1])
      if (!a.ground) return [x, y]
      const k = a.groundSlot, ring = Math.floor(k / 6), an = k * (TAU / 6) + ring * 0.5 - 0.8
      const r = 11 + ring * 8
      return [x + Math.cos(an) * r, y + Math.sin(an) * r]
    }
    const draw = (now: number): boolean => {
      const dt = last ? Math.min(100, now - last) : 16
      last = now
      const t = reduced ? 0 : now / 1000
      let busy = false
      // camera
      const tc = targetCam()
      if (!cam) cam = tc
      else {
        const k = reduced ? 1 : 1 - Math.exp(-dt / 260)
        const n: Cam = {
          cx: cam.cx + (tc.cx - cam.cx) * k, cy: cam.cy + (tc.cy - cam.cy) * k,
          s: Math.exp(Math.log(cam.s) + (Math.log(tc.s) - Math.log(cam.s)) * k),
          ax: cam.ax + (tc.ax - cam.ax) * k, ay: cam.ay + (tc.ay - cam.ay) * k,
        }
        const moving = Math.abs(n.cx - tc.cx) * n.s > 0.3 || Math.abs(n.cy - tc.cy) * n.s > 0.3 || Math.abs(n.s / tc.s - 1) > 0.002 || Math.abs(n.ax - tc.ax) > 0.3 || Math.abs(n.ay - tc.ay) > 0.3
        cam = moving ? n : tc
        busy ||= moving
      }
      const c = cam
      for (const a of anims.values()) busy = update(a, now) || busy
      const selA = sel ? anims.get(sel) ?? null : null
      const selK = selA ? (reduced ? 1 : smooth((now - selT) / 450)) : 0

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = "source-over"
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      // land (white mask) -> tinted by a slow diagonal wave (film shimmer), source-atop keeps it on the dots
      if (land) {
        renderLand(c)
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(landCanvas, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.globalCompositeOperation = "source-atop"
        const P = 460, D = Math.SQRT1_2, len = (W + H) * D + 2 * P, start = -P + ((t * 120) % P)
        const g = ctx.createLinearGradient(start * D, start * D, (start + len) * D, (start + len) * D)
        const stops = Math.ceil((len / P) * 8)
        for (let i = 0; i <= stops; i++) {
          const f = i / stops, wv = 0.5 + 0.5 * Math.sin((TAU * f * len) / P)
          const [r0, g0, b0] = pal.dot, [r1, g1, b1] = pal.dotHi
          g.addColorStop(f, `rgba(${(r0 + (r1 - r0) * wv) | 0},${(g0 + (g1 - g0) * wv) | 0},${(b0 + (b1 - b0) * wv) | 0},${pal.dotAlpha})`)
        }
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
        ctx.globalCompositeOperation = "source-over"
        // red spherical field around the selected flight: bigger red dots over the visible subset only
        if (selA && selK > 0) {
          const acc = accentOf(selA)
          const [fx, fy] = markerXY(c, selA), R = Math.max(Math.min(160, W * 0.26), Math.min(280, c.s * 7, W * 0.3)), d = dotSize(c)
          for (let i = 0; i < land.length; i += 2) {
            const x = sx(c, land[i]); if (x < fx - R || x > fx + R) continue
            const y = sy(c, land[i + 1]); if (y < fy - R || y > fy + R) continue
            const f = smooth(1 - Math.hypot(x - fx, y - fy) / R) * selK
            if (f <= 0.25) continue
            const s = d * (1 + 0.9 * f)
            ctx.fillStyle = rgba(acc, (isDark ? 0.35 : 0.25) + 0.5 * f)
            ctx.fillRect(x - s / 2, y - s / 2, s, s)
          }
        }
      }
      // background goes under everything drawn so far
      ctx.globalCompositeOperation = "destination-over"
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, W, H)
      ctx.globalCompositeOperation = "source-over"

      // graticule hint
      ctx.strokeStyle = pal.grid; ctx.lineWidth = 1
      ctx.beginPath()
      const lon0 = c.cx - (c.ax + 50) / (c.s * kx), lon1 = c.cx + (W - c.ax + 50) / (c.s * kx)
      const lat1 = c.cy + (c.ay + 50) / c.s, lat0 = c.cy - (H - c.ay + 50) / c.s
      const step = c.s > 25 ? 5 : c.s > 4 ? 10 : 30
      for (let lo = Math.ceil(lon0 / step) * step; lo <= lon1; lo += step) { const x = Math.round(sx(c, lo)) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H) }
      for (let la = Math.ceil(lat0 / step) * step; la <= lat1; la += step) { const y = Math.round(sy(c, la)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W, y) }
      ctx.stroke()

      // arcs — unselected first, selected on top
      ctx.lineCap = "round"
      const order = [...anims.values()].sort((a, b) => (a.id === sel ? 1 : 0) - (b.id === sel ? 1 : 0))
      for (const a of order) {
        const isSel = a.id === sel, acc = accentOf(a)
        if (a.delivered && !isSel) continue // delivered = static marker only, no route clutter
        ctx.globalAlpha = selA && !isSel ? 1 - 0.55 * selK : 1
        for (const l of a.legs) {
          const truck = l.mode === "truck"
          if (l.state === "done") {
            path(c, l.pts); ctx.setLineDash(truck ? [1, 5] : [])
            ctx.strokeStyle = isSel ? rgba(acc, 0.55) : pal.arc; ctx.lineWidth = isSel ? 2.5 : 1.3; ctx.stroke()
          } else if (l.state === "active") {
            path(c, l.pts); ctx.setLineDash([])
            ctx.strokeStyle = isSel ? rgba(acc, 0.3) : pal.arc; ctx.lineWidth = isSel ? 2.5 : 1.5; ctx.stroke()
            ctx.setLineDash(truck ? [1, 6] : [3, 11]); ctx.lineDashOffset = -t * 40
            path(c, l.pts); ctx.strokeStyle = isSel ? rgba(acc, 0.85) : pal.arcDash; ctx.lineWidth = isSel ? 2.5 : 1.5; ctx.stroke()
            ctx.setLineDash([]); ctx.lineDashOffset = 0
            if (isSel && l === a.active && a.curP > 0) {
              path(c, l.pts, 0, a.curP); ctx.strokeStyle = acc; ctx.lineWidth = 4; ctx.stroke()
            }
          } else {
            path(c, l.pts); ctx.setLineDash(truck ? [1, 6] : [2, 9])
            ctx.strokeStyle = isSel ? rgba(acc, 0.45) : pal.arcNext; ctx.lineWidth = isSel ? 2 : 1.2; ctx.stroke()
            ctx.setLineDash([])
          }
        }
      }
      ctx.globalAlpha = 1

      // airports
      const f = free()
      const selAps = selA?.delivered ? new Set(selA.apCodes) : null
      for (const ap of airports) {
        if (!ap.shown && !selAps?.has(ap.iata)) continue
        const x = sx(c, ap.ll[0]), y = sy(c, ap.ll[1])
        if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue
        if (ap.origin && !reduced) {
          const pu = ((now / ORIGIN_PULSE) + ap.idx * 0.3) % 1
          ctx.fillStyle = rgba(isDark ? ACCENT.blueDark : ACCENT.blue, 0.3 * (1 - pu)); ctx.beginPath(); ctx.arc(x, y, 6 + pu * 22, 0, TAU); ctx.fill()
        }
        ctx.fillStyle = ap.origin ? (isDark ? ACCENT.blueDark : ACCENT.blue) : pal.airport; ctx.strokeStyle = pal.airportRing; ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(x, y, ap.origin ? 5.5 : 4, 0, TAU); ctx.stroke(); ctx.fill()
        ctx.font = `500 11px ${MONO}`
        const right = x + 11 + ctx.measureText(ap.iata).width + 14 < f.r - 6
        chip(x, y, ap.iata, right)
      }

      // flights
      hits = []
      for (const a of order) {
        const isSel = a.id === sel, acc = accentOf(a)
        const dim = selA && !isSel ? 1 - 0.5 * selK : 1
        const [x, y] = markerXY(c, a)
        if (a.ground) { // small dot at the airport, fanned out so several do not overlap
          if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue
          hits.push({ id: a.id, x, y })
          ctx.globalAlpha = dim
          if (a.delivered) { // static faded check marker — never animated
            const r = isSel ? 7 : 4.5
            if (isSel) { ctx.fillStyle = rgba(acc, 0.18); ctx.beginPath(); ctx.arc(x, y, 18, 0, TAU); ctx.fill() }
            ctx.globalAlpha = dim * (isSel ? 1 : 0.5)
            ctx.fillStyle = acc; ctx.strokeStyle = pal.planeOutline; ctx.lineWidth = 2
            ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); ctx.fill()
            ctx.strokeStyle = "#ffffff"; ctx.lineWidth = isSel ? 2 : 1.4; ctx.lineCap = "round"; ctx.lineJoin = "round"
            ctx.beginPath(); ctx.moveTo(x - r * 0.45, y + r * 0.02); ctx.lineTo(x - r * 0.1, y + r * 0.38); ctx.lineTo(x + r * 0.5, y - r * 0.35); ctx.stroke()
            if (isSel) { ctx.globalAlpha = 1; ctx.font = `600 13px ${MONO}`; ctx.fillStyle = pal.labelSel; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillText(a.label, x + 12, y - 10) }
            ctx.globalAlpha = 1
            continue
          }
          if (isSel) {
            if (!reduced) { const pu = (now / 830) % 1; ctx.fillStyle = rgba(acc, 0.35 * (1 - pu)); ctx.beginPath(); ctx.arc(x, y, 8 + pu * 26, 0, TAU); ctx.fill() }
            ctx.fillStyle = acc; ctx.strokeStyle = pal.planeOutline; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU); ctx.fill(); ctx.stroke()
          } else {
            ctx.fillStyle = a.phase === "landed" ? pal.ground.landed : a.phase === "scheduled" ? pal.ground.scheduled : pal.ground.ground
            ctx.strokeStyle = pal.planeOutline; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 3.6, 0, TAU); ctx.stroke(); ctx.fill()
          }
          if (isSel) { ctx.font = `600 13px ${MONO}`; ctx.fillStyle = pal.labelSel; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillText(a.label, x + 12, y - 10) }
          ctx.globalAlpha = 1
          continue
        }
        if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue
        hits.push({ id: a.id, x, y })
        ctx.globalAlpha = dim * (a.estimated ? 0.6 : 1)
        // trail
        const tl = isSel ? 54 : 36, tx0 = x - Math.cos(a.ang) * tl, ty0 = y - Math.sin(a.ang) * tl
        const gr = ctx.createLinearGradient(tx0, ty0, x, y)
        gr.addColorStop(0, rgba(isSel ? acc : pal.plane, 0)); gr.addColorStop(1, rgba(isSel ? acc : pal.plane, isSel ? 0.85 : 0.45))
        ctx.strokeStyle = gr; ctx.lineWidth = isSel ? 4 : 2.5; ctx.beginPath(); ctx.moveTo(tx0, ty0); ctx.lineTo(x, y); ctx.stroke()
        if (isSel) {
          ctx.fillStyle = rgba(acc, 0.18); ctx.beginPath(); ctx.arc(x, y, 26, 0, TAU); ctx.fill()
          if (!reduced) { const pu = (now / 830) % 1; ctx.fillStyle = rgba(acc, 0.3 * (1 - pu)); ctx.beginPath(); ctx.arc(x, y, 16 + pu * 40, 0, TAU); ctx.fill() }
        }
        plane(ctx, x, y, a.ang, isSel ? 34 : 22, isSel ? acc : pal.plane, pal.planeOutline)
        if (!selA || isSel || selK < 1) {
          ctx.globalAlpha = dim * (isSel ? 1 : 1 - selK * 0.6) * (a.estimated && !isSel ? 0.75 : 1)
          ctx.font = `${isSel ? "600 13px" : "500 11px"} ${MONO}`; ctx.fillStyle = isSel ? pal.labelSel : pal.label; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"
          ctx.fillText(a.label, x + (isSel ? 18 : 14), y - (isSel ? 14 : 11))
        }
        ctx.globalAlpha = 1
      }
      // selection rings (one-shot after selecting)
      if (selA && !reduced && !selA.delivered) {
        const [x, y] = markerXY(c, selA)
        for (let i = 0; i < 3; i++) {
          const p = (now - selT) / 600 - i * 0.17
          if (p <= 0 || p >= 1) continue
          busy = true
          ctx.globalAlpha = 1 - p; ctx.strokeStyle = accentOf(selA); ctx.lineWidth = 4 * (1 - p) + 1
          ctx.beginPath(); ctx.arc(x, y, 90 * (0.2 + (1 - (1 - p) ** 3)), 0, TAU); ctx.stroke()
        }
        ctx.globalAlpha = 1
        if (selK < 1) busy = true
      }
      return busy
    }

    // ---------- loop ----------
    const frame = (now: number) => {
      raf = 0
      const busy = draw(now)
      dirty = false
      if (document.hidden) return
      if (!reduced || busy) raf = requestAnimationFrame(frame)
    }
    function kick() {
      if (disposed || raf || document.hidden) return
      if (reduced && !dirty) return
      last = 0
      raf = requestAnimationFrame(frame)
    }
    const onVis = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0 } else { dirty = true; kick() } }
    const onMq = () => { reduced = mq.matches; dirty = true; kick() }
    document.addEventListener("visibilitychange", onVis)
    mq.addEventListener("change", onMq)

    // ---------- size ----------
    const resize = () => {
      const r = wrap.getBoundingClientRect()
      dpr = Math.min(2.5, window.devicePixelRatio || 1)
      W = Math.max(1, r.width); H = Math.max(1, r.height)
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
      canvas.style.width = `${W}px`; canvas.style.height = `${H}px`
      landKey = ""; dirty = true
      if (cam && mode !== "user") cam = { ...targetCam() } // jump to the new fit instead of animating a resize
      kick()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)
    resize()

    // ---------- interaction ----------
    const pts = new Map<number, { x: number; y: number }>()
    let downAt: { x: number; y: number } | null = null, dragged = false, pinch0: { d: number; s: number; mx: number; my: number } | null = null
    const local = (e: PointerEvent | WheelEvent | MouseEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    const hitTest = (x: number, y: number, touch: boolean) => {
      let best: string | null = null, bd = touch ? 30 : 22
      for (const h of hits) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h.id } }
      return best
    }
    const toUser = () => { if (cam && mode !== "user") { mode = "user" } }
    const zoomAt = (px: number, py: number, factor: number) => {
      if (!cam) return
      toUser()
      const s2 = Math.max(1, Math.min(160, cam.s * factor))
      const lon = cam.cx + (px - cam.ax) / (cam.s * kx), lat = cam.cy - (py - cam.ay) / cam.s
      cam = { ...cam, s: s2, cx: lon - (px - cam.ax) / (s2 * kx), cy: lat + (py - cam.ay) / s2 }
      dirty = true; kick()
    }
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId)
      const p = local(e); pts.set(e.pointerId, p)
      if (pts.size === 1) { downAt = p; dragged = false }
      if (pts.size === 2 && cam) {
        const [a, b] = [...pts.values()]
        pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), s: cam.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }
        dragged = true
      }
    }
    const onMove = (e: PointerEvent) => {
      const p = local(e)
      if (!pts.has(e.pointerId)) {
        canvas.style.cursor = hitTest(p.x, p.y, false) ? "pointer" : "grab"
        return
      }
      const prev = pts.get(e.pointerId)!
      pts.set(e.pointerId, p)
      if (!cam) return
      if (pts.size >= 2 && pinch0) {
        const [a, b] = [...pts.values()]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        zoomAt(pinch0.mx, pinch0.my, (pinch0.s * (d / Math.max(1, pinch0.d))) / cam.s)
        return
      }
      if (downAt && !dragged && Math.hypot(p.x - downAt.x, p.y - downAt.y) > 5) dragged = true
      if (dragged) {
        toUser()
        cam = { ...cam, cx: cam.cx - (p.x - prev.x) / (cam.s * kx), cy: cam.cy + (p.y - prev.y) / cam.s }
        canvas.style.cursor = "grabbing"
        dirty = true; kick()
      }
    }
    const onUp = (e: PointerEvent) => {
      const p = local(e)
      const wasTap = pts.size === 1 && !dragged && downAt
      pts.delete(e.pointerId)
      if (pts.size < 2) pinch0 = null
      if (wasTap) onSelectRef.current(hitTest(p.x, p.y, e.pointerType !== "mouse"))
      if (pts.size === 0) { downAt = null; canvas.style.cursor = "grab" }
    }
    const onCancel = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = null; if (!pts.size) downAt = null }
    const onWheel = (e: WheelEvent) => { e.preventDefault(); const p = local(e); zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))) }
    const onDbl = () => { mode = sel ? "follow" : "fit"; dirty = true; kick() }
    canvas.addEventListener("pointerdown", onDown)
    canvas.addEventListener("pointermove", onMove)
    canvas.addEventListener("pointerup", onUp)
    canvas.addEventListener("pointercancel", onCancel)
    canvas.addEventListener("wheel", onWheel, { passive: false })
    canvas.addEventListener("dblclick", onDbl)

    api.current = {
      setData,
      setSel: (id) => {
        if (id === sel) return
        sel = id && anims.has(id) ? id : null
        selT = performance.now()
        mode = sel ? "follow" : "fit"
        dirty = true; kick()
      },
      setInsets: (i) => { ins = i; dirty = true; kick() },
      setDark: (d) => { isDark = d; pal = d ? MAP_DARK : MAP_LIGHT; dirty = true; kick() },
      fit: () => { mode = sel ? "follow" : "fit"; dirty = true; kick() },
    }
    setData(initial.current.data)
    if (sel) selT = performance.now() - 2000

    return () => {
      disposed = true
      api.current = null
      cancelAnimationFrame(raf); raf = 0
      ro.disconnect()
      document.removeEventListener("visibilitychange", onVis)
      mq.removeEventListener("change", onMq)
      canvas.removeEventListener("pointerdown", onDown)
      canvas.removeEventListener("pointermove", onMove)
      canvas.removeEventListener("pointerup", onUp)
      canvas.removeEventListener("pointercancel", onCancel)
      canvas.removeEventListener("wheel", onWheel)
      canvas.removeEventListener("dblclick", onDbl)
    }
  }, [])

  useEffect(() => { api.current?.setData(data) }, [data])
  useEffect(() => { api.current?.setSel(selectedId) }, [selectedId])
  useEffect(() => { api.current?.setDark(dark) }, [dark])
  useEffect(() => { api.current?.setInsets(insets) }, [insets.top, insets.right, insets.bottom, insets.left]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={wrapRef} className={className} style={{ position: "absolute", inset: 0, overflow: "hidden" }} >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Live air map with ${data?.flights.length ?? 0} active shipments. Use the flight list to select a flight.`}
        style={{ display: "block", touchAction: "none", cursor: "grab" }}
      />
      <button
        type="button"
        onClick={() => api.current?.fit()}
        aria-label="Re-centre map"
        title="Re-centre map (double-click map)"
        className="absolute flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white/95 text-slate-600 shadow-sm transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-slate-300 dark:hover:bg-zinc-800"
        style={{ left: insets.left + 12, bottom: insets.bottom + 12 }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
          <circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      </button>
    </div>
  )
}
