import { endpoint } from "@/src/server/http";
import { page } from "@/src/server/services/base";
import { newEmergency, createEmergency, listEmergencies } from "@/src/server/services/emergencias";

export const GET = endpoint(page, listEmergencies);
export const POST = endpoint(newEmergency, createEmergency);
