import { documentBody, endpoint } from "@/src/server/http";
import { evaluateInvoice, invoicePreview } from "@/src/server/services/facturas";

// Vista previa sin registro: no escribe en la base de datos.
export const POST = endpoint(invoicePreview, evaluateInvoice, true, documentBody);
