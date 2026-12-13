import "server-only";
import { createHash } from "node:crypto";
import { demoId } from "../../../database/demo-ids";

/*
 * Adaptador de los modelos de Persona 2 (sobrecostos y anomalías de proveedores).
 * - REAL: ML_API_URL apunta al servicio Python de Persona 2 (/api/py). Se llama fuera de bloqueos.
 * - SIMULADO: sin ML_API_URL, solo para productos y proveedores sintéticos del seed. Etiquetado como fixture.
 * - NO_EVALUADO: cualquier otro caso o fallo. Nunca se devuelve NORMAL por defecto.
 * Los modelos solo producen señales (NINGUNO, AVISO o REVISION): nunca bloquean ni reservan dinero.
 */
export type Origin = "REAL" | "SIMULADO" | "NO_EVALUADO";
export type Effect = "NINGUNO" | "AVISO" | "REVISION";
export type PriceSignal = {
  estado: "NORMAL" | "ATIPICO" | "INSUFICIENTE" | "NO_DISPONIBLE"; producto_id: string; precio_ofertado: string;
  precio_referencia: string | null; limite_superior: string | null; desviacion_pct: string | null;
  observaciones: number | null; modelo: string; version: string | null; fecha_corte: string | null;
  origen: Origin; senales: string[]; efecto: Effect; explicacion: string;
};
export type SupplierSignal = {
  proveedor_id: string; nit: string; estado: "NORMAL" | "ATIPICO" | "INSUFICIENTE" | "NO_DISPONIBLE";
  score_anomalia: string | null; percentil_anomalia: string | null; senales: string[]; modelo: string;
  version: string | null; fecha_evaluacion: string | null; origen: Origin; efecto: Effect; explicacion: string;
};
export type ModelInput = {
  producto_id: string; producto: string; unidad: string; municipio_id: string; cantidad: string;
  precio_unitario: string; proveedor_id: string; nit: string; perfil: string | null; demo: boolean;
};
export type Models = { precio: PriceSignal; proveedor: SupplierSignal; huella: string; evaluado_en: string };

const priceModel = "sobrecostos-precios", supplierModel = "anomalias-proveedores";
const fixtureVersion = "fixture-demo-v1";
// Misma huella que la solicitud: los datos que el modelo evaluó deben coincidir al reservar.
export const fingerprint = (p: { producto_id: string; proveedor_id: string; municipio_id: string; cantidad: string;
  precio_unitario: string }) => createHash("sha256")
  .update(JSON.stringify([p.producto_id, p.proveedor_id, p.municipio_id, p.cantidad, p.precio_unitario])).digest("hex");

// Referencias ficticias por producto demo: [referencia, límite superior, observaciones].
const references: Array<[string, string, number]> = [
  ["1400", "1750", 120], ["900000", "1200000", 45], ["45000", "60000", 60], ["47500", "60000", 80],
  ["30000", "40000", 70], ["350000", "450000", 40], ["65000", "82000", 55], ["40000", "52000", 90],
  ["4200", "5500", 4], ["400000", "520000", 35],
];
const demoProducts = new Map(references.map((r, i) => [demoId("producto", i), r]));

function cents(v: string) { // Comparación exacta en enteros de diezmilésimas; no son cálculos financieros.
  const [a, b = ""] = v.split(".");
  return BigInt(a) * BigInt(10000) + BigInt((b + "0000").slice(0, 4));
}
function unavailable(input: ModelInput, why: string) {
  return {
    precio: { estado: "NO_DISPONIBLE", producto_id: input.producto_id, precio_ofertado: input.precio_unitario,
      precio_referencia: null, limite_superior: null, desviacion_pct: null, observaciones: null, modelo: priceModel,
      version: null, fecha_corte: null, origen: "NO_EVALUADO", senales: [why], efecto: "REVISION",
      explicacion: "Modelo de precios no disponible: requiere revisión humana." } as PriceSignal,
    proveedor: { proveedor_id: input.proveedor_id, nit: input.nit, estado: "NO_DISPONIBLE", score_anomalia: null,
      percentil_anomalia: null, senales: [why], modelo: supplierModel, version: null, fecha_evaluacion: null,
      origen: "NO_EVALUADO", efecto: "REVISION", explicacion: "Modelo de proveedores no disponible." } as SupplierSignal,
  };
}

