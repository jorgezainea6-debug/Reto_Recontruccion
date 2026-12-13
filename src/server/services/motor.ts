import { createHash } from "node:crypto";
import { D, type Context } from "./base";
import { evaluateModels, fingerprint, type Models } from "../integrations/ml";

// v2 (13/12/2026, P2-04 acordada con Persona 2): historial insuficiente con cupo progresivo → AVISO.
export const enginePolicy = "motor-integrado-v2";
type Runner = { query: (sql: string, values: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
type Request = { producto_id: string; proveedor_id: string; municipio_id: string; cantidad: string;
  precio_unitario: string; necesidad_id: string | null; emergencia_id: string };

// Lectura previa (sin transacción ni bloqueos) de los datos que necesitan los modelos.
export async function prepareModels(db: Runner, p: Request): Promise<Models> {
  const { rows: [r] } = await db.query(`SELECT p.codigo,p.nombre,p.unidad_medida,v.nit,v.es_demo,
    pe.evidencia_validacion->>'perfil' AS perfil
    FROM escudo.productos p, escudo.proveedores v
    LEFT JOIN escudo.proveedor_emergencia pe ON pe.proveedor_id=v.id AND pe.emergencia_id=$3
    WHERE p.id=$1 AND v.id=$2`, [p.producto_id, p.proveedor_id, p.emergencia_id]);
  return evaluateModels({ producto_id: p.producto_id, codigo_producto: String(r?.codigo ?? ""), producto: String(r?.nombre ?? ""), unidad: String(r?.unidad_medida ?? ""),
    municipio_id: p.municipio_id, cantidad: p.cantidad, precio_unitario: p.precio_unitario, proveedor_id: p.proveedor_id,
    nit: String(r?.nit ?? ""), perfil: (r?.perfil as string | null) ?? null, demo: Boolean(r?.es_demo) });
}

// Cobertura de la necesidad vinculada. Sin necesidad no se infiere duplicidad territorial.
export async function territorial(ctx: Context, p: Request) {
  if (!p.necesidad_id) return { estado: "SIN_NECESIDAD_VINCULADA", sobrecobertura: false };
  const { rows: [n] } = await ctx.db.query(`SELECT n.cantidad_necesaria,
    coalesce((SELECT sum(s.cantidad*(a.monto_aprobado-a.monto_cancelado)/a.monto_aprobado)
      FROM escudo.asignaciones a JOIN escudo.solicitudes s ON s.id=a.solicitud_id
      WHERE s.necesidad_id=n.id AND a.estado IN ('VIGENTE','PARCIALMENTE_CANCELADA')),0) AS asignada
    FROM escudo.necesidades n WHERE n.id=$1`, [p.necesidad_id]);
  if (!n) return { estado: "SIN_NECESIDAD_VINCULADA", sobrecobertura: false };
  const total = new D(n.asignada).plus(p.cantidad);
  return { estado: total.gt(n.cantidad_necesaria) ? "SOBRECOBERTURA" : "CUBIERTA_PARCIAL",
    sobrecobertura: total.gt(n.cantidad_necesaria), cantidad_necesaria: new D(n.cantidad_necesaria).toFixed(4),
    cantidad_asignada_vigente: new D(n.asignada).toFixed(4), cantidad_solicitada: p.cantidad };
}

// P2-04. Un proveedor sin historial que se validó con cupo reducido por esa causa (cupo progresivo) ya tiene el
// riesgo acotado por su cupo. Si la compra cumple las reglas presupuestales (incluido CUPO_PROVEEDOR_INSUFICIENTE),
// el historial insuficiente es un aviso. En cualquier otro caso sigue en revisión humana.
export type SupplierQuota = { historial_en_cupo: boolean };
export async function supplierQuota(db: Runner, p: Request): Promise<SupplierQuota> {
  const { rows: [r] } = await db.query(`SELECT coalesce(pe.evidencia_validacion->'motivos_cupo_reducido' ? 'HISTORIAL_INSUFICIENTE',
    false) AS historial FROM escudo.proveedor_emergencia pe
    WHERE pe.emergencia_id=$1 AND pe.proveedor_id=$2 AND pe.estado_validacion='VALIDADO'`, [p.emergencia_id, p.proveedor_id]);
  return { historial_en_cupo: Boolean(r?.historial) };
}

export type Finding = { tipo: string; severidad: "BAJA" | "MEDIA" | "ALTA"; requiere_revision: boolean; detalle: object };
// Decisión integrada después del presupuesto: los modelos y el territorio solo envían a revisión o avisan.
export function findings(models: Models, area: Awaited<ReturnType<typeof territorial>>, p: Request,
  quota: SupplierQuota = { historial_en_cupo: false }): Finding[] {
  const out: Finding[] = [];
  const { precio, proveedor } = models;
  if (models.huella !== fingerprint(p)) out.push({ tipo: "MODELO_NO_DISPONIBLE", severidad: "MEDIA",
    requiere_revision: true, detalle: { motivo: "EVIDENCIA_NO_COINCIDE" } });
  for (const [signal, kind] of [[precio, "precio"], [proveedor, "proveedor"]] as const) {
    if (signal.estado === "NO_DISPONIBLE") out.push({ tipo: "MODELO_NO_DISPONIBLE", severidad: "MEDIA",
      requiere_revision: true, detalle: { modelo: kind, senales: signal.senales } });
    // Sin evidencia suficiente hay revisión humana: la falta de evidencia nunca equivale a NORMAL. Única excepción
    // (P2-04): historial insuficiente del proveedor dentro de su cupo progresivo, que queda como aviso visible.
    else if (kind === "proveedor" && signal.estado === "INSUFICIENTE" && quota.historial_en_cupo
      && signal.senales.includes("HISTORIAL_INSUFICIENTE")) out.push({ tipo: "HISTORIAL_INSUFICIENTE_EN_CUPO",
      severidad: "BAJA", requiere_revision: false, detalle: { modelo: kind, senales: signal.senales,
        efecto_sugerido: signal.efecto, regla: "P2-04: cupo progresivo por historial insuficiente" } });
    else if (signal.estado === "INSUFICIENTE") out.push({ tipo: "EVIDENCIA_INSUFICIENTE", severidad: "MEDIA",
      requiere_revision: true, detalle: { modelo: kind, senales: signal.senales, efecto_sugerido: signal.efecto } });
  }
  if (precio.estado === "ATIPICO") out.push({ tipo: "SOBRECOSTO_DETECTADO", severidad: precio.efecto === "REVISION" ? "ALTA" : "BAJA",
    requiere_revision: precio.efecto === "REVISION", detalle: { precio_ofertado: precio.precio_ofertado,
      precio_referencia: precio.precio_referencia, limite_superior: precio.limite_superior, desviacion_pct: precio.desviacion_pct } });
  if (proveedor.estado === "ATIPICO") out.push({ tipo: "PROVEEDOR_ATIPICO", severidad: proveedor.efecto === "REVISION" ? "ALTA" : "BAJA",
    requiere_revision: proveedor.efecto === "REVISION", detalle: { percentil_anomalia: proveedor.percentil_anomalia,
      senales: proveedor.senales } });
  if (area.sobrecobertura) out.push({ tipo: "POSIBLE_DUPLICIDAD_TERRITORIAL", severidad: "MEDIA",
    requiere_revision: true, detalle: area });
  return out;
}

export function controls(models: Models) {
  const origins = [models.precio.origen, models.proveedor.origen];
  return origins.every(o => o === "REAL") ? "EVALUADOS" : origins.includes("NO_EVALUADO") ? "NO_DISPONIBLES" : "SIMULADOS";
}
export const modelVersion = (m: Models) =>
  [m.precio, m.proveedor].map(s => `${s.modelo}@${s.version ?? "n/d"}:${s.origen}`).join(";");

// Huella de todos los datos de la solicitud: una aprobación humana solo vale para esos mismos datos.
export function requestPrint(s: { actor_id: string; proveedor_id: string; rubro_id: string; producto_id: string;
  municipio_id: string; necesidad_id: string | null; cantidad: string; precio_unitario: string }) {
  return createHash("sha256").update(JSON.stringify([s.actor_id, s.proveedor_id, s.rubro_id, s.producto_id,
    s.municipio_id, s.necesidad_id ?? null, new D(s.cantidad).toFixed(4), new D(s.precio_unitario).toFixed(4)])).digest("hex");
}
