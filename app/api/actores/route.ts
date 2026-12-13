import { endpoint } from "@/src/server/http";
import { page } from "@/src/server/services/base";
import { newActor, createActor, listActors } from "@/src/server/services/actores";

export const GET = endpoint(page, listActors);
export const POST = endpoint(newActor, createActor);
