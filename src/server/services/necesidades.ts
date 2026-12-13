import { z } from "zod";
import { D, authorize, emergency, positive, scopedPage, uuid, type Context } from "./base";
import { municipality } from "./financiacion";
import { snapshot } from "./presupuesto";
import { invoiceBalance } from "./conciliacion";

export const needQuery = scopedPage.extend({
  municipio_id: municipality.optional(), producto_id: uuid.optional(), rubro_id: uuid.optional(),
  estado: z.enum(["SIN_COBERTURA", "PARCIAL", "CUBIERTA", "SOBRECOBERTURA"]).optional(),
});
type NeedRow = {
  id: string; municipio_id: string; municipio: string; departamento: string; fuente_municipio: string;
  rubro_id: string; rubro: string; producto_id: string; producto: string; unidad: string; periodo_inicio: string;
  periodo_fin: string; cantidad_necesaria: string; nivel_afectacion: string; urgencia: number; fuente: string;
  asignada: string; recibida: string;
};

// Cada fuente se agrega por separado (asignaciones y recibidos) y luego se une por necesidad.
async function load(ctx: Context, id: string, f: Partial<z.infer<typeof needQuery>>, window = { limite: 500, desplazamiento: 0 }) {
  return (await ctx.db.query<NeedRow>(`
    WITH n AS (
      SELECT n.*,p.nombre AS producto,p.unidad_medida AS unidad,m.nombre AS municipio,m.departamento,
        m.fuente AS fuente_municipio,r.codigo AS rubro
      FROM escudo.necesidades n JOIN escudo.productos p ON p.id=n.producto_id
      JOIN escudo.municipios m ON m.codigo_divipola=n.municipio_id JOIN escudo.rubros r ON r.id=n.rubro_id
      WHERE n.emergencia_id=$1 AND n.es_demo AND ($2::text IS NULL OR n.municipio_id=$2)
        AND ($3::uuid IS NULL OR n.producto_id=$3) AND ($4::uuid IS NULL OR n.rubro_id=$4)
    ), a AS (
      SELECT s.necesidad_id,sum(s.cantidad*(a.monto_aprobado-a.monto_cancelado)/a.monto_aprobado) AS asignada
      FROM escudo.asignaciones a JOIN escudo.solicitudes s ON s.id=a.solicitud_id
      WHERE a.estado IN ('VIGENTE','PARCIALMENTE_CANCELADA') AND s.necesidad_id IN (SELECT id FROM n)
      GROUP BY s.necesidad_id
    ), r AS (
      SELECT s.necesidad_id,sum(x.cantidad_recibida) AS recibida
      FROM escudo.recibidos x JOIN escudo.asignaciones a ON a.id=x.asignacion_id JOIN escudo.solicitudes s ON s.id=a.solicitud_id
      WHERE x.estado='VALIDADO' AND s.necesidad_id IN (SELECT id FROM n) GROUP BY s.necesidad_id
    )
    SELECT n.id,n.municipio_id,n.municipio,n.departamento,n.fuente_municipio,n.rubro_id,n.rubro,n.producto_id,n.producto,
      n.unidad,n.periodo_inicio,n.periodo_fin,n.cantidad_necesaria,n.nivel_afectacion,n.urgencia,n.fuente,
      coalesce(a.asignada,0) AS asignada,coalesce(r.recibida,0) AS recibida
    FROM n LEFT JOIN a ON a.necesidad_id=n.id LEFT JOIN r ON r.necesidad_id=n.id
    ORDER BY n.urgencia DESC,n.municipio_id,n.rubro,n.id LIMIT $5 OFFSET $6`,
  [id, f.municipio_id ?? null, f.producto_id ?? null, f.rubro_id ?? null, window.limite, window.desplazamiento])).rows;
}

function coverage(n: NeedRow) {
  const need = new D(n.cantidad_necesaria), assigned = new D(n.asignada).toDecimalPlaces(4), received = new D(n.recibida);
  const estado = assigned.gt(need) ? "SOBRECOBERTURA" : assigned.eq(need) ? "CUBIERTA" : assigned.gt(0) ? "PARCIAL" : "SIN_COBERTURA";
  const pct = (v: InstanceType<typeof D>) => v.div(need).times(100).toDecimalPlaces(2).toFixed(2);
  return {
    necesidad_id: n.id, periodo: { inicio: n.periodo_inicio, fin: n.periodo_fin },
    municipio: { id: n.municipio_id, nombre: n.municipio, departamento: n.departamento, fuente: n.fuente_municipio },
    rubro: { id: n.rubro_id, codigo: n.rubro }, producto: { id: n.producto_id, nombre: n.producto }, unidad: n.unidad,
    urgencia: n.urgencia, nivel_afectacion: n.nivel_afectacion, fuente: n.fuente,
    cantidad_necesaria: need.toFixed(4), cantidad_asignada_vigente: assigned.toFixed(4),
    cantidad_recibida_validada: received.toFixed(4),
    brecha_asignacion: positive(need.minus(assigned)).toFixed(4), brecha_entrega: positive(need.minus(received)).toFixed(4),
    cobertura: pct(assigned), cobertura_entrega: pct(received), estado,
    // La sobrecobertura no se bloquea: se envía a revisión. La brecha urgente sin cobertura se señala.
    alerta: estado === "SOBRECOBERTURA" ? "REVISION_SOBRECOBERTURA" :
      estado === "SIN_COBERTURA" && n.urgencia >= 4 ? "BRECHA_URGENTE" : null,
  };
}

