import { endpoint } from "@/src/server/http";
import { z } from "zod";
import { newEmergency, createEmergency, listEmergencies } from "@/src/server/services/emergencias";

export const GET = endpoint(z.strictObject({}), listEmergencies);
export const POST = endpoint(newEmergency, createEmergency);
