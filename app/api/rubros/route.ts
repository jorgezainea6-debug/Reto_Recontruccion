import { endpoint } from "@/src/server/http";
import { scope } from "@/src/server/services/base";
import { createItem, getRubros, newItem } from "@/src/server/services/rubros";

export const GET = endpoint(scope, getRubros);
export const POST = endpoint(newItem, createItem);
