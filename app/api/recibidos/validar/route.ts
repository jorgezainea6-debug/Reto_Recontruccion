import { endpoint } from "@/src/server/http";
import { receiptReview, reviewReceipt } from "@/src/server/services/recibidos";

export const POST = endpoint(receiptReview, reviewReceipt);
