import { endpoint } from "@/src/server/http";
import { withdrawal, withdraw } from "@/src/server/services/aportes";

export const POST = endpoint(withdrawal, withdraw);
