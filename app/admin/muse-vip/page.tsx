import { ensureDatabaseSchema } from "@/lib/db"
import { getMuseVipAdminConfig } from "@/lib/muse-vip-config"
import { MuseVipAdminClient } from "./MuseVipAdminClient"

export const dynamic = "force-dynamic"
export const revalidate = 0

export default async function AdminMuseVipPage() {
  await ensureDatabaseSchema()
  const config = await getMuseVipAdminConfig()

  return <MuseVipAdminClient initialConfig={config} />
}
