import { z } from "zod";
import { authorize, emergency, money, scope, type Context } from "./base";

/*
 * Adenda 5: indicadores de impacto monetario calculados con consultas transaccionales (instantánea REPEATABLE READ
 * de solo lectura del endpoint GET). Reglas:
 * - Se cuenta por solicitud u obligación única, nunca por evento: una operación con varias alertas cuenta una vez y
 *   los reintentos de una misma compra, factura o pago bloqueado no se suman.
 * - Asignado, facturado y pagado son columnas distintas.
 * - Bloqueado NO es ahorro. El ahorro solo se reporta con evidencia verificable (criterio de Persona 2,
 *   docs/impacto_monetario.md) y lo recuperado se informa como NO_DISPONIBLE: no existe un proceso de recuperación.
 * - Sin datos personales: solo montos, conteos e identificadores internos de evidencia.
 */
export const impactQuery = scope;

const sql = `
WITH a AS (
  SELECT a.id,a.solicitud_id,a.monto_aprobado-a.monto_cancelado AS asignado,
    coalesce(pe.estado_validacion='VALIDADO' AND NOT pe.inhabilidad_confirmada,false) AS proveedor_validado,
    coalesce(r.activo AND NOT r.es_reserva,false) AS rubro_aprobado
  FROM escudo.asignaciones a JOIN escudo.solicitudes s ON s.id=a.solicitud_id
  LEFT JOIN escudo.proveedor_emergencia pe ON pe.emergencia_id=a.emergencia_id AND pe.proveedor_id=a.proveedor_id
  LEFT JOIN escudo.rubros r ON r.id=s.rubro_id
  WHERE a.emergencia_id=$1 AND s.es_demo AND a.estado<>'CANCELADA'
), f AS (
  SELECT f.id,f.asignacion_id,f.estado,f.monto_total,
    least(least(coalesce(rv.recibida,0),f.cantidad)*f.precio_unitario,f.monto_total) AS recibido_valorizado,
    coalesce(p.pagado,0) AS pagado,coalesce(p.pagado_con_controles,0) AS pagado_con_controles
  FROM escudo.facturas f
  LEFT JOIN (SELECT factura_id,sum(cantidad_recibida) AS recibida FROM escudo.recibidos
    WHERE estado='VALIDADO' GROUP BY factura_id) rv ON rv.factura_id=f.id
  LEFT JOIN (SELECT factura_id,sum(monto) AS pagado,
      sum(monto) FILTER (WHERE evidencia ? 'disponible_pago') AS pagado_con_controles
    FROM escudo.pagos WHERE estado='CONFIRMADO' GROUP BY factura_id) p ON p.factura_id=f.id
  WHERE f.asignacion_id IN (SELECT id FROM a)
), s AS (
  SELECT s.id,s.estado,s.monto_total,s.cantidad,s.precio_unitario,s.resultado_evaluacion AS ev,
    concat_ws('|',s.actor_id,s.proveedor_id,s.producto_id,s.rubro_id,s.municipio_id,s.cantidad,s.precio_unitario) AS compra
  FROM escudo.solicitudes s WHERE s.emergencia_id=$1 AND s.es_demo
), i AS (
  SELECT b.id,b.entrada AS e,b.resultado AS r,
    CASE WHEN b.entrada ? 'cufe' THEN 'FACTURA'
      WHEN b.entrada ? 'factura_id' AND b.entrada ? 'monto' AND NOT b.entrada ? 'decision' THEN 'PAGO'
      WHEN b.entrada ? 'precio_unitario' AND b.entrada ? 'actor_id' AND NOT b.entrada ? 'factura_id' THEN 'SOLICITUD'
      ELSE 'OTRO' END AS tipo
  FROM escudo.intentos_bloqueados b WHERE b.emergencia_id=$1
), bloqueos AS (
  -- Una compra bloqueada cuenta una vez aunque se reintente (con o sin fila de solicitud).
  SELECT 'SOLICITUD:'||compra AS clave,max(monto_total) AS valor FROM s WHERE estado IN ('BLOQUEADA','RECHAZADA') GROUP BY compra
  UNION ALL
  SELECT 'SOLICITUD:'||concat_ws('|',e->>'actor_id',e->>'proveedor_id',e->>'producto_id',e->>'rubro_id',e->>'municipio_id',
      (e->>'cantidad')::numeric,(e->>'precio_unitario')::numeric),
    max(round((e->>'cantidad')::numeric*(e->>'precio_unitario')::numeric,2)) FROM i WHERE tipo='SOLICITUD' GROUP BY 1
  UNION ALL
  SELECT 'FACTURA:'||coalesce(r->>'hash_sha256',e->>'cufe'),max(round((e->>'cantidad')::numeric*(e->>'precio_unitario')::numeric,2))
    FROM i WHERE tipo='FACTURA' GROUP BY 1
  UNION ALL
  SELECT 'PAGO:'||(e->>'factura_id'),max((e->>'monto')::numeric) FROM i WHERE tipo='PAGO' GROUP BY 1
), bloqueos_unicos AS (SELECT clave,max(valor) AS valor FROM bloqueos GROUP BY clave
), ahorro AS (
  -- Doble facturación evitada: una vez por huella del documento.
  SELECT 'DOBLE_FACTURACION_EVITADA' AS tipo,min(id::text) AS evidencia,
    max(round((e->>'cantidad')::numeric*(e->>'precio_unitario')::numeric,2)) AS valor
  FROM i WHERE tipo='FACTURA' AND r->'motivos' ? 'FACTURA_DUPLICADA' GROUP BY coalesce(r->>'hash_sha256',e->>'cufe')
  UNION ALL
  -- Pago en exceso evitado: monto pedido menos disponible calculado; el mayor por factura.
  SELECT 'PAGO_EN_EXCESO_EVITADO',min(id::text),max(greatest((e->>'monto')::numeric-(r->'calculo'->>'disponible_pago')::numeric,0))
  FROM i WHERE tipo='PAGO' AND r->'motivos' ? 'MONTO_EXCEDE_DISPONIBLE' AND r->'calculo' ? 'disponible_pago'
  GROUP BY e->>'factura_id'
  UNION ALL
  -- Sobreprecio evitado: compra bloqueada o rechazada con señal RIESGO_ALTO o CRITICO; exceso sobre el LÍMITE
  -- superior (cota inferior), convertido a la unidad del producto cuando el modelo compara por otra unidad.
  SELECT 'SOBREPRECIO_EVITADO',min(id::text),max(greatest(round(cantidad*precio_unitario*(1-
      (ev->'modelos'->'precio'->>'limite_superior')::numeric/
      coalesce(nullif((ev->'modelos'->'precio'->>'precio_comparable')::numeric,0),precio_unitario)),2),0))
  FROM s WHERE estado IN ('BLOQUEADA','RECHAZADA') AND ev->'modelos'->'precio'->'senales' ?| array['RIESGO_ALTO','CRITICO']
    AND ev->'modelos'->'precio'->>'limite_superior' IS NOT NULL GROUP BY compra
)
SELECT
  (SELECT jsonb_build_object('valor',coalesce(sum(asignado),0),'n',count(*)) FROM a) AS asignado_vigente,
  (SELECT jsonb_build_object('valor',coalesce(sum(asignado),0),'n',count(*)) FROM a WHERE proveedor_validado) AS asignado_proveedor_validado,
  (SELECT jsonb_build_object('valor',coalesce(sum(asignado),0),'n',count(*)) FROM a WHERE rubro_aprobado) AS asignado_rubro_aprobado,
  (SELECT jsonb_build_object('valor',coalesce(sum(monto_total),0),'n',count(*)) FROM f WHERE estado='VALIDADA') AS facturado_validado,
  (SELECT jsonb_build_object('valor',coalesce(sum(least(monto_total,recibido_valorizado)),0),
    'n',count(*) FILTER (WHERE recibido_valorizado>0)) FROM f WHERE estado='VALIDADA') AS facturado_respaldado_recibido,
  (SELECT jsonb_build_object('valor',coalesce(sum(pagado),0),'n',count(DISTINCT asignacion_id) FILTER (WHERE pagado>0)) FROM f) AS pagado,
  (SELECT jsonb_build_object('valor',coalesce(sum(pagado_con_controles),0),
    'n',count(DISTINCT asignacion_id) FILTER (WHERE pagado_con_controles>0)) FROM f) AS pagado_con_controles,
  (SELECT jsonb_build_object('valor',coalesce(sum(monto_total),0),'n',count(*)) FROM s WHERE estado='ASIGNADA' AND (
    ev->'modelos'->'precio'->>'efecto'='AVISO' OR ev->'modelos'->'proveedor'->>'efecto'='AVISO'
    OR ev->>'riesgo_integral'='MEDIO'
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(ev->'hallazgos','[]')) h WHERE h->>'requiere_revision'='false'))) AS observado,
  (SELECT jsonb_build_object('valor',coalesce(sum(v),0),'n',count(*)) FROM (
    SELECT monto_total AS v FROM s WHERE estado='REVISION'
    UNION ALL
    SELECT f.monto_total-f.pagado FROM f WHERE f.estado IN ('PENDIENTE','VALIDADA') AND f.monto_total>f.pagado
      AND EXISTS (SELECT 1 FROM escudo.alertas l WHERE l.factura_id=f.id AND l.estado<>'CERRADA' AND l.bloquea_pago)
  ) x) AS retenido,
  (SELECT jsonb_build_object('valor',coalesce(sum(valor),0),'n',count(*)) FROM bloqueos_unicos) AS bloqueado,
  (SELECT jsonb_build_object('valor',coalesce(sum(valor),0),'n',count(*)) FROM ahorro WHERE valor>0) AS ahorrado,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo',tipo,'valor',valor,'evidencia',evidencia) ORDER BY tipo,evidencia),'[]')
    FROM ahorro WHERE valor>0) AS ahorro_detalle`;

