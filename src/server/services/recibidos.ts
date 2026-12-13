import { z } from "zod";
import { D, command, emergency, key, label, reason, requireRule, scope, scopedPage, uuid, type Context } from "./base";
import { record } from "./auditoria";
import { write } from "./operacion";
import { attachment, decode, describe, store } from "./documentos";
import { municipality } from "./financiacion";
import { active, allocation, day, decision, eventFields, guarded, inRange, positiveQuantity, reject } from "./documental";
import { normalizeNumber } from "../integrations/dian";
import { increasedQuota, quotaPolicy } from "./proveedores";

export const receiptData = scope.extend({
  factura_id: uuid,
  numero_constancia: z.string().trim().min(3).max(60).regex(/^[0-9A-Za-z][0-9A-Za-z ._/-]*$/),
  cantidad_recibida: positiveQuantity, fecha_recibido: day, municipio_id: municipality, producto_id: uuid,
  responsable: label.pipe(z.string().min(3).max(200)), soporte: attachment,
});
export const receipt = receiptData.extend({ clave_idempotencia: key, justificacion: reason });

const columns = `r.id,r.asignacion_id,r.factura_id,r.numero_constancia,r.cantidad_recibida,r.fecha_recibido,
  r.municipio_id,r.responsable,r.usuario_receptor_id,r.usuario_validacion_id,r.fecha_validacion,r.estado,
  r.documento_id,r.observaciones,r.created_at,
  CASE WHEN r.documento_id IS NULL THEN 'LEGADO_DEMO_SIN_BINARIO' ELSE 'SOPORTE_CON_HUELLA' END AS soporte`;
const scopeNote = "Validación documental de la constancia; no equivale a una inspección física.";

export async function registerReceipt(ctx: Context, p: z.infer<typeof receipt>) {
  const file = decode(p.soporte);
  return write(ctx, p, "RECIBIDO", async () => {
    const { rows: [f] } = await ctx.db.query(`SELECT id,asignacion_id,estado,cantidad FROM escudo.facturas
      WHERE id=$1 AND emergencia_id=$2 FOR UPDATE`, [p.factura_id, p.emergencia_id]);
    requireRule(f, "FACTURA_NO_ENCONTRADA", "Factura no disponible.", 404);
    const a = await allocation(ctx, p.emergencia_id, f.asignacion_id, true);
    const { rows: [used] } = await ctx.db.query(`SELECT
      coalesce(sum(cantidad_recibida) FILTER (WHERE factura_id=$2),0) AS factura,
      coalesce(sum(cantidad_recibida),0) AS asignacion,
      (SELECT id FROM escudo.recibidos WHERE upper(regexp_replace(numero_constancia,'[[:space:]-]+','','g'))=$3
        LIMIT 1) AS numero,
      (SELECT id FROM escudo.documentos WHERE hash_sha256=$4 LIMIT 1) AS hash
      FROM escudo.recibidos WHERE asignacion_id=$1 AND estado<>'RECHAZADO'`,
    [a.id, f.id, normalizeNumber(p.numero_constancia), file.hash]);
    const motivos: string[] = [];
    const criterios = [used.numero && "NUMERO_CONSTANCIA", used.hash && "HASH"].filter(Boolean) as string[];
    if (criterios.length) motivos.push("RECIBIDO_DUPLICADO");
    if (!["PENDIENTE", "VALIDADA"].includes(f.estado)) motivos.push("FACTURA_NO_ACTIVA");
    if (!active(a)) motivos.push("ASIGNACION_NO_VIGENTE");
    if (p.producto_id !== a.producto_id) motivos.push("PRODUCTO_DISTINTO");
    if (p.municipio_id !== a.municipio_id) motivos.push("MUNICIPIO_DISTINTO");
    if (!inRange(a, p.fecha_recibido)) motivos.push("FECHA_INVALIDA");
    if (new D(used.factura).plus(p.cantidad_recibida).gt(f.cantidad)) motivos.push("CANTIDAD_EXCEDE_FACTURA");
    if (new D(used.asignacion).plus(p.cantidad_recibida).gt(a.cantidad_autorizada)) motivos.push("CANTIDAD_EXCEDE_AUTORIZADA");
    const entrada = { ...p, soporte: describe(file) };
    const blocked = (codes: string[], evidence: object) => reject(ctx, { allocation: a, entrada, motivos: codes,
      evento: "RECIBIDO_BLOQUEADO", codigo: codes.includes("RECIBIDO_DUPLICADO") ? "RECIBIDO_DUPLICADO" : "RECIBIDO_BLOQUEADO",
      mensaje: "La constancia de recibido no cumple las condiciones.", justificacion: p.justificacion,
      alerta: { tipo: "RECIBIDO_BLOQUEADO", severidad: "ALTA", descripcion: "Constancia de recibido rechazada" },
      evidencia: { criterios_duplicidad: evidence, hash_sha256: file.hash },
      extra: { factura_id: f.id, cantidad: p.cantidad_recibida } });
    if (motivos.length) return blocked(motivos, criterios);

    const saved = await guarded(ctx, async () => {
      const documentId = await store(ctx, p.emergencia_id, a.actor_id, file, "RECIBIDO");
      const { rows: [row] } = await ctx.db.query(`INSERT INTO escudo.recibidos (asignacion_id,factura_id,
        numero_constancia,cantidad_recibida,fecha_recibido,usuario_receptor_id,referencia_soporte,estado,
        documento_id,municipio_id,responsable) VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDIENTE',$8,$9,$10) RETURNING id`,
      [a.id, f.id, p.numero_constancia, p.cantidad_recibida, p.fecha_recibido, ctx.user.id, "DOC:" + documentId,
        documentId, p.municipio_id, p.responsable]);
      return row.id as string;
    });
    if (!saved.ok) return blocked(["RECIBIDO_DUPLICADO"], ["CONCURRENTE:" + saved.constraint]);
    const { rows: [row] } = await ctx.db.query(`SELECT ${columns} FROM escudo.recibidos r WHERE r.id=$1`, [saved.result]);
    await record(ctx, p.emergencia_id, "RECIBIDO_REGISTRADO", "recibidos", row.id, null, { ...row, entrada },
      p.justificacion, eventFields(a, { factura_id: f.id, recibido_id: row.id, cantidad: p.cantidad_recibida,
        resultado_inicial: "REGISTRO", resultado_final: "PENDIENTE_VALIDACION", motivo: null }));
    return { recibido: row, estado: "PENDIENTE_VALIDACION", alcance: scopeNote };
  }, ["ACTOR", "COORDINADOR"]);
}

