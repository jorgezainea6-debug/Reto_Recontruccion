import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withTransaction } from "./db/postgres";
import { BusinessError, currentUser, requireRule, type Context } from "./services/base";
import { cookieName, identify, issue, sessionId, ttl } from "./session";

const headers = { "Cache-Control": "private, no-store" };
function success(data: unknown) {
  return NextResponse.json({ ok: true, data }, { headers });
}

function failure(error: unknown) {
  let err = new BusinessError(503, "SERVICIO_NO_DISPONIBLE", "No se pudo completar la operación.");
  if (error instanceof BusinessError) err = error;
  else if (error instanceof z.ZodError) {
    const restricted = error.issues.some(i => i.path[0] === "restricciones_financiacion");
    err = new BusinessError(422, restricted ? "RESTRICCION_FINANCIACION" : "ENTRADA_INVALIDA",
      restricted ? "Restricción de financiación no admitida." : "Comprueba los campos enviados.", {
      campos: error.issues.map(i => i.path.join(".")),
    });
  } else if (error instanceof SyntaxError) err = new BusinessError(400, "JSON_INVALIDO", "JSON no válido.");
  else if (error && typeof error === "object" && "code" in error) {
    if (["55P03","40P01","40001"].includes(String(error.code)))
      err = new BusinessError(409, "CONFLICTO_CONCURRENCIA", "Reintenta con la misma clave.");
    if (["23503","23505","23514"].includes(String(error.code)))
      err = new BusinessError(409, "CONFLICTO_INTEGRIDAD", "Registro duplicado o relación incompatible.");
  }
  const { code, message, details, status } = err;
  return NextResponse.json({ ok: false, error: { code, message, details } }, { status, headers });
}

async function input(req: NextRequest) {
  if (req.method === "GET") return Object.fromEntries(req.nextUrl.searchParams);
  const origin = req.headers.get("origin");
  requireRule(!origin || origin === req.nextUrl.origin, "ORIGEN_INVALIDO", "Origen no autorizado.", 403);
  requireRule(req.headers.get("content-type")?.split(";")[0] === "application/json", "JSON_REQUERIDO", "Usa JSON.", 400);
  const raw = await req.text();
  requireRule(raw.length <= 65536, "ENTRADA_INVALIDA", "Solicitud demasiado grande.", 422);
  return JSON.parse(raw);
}

export function endpoint<T>(schema: z.ZodType<T>, service: (ctx: Context, fields: T) => Promise<unknown>, readOnly = false) {
  return async (req: NextRequest) => {
    try {
      const id = sessionId(req.cookies.get(cookieName)?.value);
      const fields = schema.parse(await input(req));
      const data = await withTransaction(async db => {
        await db.query(req.method === "GET" || readOnly ? "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"
          : "SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
        await db.query("SET LOCAL lock_timeout = '4s'");
        await db.query("SET LOCAL statement_timeout = '12s'");
        const user = await currentUser(db, id);
        return service({ db, user, correlation: randomUUID() }, fields);
      });
      // Los bloqueos de negocio ya se confirmaron junto con su evidencia.
      if (data && typeof data === "object" && "reserva_rechazada" in data && data.reserva_rechazada)
        return failure(new BusinessError(409, "RESERVA_RECHAZADA", "La solicitud no reservó recursos.", data));
      return success(data);
    } catch (error) { return failure(error); }
  };
}

// Cerrar sesión borra la cookie en el navegador. Es idempotente: no exige una sesión vigente.
// La firma no tiene lista de revocación; una cookie copiada antes de cerrar vence a la hora.
export async function logout(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    requireRule(!origin || origin === req.nextUrl.origin, "ORIGEN_INVALIDO", "Origen no autorizado.", 403);
    const response = success({ sesion: "CERRADA" });
    response.cookies.set(cookieName, "", {
      httpOnly: true, sameSite: "strict", maxAge: 0, path: "/api",
      secure: req.nextUrl.protocol === "https:" || !["localhost","127.0.0.1","[::1]"].includes(req.nextUrl.hostname),
    });
    return response;
  } catch (error) { return failure(error); }
}

export async function login(req: NextRequest) {
  try {
    const { credencial } = z.strictObject({ credencial: z.string().min(1).max(256) }).parse(await input(req));
    const id = identify(credencial);
    const user = await withTransaction(db => currentUser(db, id));
    const response = success(user);
    response.cookies.set(cookieName, issue(user.id), {
      httpOnly: true, sameSite: "strict", maxAge: ttl, path: "/api",
      secure: req.nextUrl.protocol === "https:" || !["localhost","127.0.0.1","[::1]"].includes(req.nextUrl.hostname),
    });
    return response;
  } catch (error) { return failure(error); }
}
