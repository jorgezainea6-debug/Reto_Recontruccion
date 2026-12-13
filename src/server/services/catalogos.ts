import { z } from "zod";
import { D, authorize, emergency, scope, type Context } from "./base";

// Lecturas de apoyo para la interfaz (Fase D). No escriben ni cambian reglas del motor.

export const sessionQuery = z.strictObject({});
// Usuario de la sesión firmada: la interfaz decide la navegación, pero cada endpoint vuelve a autorizar.
export async function whoAmI(ctx: Context) {
  const { rows: [u] } = await ctx.db.query(`SELECT u.id,u.rol,u.actor_id,a.nombre AS actor
    FROM escudo.usuarios u LEFT JOIN escudo.actores a ON a.id=u.actor_id WHERE u.id=$1`, [ctx.user.id]);
  return u;
}

export const catalogQuery = scope;
export async function getCatalogs(ctx: Context, { emergencia_id: id }: z.infer<typeof catalogQuery>) {
  await emergency(ctx, id);
  const products = (await ctx.db.query(`SELECT id,codigo,nombre,descripcion,unspsc,unidad_medida
    FROM escudo.productos WHERE activo ORDER BY codigo`)).rows;
  // Solo municipios con necesidades de la emergencia: los D0001… son demo sin homologación DIVIPOLA.
  const municipalities = (await ctx.db.query(`SELECT m.codigo_divipola,m.nombre,m.departamento,m.poblacion,m.ipm,
    m.fuente,m.anio_referencia,m.es_demo FROM escudo.municipios m
    WHERE EXISTS (SELECT 1 FROM escudo.necesidades n WHERE n.emergencia_id=$1 AND n.municipio_id=m.codigo_divipola)
    ORDER BY m.codigo_divipola`, [id])).rows;
  return { productos: products, municipios: municipalities };
}

/*
 * Equidad (D6). Una fila por solicitud única: los eventos repetidos no cuentan dos veces.
 * Diferencias entre grupos son descriptivas: no prueban discriminación (muestras pequeñas y datos sintéticos).
 */
export const equityQuery = scope.extend({ agrupar: z.enum(["departamento", "tamano", "municipio"]).default("tamano") });
type EquityRow = { grupo: string; inicial: string | null; final: string; presupuestal: string | null;
  revision_modelo: boolean; aprobada_humano: boolean; minutos_revision: string | null; origen: string | null; es_demo: boolean };

export async function getEquity(ctx: Context, { emergencia_id: id, agrupar }: z.infer<typeof equityQuery>) {
  authorize(ctx, "COORDINADOR", "REVISOR", "AUDITOR");
  await emergency(ctx, id);
  const group = { departamento: "v.departamento", tamano: "v.tamano", municipio: "s.municipio_id" }[agrupar];
  const { rows } = await ctx.db.query<EquityRow>(`
    SELECT ${group} AS grupo, s.resultado_evaluacion->>'estado' AS inicial, s.estado AS final,
      s.resultado_evaluacion->>'resultado_presupuestal' AS presupuestal,
      coalesce(EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(s.resultado_evaluacion->'hallazgos','[]'))
        h WHERE (h->>'requiere_revision')::boolean),false) AS revision_modelo,
      EXISTS (SELECT 1 FROM escudo.revisiones r WHERE r.solicitud_id=s.id AND r.decision='APROBAR') AS aprobada_humano,
      (SELECT round(extract(epoch FROM min(r.created_at)-s.created_at)/60,1)::text FROM escudo.revisiones r
        WHERE r.solicitud_id=s.id AND r.decision IN ('APROBAR','RECHAZAR')) AS minutos_revision,
      s.resultado_evaluacion->'modelos'->'precio'->>'origen' AS origen, s.es_demo
    FROM escudo.solicitudes s JOIN escudo.proveedores v ON v.id=s.proveedor_id
    WHERE s.emergencia_id=$1`, [id]);
  const pct = (n: number, d: number) => d ? new D(n).div(d).times(100).toDecimalPlaces(1).toFixed(1) : null;
  const groups = new Map<string, EquityRow[]>();
  for (const r of rows) groups.set(r.grupo ?? "SIN_DATO", [...(groups.get(r.grupo ?? "SIN_DATO") ?? []), r]);
  const median = (v: string[]) => {
    if (!v.length) return null;
    const s = v.map(x => new D(x)).sort((a, b) => a.cmp(b)), m = Math.floor(s.length / 2);
    return (s.length % 2 ? s[m] : s[m - 1].plus(s[m]).div(2)).toFixed(1);
  };
  const count = (rs: EquityRow[], f: (r: EquityRow) => boolean) => rs.filter(f).length;
  return {
    agrupacion: agrupar, solicitudes: rows.length,
    sinteticas: count(rows, r => r.es_demo),
    origen_modelos: Object.fromEntries([...new Set(rows.map(r => r.origen ?? "SIN_EVALUACION_REGISTRADA"))]
      .map(o => [o, count(rows, r => (r.origen ?? "SIN_EVALUACION_REGISTRADA") === o)])),
    grupos: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([grupo, rs]) => {
      const n = rs.length, times = rs.flatMap(r => r.minutos_revision ? [r.minutos_revision] : []);
      // Los modelos nunca bloquean: una decisión inicial BLOQUEADA siempre es presupuestal o documental.
      const blocked = count(rs, r => r.inicial === "BLOQUEADA" || (r.presupuestal !== null && r.presupuestal !== "CUMPLE"));
      const review = count(rs, r => r.inicial === "REVISION" || r.revision_modelo);
      const approved = count(rs, r => r.aprobada_humano), assigned = count(rs, r => r.final === "ASIGNADA");
      return { grupo, muestra: n, muestra_pequena: n < 30,
        decision_inicial: Object.fromEntries([...new Set(rs.map(r => r.inicial ?? "SIN_REGISTRO"))]
          .map(k => [k, count(rs, r => (r.inicial ?? "SIN_REGISTRO") === k)])),
        decision_final: Object.fromEntries([...new Set(rs.map(r => r.final))].map(k => [k, count(rs, r => r.final === k)])),
        bloqueo_presupuestal: blocked, revision_estadistica: review, aprobacion_humana: approved, asignadas: assigned,
        tasa_bloqueo_presupuestal: pct(blocked, n), tasa_revision_estadistica: pct(review, n),
        tasa_asignacion: pct(assigned, n), revisiones_resueltas: times.length,
        mediana_minutos_revision: median(times) };
    }),
    advertencias: [
      "Cada solicitud se cuenta una sola vez, sin importar cuántos eventos generó.",
      "El departamento y el tamaño de los proveedores del seed son ficticios.",
      "Una diferencia entre tasas no demuestra discriminación: revise tamaño de muestra, rubro y precio antes de concluir.",
    ],
  };
}
