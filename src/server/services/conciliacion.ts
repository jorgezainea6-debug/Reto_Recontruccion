import { z } from "zod";
import { D, emergency, money, positive, scopedPage, uuid, type Context } from "./base";

type InvoiceRow = {
  id: string; asignacion_id: string; estado: string; cantidad: string; precio_unitario: string;
  monto_total: string; recibida: string; recibida_validada: string; pagado: string;
};
type AllocationRow = {
  asignacion_id: string; solicitud_id: string; codigo: string; actor_id: string; proveedor_id: string;
  rubro_id: string; producto_id: string; estado: string; monto_aprobado: string; monto_cancelado: string;
  cantidad_autorizada: string; respaldo: string; enlaces: number; respaldo_deficit: boolean;
  proveedor_habilitado: boolean;
};

// Disponible de una factura: solo sus propias entregas validadas respaldan sus pagos.
export function invoiceBalance(f: InvoiceRow) {
  const delivered = D.min(f.recibida_validada, f.cantidad);
  const valued = D.min(delivered.times(f.precio_unitario).toDecimalPlaces(2), f.monto_total);
  const invoiced = f.estado === "VALIDADA" ? new D(f.monto_total) : new D(0);
  return { recibido_valorizado: valued, facturado_validado: invoiced,
    disponible: positive(D.min(invoiced, valued).minus(f.pagado)) };
}

// Cada tabla se agrega por separado para no multiplicar filas entre facturas, recibidos y pagos.
async function load(ctx: Context, emergencyId: string, filter: { asignacion_id?: string; limite?: number; desplazamiento?: number }) {
  const actor = ctx.user.rol === "ACTOR" ? ctx.user.actor_id : null;
  const { rows: allocations } = await ctx.db.query<AllocationRow>(`
    WITH a AS (
      SELECT a.id,a.solicitud_id,s.codigo,s.actor_id,a.proveedor_id,s.rubro_id,s.producto_id,a.estado,
        a.monto_aprobado,a.monto_cancelado,s.cantidad AS cantidad_autorizada,a.created_at
      FROM escudo.asignaciones a JOIN escudo.solicitudes s ON s.id=a.solicitud_id
      WHERE a.emergencia_id=$1 AND s.es_demo AND ($2::uuid IS NULL OR a.id=$2) AND ($3::uuid IS NULL OR s.actor_id=$3)
      ORDER BY a.created_at DESC,a.id LIMIT $4 OFFSET $5
    ), x AS (
      SELECT l.asignacion_id,count(*)::int AS enlaces,sum(l.monto-l.liberado) AS respaldo,
        bool_or(v.comprometido>v.neto) AS deficit
      FROM escudo.asignacion_aportes l JOIN escudo.v_financiacion v ON v.id=l.aporte_id
      WHERE l.asignacion_id IN (SELECT id FROM a) GROUP BY l.asignacion_id
    )
    SELECT a.id AS asignacion_id,a.solicitud_id,a.codigo,a.actor_id,a.proveedor_id,a.rubro_id,a.producto_id,
      a.estado,a.monto_aprobado,a.monto_cancelado,a.cantidad_autorizada,coalesce(x.respaldo,0) AS respaldo,
      coalesce(x.enlaces,0) AS enlaces,coalesce(x.deficit,false) AS respaldo_deficit,
      coalesce(pe.estado_validacion='VALIDADO' AND NOT pe.inhabilidad_confirmada,false) AS proveedor_habilitado
    FROM a LEFT JOIN x ON x.asignacion_id=a.id
    LEFT JOIN escudo.proveedor_emergencia pe ON pe.emergencia_id=$1 AND pe.proveedor_id=a.proveedor_id
    ORDER BY a.created_at DESC,a.id`,
  [emergencyId, filter.asignacion_id ?? null, actor, filter.limite ?? 1, filter.desplazamiento ?? 0]);
  const ids = allocations.map(a => a.asignacion_id);
  const { rows: invoices } = await ctx.db.query<InvoiceRow>(`
    WITH r AS (
      SELECT factura_id,sum(cantidad_recibida) FILTER (WHERE estado<>'RECHAZADO') AS recibida,
        sum(cantidad_recibida) FILTER (WHERE estado='VALIDADO') AS recibida_validada
      FROM escudo.recibidos WHERE asignacion_id = ANY($1::uuid[]) GROUP BY factura_id
    ), p AS (
      SELECT p.factura_id,sum(p.monto) AS pagado FROM escudo.pagos p JOIN escudo.facturas f ON f.id=p.factura_id
      WHERE p.estado='CONFIRMADO' AND f.asignacion_id = ANY($1::uuid[]) GROUP BY p.factura_id
    )
    SELECT f.id,f.asignacion_id,f.estado,f.cantidad,f.precio_unitario,f.monto_total,
      coalesce(r.recibida,0) AS recibida,coalesce(r.recibida_validada,0) AS recibida_validada,
      coalesce(p.pagado,0) AS pagado
    FROM escudo.facturas f LEFT JOIN r ON r.factura_id=f.id LEFT JOIN p ON p.factura_id=f.id
    WHERE f.asignacion_id = ANY($1::uuid[]) ORDER BY f.created_at,f.id`, [ids]);
  const { rows: alerts } = await ctx.db.query(`
    SELECT l.id,l.tipo,l.severidad,l.estado,l.bloquea_pago,l.factura_id,l.solicitud_id
    FROM escudo.alertas l WHERE l.estado<>'CERRADA' AND l.emergencia_id=$1 AND
      (l.solicitud_id = ANY($2::uuid[]) OR l.factura_id IN
        (SELECT id FROM escudo.facturas WHERE asignacion_id = ANY($3::uuid[])))
    ORDER BY l.created_at,l.id`, [emergencyId, allocations.map(a => a.solicitud_id), ids]);
  return { allocations, invoices, alerts };
}

