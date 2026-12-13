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

async function input(req: NextRequest, limit = 65536) {
  if (req.method === "GET") return Object.fromEntries(req.nextUrl.searchParams);
  const origin = req.headers.get("origin");
  requireRule(!origin || origin === req.nextUrl.origin, "ORIGEN_INVALIDO", "Origen no autorizado.", 403);
  requireRule(req.headers.get("content-type")?.split(";")[0] === "application/json", "JSON_REQUERIDO", "Usa JSON.", 400);
  const raw = await req.text();
  requireRule(raw.length <= limit, "ENTRADA_INVALIDA", "Solicitud demasiado grande.", 422);
  return JSON.parse(raw);
}

// Solo los endpoints con soporte documental amplían el cuerpo: 2 MB en base64 más los campos.
export const documentBody = 3_000_000;
// prepare corre antes de abrir la transacción: llamadas externas (modelos) sin bloqueos ni conexión retenida.
// La sesión firmada ya se verificó; el usuario y sus permisos se comprueban después dentro de la transacción.
export function endpoint<T, P = undefined>(schema: z.ZodType<T>,
  service: (ctx: Context, fields: T, prepared: P) => Promise<unknown>,
  readOnly = false, limit = 65536, prepare?: (fields: T) => Promise<P>) {
  return async (req: NextRequest) => {
    try {
      const id = sessionId(req.cookies.get(cookieName)?.value);
      const fields = schema.parse(await input(req, limit));
      const prepared = (prepare ? await prepare(fields) : undefined) as P;
      const data = await withTransaction(async db => {
        await db.query(req.method === "GET" || readOnly ? "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"
          : "SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
        await db.query("SET LOCAL lock_timeout = '4s'");
        await db.query("SET LOCAL statement_timeout = '12s'");
        const user = await currentUser(db, id);
        return service({ db, user, correlation: randomUUID() }, fields, prepared);
      });
      // Los bloqueos de negocio ya se confirmaron junto con su evidencia.
      if (data && typeof data === "object" && "reserva_rechazada" in data && data.reserva_rechazada)
        return failure(new BusinessError(409, "RESERVA_RECHAZADA", "La solicitud no reservó recursos.", data));
      // Bloqueos documentales (facturas, recibidos, pagos): misma regla, evidencia ya confirmada.
      if (data && typeof data === "object" && "bloqueo" in data) {
        const block = data.bloqueo as { codigo: string; mensaje: string };
        return failure(new BusinessError(409, block.codigo, block.mensaje, data));
      }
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

// Descarga privada: sin caché, como adjunto y sin que el navegador interprete el contenido.
export function download(service: (ctx: Context, fields: { id: string }) => Promise<{
  nombre_archivo: string; tipo_mime: string; tamano_bytes: number; hash_sha256: string; contenido: Buffer }>,
  schema: z.ZodType<{ id: string }>) {
  return async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    try {
      const id = sessionId(req.cookies.get(cookieName)?.value);
      const fields = schema.parse(await params);
      const doc = await withTransaction(async db => {
        await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
        await db.query("SET LOCAL statement_timeout = '12s'");
        const user = await currentUser(db, id);
        return service({ db, user, correlation: randomUUID() }, fields);
      });
      const ascii = doc.nombre_archivo.replace(/[^\x20-\x7e]|["\\]/g, "_");
      return new NextResponse(new Uint8Array(doc.contenido), { headers: {
        ...headers, "Content-Type": doc.tipo_mime === "application/xml" ? "application/octet-stream" : doc.tipo_mime,
        "Content-Length": String(doc.tamano_bytes),
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(doc.nombre_archivo)}`,
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'",
        "X-Documento-Sha256": doc.hash_sha256,
      } });
    } catch (error) { return failure(error); }
  };
}
