import { ControlCenterClient } from "@/components/admin/ControlCenterClient"

export const dynamic = "force-dynamic"
export const revalidate = 0

export default function ControlCenterVisitorsPage() {
  return <ControlCenterClient activeSection="visitors" />
}
