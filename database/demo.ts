import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import type { PoolClient } from "pg";
import { demoCode, demoId as id, emergencyId, municipality } from "./demo-ids";

const actors = [
  ["Entidad nacional", "PUBLICO", "450000000"],
  ["Gobernación", "PUBLICO", "250000000"],
  ["Cooperación internacional", "COOPERACION", "150000000"],
  ["Empresa privada", "PRIVADO", "100000000"],
  ["ONG humanitaria", "ONG", "50000000"],
];

const items = [
  ["Agua embotellada", "botella"], ["Tanques de almacenamiento", "tanque"],
  ["Kits de aseo", "kit"], ["Colchonetas", "unidad"], ["Cobijas", "unidad"],
  ["Carpas", "unidad"], ["Botiquines", "unidad"], ["Kits alimentarios", "kit"],
  ["Arroz", "kg"], ["Servicios de transporte", "servicio"],
];

const budgets = [
  { code: "AGUA", name: "Agua y saneamiento", percent: 30, item: 0, qty: 200000, price: "1400" },
  { code: "ALBERGUE", name: "Albergue", percent: 25, item: 3, qty: 4000, price: "47500" },
  { code: "SALUD", name: "Salud", percent: 20, item: 6, qty: 2000, price: "65000" },
  { code: "ALIMENTACION", name: "Alimentación", percent: 15, item: 7, qty: 2000, price: "40000" },
  { code: "LOGISTICA", name: "Logística", percent: 5, item: 9, qty: 100, price: "400000" },
];

const series = (n: number) => Array.from({ length: n }, (_, i) => i);
const start = "2026-06-01";
const coordinator = id("usuario", 5);
const demo = { es_demo: true };
const context = { emergencia_id: emergencyId };
const source = "Escenario sintético ESCUDO";
const location = (i: number) => ({
  departamento: "Departamento DEMO", municipio: `Municipio DEMO ${i % 8 + 1}`,
});

// Un INSERT parametrizado por tabla. Los identificadores provienen solo del catálogo local.
type Row = Record<string, unknown>;
async function insert(client: PoolClient, table: string, rows: Row[]) {
  const columns = Object.keys(rows[0]);
  const values: unknown[] = [];
  const tuples = rows.map(row => {
    const params = columns.map(key => "$" + values.push(row[key]));
    return "(" + params.join(",") + ")";
  });
  await client.query(`INSERT INTO escudo.${table} (${columns.join(",")}) VALUES ${tuples.join(",")}`, values);
}