export const receiptReview = command.extend({ recibido_id: uuid, decision });
export async function reviewReceipt(ctx: Context, p: z.infer<typeof receiptReview>) {
  return write(ctx, p, "RECIBIDO_VALIDACION", async () => {
    const { rows: [before] } = await ctx.db.query(`SELECT ${columns},f.estado AS estado_factura
      FROM escudo.recibidos r JOIN escudo.facturas f ON f.id=r.factura_id
      WHERE r.id=$1 AND f.emergencia_id=$2 FOR UPDATE OF r`, [p.recibido_id, p.emergencia_id]);
    requireRule(before, "RECIBIDO_NO_ENCONTRADO", "Recibido no disponible.", 404);
    const a = await allocation(ctx, p.emergencia_id, before.asignacion_id, true);
    requireRule(before.estado === "PENDIENTE", "TRANSICION_INVALIDA", "La constancia ya fue decidida.");
    // Control dual: quien registra la constancia no puede validarla.
    requireRule(before.usuario_receptor_id !== ctx.user.id, "CONTROL_DUAL",
      "Quien registra la constancia no puede validarla.", 403);
    const motivos: string[] = [];
    if (p.decision === "APROBAR") {
      if (!before.documento_id) motivos.push("SOPORTE_LEGADO_SIN_BINARIO");
      if (!["PENDIENTE", "VALIDADA"].includes(before.estado_factura)) motivos.push("FACTURA_NO_ACTIVA");
      if (!active(a)) motivos.push("ASIGNACION_NO_VIGENTE");
    }
    if (motivos.length) return reject(ctx, { allocation: a, entrada: p, motivos, evento: "RECIBIDO_BLOQUEADO",
      codigo: "RECIBIDO_NO_VALIDABLE", mensaje: "La constancia no puede validarse.", justificacion: p.justificacion,
      extra: { factura_id: before.factura_id, recibido_id: before.id, cantidad: before.cantidad_recibida } });
    const state = p.decision === "APROBAR" ? "VALIDADO" : "RECHAZADO";
    const { rows: [after] } = await ctx.db.query(`UPDATE escudo.recibidos SET estado=$2,usuario_validacion_id=$3,
      fecha_validacion=now() WHERE id=$1 RETURNING id,estado,usuario_validacion_id,fecha_validacion`,
    [before.id, state, ctx.user.id]);
    const cupo = state === "VALIDADO" ? await raiseQuota(ctx, p, a, before) : null;
    await record(ctx, p.emergencia_id, state === "VALIDADO" ? "RECIBIDO_VALIDADO" : "RECIBIDO_RECHAZADO",
      "recibidos", before.id, before, { ...after, alcance: scopeNote }, p.justificacion,
      eventFields(a, { factura_id: before.factura_id, recibido_id: before.id, cantidad: before.cantidad_recibida,
        resultado_inicial: "PENDIENTE", resultado_final: state, motivo: p.decision === "RECHAZAR" ? "DECISION_REVISOR" : null }));
    return { recibido: { ...before, ...after }, alcance: scopeNote, cupo };
  }, ["REVISOR", "COORDINADOR"]);
}

