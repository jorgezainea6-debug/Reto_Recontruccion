import { connection } from "next/server";
import { checkServices } from "../../../server/db/health";

// cacheComponents requiere Node.js y no admite declarar runtime en la ruta.
export async function GET() {
  await connection();
  const health = await checkServices();
  return Response.json(health, {
    status: health.ok ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
