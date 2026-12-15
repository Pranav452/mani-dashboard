import type { Metadata } from "next"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import LiveAirClient from "./LiveAirClient"

export const metadata: Metadata = {
  title: "Live air map · Track & Trace",
  description: "Live positions, ETAs and Cargo-iQ milestones for your air shipments.",
}

export default async function LiveAirPage() {
  const session = await getServerSession(authOptions)
  // In this app `email` holds the company's full name.
  const workspace = session?.user?.email || session?.user?.name || undefined
  return <LiveAirClient workspace={workspace} />
}
