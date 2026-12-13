import { z } from "zod";
import { D, authorize, command, emergency, label, money, positiveAmount, requireRule, scopedPage, uuid, cap,
  type Context } from "./base";
import { record } from "./auditoria";
import { write } from "./operacion";
import { day } from "./documental";
import { enginePolicy } from "./motor";
import { evaluateModels, type Models } from "../integrations/ml";
import { normalizeNit } from "../integrations/dian";
import { consultRues } from "../integrations/rues";

// Cupo progresivo (adenda 2): cupo inicial reducido y configurable para inscripciones tardías o proveedores
// sin historial suficiente; se incrementa con cada entrega validada hasta el cupo objetivo. Falta de historial
// NO es señal de riesgo: no crea alertas de fraude ni excluye al proveedor.
export const quotaPolicy = {
  dias_tardia: Number(process.env.CUPO_DIAS_TARDIA ?? 15),
  porcentaje_cupo_inicial: process.env.CUPO_PORCENTAJE_INICIAL ?? "50",
  factor_incremento: process.env.CUPO_FACTOR_INCREMENTO ?? "1",
  version: "cupo-progresivo-v1",
};
export const latePolicy = { dias_tardia: quotaPolicy.dias_tardia, porcentaje_cupo_tardia: quotaPolicy.porcentaje_cupo_inicial };
// Nuevo cupo tras una entrega validada: suma el valor entregado × factor, sin superar el objetivo.
export function increasedQuota(actual: string, objetivo: string, entregado: string, factor = quotaPolicy.factor_incremento) {
  const next = new D(actual).plus(new D(entregado).times(factor)).toDecimalPlaces(2, D.ROUND_DOWN);
  return D.min(next, new D(objetivo));
}

// Adenda 2: categorías distintas que no se mezclan. NUEVO e HISTORIAL_INSUFICIENTE solo reducen el cupo inicial
// (prudencia, no sospecha); ANOMALIA_ESTADISTICA envía a revisión; DOCUMENTALMENTE_INVALIDO e INHABILIDAD_CONFIRMADA
// son las únicas que impiden operar. Ninguna categoría estadística equivale a fraude.
export type SupplierState = { estado_validacion: string; inhabilidad_confirmada: boolean;
  evidencia_validacion?: { inscripcion_tardia?: boolean; motivos_cupo_reducido?: string[];
    modelo?: { estado?: string } } | null };
export function supplierCategories(r: SupplierState) {
  const ev = r.evidencia_validacion ?? {};
  const reasons = ev.motivos_cupo_reducido ?? [];
  const out: string[] = [];
  if (ev.inscripcion_tardia || reasons.includes("INSCRIPCION_TARDIA")) out.push("NUEVO_EN_EMERGENCIA");
  if (reasons.includes("HISTORIAL_INSUFICIENTE")) out.push("HISTORIAL_INSUFICIENTE");
  if (ev.modelo?.estado === "ATIPICO") out.push("ANOMALIA_ESTADISTICA");
  if (r.inhabilidad_confirmada || r.estado_validacion === "INHABILITADO") out.push("INHABILIDAD_CONFIRMADA");
  else if (r.estado_validacion === "PENDIENTE") out.push("VALIDACION_DOCUMENTAL_PENDIENTE");
  else if (r.estado_validacion !== "VALIDADO") out.push("DOCUMENTALMENTE_INVALIDO");
  return { categorias: out, puede_operar: r.estado_validacion === "VALIDADO" && !r.inhabilidad_confirmada };
}

