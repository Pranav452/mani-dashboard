// China Airlines Cargo (CI, AWB prefix 297) — iCargo Neo portal (see ./icargo-neo.ts).
import { makeICargoNeoProvider } from "./icargo-neo"

export const chinaAirlinesProvider = makeICargoNeoProvider({
  name: "China Airlines Cargo",
  prefixes: ["297"],
  base: "https://icargowebportal.china-airlines.com",
  activityPostfix: false,
})
