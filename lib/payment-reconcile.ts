import { getResolvedPaymentConfig } from "./payment-config"
import { reconcileOrderWithSepay } from "./sepay"
import { reconcileOrderWithTimoEmail } from "./timo-email"

export async function reconcileOrderPayment(
  orderId: string,
  options?: { bypassCache?: boolean }
) {
  const cfg = await getResolvedPaymentConfig()
  if (cfg.activeProvider === "timo_email") {
    return reconcileOrderWithTimoEmail(orderId, options)
  }
  return reconcileOrderWithSepay(orderId)
}
