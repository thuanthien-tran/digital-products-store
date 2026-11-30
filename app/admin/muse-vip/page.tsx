import { redirect } from "next/navigation"

export const dynamic = "force-dynamic"

export default function AdminMuseVipRedirectPage() {
  redirect("/admin/buff-muse")
}
