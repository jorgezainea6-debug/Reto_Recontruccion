import { endpoint } from "@/src/server/http";
import { listPayments, payment, paymentQuery, simulatePayment } from "@/src/server/services/pagos";

export const GET = endpoint(paymentQuery, listPayments);
export const POST = endpoint(payment, simulatePayment);