// runWrite mantiene la transacción y el bloqueo desde la lectura del marcador hasta el commit.
export async function seedDemo(client: PoolClient) {
  if (process.env.DEMO_MODE !== "true") throw new Error("Demo desactivada");
  const existing = await client.query(
    "SELECT id, codigo, es_demo FROM escudo.emergencias WHERE id = $1 OR codigo = $2", [emergencyId, demoCode],
  );
  if (existing.rowCount) {
    const row = existing.rows[0];
    if (row.id !== emergencyId || row.codigo !== demoCode || !row.es_demo) {
      throw new Error("Colisión de identificadores demo");
    }
    return false;
  }

  await insert(client, "emergencias", [{
    id: emergencyId, codigo: demoCode, nombre: "Emergencia sísmica - demostración",
    tipo: "SISMO", descripcion: source, fecha_inicio: start, estado: "ACTIVA", ...demo,
  }]);
  await insert(client, "actores", actors.map(([name, type], i) => ({
    id: id("actor", i), nit: `DEMO-A-${i+1}`, nombre: name + " DEMO", tipo: type,
    ...location(i), estado: "ACTIVO", ...demo,
  })));
  // El usuario 7 (AUDITOR) coincide con la migración 003 para bases pobladas antes de existir.
  await insert(client, "usuarios", series(8).map(i => ({
    id: id("usuario", i), actor_id: i < 5 ? id("actor", i) : null, nombre: `Usuario DEMO ${i+1}`,
    correo: `usuario${i+1}@escudo.invalid`,
    rol: i < 5 ? "ACTOR" : i === 5 ? "COORDINADOR" : i === 6 ? "REVISOR" : "AUDITOR", ...demo,
  })));

  const contributions = actors.map(([, , amount], i) => ({
    id: id("aporte", i), ...context, actor_id: id("actor", i), monto: amount, moneda: "COP",
    estado: "HABILITADO", fuente: source, referencia_soporte: `DEMO-AP-${i+1}`,
    restricciones_financiacion: demo, fecha: start,
  }));
  await insert(client, "aportes", contributions);
  await insert(client, "rubros", [...budgets,
    { code: "RESERVA", name: "Reserva de contingencia", percent: 5 },
  ].map((budget, i) => ({
    id: id("rubro", i), ...context, codigo: budget.code, nombre: budget.name,
    porcentaje_maximo: budget.percent, es_reserva: budget.code === "RESERVA",
  })));

  const profiles = series(20).map(i => i < 10 ? "TRAYECTORIA" : i < 14 ? "RECIENTE" :
    i < 17 ? "ATIPICO_SINTETICO" : i < 19 ? "PENDIENTE" : "INHABILIDAD_SIMULADA");
  await insert(client, "proveedores", profiles.map((profile, i) => ({
    id: id("proveedor", i), nit: `DEMO-P-${i+1}`, razon_social: `Proveedor ficticio DEMO ${i+1}`,
    fecha_constitucion: profile === "RECIENTE" ? "2026-05-15" : "2018-01-15",
    actividad_economica: "Suministros y transporte de emergencia", ...location(i), tamano: "MEDIANA", ...demo,
  })));
  await insert(client, "proveedor_emergencia", profiles.map((profile, i) => ({
    id: id("inscripcion", i), ...context, proveedor_id: id("proveedor", i),
    fecha_inscripcion: profile === "RECIENTE" ? "2026-06-03" : start,
    estado_validacion: i < 17 ? "VALIDADO" : i < 19 ? "PENDIENTE" : "INHABILITADO",
    existencia_legal: true, rut_validado: i < 17, inhabilidad_confirmada: i === 19,
    beneficiarios_finales_verificados: i < 17, cupo_autorizado: i < 17 ? "300000000" : "0",
    evidencia_validacion: { ...demo, perfil: profile, resultado_ml: null }, origen_validacion: "SIMULADA",
  })));
  await insert(client, "productos", items.map(([name, unit], i) => ({
    id: id("producto", i), codigo: `DEMO-PROD-${i+1}`, nombre: name, descripcion: source, unidad_medida: unit,
  })));
  await insert(client, "municipios", series(8).map(i => ({
    codigo_divipola: municipality(i), nombre: location(i).municipio, departamento: location(i).departamento,
    fuente: "DEMO sin homologación DIVIPOLA", ...demo,
  })));
  const needs = series(8).flatMap(m => budgets.map((budget, b) => ({
    id: id("necesidad", m * 5 + b), ...context, municipio_id: municipality(m),
    rubro_id: id("rubro", b), producto_id: id("producto", budget.item),
    periodo_inicio: start, periodo_fin: "2026-06-30",
    cantidad_necesaria: m === b ? budget.qty : Math.ceil(budget.qty * (m + 2) / 10),
    nivel_afectacion: m === b ? 95 : 40 + 5 * m, urgencia: m === b ? 5 : 2 + (m % 3),
    fuente: source, ...demo,
  })));
  await insert(client, "necesidades", needs);

  // Una solicitud asignada por rubro operativo en cinco municipios distintos.
  const requests = series(30).map(i => {
    const b = i % 5;
    const budget = budgets[b];
    const m = (b + Math.floor(i / 5)) % 8;
    const need = needs[m * 5 + b];
    const qty = i < 5 ? budget.qty : Math.ceil(need.cantidad_necesaria / 10);
    const status = i < 5 ? "ASIGNADA" : i < 10 ? "REVISION" : i < 15 ? "BLOQUEADA" : "PENDIENTE";
    const provider = i < 5 ? i : i < 10 ? 14 + i % 3 : 5 + i % 9;
    return {
      id: id("solicitud", i), codigo: `DEMO-SOL-${i+1}`, ...context, actor_id: id("actor", b),
      proveedor_id: id("proveedor", provider), rubro_id: need.rubro_id, producto_id: need.producto_id,
      municipio_id: need.municipio_id, necesidad_id: need.id, usuario_id: id("usuario", b),
      cantidad: qty, precio_unitario: budget.price, monto_total: new Decimal(budget.price).times(qty).toFixed(2),
      estado: status, justificacion: source, resultado_evaluacion: { ...demo, estado: status },
      clave_idempotencia: `DEMO-SOL-${i+1}`, ...demo,
    };
  });
  await insert(client, "solicitudes", requests);
  const allocations = requests.slice(0, 5).map((request, i) => ({
    id: id("asignacion", i), ...context, solicitud_id: request.id, proveedor_id: request.proveedor_id,
    monto_aprobado: request.monto_total, estado: "VIGENTE", usuario_aprobador_id: coordinator,
    fecha_aprobacion: "2026-06-04",
  }));
  await insert(client, "asignaciones", allocations);
  // Instalaciones nuevas pueden tener la migración 002 antes de la primera carga.
  if ((await client.query("SELECT to_regclass('escudo.asignacion_aportes') AS tabla")).rows[0].tabla) {
    await insert(client, "asignacion_aportes", allocations.map((row, i) => ({
      ...context, actor_id: contributions[i].actor_id, aporte_id: contributions[i].id,
      asignacion_id: row.id, monto: row.monto_aprobado,
    })));
  }
  await insert(client, "movimientos_presupuestales", [
    ...contributions.map((row, i) => ({
      id: id("mov-aporte", i), ...context, actor_id: row.actor_id, aporte_id: row.id, rubro_id: null,
      usuario_id: coordinator, tipo: "APORTE_HABILITADO", monto: row.monto, valor_nuevo: { ...demo, ...row },
      justificacion: source,
    })),
    ...allocations.map((row, i) => ({
      id: id("mov-asignacion", i), ...context, actor_id: requests[i].actor_id, aporte_id: null,
      rubro_id: requests[i].rubro_id, usuario_id: coordinator, tipo: "ASIGNACION", monto: row.monto_aprobado,
      valor_nuevo: { ...demo, ...row }, justificacion: source,
    })),
  ]);
  const invoices = allocations.map((allocation, i) => ({
    id: id("factura", i), ...context, asignacion_id: allocation.id, solicitud_id: allocation.solicitud_id,
    proveedor_id: allocation.proveedor_id, numero: `DEMO-00${i+1}`, cufe: `CUFE-DEMO-${i+1}`,
    hash_sha256: createHash("sha256").update(`Factura sintética ${allocation.id}`).digest("hex"),
    fecha_factura: "2026-06-05", cantidad: requests[i].cantidad, precio_unitario: requests[i].precio_unitario,
    monto_total: allocation.monto_aprobado, estado: "VALIDADA", validacion_dian: { ...demo, origen: "SIMULADA" },
    referencia_soporte: `DEMO-F-${i+1}`,
  }));
  await insert(client, "facturas", invoices);
  const receipts = invoices.slice(0, 4).map((invoice, i) => ({
    id: id("recibido", i), asignacion_id: invoice.asignacion_id, factura_id: invoice.id,
    numero_constancia: `DEMO-R-${i+1}`, cantidad_recibida: invoice.cantidad, fecha_recibido: "2026-06-06",
    usuario_receptor_id: id("usuario", i), referencia_soporte: `DEMO-REC-${i+1}`, estado: "VALIDADO",
  }));
  await insert(client, "recibidos", receipts);
  const payments = invoices.slice(0, 3).map((invoice, i) => ({
    id: id("pago", i), factura_id: invoice.id, monto: invoice.monto_total, moneda: "COP",
    fecha_pago: "2026-06-07", estado: "CONFIRMADO", referencia: `DEMO-PAGO-${i+1}`, es_simulado: true,
  }));
  await insert(client, "pagos", payments);

  await insert(client, "politicas", ["TOPES", "CONCILIACION"].map((name, i) => ({
    id: id("politica", i), codigo: "DEMO-" + name, version: "demo-v1", nombre: name, descripcion: source,
    parametros: i ? { ...demo, requiere_recibido: true } : { ...demo, porcentaje_total: "100.0000" },
    fundamento: "Ejercicio sintético sin efecto normativo", vigente_desde: start,
  })));
  await insert(client, "alertas", requests.slice(5, 15).map((row, i) => ({
    id: id("alerta", i), ...context, solicitud_id: row.id,
    tipo: i < 5 ? "PERFIL_SINTETICO" : "SOPORTE_SIMULADO_FALTANTE",
    severidad: i < 5 ? "MEDIA" : "ALTA", estado: i < 2 ? "EN_REVISION" : "ABIERTA",
    descripcion: source, evidencia: { ...demo, origen: "SIMULADA", estado_solicitud: row.estado },
  })));
  await insert(client, "revisiones", series(2).map(i => ({
    id: id("revision", i), alerta_id: id("alerta", i), usuario_revisor_id: id("usuario", 6),
    decision: "SOLICITAR_ACLARACION", justificacion: source,
  })));
  const audit = (entity: string, rows: { id: string }[]) => rows.map((row, i) => ({
    id: id("auditoria-" + entity, i), ...context, usuario_id: entity === "recibidos" ? id("usuario", i) : coordinator,
    accion: "CREACION_DEMO", entidad: entity, entidad_id: row.id, valor_nuevo: { ...row, ...demo },
    justificacion: source, correlation_id: id("flujo", i),
  }));
  await insert(client, "auditoria", [
    ...audit("aportes", contributions), ...audit("asignaciones", allocations), ...audit("facturas", invoices),
    ...audit("recibidos", receipts), ...audit("pagos", payments),
  ]);
  return true;
}
