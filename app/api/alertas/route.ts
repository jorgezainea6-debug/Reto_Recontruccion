import { endpoint } from "@/src/server/http";
import { alertQuery, listAlerts } from "@/src/server/services/revisiones";

export const GET = endpoint(alertQuery, listAlerts);
