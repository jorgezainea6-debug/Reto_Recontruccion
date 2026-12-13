import { endpoint } from "@/src/server/http";
import { scopedPage } from "@/src/server/services/base";
import { newContribution, register, listContributions } from "@/src/server/services/aportes";

export const GET = endpoint(scopedPage, listContributions);
export const POST = endpoint(newContribution, register);
