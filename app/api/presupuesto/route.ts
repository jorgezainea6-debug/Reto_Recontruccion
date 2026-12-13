import { endpoint } from "@/src/server/http";
import { scope } from "@/src/server/services/base";
import { getPresupuesto } from "@/src/server/services/presupuesto";

export const GET = endpoint(scope, getPresupuesto);