export async function listNeeds(ctx: Context, p: z.infer<typeof needQuery>) {
  // Las brechas son información para todos los perfiles (los actores las usan para orientar aportes).
  authorize(ctx, "ACTOR", "COORDINADOR", "REVISOR", "AUDITOR");
  await emergency(ctx, p.emergencia_id);
  const rows = (await load(ctx, p.emergencia_id, p, p.estado ? { limite: 100000, desplazamiento: 0 } : p)).map(coverage);
  return p.estado ? rows.filter(r => r.estado === p.estado).slice(p.desplazamiento, p.desplazamiento + p.limite) : rows;
}

export const dashboardQuery = z.strictObject({ emergencia_id: uuid });
// Tablero consolidado. Facturas, recibidos y pagos se agregan por factura antes de sumar: sin doble conteo.
export async function getDashboard(ctx: Context, { emergencia_id: id }: z.infer<typeof dashboardQuery>) {
  authorize(ctx, "COORDINADOR", "REVISOR", "AUDITOR");
  await emergency(ctx, id);
  const { presupuesto, rubros } = await snapshot(ctx.db, id);
  const { rows: invoices } = await ctx.db.query(`
    WITH f AS (SELECT id,estado,cantidad,precio_unitario,monto_total FROM escudo.facturas WHERE emergencia_id=$1),
    r AS (SELECT factura_id,sum(cantidad_recibida) FILTER (WHERE estado<>'RECHAZADO') AS recibida,
      sum(cantidad_recibida) FILTER (WHERE estado='VALIDADO') AS recibida_validada
      FROM escudo.recibidos WHERE factura_id IN (SELECT id FROM f) GROUP BY factura_id),
    p AS (SELECT factura_id,sum(monto) AS pagado FROM escudo.pagos WHERE estado='CONFIRMADO'
      AND factura_id IN (SELECT id FROM f) GROUP BY factura_id)
    SELECT f.id,f.estado,f.cantidad,f.precio_unitario,f.monto_total,'' AS asignacion_id,
      coalesce(r.recibida,0) AS recibida,coalesce(r.recibida_validada,0) AS recibida_validada,coalesce(p.pagado,0) AS pagado
    FROM f LEFT JOIN r ON r.factura_id=f.id LEFT JOIN p ON p.factura_id=f.id`, [id]);
  const sum = (pick: (f: typeof invoices[number]) => InstanceType<typeof D>) =>
    invoices.reduce((n, f) => n.plus(pick(f)), new D(0)).toFixed(2);
  const live = (f: { estado: string }) => ["PENDIENTE", "VALIDADA"].includes(f.estado);
  const { rows: alerts } = await ctx.db.query(`SELECT tipo,estado,count(*)::int AS total,
    count(*) FILTER (WHERE evidencia->>'requiere_revision'='true')::int AS requieren_revision,
    count(*) FILTER (WHERE bloquea_pago)::int AS bloquean_pago
    FROM escudo.alertas WHERE emergencia_id=$1 GROUP BY tipo,estado ORDER BY tipo,estado`, [id]);
  const { rows: requests } = await ctx.db.query(`SELECT estado,count(*)::int AS total,sum(monto_total) AS monto
    FROM escudo.solicitudes WHERE emergencia_id=$1 GROUP BY estado ORDER BY estado`, [id]);
  const { rows: events } = await ctx.db.query(`SELECT estado,count(*)::int AS total FROM escudo.outbox
    WHERE payload->>'emergencia_id'=$1::text GROUP BY estado ORDER BY estado`, [id]);
  const needs = (await load(ctx, id, {}, { limite: 100000, desplazamiento: 0 })).map(coverage);
  const byState = (s: string) => needs.filter(n => n.estado === s).length;
  return {
    presupuesto,
    rubros: rubros.map(r => ({ codigo: r.codigo, tope: r.tope, asignado_acumulado: r.asignado_acumulado,
      pagado: r.pagado, comprometido_pendiente: r.comprometido_pendiente, saldo: r.saldo, estado: r.estado })),
    ejecucion_documental: {
      facturas: invoices.length,
      monto_facturado: sum(f => live(f) ? new D(f.monto_total) : new D(0)),
      monto_facturado_validado: sum(f => invoiceBalance(f).facturado_validado),
      monto_recibido_validado: sum(f => invoiceBalance(f).recibido_valorizado),
      monto_pagado: sum(f => new D(f.pagado)),
      monto_disponible_por_factura: sum(f => invoiceBalance(f).disponible),
      pagos_simulados: true,
    },
    solicitudes: requests.map(r => ({ ...r, monto: new D(r.monto ?? 0).toFixed(2) })),
    alertas: alerts,
    cola_revision: alerts.filter(a => a.estado !== "CERRADA").reduce((n, a) => n + a.requieren_revision, 0),
    necesidades: { total: needs.length, sin_cobertura: byState("SIN_COBERTURA"), parcial: byState("PARCIAL"),
      cubierta: byState("CUBIERTA"), sobrecobertura: byState("SOBRECOBERTURA"),
      brechas_urgentes: needs.filter(n => n.alerta === "BRECHA_URGENTE").length },
    outbox: events,
  };
}
