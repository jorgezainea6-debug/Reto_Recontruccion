import { endpoint } from "@/src/server/http";
import { scope } from "@/src/server/services/base";
import { reservation, reserve, listAssignments } from "@/src/server/services/asignaciones";

export const GET = endpoint(scope, listAssignments);
export const POST = endpoint(reservation, reserve);