export const supplierQuery = scopedPage;
export async function listSuppliers(ctx: Context, p: z.infer<typeof scopedPage>) {
  await emergency(ctx, p.emergencia_id);
  const rows = (await ctx.db.query(`SELECT v.id AS proveedor_id,v.nit,v.razon_social,v.fecha_constitucion,v.departamento,
    v.municipio,v.tamano,pe.fecha_inscripcion,pe.estado_validacion,pe.existencia_legal,pe.rut_validado,
    pe.inhabilidad_confirmada,pe.beneficiarios_finales_verificados,pe.origen_validacion,pe.cupo_autorizado,
    c.asignado_acumulado,c.cupo_disponible,c.pagado,pe.evidencia_validacion->'rues' AS rues,
    pe.evidencia_validacion->'modelo' AS modelo,pe.evidencia_validacion->>'inscripcion_tardia' AS inscripcion_tardia,
    pe.evidencia_validacion->'cupo_reducido' AS cupo_reducido,pe.evidencia_validacion->'cupo_objetivo' AS cupo_objetivo,
    pe.evidencia_validacion->'motivos_cupo_reducido' AS motivos_cupo_reducido,
    -- Historial del cupo progresivo para la UI, sin usuario ni justificación (están en la auditoría).
    (SELECT coalesce(jsonb_agg(jsonb_build_object('recibido_id',i->'recibido_id','factura_id',i->'factura_id',
      'cantidad_recibida',i->'cantidad_recibida','valor_entregado',i->'valor_entregado','cupo_anterior',i->'cupo_anterior',
      'cupo_nuevo',i->'cupo_nuevo','cupo_objetivo',i->'cupo_objetivo','fecha',i->'fecha','politica',i->'politica')
      ORDER BY n),'[]'::jsonb) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pe.evidencia_validacion->'incrementos_cupo')='array'
      THEN pe.evidencia_validacion->'incrementos_cupo' ELSE '[]'::jsonb END) WITH ORDINALITY AS x(i,n)) AS incrementos_cupo
    FROM escudo.proveedor_emergencia pe JOIN escudo.proveedores v ON v.id=pe.proveedor_id
    LEFT JOIN escudo.v_cupo_proveedores c ON c.emergencia_id=pe.emergencia_id AND c.proveedor_id=pe.proveedor_id
    WHERE pe.emergencia_id=$1 AND v.es_demo ORDER BY pe.created_at,v.nit LIMIT $2 OFFSET $3`,
  [p.emergencia_id, p.limite, p.desplazamiento])).rows;
  return rows.map(r => ({ ...r, clasificacion: supplierCategories({ estado_validacion: r.estado_validacion,
    inhabilidad_confirmada: r.inhabilidad_confirmada, evidencia_validacion: { inscripcion_tardia: r.inscripcion_tardia === "true",
      motivos_cupo_reducido: r.motivos_cupo_reducido ?? [], modelo: r.modelo } }) }));
}

export const newSupplier = command.extend({
  nit: z.string().trim().min(3).max(40).regex(/^[0-9A-Za-z .-]+$/), razon_social: label, fecha_constitucion: day,
  actividad_economica: label, departamento: label, municipio: label,
  tamano: z.enum(["MICRO", "PEQUENA", "MEDIANA", "GRANDE"]), cupo_solicitado: positiveAmount,
});
export async function registerSupplier(ctx: Context, p: z.infer<typeof newSupplier>) {
  return write(ctx, p, "PROVEEDOR", async () => {
    const { rows: [e] } = await ctx.db.query(`SELECT fecha_inicio,(now() AT TIME ZONE 'America/Bogota')::date AS hoy
      FROM escudo.emergencias WHERE id=$1`, [p.emergencia_id]);
    const nit = normalizeNit(p.nit);
    const { rows: [found] } = await ctx.db.query(`SELECT id,es_demo FROM escudo.proveedores
      WHERE upper(regexp_replace(nit,'[^0-9A-Za-z]','','g'))=$1 FOR UPDATE`, [nit]);
    requireRule(!found || found.es_demo, "PROVEEDOR_NO_DEMO", "El NIT pertenece a un registro no demostrativo.", 409);
    const id: string = found?.id ?? (await ctx.db.query(`INSERT INTO escudo.proveedores (nit,razon_social,
      fecha_constitucion,actividad_economica,departamento,municipio,tamano,es_demo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,true) RETURNING id`, [p.nit, p.razon_social, p.fecha_constitucion,
      p.actividad_economica, p.departamento, p.municipio, p.tamano])).rows[0].id;
    const { rowCount } = await ctx.db.query(`SELECT 1 FROM escudo.proveedor_emergencia
      WHERE emergencia_id=$1 AND proveedor_id=$2`, [p.emergencia_id, id]);
    requireRule(!rowCount, "PROVEEDOR_YA_INSCRITO", "El proveedor ya está inscrito en la emergencia.", 409);
    const late = new Date(e.hoy).getTime() - new Date(e.fecha_inicio).getTime() > latePolicy.dias_tardia * 86400000;
    const evidence = { es_demo: true, cupo_solicitado: p.cupo_solicitado, inscripcion_tardia: late,
      usuario_registro: ctx.user.id, politica: latePolicy };
    const { rows: [row] } = await ctx.db.query(`INSERT INTO escudo.proveedor_emergencia (proveedor_id,emergencia_id,
      fecha_inscripcion,estado_validacion,existencia_legal,rut_validado,inhabilidad_confirmada,
      beneficiarios_finales_verificados,cupo_autorizado,evidencia_validacion,origen_validacion)
      VALUES ($1,$2,$3,'PENDIENTE',false,false,false,false,0,$4,'SIMULADA') RETURNING *`,
    [id, p.emergencia_id, e.hoy, evidence]);
    await record(ctx, p.emergencia_id, "PROVEEDOR_INSCRITO", "proveedor_emergencia", row.id, null, row,
      p.justificacion, { proveedor_id: id, resultado_final: "PENDIENTE", version_politica: enginePolicy });
    return { inscripcion: row, proveedor_id: id };
  });
}

