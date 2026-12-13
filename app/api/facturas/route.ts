import { documentBody, endpoint } from "@/src/server/http";
import { invoice, invoiceQuery, listInvoices, registerInvoice } from "@/src/server/services/facturas";

export const GET = endpoint(invoiceQuery, listInvoices);
export const POST = endpoint(invoice, registerInvoice, false, documentBody);
