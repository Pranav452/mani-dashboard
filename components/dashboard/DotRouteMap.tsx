"use client"

// Dot-matrix route map in the style of the Live Air map: land as a dot grid, glowing port dots,
// great-circle route arcs with flowing dashes. Canvas only, one rAF loop, paused when hidden.
import { useEffect, useRef, useState } from "react"

type LL = [number, number] // [lon, lat]
export interface DotMapMarker { lat: number; lng: number; label: string; popup?: string }
export interface DotMapRoute { from: [number, number]; to: [number, number]; label?: string; shipments?: number }
interface Props { markers?: DotMapMarker[]; routes?: DotMapRoute[]; className?: string }

const RAD = Math.PI / 180

function gcPoints(a: LL, b: LL, n = 56): LL[] {
  const v = ([lo, la]: LL) => [Math.cos(la * RAD) * Math.cos(lo * RAD), Math.cos(la * RAD) * Math.sin(lo * RAD), Math.sin(la * RAD)]
  const A = v(a), B = v(b)
  const om = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])))
  const out: LL[] = []
  let prev = a[0]
  for (let i = 0; i <= n; i++) {
    const t = i / n
    let x: number, y: number, z: number
    if (om < 1e-9) { x = A[0]; y = A[1]; z = A[2] } else {
      const s0 = Math.sin((1 - t) * om) / Math.sin(om), s1 = Math.sin(t * om) / Math.sin(om)
      x = s0 * A[0] + s1 * B[0]; y = s0 * A[1] + s1 * B[1]; z = s0 * A[2] + s1 * B[2]
    }
    let lon = Math.atan2(y, x) / RAD
    while (lon - prev > 180) lon -= 360
    while (lon - prev < -180) lon += 360
    prev = lon
    out.push([lon, Math.asin(Math.max(-1, Math.min(1, z))) / RAD])
  }
  return out
}

let landCache: Float32Array | null = null
let landPromise: Promise<Float32Array> | null = null
const loadLand = () =>
  landCache ? Promise.resolve(landCache)
    : (landPromise ??= fetch("/air/landdots.json").then((r) => r.json()).then((a: number[]) => (landCache = Float32Array.from(a))))

