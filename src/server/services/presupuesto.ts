import { D, cap, money, positive, emergency, type Context } from "./base";
import type { PoolClient } from "pg";

type Rubro = {
  rubro_id: string; codigo: string; nombre: string; es_reserva: boolean; activo: boolean;
  porcentaje_maximo: string; piso_minimo: string; asignado_acumulado: string; pagado: string;
};

export function projectRubro(row: Rubro, total: string, percentage = row.porcentaje_maximo) {
  const limit = row.activo ? cap(total, percentage) : new D(0);
  const balance = limit.minus(row.asignado_acumulado);
  const state = !row.activo ? "INACTIVO" : row.es_reserva ? "RESERVADO" :
    balance.lt(0) ? "EXCEDIDO" : balance.eq(0) ? "LLENO" : "ABIERTO";
  return {
    ...row, porcentaje_maximo: percentage, tope: money(limit),
    asignado_acumulado: money(row.asignado_acumulado), pagado: money(row.pagado),
    comprometido_pendiente: money(new D(row.asignado_acumulado).minus(row.pagado)),
    saldo: money(balance), deficit: money(positive(balance.neg())),
    disponible: state === "ABIERTO" ? money(balance) : "0.00", estado: state,
  };
}

// Las dos consultas comparten la instantánea de lectura o el bloqueo de la emergencia.
export async function snapshot(db: PoolClient, id: string) {
  const { rows: [e] } = await db.query(`
    SELECT emergencia_id,codigo,presupuesto_total,asignado_acumulado,pagado,comprometido_pendiente,saldo_global
    FROM escudo.v_presupuesto_emergencia WHERE emergencia_id=$1`, [id]);
  const { rows } = await db.query<Rubro>(`
    SELECT v.rubro_id,v.codigo,v.nombre,v.es_reserva,v.activo,v.porcentaje_maximo,
           r.piso_minimo,v.asignado_acumulado,v.pagado
    FROM escudo.v_presupuesto_rubros v JOIN escudo.rubros r ON r.id=v.rubro_id
    WHERE v.emergencia_id=$1 ORDER BY v.codigo`, [id]);
  const rubros = rows.map(row => projectRubro(row, e.presupuesto_total));
  const sum = (field: "tope"|"disponible"|"deficit"|"saldo", reserveOnly = false) =>
    rubros.reduce((v, r) => reserveOnly && !r.es_reserva ? v : v.plus(r[field]), new D(0));
  const reserve = positive(sum("saldo", true));
  const residual = positive(new D(e.presupuesto_total).minus(sum("tope")));
  const net = new D(e.saldo_global).minus(reserve).minus(residual);
  const available = positive(D.min(net, e.saldo_global, sum("disponible")));
  const presupuesto = {
    emergencia_id: id, codigo: e.codigo, moneda: "COP",
    presupuesto_total: money(e.presupuesto_total), asignado_acumulado: money(e.asignado_acumulado),
    pagado: money(e.pagado), comprometido_pendiente: money(e.comprometido_pendiente),
    saldo_global: money(e.saldo_global), saldo_operativo_neto: money(net), disponible_operativo: money(available),
    reserva_contingencia: money(reserve), deficit_global: money(positive(new D(e.saldo_global).neg())),
    deficit_por_rubro: money(sum("deficit")), saldo_no_distribuido: money(residual),
  };
  return { presupuesto, rubros };
}

export async function getPresupuesto(ctx: Context, { emergencia_id }: { emergencia_id: string }) {
  await emergency(ctx, emergencia_id);
  return (await snapshot(ctx.db, emergencia_id)).presupuesto;
}
