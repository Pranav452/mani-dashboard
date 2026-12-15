import { AwbFileSkeleton } from "@/components/air/awb-shared"
import { AirPageShell } from "@/components/air/AirPageShell"

export default function Loading() {
  return (
    <AirPageShell>
      <div className="h-9" />
      <AwbFileSkeleton />
    </AirPageShell>
  )
}