export function DotRouteMap({ markers = [], routes = [], className }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [tip, setTip] = useState<{ x: number; y: number; title: string; sub?: string } | null>(null)
  const dataRef = useRef({ markers, routes })
  dataRef.current = { markers, routes }
  const apiRef = useRef<{ redraw: () => void; hit: (x: number, y: number) => typeof tip } | null>(null)

  useEffect(() => {
    const wrap = wrapRef.current!, canvas = canvasRef.current!
    const ctx = canvas.getContext("2d")!
    let W = 1, H = 1, dpr = 1, raf = 0, disposed = false, visible = true
    let land: Float32Array | null = null
    const landCanvas = document.createElement("canvas")
    const lctx = landCanvas.getContext("2d")!
    let landKey = ""
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const css = (n: string) => getComputedStyle(wrap).getPropertyValue(n).trim() || "#888"
    let col = { tx: "#0a0a0a", card: "#fff", line: "#e4e4e7", mu: "#71717a", g: "#16a34a" }
    const readColors = () => { col = { tx: css("--d-tx"), card: css("--d-card"), line: css("--d-line"), mu: css("--d-mu"), g: css("--d-g") } }

    let cam = { cx: 0, cy: 20, s: 3, kx: 0.8 }
    let arcs: { pts: LL[]; w: number; label: string; ships: number }[] = []
    let ports: { x: number; y: number; lon: number; lat: number; label: string; popup?: string }[] = []

    const rebuild = () => {
      const { markers: ms, routes: rs } = dataRef.current
      const maxShip = Math.max(1, ...rs.map((r) => r.shipments ?? 1))
      arcs = rs.map((r) => ({ pts: gcPoints([r.from[1], r.from[0]], [r.to[1], r.to[0]]), w: 0.9 + 1.6 * ((r.shipments ?? 1) / maxShip), label: r.label ?? "", ships: r.shipments ?? 0 }))
      ports = ms.map((m) => ({ x: 0, y: 0, lon: m.lng, lat: m.lat, label: m.label, popup: m.popup }))
      let minLo = Infinity, maxLo = -Infinity, minLa = Infinity, maxLa = -Infinity
      const grow = (lo: number, la: number) => { minLo = Math.min(minLo, lo); maxLo = Math.max(maxLo, lo); minLa = Math.min(minLa, la); maxLa = Math.max(maxLa, la) }
      ms.forEach((m) => grow(m.lng, m.lat))
      arcs.forEach((a) => a.pts.forEach(([lo, la]) => grow(lo, la)))
      if (!Number.isFinite(minLo)) { minLo = -120; maxLo = 150; minLa = -40; maxLa = 60 }
      const kx = Math.cos(Math.max(-60, Math.min(60, (minLa + maxLa) / 2)) * RAD)
      const lonSpan = Math.max(70, (maxLo - minLo) * 1.25), latSpan = Math.max(40, (maxLa - minLa) * 1.25)
      const pad = Math.min(56, Math.min(W, H) * 0.1)
      const s = Math.max(1, Math.min((W - pad * 2) / (lonSpan * kx), (H - pad * 2) / latSpan))
      cam = { cx: (minLo + maxLo) / 2, cy: (minLa + maxLa) / 2, s, kx }
      landKey = ""
    }
    const sx = (lo: number) => (lo - cam.cx) * cam.s * cam.kx + W / 2
    const sy = (la: number) => (cam.cy - la) * cam.s + H / 2

    const renderLand = () => {
      if (!land) return
      const key = `${W}x${H}@${dpr}|${cam.cx},${cam.cy},${cam.s}`
      if (key === landKey) return
      landKey = key
      landCanvas.width = canvas.width; landCanvas.height = canvas.height
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0); lctx.clearRect(0, 0, W, H)
      const d = Math.max(1.4, Math.min(7, 0.625 * cam.s * 0.36)), h = d / 2
      lctx.beginPath()
      for (let i = 0; i < land.length; i += 2) {
        const x = sx(land[i]), y = sy(land[i + 1])
        if (x < -8 || x > W + 8 || y < -8 || y > H + 8) continue
        lctx.rect(Math.round(x - h), Math.round(y - h), d, d)
      }
      lctx.fillStyle = col.mu; lctx.fill()
    }

    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      renderLand()
      if (landCanvas.width) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.45; ctx.drawImage(landCanvas, 0, 0); ctx.restore() }
      ctx.lineCap = "round"; ctx.lineJoin = "round"
      const t = reduced ? 0 : now / 1000
      for (const a of arcs) {
        ctx.beginPath()
        a.pts.forEach(([lo, la], i) => (i ? ctx.lineTo(sx(lo), sy(la)) : ctx.moveTo(sx(lo), sy(la))))
        ctx.setLineDash([]); ctx.strokeStyle = col.tx; ctx.globalAlpha = 0.16; ctx.lineWidth = a.w + 3; ctx.stroke()
        ctx.globalAlpha = 0.5; ctx.lineWidth = a.w * 0.8; ctx.stroke()
        ctx.setLineDash([2, 9]); ctx.lineDashOffset = -t * 18; ctx.strokeStyle = col.g; ctx.globalAlpha = 0.95; ctx.lineWidth = a.w; ctx.stroke()
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1
      for (const p of ports) {
        p.x = sx(p.lon); p.y = sy(p.lat)
        const pulse = reduced ? 0 : (Math.sin(t * 2 + p.lon) + 1) / 2
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14)
        g.addColorStop(0, col.g + "55"); g.addColorStop(1, col.g + "00")
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, 10 + pulse * 4, 0, 6.2832); ctx.fill()
        ctx.beginPath(); ctx.arc(p.x, p.y, 4.2, 0, 6.2832); ctx.fillStyle = col.card; ctx.fill()
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, 6.2832); ctx.fillStyle = col.tx; ctx.fill()
      }
      // port code labels, skipping ones that would collide
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace"; ctx.textBaseline = "middle"
      const placed: [number, number, number, number][] = []
      for (const p of ports) {
        const w = ctx.measureText(p.label).width, x = p.x + 9, y = p.y
        if (placed.some(([a, b, c, d]) => x < c && x + w > a && y - 6 < d && y + 6 > b)) continue
        placed.push([x, y - 6, x + w, y + 6])
        ctx.fillStyle = col.card; ctx.globalAlpha = 0.85; ctx.fillRect(x - 3, y - 7, w + 6, 14)
        ctx.globalAlpha = 1; ctx.fillStyle = col.tx; ctx.fillText(p.label, x, y + 0.5)
      }
    }

    const loop = (now: number) => {
      raf = 0
      if (disposed) return
      draw(now)
      if (!reduced && visible) raf = requestAnimationFrame(loop)
    }
    const kick = () => { if (!raf && !disposed) raf = requestAnimationFrame(loop) }

    const resize = () => {
      const r = wrap.getBoundingClientRect()
      W = Math.max(1, r.width); H = Math.max(1, r.height); dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
      canvas.style.width = W + "px"; canvas.style.height = H + "px"
      rebuild(); kick()
    }
    const ro = new ResizeObserver(resize); ro.observe(wrap)
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick() }); io.observe(wrap)
    const mo = new MutationObserver(() => { readColors(); landKey = ""; kick() })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    readColors()
    loadLand().then((l) => { if (!disposed) { land = l; landKey = ""; kick() } }).catch(() => {})

    apiRef.current = {
      redraw: () => { rebuild(); kick() },
      hit: (x, y) => {
        let best: (typeof ports)[number] | null = null, bd = 14
        for (const p of ports) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p } }
        return best ? { x: best.x, y: best.y, title: best.label, sub: best.popup } : null
      },
    }
    resize()
    return () => { disposed = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); mo.disconnect(); apiRef.current = null }
  }, [])

  useEffect(() => { apiRef.current?.redraw() }, [markers, routes])

  return (
    <div
      ref={wrapRef}
      className={"relative h-full w-full overflow-hidden bg-d-card " + (className ?? "")}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        setTip(apiRef.current?.hit(e.clientX - r.left, e.clientY - r.top) ?? null)
      }}
      onMouseLeave={() => setTip(null)}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block" />
      {tip && (
        <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border border-d-line bg-d-card px-2.5 py-1.5 text-xs shadow-lg" style={{ left: tip.x, top: tip.y - 12 }}>
          <div className="font-semibold text-d-tx">{tip.title}</div>
          {tip.sub && <div className="text-d-mu">{tip.sub}</div>}
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-4 flex items-center gap-3 font-mono text-[10px] uppercase tracking-wider text-d-mu">
        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-d-tx" />Port</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-d-g" />Route</span>
      </div>
    </div>
  )
}
