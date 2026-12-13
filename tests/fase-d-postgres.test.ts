import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import type { Pool, PoolClient } from "pg";
import { demoId as id, emergencyId as e } from "../database/demo-ids";
import { type Context } from "../src/server/services/base";
import { reserve } from "../src/server/services/asignaciones";
import { getCatalogs, getEquity, whoAmI } from "../src/server/services/catalogos";
import { reviewAlert, listAlerts } from "../src/server/services/revisiones";
import { snapshot } from "../src/server/services/presupuesto";
import { testPool, context, next, cmd, order, url } from "./budget-fixtures";
import { eventSalt, eventsTable, pseudonymize } from "../src/server/sync/sinks";
import { modelBase, ownVercelHost } from "../src/server/integrations/ml";

vi.mock("server-only", () => ({}));

describe("Fase D: tabla de ingesta de ClickHouse", () => {
  it("usa raw_eventos_outbox por defecto y solo acepta identificadores simples", () => {
    vi.stubEnv("CLICKHOUSE_TABLA_EVENTOS", "");
    expect(eventsTable()).toBe("raw_eventos_outbox");
    expect(eventsTable("eventos_prueba")).toBe("eventos_prueba");
    for (const bad of ["escudo.raw", "x; DROP TABLE y", "Mayus", "1tabla"]) expect(() => eventsTable(bad)).toThrow();
    vi.unstubAllEnvs();
  });

  it("P2-08: los identificadores de usuario salen como huellas HMAC con sal, nunca en claro", () => {
    const salt = "s".repeat(32), uuid = "296096df-24c8-523e-852e-ede9e17670e2";
    const out = pseudonymize({ usuario_id: uuid, monto: "10.00", validado_por: uuid, usuario_registro: null,
      valor_nuevo: { usuario_aprobador_id: uuid, estado: "VIGENTE" }, lista: [{ usuario_receptor_id: uuid }] }, salt) as Record<string, Record<string, unknown> & { usuario_huella: string }>;
    expect(JSON.stringify(out)).not.toContain(uuid);
    expect(out.usuario_huella).toMatch(/^[0-9a-f]{64}$/);
    expect(out).toMatchObject({ monto: "10.00", validado_por_huella: out.usuario_huella, usuario_registro_huella: null,
      valor_nuevo: { usuario_aprobador_huella: out.usuario_huella, estado: "VIGENTE" }, lista: [{ usuario_receptor_huella: out.usuario_huella }] });
    expect((pseudonymize({ usuario_id: uuid }, "t".repeat(32)) as Record<string, string>).usuario_huella).not.toBe(out.usuario_huella);
    expect(pseudonymize({ usuario_id: uuid }, null)).toEqual({ usuario_huella: null });
    expect(eventSalt({ EVENTOS_SAL_USUARIOS: "corta" })).toBeNull();
    expect(eventSalt({ EVENTOS_SAL_USUARIOS: salt })).toBe(salt);
  });

  it("adenda 6: el NIT del proveedor anidado en la señal del modelo sale como huella, nunca en claro", () => {
    const salt = "s".repeat(32);
    const out = pseudonymize({ proveedor_id: "p-1", modelos: { proveedor: { nit: "900.123.456-7", estado: "NORMAL" } },
      nit_emisor: "900123456-7" }, salt) as { modelos: { proveedor: Record<string, string> }; nit_emisor_huella: string; proveedor_id: string };
    expect(JSON.stringify(out)).not.toMatch(/900\.?123/);
    expect(out.proveedor_id).toBe("p-1");
    expect(out.modelos.proveedor).toMatchObject({ estado: "NORMAL", nit_huella: expect.stringMatching(/^[0-9a-f]{64}$/) });
    // Normalizado: el mismo NIT con o sin puntos y guiones da la misma huella.
    expect(out.nit_emisor_huella).toBe(out.modelos.proveedor.nit_huella);
    expect(pseudonymize({ nit: "900123456" }, null)).toEqual({ nit_huella: null });
  });
});

describe("Fase D: servicio de modelos en Vercel", () => {
  it("mismo-despliegue usa VERCEL_URL y el bypass solo viaja a hosts propios en https", () => {
    expect(modelBase({ ML_API_URL: "mismo-despliegue", VERCEL_URL: "escudo-abc.vercel.app" }))
      .toBe("https://escudo-abc.vercel.app/api/py");
    expect(modelBase({ ML_API_URL: "mismo-despliegue" })).toBeUndefined();
    expect(modelBase({ ML_API_URL: "http://127.0.0.1:8001/api/py/" })).toBe("http://127.0.0.1:8001/api/py");
    expect(modelBase({})).toBeUndefined();
    const env = { VERCEL_URL: "escudo-abc.vercel.app", VERCEL_BRANCH_URL: "escudo-git-x.vercel.app" };
    expect(ownVercelHost("https://escudo-abc.vercel.app/api/py/evaluar/precio", env)).toBe(true);
    expect(ownVercelHost("https://escudo-git-x.vercel.app/api/py/x", env)).toBe(true);
    for (const url of ["https://otro.example.com/api/py", "http://escudo-abc.vercel.app/api/py",
      "https://escudo-abc.vercel.app.evil.com/api/py", "http://127.0.0.1:8001/api/py"]) expect(ownVercelHost(url, env)).toBe(false);
    expect(ownVercelHost("https://escudo-abc.vercel.app/api/py", {})).toBe(false);
  });
});

