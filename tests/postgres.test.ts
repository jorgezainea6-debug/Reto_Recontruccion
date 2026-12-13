import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Pool, PoolClient } from "pg";
import { assertDevelopment, developmentTarget } from "../scripts/db";
import { createPool } from "../src/server/db/postgres";
import { demoId as id, emergencyId } from "../database/demo-ids";
import { seedDemo } from "../database/demo";
import { verifyDemo } from "../database/verify";
import duplicate from "../database/fixtures/cufe-duplicado.json";

vi.mock("server-only", () => ({}));

// Solo una base local de pruebas, preparada con migrate y seed. Cada caso se revierte.
const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("PostgreSQL aislado", () => {
  let pool: Pool;
  let client: PoolClient;

  beforeAll(() => {
    if (!url || developmentTarget(url) !== "local" || new URL(url).pathname !== "/escudo_test") {
      throw new Error("Las pruebas requieren escudo_test en loopback.");
    }
    pool = createPool(url, 1);
  });
  beforeEach(async () => {
    client = await pool.connect();
    await client.query("BEGIN");
    await assertDevelopment(client, "local");
    await client.query("SET LOCAL search_path = escudo, pg_temp");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    try {
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });
  afterAll(async () => { await pool?.end(); });

  it("verifica los totales y las FK de la demo", async () => {
    expect((await verifyDemo(client)).budgets).toHaveLength(6);
  });
  it("no restablece operaciones que cambiaron tras la carga", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    await client.query("UPDATE solicitudes SET estado = 'CANCELADA' WHERE id = $1", [id("solicitud", 20)]);
    expect(await seedDemo(client)).toBe(false);
    const result = await client.query("SELECT estado FROM solicitudes WHERE id = $1", [id("solicitud", 20)]);
    expect(result.rows[0].estado).toBe("CANCELADA");
  });
  it("exige la habilitación explícita del seed", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    await expect(seedDemo(client)).rejects.toThrow();
  });
  it("rechaza un rubro de otra emergencia incluso sin necesidad", async () => {
    const other = await client.query(`INSERT INTO emergencias (codigo,nombre,tipo,descripcion,fecha_inicio,estado)
      VALUES ('OTRA','Prueba','SIMULADA','Prueba',current_date,'ACTIVA') RETURNING id`);
    const rubro = await client.query(`INSERT INTO rubros (emergencia_id,codigo,nombre,porcentaje_maximo)
      VALUES ($1,'OTRO','Prueba',20) RETURNING id`, [other.rows[0].id]);
    await expect(client.query("UPDATE solicitudes SET rubro_id=$1, necesidad_id=NULL WHERE id=$2",
      [rubro.rows[0].id, id("solicitud", 20)])).rejects.toMatchObject({ code: "23503" });
  });
  it.each([
    ["necesidad incompatible", "UPDATE solicitudes SET necesidad_id=$1 WHERE id=$2",
      [id("necesidad", 1), id("solicitud")], "23503"],
    ["inscripción pendiente", "UPDATE solicitudes SET proveedor_id=$1 WHERE id=$2",
      [id("proveedor", 17), id("solicitud", 17)], "23514"],
    ["proveedor ajeno a la factura", "UPDATE facturas SET proveedor_id=$1 WHERE id=$2",
      [id("proveedor", 1), id("factura")], "23503"],
    ["asignación ajena al recibido", "UPDATE recibidos SET asignacion_id=$1 WHERE id=$2",
      [id("asignacion", 2), id("recibido")], "23503"],
    ["exceso de cancelación", "UPDATE asignaciones SET monto_cancelado=monto_aprobado+1 WHERE id=$1",
      [id("asignacion")], "23514"],
    ["CUFE duplicado", "UPDATE facturas SET cufe=$1 WHERE id=$2",
      [duplicate[1].cufe, id("factura", 1)], "23505"],
    ["hash inválido", "UPDATE facturas SET hash_sha256='XYZ' WHERE id=$1", [id("factura")], "23514"],
    ["hash repetido", "UPDATE facturas SET hash_sha256=(SELECT hash_sha256 FROM facturas WHERE id=$1) WHERE id=$2",
      [id("factura"), id("factura", 1)], "23505"],
    ["edición de auditoría", "UPDATE auditoria SET accion='OTRA' WHERE emergencia_id=$1", [emergencyId], "55000"],
  ] as const)("rechaza %s", async (_, sql, args, code) => {
    await expect(client.query(sql, [...args])).rejects.toMatchObject({ code });
  });
  it("normaliza el número de factura por proveedor", async () => {
    await expect(client.query(`INSERT INTO facturas (asignacion_id, emergencia_id, solicitud_id,
      proveedor_id, numero, hash_sha256, fecha_factura, cantidad, precio_unitario, monto_total,
      estado, validacion_dian, referencia_soporte)
      SELECT asignacion_id, emergencia_id, solicitud_id, proveedor_id, ' demo 001 ', repeat('a',64),
      fecha_factura, 1, 1, 1, estado, validacion_dian, 'prueba' FROM facturas WHERE id=$1`,
    [id("factura")])).rejects.toMatchObject({ code: "23505" });
  });
  it("detecta pagos sin cantidad recibida suficiente", async () => {
    await client.query("UPDATE recibidos SET cantidad_recibida=1 WHERE id=$1", [id("recibido")]);
    await expect(verifyDemo(client)).rejects.toThrow("conciliacion");
  });
  it("no multiplica importes al fraccionar recibidos y pagos", async () => {
    await client.query("UPDATE pagos SET monto=monto/2 WHERE id=$1", [id("pago")]);
    await client.query(`INSERT INTO pagos (factura_id,monto,fecha_pago,estado,referencia)
      SELECT factura_id,monto,fecha_pago,estado,'OTRO' FROM pagos WHERE id=$1`, [id("pago")]);
    await client.query("UPDATE recibidos SET cantidad_recibida=cantidad_recibida/2 WHERE id=$1", [id("recibido")]);
    await client.query(`INSERT INTO recibidos (asignacion_id,factura_id,numero_constancia,cantidad_recibida,
      fecha_recibido,usuario_receptor_id,referencia_soporte,estado)
      SELECT asignacion_id,factura_id,'OTRO',cantidad_recibida,fecha_recibido,usuario_receptor_id,
      referencia_soporte,estado FROM recibidos WHERE id=$1`, [id("recibido")]);
    const { rows } = await client.query("SELECT * FROM v_presupuesto_emergencia WHERE emergencia_id=$1", [emergencyId]);
    expect(rows[0]).toMatchObject({ pagado: "600000000.00", asignado_acumulado: "720000000.00" });
  });
});
