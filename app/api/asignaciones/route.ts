import { endpoint } from "@/src/server/http";
import { scopedPage } from "@/src/server/services/base";
import { reservation, reserve, listAssignments } from "@/src/server/services/asignaciones";

export const GET = endpoint(scopedPage, listAssignments);
export const POST = endpoint(reservation, reserve);
