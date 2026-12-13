import { endpoint } from "@/src/server/http";
import { cancellation, cancel } from "@/src/server/services/asignaciones";

export const POST = endpoint(cancellation, cancel);
