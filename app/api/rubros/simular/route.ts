import { endpoint } from "@/src/server/http";
import { proposal, simulate } from "@/src/server/services/rubros";

export const POST = endpoint(proposal, simulate, true);
