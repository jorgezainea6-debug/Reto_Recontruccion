import { endpoint } from "@/src/server/http";
import { query } from "@/src/server/db/postgres";
import { scopedPage } from "@/src/server/services/base";
import { reservation, reserve, listAssignments } from "@/src/server/services/asignaciones";
import { prepareModels } from "@/src/server/services/motor";

export const GET = endpoint(scopedPage, listAssignments);
// Los modelos se consultan antes de bloquear la emergencia; la reserva verifica que la evidencia coincida.
export const POST = endpoint(reservation, reserve, false, 65536, fields => prepareModels({ query }, fields));
