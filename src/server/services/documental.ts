import { z } from "zod";
import { D, requireRule, type Context } from "./base";
import { record } from "./auditoria";

export const policyVersion = "control-documental-v1";
export const day = z.iso.date();
export const positiveQuantity = z.string().regex(/^(0|[1-9]\d{0,13})(\.\d{1,4})?$/)
  .refine(v => new D(v).gt(0)).transform(v => new D(v).toFixed(4));
export const positivePrice = z.string().regex(/^(0|[1-9]\d{0,15})(\.\d{1,4})?$/)
  .refine(v => new D(v).gt(0)).transform(v => new D(v).toFixed(4));
export const decision = z.enum(["APROBAR", "RECHAZAR"]);

// Contexto de una asignación con los datos aprobados que la factura y el recibido deben respetar.
export type Allocation = {
  id: string; emergencia_id: string; solicitud_id: string; proveedor_id: string; estado: string;
  monto_aprobado: string; monto_cancelado: string; actor_id: string; rubro_id: string; producto_id: string;
  municipio_id: string; necesidad_id: string | null; cantidad_autorizada: string; precio_aprobado: string;
  nit_proveedor: string; estado_validacion: string | null; inhabilidad_confirmada: boolean | null;
  unidad: string; fecha_inicio: string; hoy: string;
};
export async function allocation(ctx: Context, emergencyId: string, id: string, lock = false) {
  const { rows: [row] } = await ctx.db.query<Allocation>(`
    SELECT a.id,a.emergencia_id,a.solicitud_id,a.proveedor_id,a.estado,a.monto_aprobado,a.monto_cancelado,
      s.actor_id,s.rubro_id,s.producto_id,s.municipio_id,s.necesidad_id,s.cantidad AS cantidad_autorizada,
      s.precio_unitario AS precio_aprobado,v.nit AS nit_proveedor,pe.estado_validacion,pe.inhabilidad_confirmada,
      p.unidad_medida AS unidad,e.fecha_inicio,(now() AT TIME ZONE 'America/Bogota')::date AS hoy
    FROM escudo.asignaciones a JOIN escudo.solicitudes s ON s.id=a.solicitud_id
    JOIN escudo.emergencias e ON e.id=a.emergencia_id JOIN escudo.productos p ON p.id=s.producto_id
    JOIN escudo.proveedores v ON v.id=a.proveedor_id
    LEFT JOIN escudo.proveedor_emergencia pe ON pe.emergencia_id=a.emergencia_id AND pe.proveedor_id=a.proveedor_id
    WHERE a.emergencia_id=$1 AND a.id=$2 AND s.es_demo ${lock ? "FOR UPDATE OF a" : ""}`, [emergencyId, id]);
  // Un actor ajeno recibe el mismo error que ante una asignación inexistente.
  requireRule(row && (ctx.user.rol !== "ACTOR" || row.actor_id === ctx.user.actor_id),
    "ASIGNACION_NO_ENCONTRADA", "Asignación no disponible.", 404);
  return row;
}
export const active = (a: Allocation) => ["VIGENTE", "PARCIALMENTE_CANCELADA"].includes(a.estado);
export const inRange = (a: Allocation, date: string) => date >= a.fecha_inicio && date <= a.hoy;

// Campos comunes de los eventos documentales. publish() añade versión, correlación, usuario y es_demo.
export function eventFields(a: Allocation, extra: Record<string, unknown>) {
  return {
    solicitud_id: a.solicitud_id, asignacion_id: a.id, actor_id: a.actor_id, proveedor_id: a.proveedor_id,
    producto_id: a.producto_id, rubro_id: a.rubro_id, municipio_id: a.municipio_id,
    necesidad_id: a.necesidad_id, unidad: a.unidad, version_politica: policyVersion, version_modelo: null,
    ...extra,
  };
}

type Rejection = {
  allocation: Allocation; entrada: object; motivos: string[]; evento: string; codigo: string; mensaje: string;
  justificacion: string; alerta?: { tipo: string; severidad: "BAJA" | "MEDIA" | "ALTA"; descripcion: string };
  evidencia?: object; extra?: Record<string, unknown>;
};
// Un bloqueo de negocio se confirma con su evidencia y el endpoint responde 409 después del commit.
export async function reject(ctx: Context, r: Rejection) {
  const a = r.allocation;
  const resultado = { estado: "BLOQUEADA", motivos: r.motivos, ...r.evidencia };
  await ctx.db.query(`INSERT INTO escudo.intentos_bloqueados (id,emergencia_id,usuario_id,entrada,resultado)
    VALUES ($1,$2,$3,$4,$5)`, [ctx.correlation, a.emergencia_id, ctx.user.id, r.entrada, resultado]);
  if (r.alerta) await ctx.db.query(`INSERT INTO escudo.alertas
    (emergencia_id,solicitud_id,tipo,severidad,estado,descripcion,evidencia,version_politica)
    VALUES ($1,$2,$3,$4,'ABIERTA',$5,$6,$7)`, [a.emergencia_id, a.solicitud_id, r.alerta.tipo, r.alerta.severidad,
    r.alerta.descripcion, { ...resultado, operacion_id: ctx.correlation, es_demo: true }, policyVersion]);
  const event = eventFields(a, { resultado_inicial: "SOLICITADA", resultado_final: "BLOQUEADA",
    motivo: r.motivos.join(","), ...r.extra });
  await record(ctx, a.emergencia_id, r.evento, "intentos_bloqueados", ctx.correlation, null,
    { ...resultado, entrada: r.entrada }, r.justificacion, event);
  return { bloqueo: { codigo: r.codigo, mensaje: r.mensaje }, estado: "BLOQUEADA", motivos: r.motivos,
    operacion_id: ctx.correlation };
}

// Las violaciones de unicidad concurrentes se convierten en evidencia sin perder la transacción.
export async function guarded<T>(ctx: Context, work: () => Promise<T>) {
  await ctx.db.query("SAVEPOINT documento");
  try {
    const result = await work();
    await ctx.db.query("RELEASE SAVEPOINT documento");
    return { ok: true as const, result };
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "23505")) throw error;
    await ctx.db.query("ROLLBACK TO SAVEPOINT documento");
    return { ok: false as const, constraint: String((error as { constraint?: string }).constraint ?? "") };
  }
}
