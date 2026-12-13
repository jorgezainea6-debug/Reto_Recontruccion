import { endpoint } from "@/src/server/http";
import { listReviews, reviewAlert, reviewInput, reviewQuery } from "@/src/server/services/revisiones";

export const GET = endpoint(reviewQuery, listReviews);
export const POST = endpoint(reviewInput, reviewAlert);
