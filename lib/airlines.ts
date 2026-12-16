// AWB prefix (first 3 digits of a MAWB) -> airline name.
// Mirrors TBL_EXPT_AIRLINE_LIST for the prefixes we ship on, plus common cargo carriers.
const AWB_PREFIX_AIRLINE: Record<string, string> = {
  "001": "American Airlines Cargo",
  "006": "Delta Cargo",
  "016": "United Cargo",
  "020": "Lufthansa Cargo",
  "057": "Air France Cargo",
  "065": "Saudia Cargo",
  "071": "Ethiopian Cargo",
  "074": "KLM Cargo",
  "081": "Qantas Freight",
  "098": "Air India",
  "112": "China Cargo Airlines",
  "125": "British Airways Cargo",
  "131": "Japan Airlines Cargo",
  "157": "Qatar Airways Cargo",
  "160": "Cathay Cargo",
  "172": "Cargolux",
  "176": "Emirates SkyCargo",
  "180": "Korean Air Cargo",
  "205": "ANA Cargo",
  "217": "Thai Cargo",
  "229": "Kuwait Airways Cargo",
  "235": "Turkish Cargo",
  "297": "China Airlines Cargo",
  "406": "UPS Airlines",
  "501": "Silk Way West (Karat)",
  "555": "Aeroflot Cargo",
  "589": "IndiGo CarGo",
  "603": "SriLankan Cargo",
  "607": "Etihad Cargo",
  "615": "DHL Aviation",
  "618": "Singapore Airlines Cargo",
  "624": "Pegasus Cargo",
  "695": "EVA Air Cargo",
  "738": "Vietnam Airlines Cargo",
  "784": "China Southern Cargo",
  "781": "China Eastern Cargo",
  "880": "Hainan Airlines Cargo",
  "910": "Oman Air Cargo",
  "999": "Air China Cargo",
}

function prefixOf(v: unknown): string | null {
  const d = String(v ?? "").replace(/\D/g, "")
  return d.length >= 3 ? d.slice(0, 3) : null
}

/** Airline name for an air shipment row, from AIRLINENAME, AIRLINECD or the MAWB prefix. */
export function airlineFromRow(row: any): string | null {
  const name = String(row?.AIRLINENAME ?? "").trim()
  if (name && name !== "0") return name
  const code = prefixOf(row?.AIRLINECD) ?? prefixOf(row?.MAWBNO) ?? prefixOf(row?.MAWB)
  if (!code || code === "000") return null
  return AWB_PREFIX_AIRLINE[code] ?? `Airline ${code}`
}
