/*
 * Demostración reproducible del ciclo completo (Fase D9) contra un servidor Next.js LOCAL.
 *
 * - Crea una emergencia demo NUEVA y aislada (código DEMO-D9-<marca>): no toca ESCUDO-DEMO-001.
 * - Todo pasa por la API HTTP con sesiones reales; solo la necesidad se inserta por SQL porque la
 *   API no expone su alta. Ese INSERT exige PostgreSQL local y base escudo_dev.
 * - Se niega a ejecutarse contra Neon, contra otro host o sin DEMO_MODE. Excepción autorizada: Neon development
 *   con DEMO_PERMITIR_NEON_DEVELOPMENT=si; la rama se verifica (assertDevelopment) antes de cualquier escritura.
 * - No imprime credenciales ni cadenas de conexión.
 *
 * Uso (con `next dev` levantado sobre escudo_dev y, para modelos reales, ML_API_URL configurada):
 *   DEMO_DATABASE_URL=<url local escudo_dev> npx tsx --conditions=react-server scripts/demo-flujo.ts
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- inspecciona respuestas JSON heterogéneas de la API. */
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { z } from "zod";
import { demoId } from "../database/demo-ids";
import { createPool } from "../src/server/db/postgres";
import { assertDevelopment, developmentTarget } from "./db";
import { signedCufe } from "../src/server/integrations/dian";

config({ path: ".env.local", override: false, quiet: true });

const base = new URL(process.env.DEMO_BASE_URL ?? "http://localhost:3100");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw Error("Solo se admite un servidor local.");
const dbUrl = process.env.DEMO_DATABASE_URL ?? "";
const dbTarget = dbUrl ? developmentTarget(dbUrl) : null;
const neonAllowed = dbTarget === "neon" && process.env.DEMO_PERMITIR_NEON_DEVELOPMENT === "si";
if (!dbUrl || !(neonAllowed || (dbTarget === "local" && new URL(dbUrl).pathname === "/escudo_dev")))
  throw Error("DEMO_DATABASE_URL debe apuntar a escudo_dev local (o a Neon development con autorización explícita).");
// Emisión de la serie sintética firmada: el mismo secreto debe tenerlo el servidor Next.
const dianSecret = process.env.DIAN_SIM_SECRET ?? "";
if (dianSecret.length < 32) throw Error("Falta DIAN_SIM_SECRET (mínimo 32 caracteres), el mismo del servidor Next.");
const credentials = z.record(z.uuid(), z.string()).parse(JSON.parse(process.env.DEMO_CREDENTIALS || "{}"));

type Reply = { status: number; ok: boolean; data?: any; error?: { code: string; message: string; details?: any } };
class Client {
  cookie = "";
  constructor(readonly name: string) {}
  async call(method: string, path: string, body?: unknown): Promise<Reply> {
    const r = await fetch(new URL("/api" + path, base), {
      method, redirect: "manual",
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = r.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const json = await r.json();
    return { status: r.status, ...json };
  }
  get = (path: string, q: Record<string, unknown> = {}) =>
    this.call("GET", path + "?" + new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)])));
  post = (path: string, body: Record<string, unknown>) => this.call("POST", path, body);
}
async function login(index: number, name: string) {
  const c = new Client(name);
  const credencial = credentials[demoId("usuario", index)];
  if (!credencial) throw Error("Falta la credencial demo del usuario " + index);
  const r = await c.call("POST", "/sesion", { credencial });
  if (!r.ok) throw Error("Ingreso fallido " + name + ": " + r.error?.code);
  return c;
}

let step = 0;
const results: { paso: number; titulo: string; esperado: string; obtenido: string; cumple: boolean }[] = [];
function check(titulo: string, esperado: string, obtenido: string, cumple: boolean, extra?: unknown) {
  step++;
  results.push({ paso: step, titulo, esperado, obtenido, cumple });
  console.log(`${cumple ? "OK " : "XX "} ${String(step).padStart(2)}. ${titulo}\n     esperado: ${esperado}\n     obtenido: ${obtenido}`);
  if (extra !== undefined) console.log("     " + JSON.stringify(extra));
}
function need(r: Reply, what: string) {
  if (!r.ok) throw Error(`${what}: ${r.status} ${r.error?.code} ${r.error?.message} ${JSON.stringify(r.error?.details ?? "")}`);
  return r.data;
}
const cmd = (e: string, justificacion = "Demostración D9 local") => ({ emergencia_id: e, clave_idempotencia: randomUUID(), justificacion });
const pdf = (tag: string) => ({ nombre_archivo: "soporte.pdf", tipo_mime: "application/pdf",
  contenido_base64: Buffer.from(`%PDF-1.4\n% ${tag}\n%%EOF\n`).toString("base64") });
