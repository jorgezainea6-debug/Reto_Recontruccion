import { z } from "zod";
import { D, authorize, command, emergency, money, positiveAmount, requireRule, scope, scopedPage, uuid,
  type Context } from "./base";
import { movement, record } from "./auditoria";
import { write } from "./operacion";
import { invoiceBalance, reconcileAllocation } from "./conciliacion";
import { allocation, eventFields, reject } from "./documental";

export const paymentData = scope.extend({ factura_id: uuid, monto: positiveAmount });
export const payment = command.extend({ factura_id: uuid, monto: positiveAmount });

// Todas las comprobaciones previas a un pago simulado, sobre datos ya bloqueados o en instantánea.
async function inspect(ctx: Context, p: z.infer<typeof paymentData>, lock: boolean) {
  const { rows: [f] } = await ctx.db.query(`SELECT f.id,f.asignacion_id,f.estado,f.cantidad,f.precio_unitario,
    f.monto_total,
    coalesce((SELECT sum(cantidad_recibida) FROM escudo.recibidos WHERE factura_id=f.id AND estado<>'RECHAZADO'),0) AS recibida,
    coalesce((SELECT sum(cantidad_recibida) FROM escudo.recibidos WHERE factura_id=f.id AND estado='VALIDADO'),0) AS recibida_validada,
    coalesce((SELECT sum(monto) FROM escudo.pagos WHERE factura_id=f.id AND estado='CONFIRMADO'),0) AS pagado
    FROM escudo.facturas f WHERE f.id=$1 AND f.emergencia_id=$2 ${lock ? "FOR UPDATE OF f" : ""}`,
  [p.factura_id, p.emergencia_id]);
  requireRule(f, "FACTURA_NO_ENCONTRADA", "Factura no disponible.", 404);
  const a = await allocation(ctx, p.emergencia_id, f.asignacion_id, lock);
  const ledger = await reconcileAllocation(ctx, p.emergencia_id, a.id);
  requireRule(ledger, "ASIGNACION_NO_ENCONTRADA", "Asignación no disponible.", 404);
  const own = invoiceBalance(f);
  const limit = D.min(own.disponible, ledger.saldo_por_pagar);
  const motivos: string[] = [];
  if (f.estado !== "VALIDADA") motivos.push("FACTURA_NO_VALIDADA");
  if (!["VIGENTE", "PARCIALMENTE_CANCELADA"].includes(a.estado)) motivos.push("ASIGNACION_NO_VIGENTE");
  if (!own.recibido_valorizado.gt(0)) motivos.push("SIN_RECIBIDO_VALIDADO");
  if (a.estado_validacion !== "VALIDADO" || a.inhabilidad_confirmada) motivos.push("PROVEEDOR_NO_AUTORIZADO");
  if (ledger.alertas.some(l => l.bloquea_pago)) motivos.push("ALERTA_BLOQUEANTE");
  // Una reducción inevitable de un aporte puede dejar la obligación sin respaldo: no se simula el pago.
  if (!ledger.respaldo_suficiente) motivos.push("FINANCIACION_SIN_RESPALDO");
  if (new D(p.monto).gt(limit)) motivos.push("MONTO_EXCEDE_DISPONIBLE");
  // Facturado por encima de lo asignado, cantidades incompatibles o pagos sobre lo recibido: nunca se paga.
  if (ledger.estado_conciliacion === "INCONSISTENTE") motivos.push("CONCILIACION_INCONSISTENTE");
  // Adenda 4: el pago de una obligación ya asignada no es un compromiso nuevo; no se exige saldo del rubro
  // para compras nuevas (un rubro EXCEDIDO no bloquea por sí solo), sí el respaldo de la propia obligación.
  // Las señales estadísticas abiertas se informan aparte: no son violaciones obligatorias.
  const alertas_estadisticas = ledger.alertas.filter(l => !l.bloquea_pago).map(l => ({ id: l.id, tipo: l.tipo, severidad: l.severidad }));
  return { factura: f, allocation: a, ledger, motivos, alertas_estadisticas,
    calculo: { facturado_validado: money(own.facturado_validado), recibido_valorizado: money(own.recibido_valorizado),
      pagado_factura: money(f.pagado), disponible_factura: money(own.disponible),
      saldo_por_pagar_asignacion: money(ledger.saldo_por_pagar), disponible_pago: money(D.max(0, limit)),
      respaldo_financiero: ledger.respaldo_financiero } };
}