type Row = Record<string, { valor: string | number; n: number }> & { ahorro_detalle: Array<{ tipo: string; valor: string | number; evidencia: string }> };

export async function getImpact(ctx: Context, p: z.infer<typeof impactQuery>) {
  authorize(ctx, "COORDINADOR", "REVISOR", "AUDITOR");
  await emergency(ctx, p.emergencia_id);
  const { rows: [r] } = await ctx.db.query<Row>(sql, [p.emergencia_id]);
  const pick = (k: string) => ({ valor: money(String(r[k].valor)), n: Number(r[k].n) });
  return {
    emergencia_id: p.emergencia_id, moneda: "COP", fuente: "POSTGRESQL_TRANSACCIONAL", unidad_conteo: "OBLIGACION_UNICA",
    asignado: { vigente: pick("asignado_vigente"), con_proveedor_validado: pick("asignado_proveedor_validado"),
      en_rubro_aprobado: pick("asignado_rubro_aprobado") },
    facturado: { validado: pick("facturado_validado"), respaldado_por_recibido_validado: pick("facturado_respaldado_recibido") },
    pagado: { total: pick("pagado"), con_controles_cumplidos: pick("pagado_con_controles"), simulado: true },
    control: { observado: pick("observado"), retenido: pick("retenido"), bloqueado: pick("bloqueado") },
    ahorro_efectivo: { ...pick("ahorrado"), criterio: "Solo con evidencia verificable; bloqueado no es ahorro.",
      detalle: r.ahorro_detalle.map(x => ({ tipo: x.tipo, valor: money(String(x.valor)), evidencia_id: x.evidencia })) },
    recuperado: { valor: null, n: 0, estado: "NO_DISPONIBLE",
      motivo: "No existe un proceso de recuperación de recursos registrado en el sistema." },
  };
}