function simulated(input: ModelInput): { precio: PriceSignal; proveedor: SupplierSignal } {
  const fallback = unavailable(input, "SIN_FIXTURE");
  const ref = demoProducts.get(input.producto_id);
  let precio = fallback.precio;
  if (ref) {
    const [reference, upper, n] = ref;
    const offered = cents(input.precio_unitario), base = cents(reference);
    const pct = ((offered - base) * BigInt(1000) / base);
    const insufficient = n < 30;
    const atypical = offered > cents(upper);
    precio = {
      estado: insufficient ? "INSUFICIENTE" : atypical ? "ATIPICO" : "NORMAL", producto_id: input.producto_id,
      precio_ofertado: input.precio_unitario, precio_referencia: reference + ".0000", limite_superior: upper + ".0000",
      desviacion_pct: (Number(pct) / 10).toFixed(1), observaciones: n, modelo: priceModel, version: fixtureVersion,
      fecha_corte: "2026-06-01", origen: "SIMULADO",
      senales: insufficient ? ["EVIDENCIA_INSUFICIENTE"] : atypical ? (offered >= base * BigInt(3) ? ["CRITICO"] : ["RIESGO_ALTO"]) : [],
      efecto: insufficient || atypical ? "REVISION" : "NINGUNO",
      explicacion: "Fixture sintético etiquetado: no proviene del modelo entrenado.",
    };
  }
  const profile = input.perfil;
  const level = profile === "ATIPICO_SINTETICO" ? "ALTO" : profile === "RECIENTE" ? "HISTORIAL_INSUFICIENTE" :
    profile === "TRAYECTORIA" ? "BAJO" : null;
  const proveedor: SupplierSignal = level ? {
    proveedor_id: input.proveedor_id, nit: input.nit,
    estado: level === "ALTO" ? "ATIPICO" : level === "BAJO" ? "NORMAL" : "INSUFICIENTE",
    score_anomalia: level === "ALTO" ? "0.8100" : level === "BAJO" ? "0.2100" : null,
    percentil_anomalia: level === "ALTO" ? "0.9900" : level === "BAJO" ? "0.4000" : null,
    senales: level === "BAJO" ? [] : [level], modelo: supplierModel, version: fixtureVersion,
    fecha_evaluacion: "2026-06-01", origen: "SIMULADO",
    efecto: level === "ALTO" ? "REVISION" : level === "BAJO" ? "NINGUNO" : "AVISO",
    explicacion: "Fixture sintético según el perfil demo del proveedor; no proviene del modelo entrenado.",
  } : fallback.proveedor;
  return { precio, proveedor };
}

// Traducción del contrato de Persona 2 (docs/integracion.md y config/policies.json → motor).
const priceStates: Record<string, PriceSignal["estado"]> = { NORMAL: "NORMAL", ATENCION: "ATIPICO",
  RIESGO_ALTO: "ATIPICO", CRITICO: "ATIPICO", EVIDENCIA_INSUFICIENTE: "INSUFICIENTE" };
const supplierStates: Record<string, SupplierSignal["estado"]> = { BAJO: "NORMAL", MEDIO: "ATIPICO", ALTO: "ATIPICO",
  HISTORIAL_INSUFICIENTE: "INSUFICIENTE" };
const effects = new Set(["NINGUNO", "AVISO", "REVISION"]);
const text = (v: unknown) => v === null || v === undefined || !Number.isFinite(Number(v)) ? null : String(v);
const split = (v: unknown) => typeof v === "string" ? v.split(" v")[1] ?? v : null;

async function real(base: string, input: ModelInput) {
  const signal = AbortSignal.timeout(Number(process.env.ML_TIMEOUT_MS ?? 4000));
  // Sin producto (validación de proveedores) solo se consulta el modelo de proveedores.
  const [p, s] = await Promise.all([
    !input.producto ? Promise.resolve(new Response(null, { status: 204 })) : fetch(`${base}/evaluar/precio`, { method: "POST", signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ producto: `${input.producto} (${input.unidad})`, cantidad: Number(input.cantidad),
        region: /^\d{5}$/.test(input.municipio_id) ? input.municipio_id : null,
        precio_unitario: Number(input.precio_unitario), unidad_medida: input.unidad }) }),
    fetch(`${base}/evaluar/proveedor/${encodeURIComponent(input.nit)}`, { signal }),
  ]);
  const fallback = unavailable(input, "RESPUESTA_INVALIDA");
  const pj = p.ok && p.status !== 204 ? await p.json() as Record<string, unknown> : null;
  const sj = s.ok ? await s.json() as Record<string, unknown> : null;
  const priceState = pj && priceStates[String(pj.estado)];
  const supplierState = sj && supplierStates[String(sj.nivel)];
  const precio: PriceSignal = pj && priceState && effects.has(String(pj.efecto_motor)) ? {
    estado: priceState, producto_id: input.producto_id, precio_ofertado: input.precio_unitario,
    precio_referencia: text(pj.precio_referencia), limite_superior: text((pj.intervalo_esperado as unknown[] | undefined)?.[1]),
    desviacion_pct: text(pj.diferencia_pct), observaciones: Number.isInteger(pj.n_observaciones) ? pj.n_observaciones as number : null,
    modelo: priceModel, version: split(pj.version_modelo), fecha_corte: typeof pj.fecha === "string" ? pj.fecha : null,
    origen: "REAL", senales: [String(pj.estado)], efecto: pj.efecto_motor as Effect, explicacion: String(pj.explicacion ?? ""),
  } : fallback.precio;
  const proveedor: SupplierSignal = sj && supplierState && effects.has(String(sj.efecto_motor)) ? {
    proveedor_id: input.proveedor_id, nit: input.nit, estado: supplierState, score_anomalia: text(sj.anomaly_score),
    percentil_anomalia: text(sj.percentil), senales: [String(sj.nivel)], modelo: supplierModel,
    version: split(sj.version_modelo), fecha_evaluacion: typeof sj.fecha_corte === "string" ? sj.fecha_corte : null,
    origen: "REAL", efecto: sj.efecto_motor as Effect, explicacion: String(sj.explicacion ?? ""),
  } : fallback.proveedor;
  return { precio, proveedor };
}

export async function evaluateModels(input: ModelInput): Promise<Models> {
  const base = process.env.ML_API_URL?.replace(/\/+$/, "");
  let result;
  try {
    result = base ? await real(base, input) : input.demo && process.env.DEMO_MODE === "true"
      ? simulated(input) : unavailable(input, "SIN_CONFIGURACION");
  } catch {
    result = unavailable(input, "SERVICIO_NO_DISPONIBLE");
  }
  return { ...result, huella: fingerprint(input), evaluado_en: new Date().toISOString() };
}
