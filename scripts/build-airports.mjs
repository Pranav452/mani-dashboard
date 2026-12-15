// Builds lib/air/airports.json (IATA -> [lat, lon, name, city, country, tz]).
// Usage: node scripts/build-airports.mjs <airports.csv> <mwgg-airports.json> <out.json>
// Sources:
//  - OurAirports airports.csv (public domain): https://davidmegginson.github.io/ourairports-data/airports.csv
//  - mwgg/Airports airports.json (MIT, used only for IANA time zones): https://github.com/mwgg/Airports
import { readFileSync, writeFileSync } from "node:fs";

const [csvPath, tzPath, outPath] = process.argv.slice(2);
if (!csvPath || !tzPath || !outPath) {
  console.error("usage: node build-airports.mjs <airports.csv> <mwgg airports.json> <out.json>");
  process.exit(1);
}

const ALWAYS = "LIL CDG ORY LGG LUX JED RUH DMM IST SAW KHI LHE ISB SKT DAC CGP BOM DEL MAA BLR HYD CCU AMD COK TRV DXB DWC AUH DOH FRA MUC AMS BRU LHR MXP MAD BCN TPE HKG PVG PEK NRT ICN SIN BKK CMB LEJ CGN HHN ZAZ VIE ORD JFK ATL MIA".split(" ");

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const rows = parseCsv(readFileSync(csvPath, "utf8"));
const head = rows[0];
const ix = Object.fromEntries(head.map((h, i) => [h, i]));
const rank = (type, sched) => (type === "large_airport" ? 4 : type === "medium_airport" ? 2 : 0) + (sched === "yes" ? 1 : 0);

const tzByIata = {};
for (const a of Object.values(JSON.parse(readFileSync(tzPath, "utf8")))) {
  if (a.iata && a.tz) tzByIata[a.iata] = a.tz;
}

const best = {};
for (let r = 1; r < rows.length; r++) {
  const f = rows[r];
  const iata = (f[ix.iata_code] || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{3}$/.test(iata)) continue;
  const type = f[ix.type], sched = f[ix.scheduled_service];
  const keep = ALWAYS.includes(iata) || type === "large_airport" || type === "medium_airport";
  if (!keep) continue;
  const lat = parseFloat(f[ix.latitude_deg]), lon = parseFloat(f[ix.longitude_deg]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  const rk = rank(type, sched);
  if (best[iata] && best[iata].rk >= rk) continue;
  best[iata] = { rk, v: [Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4, f[ix.name], f[ix.municipality] || "", f[ix.iso_country], tzByIata[iata] || null] };
}

const out = {};
for (const k of Object.keys(best).sort()) out[k] = best[k].v;
writeFileSync(outPath, JSON.stringify(out));
const n = Object.keys(out).length;
console.log(`airports: ${n}, with tz: ${Object.values(out).filter((v) => v[5]).length}`);
console.log("missing from ALWAYS:", ALWAYS.filter((c) => !out[c]).join(",") || "none");