// Fase D: lecturas para la interfaz y equidad por solicitud única. Rollback por caso.
describe.skipIf(!url)("Fase D: sesión, catálogos y equidad", () => {
  let pool: Pool, db: PoolClient, c: Context, actor: Context, reviewer: Context, auditor: Context;
  beforeAll(() => { pool = testPool(); });
  beforeEach(async () => {
    vi.stubEnv("DEMO_MODE", "true");
    db = await pool.connect();
    await db.query("BEGIN");
    c = await context(db); actor = await context(db, 0); reviewer = await context(db, 6); auditor = await context(db, 7);
  });
  afterEach(async () => { try { await db.query("ROLLBACK"); } finally { db.release(); vi.unstubAllEnvs(); } });
  afterAll(async () => { await pool?.end(); });

  it("sesión: devuelve el usuario firmado con su rol y actor", async () => {
    expect(await whoAmI(actor)).toMatchObject({ id: id("usuario", 0), rol: "ACTOR", actor_id: id("actor") });
    expect(await whoAmI(auditor)).toMatchObject({ rol: "AUDITOR", actor_id: null });
  });

  it("catálogos: productos activos y solo municipios con necesidades de la emergencia", async () => {
    const r = await getCatalogs(actor, { emergencia_id: e });
    expect(r.productos).toHaveLength(10);
    expect(r.productos[0]).toMatchObject({ codigo: "DEMO-PROD-1", unidad_medida: "botella" });
    expect(r.municipios.map(m => m.codigo_divipola)).toEqual(["D0001", "D0002", "D0003", "D0004", "D0005", "D0006", "D0007", "D0008"]);
  });

  it("23: equidad cuenta cada solicitud una vez aunque tenga varios eventos, alertas y revisiones", async () => {
    const before = await getEquity(auditor, { emergencia_id: e, agrupar: "tamano" });
    const total = Number((await db.query("SELECT count(*) FROM escudo.solicitudes WHERE emergencia_id=$1", [e])).rows[0].count);
    expect(before.solicitudes).toBe(total);
    expect(before.grupos.reduce((n, g) => n + g.muestra, 0)).toBe(total);
    // Una solicitud con dos hallazgos (precio y proveedor atípicos): dos alertas, varios eventos, una aprobación.
    const r = await reserve(next(actor), order({ proveedor_id: id("proveedor", 14), cantidad: "1000", precio_unitario: "2000" }));
    expect(r).toMatchObject({ estado: "REVISION" });
    const alerts = await listAlerts(reviewer, { emergencia_id: e, solicitud_id: r.solicitud_id as string, limite: 10, desplazamiento: 0 });
    expect(alerts.length).toBe(2);
    for (const a of alerts) await reviewAlert(next(reviewer), { ...cmd(), alerta_id: a.id, decision: "APROBAR", justificacion: "Revisado" });
    const after = await getEquity(auditor, { emergencia_id: e, agrupar: "tamano" });
    expect(after.solicitudes).toBe(total + 1);
    const g = (x: typeof after) => x.grupos.find(y => y.grupo === "MEDIANA")!;
    expect(g(after).muestra - g(before).muestra).toBe(1);
    expect(g(after).revision_estadistica - g(before).revision_estadistica).toBe(1);
    expect(g(after).aprobacion_humana - g(before).aprobacion_humana).toBe(1);
    expect(g(after).asignadas - g(before).asignadas).toBe(1);
    expect(after.advertencias.join(" ")).toMatch(/no demuestra discriminación/);
  });

  it("equidad: bloqueo presupuestal separado de la revisión estadística, y los actores no acceden", async () => {
    const before = await getEquity(c, { emergencia_id: e, agrupar: "departamento" });
    const blocked = await reserve(next(actor), order({ cantidad: "100000", precio_unitario: "1500" }));
    expect(blocked).toMatchObject({ estado: "BLOQUEADA" });
    const after = await getEquity(c, { emergencia_id: e, agrupar: "departamento" });
    const sum = (x: typeof after, k: "bloqueo_presupuestal" | "revision_estadistica") => x.grupos.reduce((n, gr) => n + gr[k], 0);
    expect(sum(after, "bloqueo_presupuestal") - sum(before, "bloqueo_presupuestal")).toBe(1);
    expect(sum(after, "revision_estadistica")).toBe(sum(before, "revision_estadistica"));
    expect((await snapshot(db, e)).presupuesto.asignado_acumulado).toBe("720000000.00");
    await expect(getEquity(actor, { emergencia_id: e, agrupar: "tamano" })).rejects.toMatchObject({ code: "ACCESO_DENEGADO" });
  });
});
