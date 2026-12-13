import Decimal from "decimal.js";
import type { PoolClient } from "pg";
import { demoCode, emergencyId } from "./demo-ids";
import { SetupError } from "../scripts/db";

const tables = [
  "emergencias", "actores", "usuarios", "aportes", "rubros", "movimientos_presupuestales",
  "proveedores", "proveedor_emergencia", "productos", "municipios", "necesidades", "solicitudes",
  "asignaciones", "facturas", "recibidos", "pagos", "alertas", "revisiones", "politicas", "auditoria",
  "outbox", "schema_migrations",
];

function check(condition: boolean, label: string) {
  if (!condition) throw new SetupError(`Falló la verificación de ${label}.`);
}

// Comprueba también las FK compuestas con columnas opcionales (MATCH SIMPLE).
async function checkReferences(client: PoolClient) {
  const { rows } = await client.query(`
    SELECT format('SELECT 1 FROM escudo.%I c WHERE %s AND NOT EXISTS
            (SELECT 1 FROM escudo.%I p WHERE %s)', child.relname,
            string_agg(format('c.%I IS NOT NULL', ca.attname), ' AND '), parent.relname,
            string_agg(format('c.%I = p.%I', ca.attname, pa.attname), ' AND ')) AS orphan
    FROM pg_constraint fk
    JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_class parent ON parent.oid = fk.confrelid
    CROSS JOIN LATERAL unnest(fk.conkey, fk.confkey) k(a,b)
    JOIN pg_attribute ca ON ca.attrelid = child.oid AND ca.attnum = k.a
    JOIN pg_attribute pa ON pa.attrelid = parent.oid AND pa.attnum = k.b
    WHERE fk.contype = 'f' AND fk.connamespace = 'escudo'::regnamespace
    GROUP BY fk.oid, child.relname, parent.relname`);
  check(rows.length > 0, "claves foráneas");
  const union = rows.map(row => row.orphan).join(" UNION ALL ");
  const orphans = await client.query(`SELECT EXISTS (${union}) AS detected`);
  check(!orphans.rows[0].detected, "referencias huérfanas");
}

