import { endpoint } from "@/src/server/http";
import { evaluatePayment, paymentData } from "@/src/server/services/pagos";

// Cálculo previo sin registrar el pago.
export const POST = endpoint(paymentData, evaluatePayment, true);
