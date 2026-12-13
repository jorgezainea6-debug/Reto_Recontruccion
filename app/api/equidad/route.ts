import { endpoint } from "@/src/server/http";
import { equityQuery, getEquity } from "@/src/server/services/catalogos";

export const GET = endpoint(equityQuery, getEquity);
