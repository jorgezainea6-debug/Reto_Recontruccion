import { endpoint } from "@/src/server/http";
import { purchase } from "@/src/server/services/evaluacion";
import { evaluate } from "@/src/server/services/asignaciones";

export const POST = endpoint(purchase, evaluate);
