import { endpoint } from "@/src/server/http";
import { query } from "@/src/server/db/postgres";
import { purchase } from "@/src/server/services/evaluacion";
import { evaluate } from "@/src/server/services/asignaciones";
import { prepareModels } from "@/src/server/services/motor";

export const POST = endpoint(purchase, evaluate, false, 65536, fields => prepareModels({ query }, fields));
