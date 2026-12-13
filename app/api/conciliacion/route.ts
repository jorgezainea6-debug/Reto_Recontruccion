import { endpoint } from "@/src/server/http";
import { listReconciliation, reconciliationQuery } from "@/src/server/services/conciliacion";

export const GET = endpoint(reconciliationQuery, listReconciliation);
