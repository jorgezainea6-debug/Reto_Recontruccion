import { endpoint, login, logout } from "@/src/server/http";
import { sessionQuery, whoAmI } from "@/src/server/services/catalogos";

export const GET = endpoint(sessionQuery, whoAmI);
export { login as POST, logout as DELETE };
