import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"

export interface AirUser { role: string; cmpid: string | number | null }

/** Signed-in user from the NextAuth JWT (null = not signed in). Scope always comes from the session, never the request. */
export async function airUser(): Promise<AirUser | null> {
  const session = await getServerSession(authOptions)
  const u = session?.user as { role?: string; cmpid?: string | number | null } | undefined
  if (!u) return null
  return { role: String(u.role ?? ""), cmpid: u.cmpid ?? null }
}

export const noStore = { "Cache-Control": "private, no-store" }
