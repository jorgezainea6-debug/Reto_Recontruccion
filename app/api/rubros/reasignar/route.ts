import { endpoint } from "@/src/server/http";
import { confirmation, redistribute } from "@/src/server/services/rubros";

export const POST = endpoint(confirmation, redistribute);
