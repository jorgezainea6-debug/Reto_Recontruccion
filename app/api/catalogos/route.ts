import { endpoint } from "@/src/server/http";
import { catalogQuery, getCatalogs } from "@/src/server/services/catalogos";

export const GET = endpoint(catalogQuery, getCatalogs);
