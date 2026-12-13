import { z } from "zod";
import { D, money, positive, requireRule, uuid, type Context } from "./base";
import { record } from "./auditoria";
import { snapshot } from "./presupuesto";

export const municipality = z.string().regex(/^(?:\d{5}|D\d{4})$/);
export const restrictions = z.strictObject({
  es_demo: z.literal(true).optional(), rubro_id: uuid.optional(), municipio_id: municipality.optional(),
});
type Destination = z.infer<typeof restrictions>;
type Source = {
  id:string; neto:string; comprometido:string; restricciones_financiacion:unknown;
};
type Budget = Awaited<ReturnType<typeof snapshot>>;

export async function validateDestination(ctx: Context, id: string, dest: Destination) {
  const { rows: [row] } = await ctx.db.query(`SELECT
    ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM escudo.rubros
      WHERE emergencia_id=$1 AND id=$2 AND activo AND NOT es_reserva)) AND
    ($3::text IS NULL OR EXISTS (SELECT 1 FROM escudo.municipios WHERE codigo_divipola=$3 AND es_demo)) AS valido`,
  [id,dest.rubro_id,dest.municipio_id]);
  requireRule(row.valido, "RESTRICCION_FINANCIACION", "Destino restringido no disponible.", 422);
}

export async function funding(ctx: Context, id: string, actor: string, dest: Destination) {
  const { rows: [balance] } = await ctx.db.query(`SELECT saldo,asignado_acumulado FROM escudo.v_saldo_actores
    WHERE emergencia_id=$1 AND actor_id=$2`, [id,actor]);
  const { rows } = await ctx.db.query<Source>(`SELECT id,neto,comprometido,restricciones_financiacion
    FROM escudo.v_financiacion WHERE emergencia_id=$1 AND actor_id=$2
    ORDER BY ((restricciones_financiacion ? 'rubro_id')::int +
              (restricciones_financiacion ? 'municipio_id')::int) DESC, fecha,id`, [id,actor]);
  const eligible: { aporte_id:string; disponible:string }[] = [];
  const saldo = new D(balance?.saldo ?? 0);
  let used = new D(0), total = new D(0);
  let frozen = false, excluded = false;
  for (const source of rows) {
    used = used.plus(source.comprometido);
    const available = new D(source.neto).minus(source.comprometido);
    if (available.lt(0)) frozen = true;
    if (!available.gt(0)) continue;
    const policy = restrictions.safeParse(source.restricciones_financiacion);
    if (!policy.success || (policy.data.rubro_id && policy.data.rubro_id !== dest.rubro_id) ||
        (policy.data.municipio_id && policy.data.municipio_id !== dest.municipio_id)) {
      excluded = true;
      continue;
    }
    total = total.plus(available);
    eligible.push({ aporte_id: source.id, disponible: money(available) });
  }
  if (!used.eq(balance?.asignado_acumulado ?? 0)) frozen = true;
  return { saldo, frozen, excluded, eligible, limit: frozen ? new D(0) : positive(D.min(total,saldo)) };
}

export function distribute(sources: {aporte_id:string; disponible:string}[], amount: string) {
  let remaining = new D(amount);
  const parts = [];
  for (const source of sources) {
    if (remaining.isZero()) break;
    const applied = D.min(remaining,source.disponible);
    parts.push({ aporte_id: source.aporte_id, monto: money(applied) });
    remaining = remaining.minus(applied);
  }
  requireRule(remaining.isZero(),"RESTRICCION_FINANCIACION","No hay respaldo suficiente.");
  return parts;
}

export async function earmarks(ctx: Context, id: string) {
  const { rows } = await ctx.db.query<Source>(`SELECT restricciones_financiacion,neto
    FROM escudo.v_financiacion WHERE emergencia_id=$1 AND neto>0`, [id]);
  const totals = new Map<string, InstanceType<typeof D>>();
  for (const row of rows) {
    const policy = restrictions.safeParse(row.restricciones_financiacion);
    if (!policy.success) return null;
    const item = policy.data.rubro_id;
    if (item) totals.set(item,(totals.get(item) ?? new D(0)).plus(row.neto));
  }
  return totals;
}

export type Shortfall = { tipo:string; entidad_id:string; deficit:string };
export async function problems(ctx: Context, budget: Budget) {
  const id = budget.presupuesto.emergencia_id;
  const issues: Shortfall[] = [];
  const add = (tipo:string, entidad_id:string, value:string) => {
    if (new D(value).gt(0)) issues.push({ tipo, entidad_id, deficit:money(value) });
  };
  add("DEFICIT_GLOBAL",id,budget.presupuesto.deficit_global);
  const committed = await earmarks(ctx,id);
  for (const item of budget.rubros) {
    add("RUBRO_EXCEDIDO",item.rubro_id,item.deficit);
    add("PISO_INCUMPLIDO",item.rubro_id,money(new D(item.piso_minimo).minus(item.tope)));
    add("DESTINO_INSUFICIENTE",item.rubro_id,money((committed?.get(item.rubro_id) ?? new D(0)).minus(item.tope)));
  }
  const { rows } = await ctx.db.query<Shortfall>(`
    SELECT 'DEFICIT_ACTOR' AS tipo,actor_id AS entidad_id,-saldo AS deficit FROM escudo.v_saldo_actores
    WHERE emergencia_id=$1 AND saldo<0 UNION ALL
    SELECT 'DEFICIT_APORTE',id,comprometido-neto FROM escudo.v_financiacion
    WHERE emergencia_id=$1 AND comprometido>neto`, [id]);
  return [...issues,...rows];
}

export function worsens(before:Shortfall[], after:Shortfall[]) {
  return after.some(next => {
    const prior = before.find(p => p.tipo === next.tipo && p.entidad_id === next.entidad_id);
    return new D(next.deficit).gt(prior?.deficit ?? 0);
  });
}

export async function reconcile(ctx: Context, id:string, issues:Shortfall[], justification:string) {
  const { rows: open } = await ctx.db.query(`SELECT id,tipo,evidencia FROM escudo.alertas
    WHERE emergencia_id=$1 AND estado<>'CERRADA' AND evidencia->>'origen'='MOTOR_B'`,[id]);
  const same = (a: {tipo:string; evidencia:{entidad_id:string}}, b:Shortfall) =>
    a.tipo === b.tipo && a.evidencia.entidad_id === b.entidad_id;
  for (const alert of open) {
    if (issues.some(i => same(alert,i))) continue;
    await ctx.db.query("UPDATE escudo.alertas SET estado='CERRADA' WHERE id=$1",[alert.id]);
    await record(ctx,id,"DEFICIT_RESUELTO","alertas",alert.id,alert.evidencia,{ estado:"CERRADA" },justification);
  }
  for (const issue of issues) {
    const current = open.find(a => same(a,issue));
    if (current && new D(current.evidencia.deficit).eq(issue.deficit)) continue;
    const evidence = { origen:"MOTOR_B", es_demo:true, ...issue };
    const alertId = current?.id ?? (await ctx.db.query(`INSERT INTO escudo.alertas
      (emergencia_id,tipo,severidad,estado,descripcion,evidencia)
      VALUES ($1,$2,'ALTA','ABIERTA','Déficit o destino sin cobertura',$3) RETURNING id`,
    [id,issue.tipo,evidence])).rows[0].id;
    if (current) await ctx.db.query("UPDATE escudo.alertas SET evidencia=$2 WHERE id=$1",[alertId,evidence]);
    await record(ctx,id,issue.tipo,"alertas",alertId,current?.evidencia ?? null,evidence,justification,evidence);
  }
}
