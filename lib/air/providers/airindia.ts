// Air India Cargo (AI, AWB prefix 098) — iCargo Neo portal (see ./icargo-neo.ts).
import { makeICargoNeoProvider } from "./icargo-neo"

export const airIndiaProvider = makeICargoNeoProvider({
  name: "Air India Cargo",
  prefixes: ["098"],
  base: "https://aicargoportal.airindia.com",
  activityPostfix: true,
})
