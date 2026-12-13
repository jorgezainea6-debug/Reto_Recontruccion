import { endpoint } from "@/src/server/http";
import { reactivate, reactivation } from "@/src/server/services/aportes";

export const POST = endpoint(reactivation, reactivate);