function summarize(a: AllocationRow, invoices: InvoiceRow[], alerts: Array<Record<string, unknown>>) {
  const sum = (rows: InvoiceRow[], pick: (f: InvoiceRow) => string) =>
    rows.reduce((n, f) => n.plus(pick(f)), new D(0));
  const own = invoices.filter(f => f.asignacion_id === a.asignacion_id);
  const live = own.filter(f => ["PENDIENTE", "VALIDADA"].includes(f.estado));
  const valid = own.filter(f => f.estado === "VALIDADA");
  const balances = own.map(f => ({ factura: f, ...invoiceBalance(f) }));
  const current = new D(a.monto_aprobado).minus(a.monto_cancelado);
  const paid = sum(own, f => f.pagado);
  const invoiced = sum(live, f => f.monto_total);
  const invoicedValid = sum(valid, f => f.monto_total);
  const valued = balances.reduce((n, b) => n.plus(b.recibido_valorizado), new D(0));
  const facturas = own.map(f => f.id);
  const related = alerts.filter(l => l.solicitud_id === a.solicitud_id || facturas.includes(String(l.factura_id)));
  const blockers = related.filter(l => l.bloquea_pago);
  const funded = a.enlaces > 0 && !a.respaldo_deficit && new D(a.respaldo).gte(current);
  const open = ["VIGENTE", "PARCIALMENTE_CANCELADA"].includes(a.estado);
  const room = positive(current.minus(paid));
  const enabled = open && funded && !blockers.length && a.proveedor_habilitado
    ? D.min(balances.reduce((n, b) => n.plus(b.disponible), new D(0)), room) : new D(0);
  const qtyInvoiced = sum(live, f => f.cantidad);
  const qtyReceived = sum(own, f => f.recibida);
  const qtyReceivedValid = sum(own, f => f.recibida_validada);
  const inconsistent = invoiced.gt(current) || qtyInvoiced.gt(a.cantidad_autorizada) || paid.gt(current) ||
    own.some(f => new D(f.recibida).gt(f.cantidad) || new D(f.pagado).gt(D.min(
      f.estado === "VALIDADA" ? f.monto_total : 0, invoiceBalance(f).recibido_valorizado)));
  const estado = a.estado === "CANCELADA" ? "CANCELADA" : inconsistent ? "INCONSISTENTE" :
    !funded ? "SIN_RESPALDO" : paid.eq(current) && current.gt(0) ? "PAGADA" :
    blockers.length ? "CON_ALERTAS" : enabled.gt(0) ? "PENDIENTE_PAGO" :
    invoicedValid.gt(valued) ? "PENDIENTE_ENTREGA" :
    invoiced.gt(invoicedValid) || qtyReceived.gt(qtyReceivedValid) ? "PENDIENTE_VALIDACION" :
    invoiced.lt(current) ? "PENDIENTE_FACTURA" : "PENDIENTE_ENTREGA";
  return {
    asignacion_id: a.asignacion_id, solicitud_id: a.solicitud_id, codigo: a.codigo, actor_id: a.actor_id,
    proveedor_id: a.proveedor_id, rubro_id: a.rubro_id, producto_id: a.producto_id, estado_asignacion: a.estado,
    monto_aprobado: money(a.monto_aprobado), monto_cancelado: money(a.monto_cancelado),
    monto_asignado_vigente: money(current), cantidad_autorizada: new D(a.cantidad_autorizada).toFixed(4),
    cantidad_facturada: qtyInvoiced.toFixed(4), cantidad_facturada_validada: sum(valid, f => f.cantidad).toFixed(4),
    cantidad_recibida: qtyReceived.toFixed(4), cantidad_recibida_validada: qtyReceivedValid.toFixed(4),
    monto_facturado: money(invoiced), monto_facturado_validado: money(invoicedValid),
    monto_recibido_validado: money(valued), monto_pagado: money(paid),
    saldo_por_facturar: money(positive(current.minus(invoiced))),
    saldo_por_entregar: positive(new D(a.cantidad_autorizada).minus(qtyReceivedValid)).toFixed(4),
    saldo_por_pagar: money(room), monto_habilitado_pago: money(enabled),
    respaldo_financiero: money(a.respaldo), respaldo_suficiente: funded,
    estado_conciliacion: estado,
    facturas: balances.map(b => ({
      factura_id: b.factura.id, estado: b.factura.estado, monto_total: money(b.factura.monto_total),
      facturado_validado: money(b.facturado_validado), recibido_valorizado: money(b.recibido_valorizado),
      pagado: money(b.factura.pagado), disponible_pago: money(b.disponible),
    })),
    alertas: related,
  };
}
export type Reconciliation = ReturnType<typeof summarize>;

export async function reconcileAllocation(ctx: Context, emergencyId: string, allocationId: string) {
  const data = await load(ctx, emergencyId, { asignacion_id: allocationId });
  const a = data.allocations[0];
  return a ? summarize(a, data.invoices, data.alerts) : null;
}

export const reconciliationQuery = scopedPage.extend({ asignacion_id: uuid.optional() });
export async function listReconciliation(ctx: Context, p: z.infer<typeof reconciliationQuery>) {
  await emergency(ctx, p.emergencia_id);
  const data = await load(ctx, p.emergencia_id, p);
  return data.allocations.map(a => summarize(a, data.invoices, data.alerts));
}
