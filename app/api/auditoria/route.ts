import { endpoint } from "@/src/server/http";
import { history, historyQuery } from "@/src/server/services/auditoria";

export const GET = endpoint(historyQuery, history);
