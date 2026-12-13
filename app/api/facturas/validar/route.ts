import { endpoint } from "@/src/server/http";
import { invoiceReview, reviewInvoice } from "@/src/server/services/facturas";

export const POST = endpoint(invoiceReview, reviewInvoice);