export async function verifyDemo(client: PoolClient) {
  await client.query("SET LOCAL search_path = escudo, pg_temp");
  const catalog = await client.query(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'escudo' AND table_type = 'BASE TABLE'`);
  const names = new Set(catalog.rows.map(row => row.table_name));
  for (const table of tables) check(names.has(table), `tabla ${table}`);
  const counts = await client.query(tables.map(name =>
    `SELECT '${name}' AS tabla, count(*)::int AS registros FROM escudo.${name}`
  ).join(" UNION ALL "));

  const summary = await client.query(`
    SELECT v.presupuesto_total, v.asignado_acumulado, v.saldo_global, v.reserva,
           v.disponible_operativo, v.pagado, v.comprometido_pendiente
    FROM v_presupuesto_emergencia v JOIN emergencias e ON e.id = v.emergencia_id
    WHERE e.id = $1 AND e.codigo = $2 AND e.es_demo`, [emergencyId, demoCode]);
  check(summary.rowCount === 1, "emergencia sintética");
  const totals = summary.rows[0];
  const expected = {
    presupuesto_total: "1000000000", asignado_acumulado: "720000000", saldo_global: "280000000",
    reserva: "50000000", disponible_operativo: "230000000", pagado: "600000000",
    comprometido_pendiente: "120000000",
  };
  for (const [field, value] of Object.entries(expected)) check(new Decimal(totals[field]).eq(value), field);

  const budgets = await client.query(`SELECT codigo, tope, asignado_acumulado, saldo, es_reserva
    FROM v_presupuesto_rubros WHERE emergencia_id = $1 ORDER BY porcentaje_maximo DESC, codigo`, [emergencyId]);
  const targets = [
    ["AGUA", "300000000", "280000000"], ["ALBERGUE", "250000000", "190000000"],
    ["SALUD", "200000000", "130000000"], ["ALIMENTACION", "150000000", "80000000"],
    ["LOGISTICA", "50000000", "40000000"], ["RESERVA", "50000000", "0"],
  ];
  for (const [code, limit, used] of targets) {
    const row = budgets.rows.find(item => item.codigo === code);
    check(row && row.es_reserva === (code === "RESERVA") && new Decimal(row.tope).eq(limit) &&
      new Decimal(row.asignado_acumulado).eq(used) && new Decimal(row.saldo).eq(new Decimal(limit).minus(used)), code);
  }
  await checkReferences(client);
  const checks = await client.query(`
    WITH facturado AS (
      SELECT asignacion_id, sum(monto_total) AS total, sum(cantidad) AS unidades
      FROM facturas WHERE estado IN ('VALIDADA','PENDIENTE') GROUP BY asignacion_id
    ), entregas AS (
      SELECT factura_id, sum(cantidad_recibida) AS cantidad
      FROM recibidos WHERE estado = 'VALIDADO' GROUP BY factura_id
    ), desembolsos AS (
      SELECT factura_id, sum(monto) AS total, bool_and(es_simulado) AS simulado
      FROM pagos WHERE estado = 'CONFIRMADO' GROUP BY factura_id
    )
    SELECT
      (SELECT count(DISTINCT actor_id) = 5 AND count(*) = 5 FROM aportes
       WHERE emergencia_id = $1 AND estado = 'HABILITADO') AS actores,
      (SELECT count(*) = 20 AND bool_and(p.es_demo AND pe.origen_validacion = 'SIMULADA')
       FROM proveedor_emergencia pe JOIN proveedores p ON p.id = pe.proveedor_id
       WHERE emergencia_id = $1) AS proveedores,
      (SELECT count(*) = 6 AND sum(porcentaje_maximo) = 100 FROM rubros
       WHERE emergencia_id = $1 AND activo) AS porcentajes,
      (SELECT count(*) = 40 FROM necesidades WHERE emergencia_id = $1 AND es_demo) AS necesidades,
      (SELECT count(*) = 30 AND count(*) FILTER (WHERE estado = 'ASIGNADA') = 5
        AND count(*) FILTER (WHERE estado IN ('PENDIENTE','BLOQUEADA','REVISION')) = 25
        FROM solicitudes WHERE emergencia_id = $1 AND es_demo) AS solicitudes,
      (SELECT count(*) = 5 FROM asignaciones WHERE emergencia_id = $1) AS asignaciones,
      (SELECT count(*) = 5 FROM facturas WHERE emergencia_id = $1 AND estado = 'VALIDADA') AS facturas,
      (SELECT count(*) = 4 FROM recibidos r JOIN facturas f ON f.id = r.factura_id
       WHERE f.emergencia_id = $1 AND r.estado = 'VALIDADO') AS recibidos,
      (SELECT count(*) = 3 FROM pagos p JOIN facturas f ON f.id = p.factura_id
       WHERE f.emergencia_id = $1 AND p.estado = 'CONFIRMADO' AND p.es_simulado) AS pagos,
      (SELECT count(*) = 10 FROM alertas WHERE emergencia_id = $1) AS alertas,
      NOT EXISTS (SELECT 1 FROM solicitudes s LEFT JOIN asignaciones a ON a.solicitud_id = s.id
        WHERE s.emergencia_id = $1 AND ((s.estado = 'ASIGNADA') <> (a.id IS NOT NULL)
          OR a.monto_aprobado > s.monto_total)) AS estado_asignacion,
      NOT EXISTS (SELECT 1 FROM v_cupo_proveedores WHERE emergencia_id = $1
        AND (cupo_disponible < 0 OR (asignado_acumulado > 0 AND estado_validacion <> 'VALIDADO'))) AS cupos,
      NOT EXISTS (SELECT 1 FROM asignaciones a JOIN solicitudes s ON s.id = a.solicitud_id
        JOIN facturado f ON f.asignacion_id = a.id WHERE a.emergencia_id = $1
        AND (f.total > a.monto_aprobado - a.monto_cancelado OR f.unidades > s.cantidad)) AS facturacion,
      NOT EXISTS (SELECT 1 FROM facturas f LEFT JOIN entregas r ON r.factura_id = f.id
        LEFT JOIN desembolsos p ON p.factura_id = f.id WHERE f.emergencia_id = $1 AND
        (r.cantidad > f.cantidad OR p.total > f.monto_total OR NOT p.simulado
         OR (p.total > 0 AND f.estado <> 'VALIDADA')
         OR p.total > round(coalesce(r.cantidad, 0) * f.precio_unitario, 2))) AS conciliacion,
      (SELECT count(cufe) = count(DISTINCT cufe) AND count(*) = count(DISTINCT hash_sha256)
       FROM facturas) AS duplicados`, [emergencyId]);
  for (const [label, ok] of Object.entries(checks.rows[0])) check(ok === true, label);
  return { counts: counts.rows, budgets: budgets.rows, totals };
}
