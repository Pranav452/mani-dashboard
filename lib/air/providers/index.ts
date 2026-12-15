// Airline MAWB-tracking adapter registry (server-only: adapters call airline sites).
//
// Adding an airline:
//   1. Create `./<airline>.ts` exporting `xxxProvider: AirProvider` ({ name, prefixes: ["123"], batchSize, track }).
//      Return UTC ISO times (use localToUtc()/wallToUtc() for station-local clocks), normalize flights with
//      normalizeFlight()/isTruckFlight() from ../flight-number, and compute `status` with deriveStatus()
//      from ./status. Shared fetch/parse helpers live in ./util (guardedFetch throws ProviderBlockedError on
//      403/429; readJson on HTML bot walls). Never bypass bot protection; keep upstream volume low.
//      Another iCargo Neo portal = one makeICargoNeoProvider({...}) call (see ./airindia.ts).
//   2. Import it below and append it to AIR_PROVIDERS. Nothing else needs to change.
// AWBs whose prefix has no adapter return null here; the caller falls back to ERP data.
import type { AirProvider } from "../types"
import { turkishProvider } from "./turkish" // 235
import { saudiaProvider } from "./saudia" // 065
import { etihadProvider } from "./etihad" // 607
import { qatarProvider } from "./qatar" // 157
import { lufthansaProvider } from "./lufthansa" // 020
import { emiratesProvider } from "./emirates" // 176
import { silkWayProvider } from "./silkway" // 501 ("Karat" in the ERP)
import { airIndiaProvider } from "./airindia" // 098
import { chinaAirlinesProvider } from "./chinaairlines" // 297

export const AIR_PROVIDERS: AirProvider[] = [
  turkishProvider,
  saudiaProvider,
  etihadProvider,
  qatarProvider,
  lufthansaProvider,
  emiratesProvider,
  silkWayProvider,
  airIndiaProvider,
  chinaAirlinesProvider,
]

const BY_PREFIX = new Map<string, AirProvider>()
for (const p of AIR_PROVIDERS) for (const pre of p.prefixes) BY_PREFIX.set(pre, p)

/** Adapter for an AWB ("235-5321 6026", "23553216026", ...) by its 3-digit airline prefix, or null. */
export function providerForAwb(awb: string): AirProvider | null {
  const digits = (awb ?? "").replace(/\D/g, "")
  if (digits.length < 3) return null
  return BY_PREFIX.get(digits.slice(0, 3)) ?? null
}