export const supplierReview = command.extend({
  proveedor_id: uuid, rut_validado: z.boolean(), beneficiarios_finales_verificados: z.boolean(),
  cupo_autorizado: positiveAmount,
});
// La señal del modelo se calcula antes de abrir la transacción, sin bloqueos.
export async function prepareSupplier(run: { query: (s: string, v: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> },
  p: z.infer<typeof supplierReview>) {
  const { rows: [v] } = await run.query("SELECT nit,es_demo FROM escudo.proveedores WHERE id=$1", [p.proveedor_id]);
  return evaluateModels({ producto_id: "", codigo_producto: "", producto: "", unidad: "", municipio_id: "", cantidad: "0",
    precio_unitario: "0", proveedor_id: p.proveedor_id, nit: String(v?.nit ?? ""), perfil: null, demo: false });
}
export async function validateSupplier(ctx: Context, p: z.infer<typeof supplierReview>, models?: Models) {
  authorize(ctx, "REVISOR", "COORDINADOR");
  const signal = (models ?? await prepareSupplier(ctx.db, p)).proveedor;
  return write(ctx, p, "PROVEEDOR_VALIDACION", async () => {
    const { rows: [before] } = await ctx.db.query(`SELECT pe.*,v.nit FROM escudo.proveedor_emergencia pe
      JOIN escudo.proveedores v ON v.id=pe.proveedor_id
      WHERE pe.emergencia_id=$1 AND pe.proveedor_id=$2 AND v.es_demo FOR UPDATE OF pe`, [p.emergencia_id, p.proveedor_id]);
    requireRule(before, "PROVEEDOR_NO_ENCONTRADO", "Proveedor no inscrito.", 404);
    requireRule(before.estado_validacion === "PENDIENTE", "TRANSICION_INVALIDA", "La inscripción ya fue decidida.");
    requireRule(before.evidencia_validacion?.usuario_registro !== ctx.user.id, "CONTROL_DUAL",
      "Quien inscribe al proveedor no puede validarlo.", 403);
    const rues = consultRues(before.nit);
    const motivos = [
      rues.resultado === "NO_ENCONTRADA_SIMULADA" && "EXISTENCIA_NO_VERIFICADA",
      rues.resultado === "CANCELADA_SIMULADA" && "MATRICULA_CANCELADA",
      !p.rut_validado && "RUT_NO_VALIDADO", !p.beneficiarios_finales_verificados && "BENEFICIARIOS_NO_VERIFICADOS",
    ].filter(Boolean) as string[];
    const inhabilitado = rues.resultado === "INHABILITADA_SIMULADA";
    requireRule(inhabilitado || !motivos.length, "PROVEEDOR_NO_VALIDABLE", "Faltan verificaciones obligatorias.", 409, { motivos, rues });
    const late = Boolean(before.evidencia_validacion?.inscripcion_tardia);
    // Sin historial suficiente según el Modelo 2 (HISTORIAL_INSUFICIENTE): prudencia, no sospecha.
    const noHistory = signal.estado === "INSUFICIENTE" && signal.senales.includes("HISTORIAL_INSUFICIENTE");
    const reasons = [late && "INSCRIPCION_TARDIA", noHistory && "HISTORIAL_INSUFICIENTE"].filter(Boolean) as string[];
    const reduced = reasons.length > 0;
    const limit = reduced ? cap(p.cupo_autorizado, quotaPolicy.porcentaje_cupo_inicial) : new D(p.cupo_autorizado);
    const evidence = { ...before.evidencia_validacion, rues, modelo: signal, validado_por: ctx.user.id,
      cupo_solicitado_validacion: p.cupo_autorizado, cupo_reducido: reduced, motivos_cupo_reducido: reasons,
      cupo_objetivo: p.cupo_autorizado, politica_cupo: quotaPolicy, incrementos_cupo: [] };
    const { rows: [after] } = await ctx.db.query(`UPDATE escudo.proveedor_emergencia SET estado_validacion=$3,
      existencia_legal=$4,rut_validado=$5,beneficiarios_finales_verificados=$6,inhabilidad_confirmada=$7,
      cupo_autorizado=$8,evidencia_validacion=$9 WHERE emergencia_id=$1 AND proveedor_id=$2 RETURNING *`,
    [p.emergencia_id, p.proveedor_id, inhabilitado ? "INHABILITADO" : "VALIDADO", rues.resultado === "ACTIVA_SIMULADA" || inhabilitado,
      p.rut_validado, p.beneficiarios_finales_verificados, inhabilitado, inhabilitado ? "0" : money(limit), evidence]);
    // Un proveedor atípico no se bloquea: queda una alerta y sus solicitudes pasarán a revisión.
    if (!inhabilitado && signal.estado !== "NORMAL") await ctx.db.query(`INSERT INTO escudo.alertas
      (emergencia_id,tipo,severidad,estado,descripcion,evidencia,version_modelo,version_politica)
      VALUES ($1,$2,$3,'ABIERTA',$4,$5,$6,$7)`, [p.emergencia_id,
      signal.estado === "ATIPICO" ? "PROVEEDOR_ATIPICO" : signal.estado === "INSUFICIENTE" ? "EVIDENCIA_INSUFICIENTE" : "MODELO_NO_DISPONIBLE",
      signal.efecto === "REVISION" ? "ALTA" : "BAJA", "Señal del modelo en la validación del proveedor",
      { es_demo: true, proveedor_id: p.proveedor_id, modelo: signal, requiere_revision: false }, `${signal.modelo}@${signal.version ?? "n/d"}`, enginePolicy]);
    const fields = { proveedor_id: p.proveedor_id, resultado_inicial: "PENDIENTE", resultado_final: after.estado_validacion,
      motivo: reduced ? `CUPO_REDUCIDO_${reasons.join("_Y_")}` : null, monto: after.cupo_autorizado, version_politica: enginePolicy,
      version_modelo: `${signal.modelo}@${signal.version ?? "n/d"}:${signal.origen}` };
    await record(ctx, p.emergencia_id, "MODELO_EVALUADO", "proveedor_emergencia", after.id, null, { modelo: signal },
      p.justificacion, fields);
    await record(ctx, p.emergencia_id, inhabilitado ? "PROVEEDOR_INHABILITADO" : "PROVEEDOR_VALIDADO", "proveedor_emergencia",
      after.id, before, after, p.justificacion, fields);
    return { inscripcion: after, rues, modelo: signal, cupo_reducido: reduced, motivos_cupo_reducido: reasons,
      cupo_objetivo: money(p.cupo_autorizado) };
  }, ["REVISOR", "COORDINADOR"]);
}