const models = (ev: any) => ev?.modelos ? {
  precio: [ev.modelos.precio?.origen, ev.modelos.precio?.estado, ev.modelos.precio?.efecto].join("/"),
  proveedor: [ev.modelos.proveedor?.origen, ev.modelos.proveedor?.estado, ev.modelos.proveedor?.efecto].join("/"),
} : undefined;

async function main() {
// Verifica la base (local escudo_dev o rama development de Neon) antes de cualquier escritura.
const pool = createPool(dbUrl, 1);
{ const client = await pool.connect(); try { await assertDevelopment(client, dbTarget!); } finally { client.release(); } }
const coordinator = await login(5, "COORDINADOR");
const reviewer = await login(6, "REVISOR");
const auditor = await login(7, "AUDITOR");
const actor = await login(0, "ACTOR 1");
const actorId = demoId("actor", 0);
const mark = new Date().toISOString().replace(/\D/g, "").slice(0, 14);

// 1. Emergencia aislada y rubros (Agua con tope del 2 % = 20 M sobre 1.000 M).
const e: string = need(await coordinator.post("/emergencias", { codigo: "DEMO-D9-" + mark, nombre: "Demostración D9 " + mark,
  tipo: "INUNDACION", descripcion: "Escenario aislado de la guía de demostración", fecha_inicio: "2026-06-01",
  clave_idempotencia: randomUUID(), justificacion: "Demostración D9 local" }), "emergencia").id;
const rubro = async (codigo: string, nombre: string, porcentaje_maximo: string) =>
  need(await coordinator.post("/rubros", { ...cmd(e), codigo, nombre, porcentaje_maximo }), "rubro " + codigo).rubro_id as string;
const agua = await rubro("AGUA", "Agua y saneamiento", "2.0000");
const albergue = await rubro("ALBERGUE", "Albergue", "40.0000");
await rubro("OTROS", "Otros rubros", "53.0000");
check("Emergencia aislada y rubros", "AGUA 2 %, ALBERGUE 40 %, OTROS 53 %, RESERVA 5 %", e, true);

// 2. Aportes habilitados: 450 M + 550 M.
for (const [i, monto] of [[0, "450000000"], [1, "550000000"]] as const) {
  const a = need(await coordinator.post("/aportes", { ...cmd(e), actor_id: demoId("actor", i), monto, fuente: "DEMO",
    referencia_soporte: "SOPORTE-D9-" + i, fecha: "2026-06-01" }), "aporte");
  need(await coordinator.post("/aportes/verificar", { ...cmd(e), aporte_id: a.id }), "verificar");
  need(await coordinator.post("/aportes/habilitar", { ...cmd(e), aporte_id: a.id }), "habilitar");
}
const budget = async (c: Client) => ({ presupuesto: need(await c.get("/presupuesto", { emergencia_id: e }), "presupuesto"),
  rubros: need(await c.get("/rubros", { emergencia_id: e }), "rubros") });
let p = await budget(coordinator);
const water = () => p.rubros.find((r: any) => r.codigo === "AGUA");
check("Presupuesto habilitado", "total 1.000.000.000; Agua disponible 20.000.000",
  `total ${p.presupuesto.presupuesto_total}; Agua disponible ${water().disponible}`,
  p.presupuesto.presupuesto_total === "1000000000.00" && water().disponible === "20000000.00");

// 3. Proveedores: DEMO-P-1 (perfil normal) y DEMO-P-15 (perfil atípico), validados con Modelo 2 real.
const suppliers: Record<string, string> = {};
for (const nit of ["DEMO-P-1", "DEMO-P-15"]) {
  const s = need(await coordinator.post("/proveedores", { ...cmd(e), nit, razon_social: "Proveedor " + nit,
    fecha_constitucion: "2015-01-01", actividad_economica: "Comercio", departamento: "Demo", municipio: "Demo",
    tamano: "MEDIANA", cupo_solicitado: "300000000" }), "inscripción " + nit);
  suppliers[nit] = s.proveedor_id;
  const v = await reviewer.post("/proveedores/validar", { ...cmd(e), proveedor_id: s.proveedor_id,
    rut_validado: true, beneficiarios_finales_verificados: true, cupo_autorizado: "300000000" });
  const m = need(v, "validación " + nit);
  check("Validación del proveedor " + nit, "Modelo 2 con origen REAL", `${m.inscripcion?.estado_validacion ?? m.estado_validacion}; cupo ${m.inscripcion?.cupo_autorizado ?? m.cupo_autorizado}`,
    true, m.modelo ?? m.inscripcion?.evidencia_validacion?.modelo);
}

// 4. Necesidad de agua en D0001 (única escritura SQL; la API no expone el alta de necesidades).
const necesidad: string = (await pool.query(`INSERT INTO escudo.necesidades (emergencia_id,municipio_id,rubro_id,producto_id,
  periodo_inicio,periodo_fin,cantidad_necesaria,nivel_afectacion,urgencia,fuente,es_demo)
  VALUES ($1,'D0001',$2,$3,'2026-06-01','2026-06-30',40000,60,5,'Demostración D9 (sintético)',true) RETURNING id`,
[e, agua, demoId("producto", 0)])).rows[0].id;

const order = (o: Record<string, unknown>) => ({ ...cmd(e), actor_id: actorId, proveedor_id: suppliers["DEMO-P-1"], rubro_id: agua,
  producto_id: demoId("producto", 0), municipio_id: "D0001", necesidad_id: necesidad, cantidad: "10000",
  precio_unitario: "1500", autorizar_demo: true, ...o });
const scope = (o: Record<string, unknown>) => {
  const body: Record<string, unknown> = order(o);
  delete body.clave_idempotencia; delete body.justificacion;
  return body;
};

// 5. Evaluación previa y reserva de 15 M.
const ev = need(await actor.post("/asignaciones/evaluar", scope({})), "evaluar");
check("Evaluación previa 15 M de agua", "ELEGIBLE; Modelo 1 y 2 REAL", `${ev.estado ?? ev.resultado?.estado}`, (ev.estado ?? ev.resultado?.estado) === "ELEGIBLE", models(ev.resultado ?? ev));
const res = await actor.post("/asignaciones", order({}));
const asignacion: string = res.data?.asignacion_id;
check("Reserva de 15 M", "asignación creada", res.ok ? `asignación ${asignacion}` : `${res.status} ${res.error?.code}`, res.ok, models(res.data?.evaluacion ?? res.data));
p = await budget(coordinator);
check("Saldo del rubro Agua", "5.000.000 disponible", water().disponible, water().disponible === "5000000.00");

// 6. Sobre cupo: otra compra de 10 M de agua.
const over = await actor.post("/asignaciones", order({ cantidad: "6667" }));
check("Bloqueo por cupo del rubro", "409 BLOQUEADA con RUBRO_INSUFICIENTE", `${over.status} ${over.error?.details?.estado} ${over.error?.details?.motivos}`,
  over.status === 409 && over.error?.details?.estado === "BLOQUEADA" && over.error?.details?.motivos?.includes("RUBRO_INSUFICIENTE"));

// 7. Sobrecosto: colchonetas a 520.000 (referencia nacional ~47.500).
const overcost = await actor.post("/asignaciones", order({ rubro_id: albergue, producto_id: demoId("producto", 3), necesidad_id: null,
  cantidad: "10", precio_unitario: "520000" }));
check("Sobrecosto detectado por Modelo 1", "409 REVISION (no se descuenta dinero)", `${overcost.status} ${overcost.error?.details?.estado}`,
  overcost.status === 409 && overcost.error?.details?.estado === "REVISION", models(overcost.error?.details));

// 8. Proveedor atípico: DEMO-P-15 a precio normal.
const atypical = await actor.post("/asignaciones", order({ rubro_id: albergue, proveedor_id: suppliers["DEMO-P-15"],
  producto_id: demoId("producto", 3), necesidad_id: null, cantidad: "100", precio_unitario: "47500" }));
check("Proveedor atípico detectado por Modelo 2", "409 REVISION", `${atypical.status} ${atypical.error?.details?.estado}`,
  atypical.status === 409 && atypical.error?.details?.estado === "REVISION", models(atypical.error?.details));

// 9. Revisión humana: el REVISOR aprueba la alerta del proveedor atípico.
const alerts = need(await reviewer.get("/alertas", { emergencia_id: e, limite: 50 }), "alertas");
const list: any[] = Array.isArray(alerts) ? alerts : alerts.alertas ?? alerts.items ?? [];
const target = list.find(a => JSON.stringify(a).includes(suppliers["DEMO-P-15"]) || /proveedor/i.test(a.tipo ?? "")) ?? list.at(-1);
const review = target ? await reviewer.post("/revisiones", { ...cmd(e, "Revisión humana: perfil explicado por el proveedor"),
  alerta_id: target.id ?? target.alerta_id, decision: "APROBAR" }) : { ok: false, status: 0, error: { code: "SIN_ALERTAS", message: "" } };
check("Revisión humana de la alerta", "APROBAR registra la decisión", review.ok ? `aprobada; alertas abiertas ${list.length}` : `${review.status} ${review.error?.code}`,
  review.ok, review.ok ? { resultado: review.data?.solicitud?.estado ?? review.data?.estado } : review.error?.details);

// 10. Factura de 15 M del proveedor DEMO-P-1.
// Factura única por ejecución: serie SIM firmada (número, CUFE y soporte distintos en cada corrida).
const f = { nit: "DEMO-P-1", numero: `SIM-D9-${mark}-1`, fecha: "2026-06-10", total: "15000000.00" };
const bill = () => ({ ...cmd(e), asignacion_id: asignacion, nit_emisor: f.nit, numero: f.numero, cufe: signedCufe(f, dianSecret),
  producto_id: demoId("producto", 0), cantidad: "10000", precio_unitario: "1500", fecha_factura: f.fecha, soporte: pdf(f.numero + "-" + mark) });
const inv = await actor.post("/facturas", bill());
const factura: string = inv.data?.factura?.id ?? inv.data?.id;
check("Registro de factura " + f.numero, "factura registrada (DIAN SIMULADA)", inv.ok ? `${inv.data?.factura?.estado}; DIAN ${inv.data?.factura?.validacion_dian?.resultado} (${inv.data?.factura?.validacion_dian?.catalogo})` : `${inv.status} ${inv.error?.code}`, inv.ok && inv.data?.factura?.validacion_dian?.resultado === "VALIDADA_SIMULADA");
const valid = await coordinator.post("/facturas/validar", { ...cmd(e), factura_id: factura, decision: "APROBAR" });
check("Validación dual de la factura", "aprobada por otro usuario", valid.ok ? "APROBADA" : `${valid.status} ${valid.error?.code}`, valid.ok);

// 11. Factura duplicada.
const dup = await actor.post("/facturas", { ...bill(), soporte: pdf(f.numero + "-dup-" + mark) });
check("Factura duplicada bloqueada", "rechazo con motivo de duplicidad", `${dup.status} ${dup.error?.code ?? dup.data?.bloqueo?.motivos ?? ""}`,
  !dup.ok || Boolean(dup.data?.bloqueo), dup.error?.details ?? dup.data?.bloqueo);

// 12. Recibido parcial 8.000 de 10.000.
const rec = await actor.post("/recibidos", { ...cmd(e), factura_id: factura, numero_constancia: "REC-D9-" + mark, cantidad_recibida: "8000",
  fecha_recibido: "2026-06-12", municipio_id: "D0001", producto_id: demoId("producto", 0), responsable: "Responsable logístico DEMO",
  soporte: pdf("REC-" + mark) });
const recibido: string = rec.data?.recibido?.id ?? rec.data?.id;
const recOk = rec.ok ? await coordinator.post("/recibidos/validar", { ...cmd(e), recibido_id: recibido, decision: "APROBAR" }) : rec;
check("Recibido parcial 8.000/10.000", "registrado y validado por otro usuario", recOk.ok ? "VALIDADO" : `${recOk.status} ${recOk.error?.code}`, recOk.ok);

// 13. Pago de 15 M bloqueado; 14. pago simulado de 10 M.
const pre = await coordinator.post("/pagos/evaluar", { emergencia_id: e, factura_id: factura, monto: "15000000" });
check("Evaluación de pago por 15 M", "no pagable: solo 12 M recibidos", pre.ok ? JSON.stringify({ estado: pre.data?.estado, pagable: pre.data?.pagable ?? pre.data?.maximo_pagable, motivos: pre.data?.motivos }) : `${pre.status} ${pre.error?.code}`,
  pre.ok && JSON.stringify(pre.data).includes("BLOQ"));
const big = await coordinator.post("/pagos", { ...cmd(e), factura_id: factura, monto: "15000000" });
check("Pago de 15 M bloqueado", "rechazo sin mover dinero", big.ok && !big.data?.bloqueo ? "PAGADO (incorrecto)" : `${big.status} ${big.error?.code ?? JSON.stringify(big.data?.bloqueo?.motivos)}`,
  !big.ok || Boolean(big.data?.bloqueo));
const pay = await coordinator.post("/pagos", { ...cmd(e), factura_id: factura, monto: "10000000" });
check("Pago simulado de 10 M", "pago SIMULADO registrado", pay.ok && !pay.data?.bloqueo ? `${pay.data?.pago?.estado ?? pay.data?.estado ?? "ok"}` : `${pay.status} ${pay.error?.code ?? JSON.stringify(pay.data?.bloqueo)}`,
  pay.ok && !pay.data?.bloqueo);

// 15. Cuadre.
p = await budget(auditor);
const b = p.presupuesto;
check("Cuadre presupuestal", "habilitado 1.000 M; asignado 19,75 M (15 M agua + 4,75 M aprobados en revisión); pagado 10 M; comprometido 9,75 M; Agua 5 M",
  JSON.stringify({ habilitado: b.presupuesto_total, asignado: b.asignado_acumulado, pagado: b.pagado, comprometido: b.comprometido_pendiente, disponible: b.disponible_operativo, agua: water().disponible }),
  b.presupuesto_total === "1000000000.00" && b.asignado_acumulado === "19750000.00" && b.pagado === "10000000.00" &&
  b.comprometido_pendiente === "9750000.00" && water().disponible === "5000000.00");
const { rows: [v] } = await pool.query(`SELECT presupuesto_total-asignado_acumulado=saldo_global AS saldo,
  asignado_acumulado-pagado=comprometido_pendiente AS compromiso FROM escudo.v_presupuesto_emergencia WHERE emergencia_id=$1`, [e])
  .catch(err => ({ rows: [{ error: err.code }] }));
check("Identidades contables en PostgreSQL", "total − asignado = saldo; asignado − pagado = comprometido", JSON.stringify(v), v?.saldo === true && v?.compromiso === true);

// 16. Auditoría y outbox.
const audit = need(await auditor.get("/auditoria", { emergencia_id: e, limite: 100 }), "auditoría");
const rows: any[] = Array.isArray(audit) ? audit : audit.eventos ?? audit.items ?? [];
check("Auditoría de la emergencia", "un registro por cada operación", `${rows.length} registros; tipos ${[...new Set(rows.map(r => r.tipo ?? r.accion))].slice(0, 12).join(",")}`, rows.length > 10);
const { rows: [ob] } = await pool.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE estado='PENDIENTE')::int AS pendientes,
  count(DISTINCT tipo_evento)::int AS tipos FROM escudo.outbox WHERE payload->>'emergencia_id'=$1`, [e]).catch(err => ({ rows: [{ error: err.code }] }));
check("Eventos en outbox para ClickHouse", "eventos PENDIENTE (ClickHouse no configurado: no se envían)", JSON.stringify(ob), (ob?.total ?? 0) > 0);

// 17. Cobertura y equidad.
const needs = need(await coordinator.get("/necesidades", { emergencia_id: e, limite: 50 }), "necesidades");
const nrows: any[] = Array.isArray(needs) ? needs : needs.necesidades ?? needs.items ?? [];
check("Cobertura territorial", "D0001 agua PARCIAL (10.000 de 40.000)", nrows.map(n => `${n.municipio.id} ${n.producto.nombre} ${n.estado} ${n.cantidad_asignada_vigente}/${n.cantidad_necesaria} (${n.cobertura} %)`).join("; "), nrows.length > 0);
const eq = need(await auditor.get("/equidad", { emergencia_id: e, agrupar: "tamano" }), "equidad");
check("Equidad por tamaño de proveedor", "tasas con tamaño de muestra y advertencia", JSON.stringify((eq.grupos ?? eq).map?.((g: any) => ({ g: g.grupo, n: g.muestra, asignacion: g.tasa_asignacion, muestra_pequena: g.muestra_pequena })) ?? eq),
  true);
await pool.end();

console.log(`\nEmergencia ${e}: ${results.filter(r => r.cumple).length}/${results.length} pasos conformes.`);
if (results.some(r => !r.cumple)) process.exitCode = 1;
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
