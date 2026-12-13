import { createHash } from "node:crypto";
import { z } from "zod";
import { authorize, emergency, requireRule, uuid, type Context } from "./base";

export const maxBytes = 2 * 1024 * 1024;
const mimes = ["application/pdf", "image/png", "image/jpeg", "application/xml"] as const;
type Mime = typeof mimes[number];

// El contenido llega en base64 dentro del JSON. 2 MB codificados ocupan 2.796.204 caracteres.
export const attachment = z.strictObject({
  nombre_archivo: z.string().trim().min(1).max(200).regex(/^[^\\/\u0000-\u001f<>:"|?*]+$/),
  tipo_mime: z.enum(mimes),
  contenido_base64: z.string().min(4).max(Math.ceil(maxBytes / 3) * 4)
    .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
});
export type Attachment = z.infer<typeof attachment>;
export type Upload = { nombre_archivo: string; tipo_mime: Mime; bytes: Buffer; hash: string; tamano: number };

const starts = (bytes: Buffer, prefix: number[]) => prefix.every((b, i) => bytes[i] === b);
// Firma real del archivo, sin confiar en la extensión ni en el tipo declarado.
export function sniff(bytes: Buffer): Mime | null {
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  const offset = starts(bytes, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  if (bytes.subarray(offset, offset + 5).toString("latin1") === "<?xml") return "application/xml";
  return null;
}

// El XML nunca se interpreta: solo se rechazan declaraciones que habilitarían entidades externas.
export function decode(file: Attachment): Upload {
  const bytes = Buffer.from(file.contenido_base64, "base64");
  requireRule(bytes.length > 0 && bytes.length <= maxBytes, "SOPORTE_INVALIDO",
    "El soporte debe pesar entre 1 byte y 2 MB.", 422);
  const detected = sniff(bytes);
  requireRule(detected === file.tipo_mime, "SOPORTE_INVALIDO",
    "El contenido no corresponde a un PDF, PNG, JPEG o XML del tipo declarado.", 422);
  if (detected === "application/xml") {
    const text = bytes.toString("utf8");
    requireRule(!/<!(DOCTYPE|ENTITY)/i.test(text), "SOPORTE_INVALIDO",
      "El XML no puede declarar DTD ni entidades.", 422);
  }
  return {
    nombre_archivo: file.nombre_archivo, tipo_mime: detected, bytes, tamano: bytes.length,
    hash: createHash("sha256").update(bytes).digest("hex"),
  };
}

export async function store(ctx: Context, emergencyId: string, actorId: string, file: Upload,
  type: "FACTURA" | "RECIBIDO") {
  const { rows: [doc] } = await ctx.db.query(`INSERT INTO escudo.documentos
    (emergencia_id,actor_id,nombre_archivo,tipo_mime,tamano_bytes,hash_sha256,contenido,tipo_documento,
     usuario_registro_id,es_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING id`,
  [emergencyId, actorId, file.nombre_archivo, file.tipo_mime, file.tamano, file.hash, file.bytes, type, ctx.user.id]);
  return doc.id as string;
}

// Metadatos aptos para auditoría y eventos: nunca incluyen los bytes.
export const describe = (file: Upload) =>
  ({ nombre_archivo: file.nombre_archivo, tipo_mime: file.tipo_mime, tamano_bytes: file.tamano, hash_sha256: file.hash });

export const documentQuery = z.strictObject({ id: uuid });
export async function readDocument(ctx: Context, { id }: z.infer<typeof documentQuery>) {
  authorize(ctx, "COORDINADOR", "REVISOR", "AUDITOR", "ACTOR");
  const { rows: [doc] } = await ctx.db.query(`SELECT id,emergencia_id,actor_id,nombre_archivo,tipo_mime,
    tamano_bytes,hash_sha256,contenido FROM escudo.documentos WHERE id=$1 AND es_demo`, [id]);
  // Mismo error si no existe o pertenece a otro actor: no se revela su existencia.
  requireRule(doc && (ctx.user.rol !== "ACTOR" || doc.actor_id === ctx.user.actor_id),
    "DOCUMENTO_NO_ENCONTRADO", "Documento no disponible.", 404);
  await emergency(ctx, doc.emergencia_id);
  const hash = createHash("sha256").update(doc.contenido).digest("hex");
  requireRule(hash === doc.hash_sha256, "DOCUMENTO_ALTERADO", "La huella del documento no coincide.", 409);
  return doc as { id: string; nombre_archivo: string; tipo_mime: string; tamano_bytes: number;
    hash_sha256: string; contenido: Buffer };
}
