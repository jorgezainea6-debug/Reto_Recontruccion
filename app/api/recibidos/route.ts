import { documentBody, endpoint } from "@/src/server/http";
import { listReceipts, receipt, receiptQuery, registerReceipt } from "@/src/server/services/recibidos";

export const GET = endpoint(receiptQuery, listReceipts);
export const POST = endpoint(receipt, registerReceipt, false, documentBody);