export async function evaluatePayment(ctx: Context, p: z.infer<typeof paymentData>) {
  authorize(ctx, "COORDINADOR", "REVISOR", "AUDITOR");
  await emergency(ctx, p.emergencia_id);
  const r = await inspect(ctx, p, false);
  return { estado: r.motivos.length ? "BLOQUEADO" : "HABILITADO", motivos: r.motivos, monto: p.monto,
    alertas_estadisticas: r.alertas_estadisticas, calculo: r.calculo, simulado: true,
    aviso: "Pago simulado: no se realizan transferencias bancarias reales." };
}

export async function simulatePayment(ctx: Context, p: z.infer<typeof payment>) {
  return write(ctx, p, "PAGO", async () => {
    const r = await inspect(ctx, p, true);
    const a = r.allocation;
    if (r.motivos.length) return reject(ctx, { allocation: a, entrada: p, motivos: r.motivos, evento: "PAGO_BLOQUEADO",
      codigo: "PAGO_BLOQUEADO", mensaje: "El pago simulado no cumple las condiciones de conciliación.",
      justificacion: p.justificacion, evidencia: { calculo: r.calculo },
      alerta: { tipo: "PAGO_BLOQUEADO", severidad: "MEDIA", descripcion: "Pago simulado rechazado" },
      extra: { factura_id: r.factura.id, monto: p.monto } });
    const evidence = { ...r.calculo, simulado: true, es_demo: true, operacion_id: ctx.correlation };
    const { rows: [paid] } = await ctx.db.query(`INSERT INTO escudo.pagos (factura_id,monto,moneda,fecha_pago,
      estado,referencia,es_simulado,usuario_id,evidencia) VALUES ($1,$2,'COP',(now() AT TIME ZONE 'America/Bogota')::date,
      'CONFIRMADO',$3,true,$4,$5) RETURNING *`, [r.factura.id, p.monto, "SIM-" + ctx.correlation, ctx.user.id, evidence]);
    // El pago no cambia lo asignado: solo reduce el comprometido pendiente del rubro y del actor.
    await movement(ctx, p.emergencia_id, "PAGO_SIMULADO", p.monto, p.justificacion, null, paid,
      { actor_id: a.actor_id, rubro_id: a.rubro_id });
    await record(ctx, p.emergencia_id, "PAGO_SIMULADO", "pagos", paid.id, null, paid, p.justificacion,
      eventFields(a, { factura_id: r.factura.id, pago_id: paid.id, monto: p.monto, resultado_inicial: "SOLICITADO",
        resultado_final: "CONFIRMADO_SIMULADO", motivo: null }));
    return { pago: paid, alertas_estadisticas: r.alertas_estadisticas,
      conciliacion: await reconcileAllocation(ctx, p.emergencia_id, a.id) };
  });
}

export const paymentQuery = scopedPage.extend({ asignacion_id: uuid.optional(), factura_id: uuid.optional() });
export async function listPayments(ctx: Context, p: z.infer<typeof paymentQuery>) {
  await emergency(ctx, p.emergencia_id);
  return (await ctx.db.query(`SELECT g.id,g.factura_id,f.asignacion_id,g.monto,g.moneda,g.fecha_pago,g.estado,
    g.referencia,g.es_simulado,g.usuario_id,g.evidencia,g.created_at
    FROM escudo.pagos g JOIN escudo.facturas f ON f.id=g.factura_id JOIN escudo.solicitudes s ON s.id=f.solicitud_id
    WHERE f.emergencia_id=$1 AND s.es_demo AND ($2::uuid IS NULL OR f.asignacion_id=$2)
      AND ($3::uuid IS NULL OR g.factura_id=$3) AND ($4::uuid IS NULL OR s.actor_id=$4)
    ORDER BY g.created_at DESC,g.id LIMIT $5 OFFSET $6`, [p.emergencia_id, p.asignacion_id ?? null,
    p.factura_id ?? null, ctx.user.rol === "ACTOR" ? ctx.user.actor_id : null, p.limite, p.desplazamiento])).rows;
}
