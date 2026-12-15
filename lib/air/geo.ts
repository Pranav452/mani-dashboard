// Great-circle helpers (spherical earth, km / degrees). Pure functions; safe on client and server.
const R = 6371.0088
const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

export interface LatLon { lat: number; lon: number }

export function distanceKm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Initial bearing a→b in degrees true (0..360). */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat))
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon))
  return (deg(Math.atan2(y, x)) + 360) % 360
}

/** Point at fraction f (0..1) along the great circle a→b. */
export function interpolate(a: LatLon, b: LatLon, f: number): LatLon {
  const d = distanceKm(a, b) / R
  if (d < 1e-9) return { ...a }
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d)
  const x = A * Math.cos(rad(a.lat)) * Math.cos(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon))
  const y = A * Math.cos(rad(a.lat)) * Math.sin(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon))
  const z = A * Math.sin(rad(a.lat)) + B * Math.sin(rad(b.lat))
  return { lat: deg(Math.atan2(z, Math.hypot(x, y))), lon: deg(Math.atan2(y, x)) }
}

/** Smallest distance (km) from p to the great-circle segment a→b (sampled; good to a few km). */
export function distanceToRouteKm(p: LatLon, a: LatLon, b: LatLon, samples = 96): number {
  let best = Infinity
  for (let i = 0; i <= samples; i++) best = Math.min(best, distanceKm(p, interpolate(a, b, i / samples)))
  return best
}

/** Fraction (0..1) of the way p is along a→b, by along-track distances. */
export function progressAlong(p: LatLon, a: LatLon, b: LatLon): number {
  const da = distanceKm(a, p), db = distanceKm(p, b)
  return da + db > 0 ? Math.min(1, Math.max(0, da / (da + db))) : 0
}