// Cupo progresivo: una entrega validada aumenta el cupo de un proveedor con cupo reducido, hasta su objetivo.
// Corre dentro de la misma transacción y después del bloqueo de la emergencia (mismo orden de bloqueos).
async function raiseQuota(ctx: Context, p: { emergencia_id: string; justificacion: string },
  a: { proveedor_id: string }, receipt: { id: string; factura_id: string; cantidad_recibida: string }) {
  const { rows: [pe] } = await ctx.db.query(`SELECT pe.id,pe.cupo_autorizado,pe.evidencia_validacion,f.precio_unitario
    FROM escudo.proveedor_emergencia pe JOIN escudo.facturas f ON f.id=$3
    WHERE pe.emergencia_id=$1 AND pe.proveedor_id=$2 FOR UPDATE OF pe`, [p.emergencia_id, a.proveedor_id, receipt.factura_id]);
  const ev = pe?.evidencia_validacion ?? {};
  if (!pe || !ev.cupo_reducido || !ev.cupo_objetivo) return null;
  // Adenda 2: una misma entrega nunca incrementa el cupo dos veces (además de la transición PENDIENTE → VALIDADO).
  const previos: Array<{ recibido_id: string }> = ev.incrementos_cupo ?? [];
  if (previos.some(i => i.recibido_id === receipt.id)) return null;
  const entregado = new D(receipt.cantidad_recibida).times(pe.precio_unitario).toDecimalPlaces(2, D.ROUND_DOWN);
  const nuevo = increasedQuota(pe.cupo_autorizado, ev.cupo_objetivo, entregado.toFixed(2));
  if (nuevo.lte(pe.cupo_autorizado)) return null;
  // El incremento solo amplía el límite del proveedor: no crea financiación ni cambia topes de rubros.
  const detalle = { recibido_id: receipt.id, factura_id: receipt.factura_id, cantidad_recibida: receipt.cantidad_recibida,
    precio_unitario: pe.precio_unitario, valor_entregado: entregado.toFixed(2),
    cupo_anterior: pe.cupo_autorizado, cupo_nuevo: nuevo.toFixed(2), cupo_objetivo: ev.cupo_objetivo,
    fecha: new Date().toISOString(), politica: quotaPolicy.version, factor_incremento: quotaPolicy.factor_incremento,
    usuario_id: ctx.user.id, justificacion: p.justificacion };
  const completo = nuevo.gte(ev.cupo_objetivo);
  const evidence = { ...ev, cupo_reducido: !completo, incrementos_cupo: [...(ev.incrementos_cupo ?? []), detalle] };
  await ctx.db.query(`UPDATE escudo.proveedor_emergencia SET cupo_autorizado=$2,evidencia_validacion=$3 WHERE id=$1`,
    [pe.id, nuevo.toFixed(2), evidence]);
  await record(ctx, p.emergencia_id, "CUPO_INCREMENTADO", "proveedor_emergencia", pe.id,
    { cupo_autorizado: pe.cupo_autorizado }, { cupo_autorizado: nuevo.toFixed(2), cupo_objetivo: ev.cupo_objetivo },
    p.justificacion, { proveedor_id: a.proveedor_id, ...detalle, justificacion: undefined,
      version_politica: quotaPolicy.version });
  return detalle;
}

export const receiptQuery = scopedPage.extend({ asignacion_id: uuid.optional(), factura_id: uuid.optional() });
export async function listReceipts(ctx: Context, p: z.infer<typeof receiptQuery>) {
  await emergency(ctx, p.emergencia_id);
  return (await ctx.db.query(`SELECT ${columns} FROM escudo.recibidos r
    JOIN escudo.facturas f ON f.id=r.factura_id JOIN escudo.solicitudes s ON s.id=f.solicitud_id
    WHERE f.emergencia_id=$1 AND s.es_demo AND ($2::uuid IS NULL OR r.asignacion_id=$2)
      AND ($3::uuid IS NULL OR r.factura_id=$3) AND ($4::uuid IS NULL OR s.actor_id=$4)
    ORDER BY r.created_at DESC,r.id LIMIT $5 OFFSET $6`, [p.emergencia_id, p.asignacion_id ?? null,
    p.factura_id ?? null, ctx.user.rol === "ACTOR" ? ctx.user.actor_id : null, p.limite, p.desplazamiento])).rows;
}
