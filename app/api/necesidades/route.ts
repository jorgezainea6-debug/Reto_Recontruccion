import { endpoint } from "@/src/server/http";
import { listNeeds, needQuery } from "@/src/server/services/necesidades";

export const GET = endpoint(needQuery, listNeeds);
