import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { requireRule } from "./services/base";

export const cookieName = "escudo_demo";
export const ttl = 3600;
function sign(payload: string) {
  const secret = process.env.SESSION_SECRET;
  requireRule(secret && secret.length >= 32, "SESION_NO_CONFIGURADA", "Sesión no disponible.", 503);
  return createHmac("sha256", secret).update("escudo-demo-v1:" + payload).digest("base64url");
}
function matches(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function identify(credential: string) {
  requireRule(process.env.DEMO_MODE === "true", "DEMO_DESACTIVADA", "Acceso demo desactivado.", 403);
  const mapping = z.record(z.uuid(), z.string().min(32)).safeParse(JSON.parse(process.env.DEMO_CREDENTIALS || "{}"));
  requireRule(mapping.success && Object.keys(mapping.data).length, "DEMO_NO_CONFIGURADA", "Acceso no disponible.", 503);
  const users = Object.entries(mapping.data).filter(([, value]) => matches(value, credential));
  requireRule(users.length === 1, "CREDENCIAL_INVALIDA", "Acceso no autorizado.", 401);
  return users[0][0];
}

export function issue(id: string) {
  const payload = id + "." + (Date.now() + ttl * 1000);
  return payload + "." + sign(payload);
}

export function sessionId(value?: string) {
  const [id, expiry, signature, extra] = (value ?? "").split(".");
  requireRule(extra === undefined && z.uuid().safeParse(id).success && /^\d{13}$/.test(expiry) &&
    signature && matches(sign(id + "." + expiry), signature) && BigInt(expiry) > BigInt(Date.now()),
    "SESION_INVALIDA", "Se requiere una sesión válida.", 401);
  return id;
}
