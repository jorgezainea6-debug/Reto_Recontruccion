import { z } from "zod";
import { authorize, command, emergency, requireRule, scopedPage, uuid, type Context } from "./base";
import { record } from "./auditoria";
import { write } from "./operacion";
import { assess, purchase } from "./evaluacion";
import { allocate } from "./asignaciones";
import { enginePolicy, requestPrint } from "./motor";

export const alertQuery = scopedPage.extend({
  estado: z.enum(["ABIERTA", "EN_REVISION", "CERRADA"]).optional(), tipo: z.string().regex(/^[A-Z_]{3,60}$/).optional(),
  solicitud_id: uuid.optional(),
});
export async function listAlerts(ctx: Context, p: z.infer<typeof alertQuery>) {
  await emergency(ctx, p.emergencia_id);
  const actor = ctx.user.rol === "ACTOR" ? ctx.user.actor_id : null;
  return (await ctx.db.query(`SELECT l.id,l.solicitud_id,l.factura_id,l.tipo,l.severidad,l.estado,l.descripcion,
    l.bloquea_pago,l.version_modelo,l.version_politica,l.created_at,l.updated_at,s.codigo,s.estado AS estado_solicitud,
    (l.evidencia->>'requiere_revision')::boolean AS requiere_revision,l.evidencia->'detalle' AS detalle,
    l.evidencia->'motivos' AS motivos
    FROM escudo.alertas l LEFT JOIN escudo.solicitudes s ON s.id=l.solicitud_id
    WHERE l.emergencia_id=$1 AND (s.es_demo OR (l.solicitud_id IS NULL AND l.evidencia->>'es_demo'='true'))
      AND ($2::text IS NULL OR l.estado=$2) AND ($3::text IS NULL OR l.tipo=$3) AND ($4::uuid IS NULL OR l.solicitud_id=$4)
      AND ($5::uuid IS NULL OR s.actor_id=$5)
    ORDER BY l.created_at DESC,l.id LIMIT $6 OFFSET $7`, [p.emergencia_id, p.estado ?? null, p.tipo ?? null,
    p.solicitud_id ?? null, actor, p.limite, p.desplazamiento])).rows;
}

export const reviewQuery = scopedPage.extend({ alerta_id: uuid.optional(), solicitud_id: uuid.optional() });
export async function listReviews(ctx: Context, p: z.infer<typeof reviewQuery>) {
  authorize(ctx, "COORDINADOR", "REVISOR", "AUDITOR");
  await emergency(ctx, p.emergencia_id);
  return (await ctx.db.query(`SELECT r.id,r.alerta_id,r.solicitud_id,r.usuario_revisor_id AS usuario_revisor,r.decision,
    r.justificacion,r.evidencia_evaluada,r.huella_datos,r.version_politica,r.version_modelo,r.created_at AS fecha
    FROM escudo.revisiones r JOIN escudo.alertas l ON l.id=r.alerta_id
    WHERE l.emergencia_id=$1 AND ($2::uuid IS NULL OR r.alerta_id=$2) AND ($3::uuid IS NULL OR r.solicitud_id=$3)
    ORDER BY r.created_at DESC,r.id LIMIT $4 OFFSET $5`,
  [p.emergencia_id, p.alerta_id ?? null, p.solicitud_id ?? null, p.limite, p.desplazamiento])).rows;
}

