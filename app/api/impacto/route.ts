import { endpoint } from "@/src/server/http";
import { getImpact, impactQuery } from "@/src/server/services/impacto";

export const GET = endpoint(impactQuery, getImpact);
