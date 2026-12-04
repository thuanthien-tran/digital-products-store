import { ControlCenterClient } from "@/components/admin/ControlCenterClient"

export const dynamic = "force-dynamic"
export const revalidate = 0

export default function ControlCenterOverviewPage() {
  return <ControlCenterClient activeSection="overview" />
}
