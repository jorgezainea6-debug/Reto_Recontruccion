import { endpoint } from "@/src/server/http";
import { scope } from "@/src/server/services/base";
import { newContribution, register, listContributions } from "@/src/server/services/aportes";

export const GET = endpoint(scope, listContributions);
export const POST = endpoint(newContribution, register);
