import { z } from "zod";
import { demoId } from "../../../database/demo-ids";
import { D, money, positive, requireRule, scope, uuid, type Context } from "./base";
import { distribute, funding, municipality } from "./financiacion";
import { snapshot } from "./presupuesto";

const quantity = z.string().regex(/^-?(0|[1-9]\d{0,13})(\.\d{1,4})?$/).transform(v=>new D(v).toFixed(4));
const unit = z.string().regex(/^-?(0|[1-9]\d{0,15})(\.\d{1,4})?$/).transform(v=>new D(v).toFixed(4));
export const purchase = scope.extend({
  actor_id:uuid, proveedor_id:uuid, rubro_id:uuid, producto_id:uuid, municipio_id:municipality,
  necesidad_id:uuid.nullish().transform(v=>v ?? null), cantidad:quantity, precio_unitario:unit,
  autorizar_demo:z.boolean().default(false),
});
export type Purchase = z.infer<typeof purchase>;

export function finalDistribution(rubros: Array<{ activo: boolean; es_reserva: boolean; porcentaje_maximo: string }>) {
  const active = rubros.filter(r => r.activo);
  const sum = active.reduce((n, r) => n.plus(r.porcentaje_maximo), new D(0));
  return sum.eq(100) && active.filter(r => r.es_reserva).length === 1;
}

// El catálogo original no tiene es_demo. Solo estos UUID pertenecen al seed sintético.
const demoProducts = new Set(Array.from({length:10},(_,i)=>demoId("producto",i)));
export async function assess(ctx: Context, p: Purchase) {
  requireRule(ctx.user.rol !== "ACTOR" || ctx.user.actor_id === p.actor_id,
    "ACTOR_NO_AUTORIZADO","Solo puedes usar financiación propia.",403);
  const { db } = ctx;
  const { rows:[r] } = await db.query(`
    SELECT e.estado='ACTIVA' AS activa,
      EXISTS(SELECT 1 FROM escudo.actores WHERE id=$2 AND es_demo AND estado='ACTIVO') AS actor,
      EXISTS(SELECT 1 FROM escudo.aportes WHERE emergencia_id=$1 AND actor_id=$2) AS participa,
      EXISTS(SELECT 1 FROM escudo.productos WHERE id=$4 AND activo) AS producto,
      EXISTS(SELECT 1 FROM escudo.municipios WHERE codigo_divipola=$5 AND es_demo) AS municipio,
      ($6::uuid IS NULL OR EXISTS(SELECT 1 FROM escudo.necesidades WHERE id=$6 AND emergencia_id=$1
        AND municipio_id=$5 AND producto_id=$4 AND rubro_id=$7 AND es_demo)) AS necesidad,
      pe.inhabilidad_confirmada,pe.estado_validacion,pe.rut_validado,pe.existencia_legal,
      pe.beneficiarios_finales_verificados,c.cupo_disponible
    FROM escudo.emergencias e LEFT JOIN escudo.proveedores v ON v.id=$3 AND v.es_demo
    LEFT JOIN escudo.proveedor_emergencia pe ON pe.proveedor_id=v.id AND pe.emergencia_id=e.id
    LEFT JOIN escudo.v_cupo_proveedores c ON c.proveedor_id=v.id AND c.emergencia_id=e.id
    WHERE e.id=$1 AND e.es_demo`, [p.emergencia_id,p.actor_id,p.proveedor_id,p.producto_id,
    p.municipio_id,p.necesidad_id,p.rubro_id]);
  requireRule(r,"RELACION_INVALIDA","Emergencia no disponible.",404);
  const { presupuesto, rubros } = await snapshot(db,p.emergencia_id);
  const item = rubros.find(item=>item.rubro_id === p.rubro_id);
  const funds = await funding(ctx,p.emergencia_id,p.actor_id,p);
  const value = new D(p.cantidad).times(p.precio_unitario).toDecimalPlaces(2);
  const validValue = new D(p.cantidad).gt(0) && new D(p.precio_unitario).gt(0) &&
    value.gt(0) && value.lt("1000000000000000000");
  const global = new D(presupuesto.disponible_operativo);
  const supplier = positive(r.cupo_disponible ?? 0);
  const validated = Boolean(r.estado_validacion === "VALIDADO" && r.existencia_legal && r.rut_validado &&
    !r.inhabilidad_confirmada && r.beneficiarios_finales_verificados);
  const validLinks = Boolean(r.actor && r.producto && demoProducts.has(p.producto_id) && r.municipio &&
    r.necesidad && item?.activo && r.estado_validacion);
  const reasons: string[] = [];
  if (!validValue) reasons.push("MONTO_INVALIDO");
  // Adenda 1: se permiten configuraciones preliminares (suma < 100 %), pero no se habilitan operaciones
  // mientras la distribución final de rubros activos no sume exactamente 100 % con una única reserva.
  if (!finalDistribution(rubros)) reasons.push("DISTRIBUCION_INVALIDA");
  if (!r.activa) reasons.push("EMERGENCIA_INACTIVA");
  if (!r.actor || !r.participa) reasons.push("ACTOR_NO_AUTORIZADO");
  if (!validLinks) reasons.push("RELACION_INVALIDA");
  if (item?.es_reserva) reasons.push("RUBRO_CONTINGENCIA");
  if (item && !item.es_reserva && new D(item.saldo).lt(0)) reasons.push("RUBRO_EXCEDIDO");
  else if (item && !item.es_reserva && value.gt(item.disponible)) reasons.push("RUBRO_INSUFICIENTE");
  if (!validated) reasons.push("PROVEEDOR_NO_VALIDADO");
  if (r.inhabilidad_confirmada) reasons.push("PROVEEDOR_INHABILITADO");
  if (value.gt(global)) reasons.push("PRESUPUESTO_GLOBAL_INSUFICIENTE");
  if (value.gt(funds.saldo)) reasons.push("SALDO_ACTOR_INSUFICIENTE");
  if (value.gt(supplier)) reasons.push("CUPO_PROVEEDOR_INSUFICIENTE");
  if (funds.frozen || (funds.excluded && value.gt(funds.limit))) reasons.push("RESTRICCION_FINANCIACION");
  const limit = validLinks && validated && r.activa && r.participa
    ? D.min(global,item?.disponible ?? 0,funds.limit,supplier) : new D(0);
  const allowed = !reasons.length && process.env.DEMO_MODE === "true" && p.autorizar_demo;
  const result = {
    estado: reasons.length ? "BLOQUEADA" : allowed ? "ELEGIBLE" : "REVISION",
    resultado_presupuestal: reasons.length ? "BLOQUEADA" : "CUMPLE",
    controles_estadisticos:"NO_EVALUADOS", riesgo_integral:"NO_EVALUADO",
    excepcion_demo:allowed, motivos:reasons, monto_total:money(value), limite_efectivo:money(limit),
    disponible_operativo:money(global), saldo_rubro:item?.saldo ?? null,
    saldo_actor:money(funds.saldo), saldo_financiable:money(funds.limit), cupo_proveedor:money(supplier),
  };
  return { result, representable:validValue && validLinks && validated,
    parts: allowed ? distribute(funds.eligible,result.monto_total) : [] };
}
