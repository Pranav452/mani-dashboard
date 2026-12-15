import type { Metadata } from "next"
import { fmtAwb } from "@/lib/air/types"
import AwbFileClient from "./AwbFileClient"

type Params = Promise<{ awb: string }>

function norm(raw: string): string {
  let s = raw
  try { s = decodeURIComponent(raw) } catch { /* keep raw */ }
  const d = s.replace(/\D/g, "")
  return d.length === 11 ? d : s
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { awb } = await params
  return { title: `AWB ${fmtAwb(norm(awb))} · Air tracking` }
}

export default async function Page({ params }: { params: Params }) {
  const { awb } = await params
  return <AwbFileClient awb={awb} />
}
