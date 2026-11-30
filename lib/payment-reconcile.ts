import { getResolvedPaymentConfig } from "./payment-config"
import { reconcileOrderWithSepay } from "./sepay"
import { reconcileOrderWithTimoEmail } from "./timo-email"

export async function reconcileOrderPayment(orderId: string) {
  const cfg = await getResolvedPaymentConfig()
  if (cfg.activeProvider === "timo_email") {
    return reconcileOrderWithTimoEmail(orderId)
  }
  return reconcileOrderWithSepay(orderId)
}
