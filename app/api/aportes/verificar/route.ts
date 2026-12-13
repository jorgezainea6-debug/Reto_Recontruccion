import { endpoint } from "@/src/server/http";
import { transition, changeState } from "@/src/server/services/aportes";

export const POST = endpoint(transition, changeState("VERIFICADO"));