export const reviewInput = command.extend({
  alerta_id: uuid, decision: z.enum(["APROBAR", "RECHAZAR", "SOLICITAR_ACLARACION"]),
});
export async function reviewAlert(ctx: Context, p: z.infer<typeof reviewInput>) {
  return write(ctx, p, "REVISION", async () => {
    const { db } = ctx;
    const { rows: [alert] } = await db.query(`SELECT * FROM escudo.alertas WHERE id=$1 AND emergencia_id=$2 FOR UPDATE`,
      [p.alerta_id, p.emergencia_id]);
    requireRule(alert && alert.evidencia?.es_demo, "ALERTA_NO_ENCONTRADA", "Alerta no disponible.", 404);
    requireRule(alert.estado !== "CERRADA", "ALERTA_CERRADA", "La alerta ya fue resuelta.");
    const { rows: [s] } = alert.solicitud_id ? await db.query(`SELECT * FROM escudo.solicitudes WHERE id=$1 AND es_demo
      FOR UPDATE`, [alert.solicitud_id]) : { rows: [null] };
    // Control dual: nadie revisa una solicitud creada por sí mismo.
    requireRule(!s || s.usuario_id !== ctx.user.id, "CONTROL_DUAL", "No puede revisar su propia solicitud.", 403);
    const current = s ? requestPrint(s) : null;
    const final = p.decision !== "SOLICITAR_ACLARACION";
    if (s && final && alert.evidencia?.requiere_revision) requireRule(s.estado === "REVISION", "TRANSICION_INVALIDA",
      "La solicitud no está en revisión.");
    // La aprobación vale solo para los datos evaluados: un cambio exige una nueva evaluación.
    if (s && p.decision === "APROBAR") requireRule(alert.evidencia?.huella_datos === current, "APROBACION_INVALIDADA",
      "Los datos de la solicitud cambiaron o no tienen evaluación vigente. Debe evaluarse de nuevo.", 409);
    const { rows: [review] } = await db.query(`INSERT INTO escudo.revisiones (alerta_id,usuario_revisor_id,decision,
      justificacion,solicitud_id,evidencia_evaluada,huella_datos,version_politica,version_modelo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [alert.id, ctx.user.id, p.decision, p.justificacion,
      alert.solicitud_id, alert.evidencia, current, enginePolicy, alert.version_modelo]);
    const fields = (resultado_final: string) => ({ alerta_id: alert.id, solicitud_id: alert.solicitud_id,
      actor_id: s?.actor_id ?? null, proveedor_id: s?.proveedor_id ?? null, producto_id: s?.producto_id ?? null,
      rubro_id: s?.rubro_id ?? null, municipio_id: s?.municipio_id ?? null, necesidad_id: s?.necesidad_id ?? null,
      cantidad: s?.cantidad ?? null, monto: s?.monto_total ?? null, resultado_inicial: s?.estado ?? alert.estado,
      resultado_final, motivo: alert.tipo, version_modelo: alert.version_modelo, version_politica: enginePolicy });

    if (p.decision === "SOLICITAR_ACLARACION") {
      await db.query("UPDATE escudo.alertas SET estado='EN_REVISION' WHERE id=$1", [alert.id]);
      await record(ctx, p.emergencia_id, "REVISION_REGISTRADA", "revisiones", review.id, null, review, p.justificacion,
        fields(s?.estado ?? "EN_REVISION"));
      return { revision: review, estado: s?.estado ?? "EN_REVISION" };
    }
    if (p.decision === "RECHAZAR") {
      await db.query(`UPDATE escudo.alertas SET estado='CERRADA' WHERE estado<>'CERRADA' AND
        (id=$1 OR (solicitud_id=$2 AND $2 IS NOT NULL))`, [alert.id, alert.solicitud_id]);
      if (s?.estado === "REVISION") await db.query("UPDATE escudo.solicitudes SET estado='RECHAZADA' WHERE id=$1", [s.id]);
      await record(ctx, p.emergencia_id, "REVISION_RECHAZADA", "revisiones", review.id, null, review, p.justificacion,
        fields(s?.estado === "REVISION" ? "RECHAZADA" : "CERRADA"));
      return { revision: review, estado: s?.estado === "REVISION" ? "RECHAZADA" : "CERRADA" };
    }
    await db.query("UPDATE escudo.alertas SET estado='CERRADA' WHERE id=$1", [alert.id]);
    const { rows: [pending] } = s ? await db.query(`SELECT count(*)::int AS n FROM escudo.alertas WHERE solicitud_id=$1
      AND estado<>'CERRADA' AND evidencia->>'requiere_revision'='true'`, [s.id]) : { rows: [{ n: 0 }] };
    if (!s || s.estado !== "REVISION" || pending.n) {
      await record(ctx, p.emergencia_id, "REVISION_APROBADA", "revisiones", review.id, null, review, p.justificacion,
        fields(s?.estado ?? "CERRADA"));
      return { revision: review, estado: s?.estado ?? "CERRADA", alertas_pendientes: pending.n };
    }
    // Última alerta aprobada: se revalidan todas las reglas estrictas bajo el bloqueo de la emergencia.
    const data = purchase.parse({ emergencia_id: s.emergencia_id, actor_id: s.actor_id, proveedor_id: s.proveedor_id,
      rubro_id: s.rubro_id, producto_id: s.producto_id, municipio_id: s.municipio_id, necesidad_id: s.necesidad_id,
      cantidad: s.cantidad, precio_unitario: s.precio_unitario, autorizar_demo: true });
    const { result, parts } = await assess(ctx, data);
    const event = { ...fields(result.estado === "ELEGIBLE" ? "ASIGNADA" : "BLOQUEADA"), revision_id: review.id,
      precio_unitario: s.precio_unitario, moneda: "COP", ...result };
    await record(ctx, p.emergencia_id, "REVISION_APROBADA", "revisiones", review.id, null, review, p.justificacion, event);
    if (result.estado !== "ELEGIBLE") {
      await db.query("UPDATE escudo.solicitudes SET estado='BLOQUEADA',resultado_evaluacion=resultado_evaluacion||$2 WHERE id=$1",
        [s.id, { revalidacion: result }]);
      await db.query(`INSERT INTO escudo.alertas (emergencia_id,solicitud_id,tipo,severidad,estado,descripcion,evidencia,
        version_politica) VALUES ($1,$2,'PRESUPUESTO','ALTA','ABIERTA','Revalidación posterior a la revisión',$3,$4)`,
      [s.emergencia_id, s.id, { ...result, es_demo: true, operacion_id: ctx.correlation, requiere_revision: false }, enginePolicy]);
      await record(ctx, p.emergencia_id, "SOLICITUD_BLOQUEADA", "solicitudes", s.id, null, event, p.justificacion, event);
      return { ...result, revision: review, solicitud_id: s.id, reserva_rechazada: true, operacion_id: ctx.correlation };
    }
    const created = await allocate(ctx, { ...data, justificacion: p.justificacion }, s.id, result, parts,
      { ...event, solicitud_id: s.id });
    return { ...created, revision: review };
  }, ["REVISOR", "COORDINADOR"]);
}
