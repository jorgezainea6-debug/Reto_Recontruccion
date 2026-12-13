import { endpoint } from "@/src/server/http";
import { z } from "zod";
import { newActor, createActor, listActors } from "@/src/server/services/actores";

export const GET = endpoint(z.strictObject({}), listActors);
export const POST = endpoint(newActor, createActor);
