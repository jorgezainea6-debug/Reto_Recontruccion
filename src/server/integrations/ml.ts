import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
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
  // Solo con origen REAL: valores por unidad de comparación del modelo (p. ej. litro), en pesos constantes.
  precio_comparable: string | null; unidad_comparacion: string | null; nivel_referencia: string | null;
  politica: string | null; advertencias: string[];
};
export type SupplierSignal = {
  proveedor_id: string; nit: string; estado: "NORMAL" | "ATIPICO" | "INSUFICIENTE" | "NO_DISPONIBLE";
  score_anomalia: string | null; percentil_anomalia: string | null; senales: string[]; modelo: string;
  version: string | null; fecha_evaluacion: string | null; origen: Origin; efecto: Effect; explicacion: string;
  politica: string | null; advertencias: string[];
};
export type ModelInput = {
  producto_id: string; codigo_producto: string; producto: string; unidad: string; municipio_id: string; cantidad: string;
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
      explicacion: "Modelo de precios no disponible: requiere revisión humana.", precio_comparable: null,
      unidad_comparacion: null, nivel_referencia: null, politica: null, advertencias: [] } as PriceSignal,
    proveedor: { proveedor_id: input.proveedor_id, nit: input.nit, estado: "NO_DISPONIBLE", score_anomalia: null,
      percentil_anomalia: null, senales: [why], modelo: supplierModel, version: null, fecha_evaluacion: null,
      origen: "NO_EVALUADO", efecto: "REVISION", explicacion: "Modelo de proveedores no disponible.", politica: null,
      advertencias: [] } as SupplierSignal,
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
      explicacion: "Fixture sintético etiquetado: no proviene del modelo entrenado.", precio_comparable: null,
      unidad_comparacion: null, nivel_referencia: null, politica: null, advertencias: [],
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
    politica: null, advertencias: [],
  } : fallback.proveedor;
  return { precio, proveedor };
}

// Traducción del contrato de Persona 2 (docs/integracion.md y config/policies.json → motor).
const priceStates: Record<string, PriceSignal["estado"]> = { NORMAL: "NORMAL", ATENCION: "ATIPICO",
  RIESGO_ALTO: "ATIPICO", CRITICO: "ATIPICO", EVIDENCIA_INSUFICIENTE: "INSUFICIENTE" };
const supplierStates: Record<string, SupplierSignal["estado"]> = { BAJO: "NORMAL", MEDIO: "ATIPICO", ALTO: "ATIPICO",
  HISTORIAL_INSUFICIENTE: "INSUFICIENTE" };
// Esquemas de las respuestas reales de evaluar_precio y evaluar_proveedor (v0.2.0). Campos extra se ignoran.
const num = z.number().finite().nullable().optional();
const effect = z.enum(["NINGUNO", "AVISO", "REVISION"]);
const priceResponse = z.object({
  estado: z.enum(["NORMAL", "ATENCION", "RIESGO_ALTO", "CRITICO", "EVIDENCIA_INSUFICIENTE"]),
  efecto_motor: effect, version_modelo: z.string().min(1), explicacion: z.string().default(""),
  precio_ofertado: num, precio_referencia: num, intervalo_esperado: z.tuple([z.number(), z.number()]).nullable().optional(),
  diferencia_pct: num, n_observaciones: z.number().int().nonnegative().nullable().optional(),
  nivel_referencia: z.string().nullable().optional(), unidad_comparacion: z.string().nullable().optional(),
  politica: z.string().nullable().optional(), limitaciones: z.array(z.string()).default([]),
});
const supplierResponse = z.object({
  nivel: z.enum(["BAJO", "MEDIO", "ALTO", "HISTORIAL_INSUFICIENTE"]), efecto_motor: effect,
  version_modelo: z.string().min(1), explicacion: z.string().default(""), anomaly_score: num, percentil: num,
  fecha_corte: z.string().nullable().optional(), politica: z.string().nullable().optional(),
  advertencias: z.array(z.string()).default([]),
  variables_atipicas: z.array(z.object({ texto: z.string() }).loose()).default([]),
});
// Las cifras analíticas viajan como números JSON; aquí se guardan como texto y nunca se usan para saldos.
const text = (v: number | null | undefined) => v === null || v === undefined ? null : String(v);
const version = (v: string) => v.split(" v")[1] ?? v;

// "mismo-despliegue": la API Python del MISMO despliegue de Vercel (misma versión de código que Next).
export function modelBase(env: Partial<Record<string, string>> = process.env) {
  const raw = env.ML_API_URL?.trim();
  if (raw === "mismo-despliegue") return env.VERCEL_URL ? `https://${env.VERCEL_URL}/api/py` : undefined;
  return raw ? raw.replace(/\/+$/, "") : undefined;
}
// El secreto de bypass solo viaja a hosts de este proyecto en Vercel; nunca a un ML_API_URL externo.
export function ownVercelHost(url: string, env: Partial<Record<string, string>> = process.env) {
  const host = new URL(url).host;
  return url.startsWith("https://") && [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
    .some(own => Boolean(own) && own === host);
}
async function call(url: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  // Despliegues protegidos de Vercel: llamada servidor a servidor con el secreto de automatización.
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (bypass && ownVercelHost(url)) headers.set("x-vercel-protection-bypass", bypass);
  const r = await fetch(url, { ...init, headers, cache: "no-store",
    signal: AbortSignal.timeout(Number(process.env.ML_TIMEOUT_MS ?? 4000)) });
  if (!r.ok) throw Error(`HTTP_${r.status}`);
  return r.json() as Promise<unknown>;
}
const reason = (e: unknown) => e instanceof z.ZodError ? "RESPUESTA_INVALIDA"
  : e instanceof Error && e.name === "TimeoutError" ? "TIEMPO_AGOTADO"
  : e instanceof Error && (e.message.startsWith("HTTP_") || e.message === "SIN_PRODUCTO") ? e.message
  : "SERVICIO_NO_DISPONIBLE";

async function real(base: string, input: ModelInput) {
  // Sin producto (validación de proveedores) solo se consulta el modelo de proveedores.
  const [p, s] = await Promise.allSettled([
    input.producto ? call(`${base}/evaluar/precio`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ producto: input.producto, codigo_producto: input.codigo_producto || null,
        unidad_medida: input.unidad || "Unidad", cantidad: Number(input.cantidad),
        precio_unitario: Number(input.precio_unitario), region: input.municipio_id || null }) })
      .then(j => priceResponse.parse(j)) : Promise.reject(Error("SIN_PRODUCTO")),
    call(`${base}/evaluar/proveedor/${encodeURIComponent(input.nit)}`, { method: "GET" }).then(j => supplierResponse.parse(j)),
  ]);
  const precio: PriceSignal = p.status === "fulfilled" ? {
    estado: priceStates[p.value.estado], producto_id: input.producto_id, precio_ofertado: input.precio_unitario,
    precio_referencia: text(p.value.precio_referencia), limite_superior: text(p.value.intervalo_esperado?.[1]),
    desviacion_pct: text(p.value.diferencia_pct), observaciones: p.value.n_observaciones ?? null, modelo: priceModel,
    version: version(p.value.version_modelo), fecha_corte: null, origen: "REAL", senales: [p.value.estado],
    efecto: p.value.efecto_motor, explicacion: p.value.explicacion, precio_comparable: text(p.value.precio_ofertado),
    unidad_comparacion: p.value.unidad_comparacion ?? null, nivel_referencia: p.value.nivel_referencia ?? null,
    politica: p.value.politica ?? null, advertencias: p.value.limitaciones,
  } : unavailable(input, reason(p.reason)).precio;
  const proveedor: SupplierSignal = s.status === "fulfilled" ? {
    proveedor_id: input.proveedor_id, nit: input.nit, estado: supplierStates[s.value.nivel],
    score_anomalia: text(s.value.anomaly_score), percentil_anomalia: text(s.value.percentil),
    senales: [s.value.nivel, ...s.value.variables_atipicas.map(v => v.texto)], modelo: supplierModel,
    version: version(s.value.version_modelo), fecha_evaluacion: s.value.fecha_corte ?? null, origen: "REAL",
    efecto: s.value.efecto_motor, explicacion: s.value.explicacion, politica: s.value.politica ?? null,
    advertencias: s.value.advertencias,
  } : unavailable(input, reason(s.reason)).proveedor;
  return { precio, proveedor };
}

/*
 * Extractor de facturas de Persona 2 (POST /api/py/facturas/extraer). Es asistencia, no un control: si falla,
 * el registro sigue y la evidencia dice NO_DISPONIBLE. El servidor extrae el mismo archivo que recibe, así la
 * evidencia no depende de lo que el navegador diga haber extraído.
 */
export const invoiceFields = ["cufe", "numero", "fecha", "nit_emisor", "nit_adquiriente", "subtotal", "impuestos", "total"] as const;
const extractedValue = z.union([z.string(), z.number()]).nullable().transform(v => v === null ? null : String(v));
const extractionResponse = z.object({
  archivo: z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  formato: z.string().max(40), version: z.string().max(40),
  campos: z.record(z.string(), z.object({ valor: extractedValue, confianza: z.number().min(0).max(1), fuente: z.string().max(40) })),
  lineas: z.array(z.object({ cantidad: extractedValue.optional(), precio_unitario: extractedValue.optional(),
    descripcion: extractedValue.optional(), unidad: extractedValue.optional(), valor: extractedValue.optional(),
    confianza: z.number().min(0).max(1).optional() })).default([]),
  // Comparación estadística por línea (Modelo 1). Es señal para revisión, nunca un control obligatorio.
  comparacion_precios: z.array(z.object({ descripcion: extractedValue.optional(), estado: z.string().max(40).optional(),
    efecto_motor: z.string().max(40).optional(), precio_referencia: extractedValue.optional(),
    diferencia_pct: extractedValue.optional(), version_modelo: extractedValue.optional(),
    error: z.string().max(300).optional() })).default([]),
  moneda: z.string().max(3).nullable().optional(),
  requiere_correccion_manual: z.array(z.string()).default([]),
});
export type ExtractedLine = { descripcion: string | null; cantidad: string | null; unidad: string | null;
  precio_unitario: string | null; valor: string | null; confianza: number };
export type PriceComparison = { descripcion: string | null; estado: string | null; efecto_motor: string | null;
  precio_referencia: string | null; diferencia_pct: string | null; version_modelo: string | null };
export type InvoiceExtraction =
  | { estado: "EXTRAIDA"; version: string; formato: string; sha256: string; requiere_correccion_manual: string[];
      campos: Record<string, { valor: string | null; confianza: number; fuente: string }>;
      linea_unica: { cantidad: string | null; precio_unitario: string | null; confianza: number } | null;
      lineas: ExtractedLine[]; comparacion_precios: PriceComparison[]; moneda: string | null }
  | { estado: "NO_DISPONIBLE"; motivo: string };
export async function extractInvoice(file: { nombre_archivo: string; tipo_mime: string; contenido_base64: string }):
  Promise<InvoiceExtraction> {
  const base = modelBase();
  if (!base) return { estado: "NO_DISPONIBLE", motivo: "SIN_SERVICIO" };
  try {
    const r = extractionResponse.parse(await call(`${base}/facturas/extraer`, { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(file) }));
    const campos = Object.fromEntries(invoiceFields.filter(k => r.campos[k]).map(k => [k, r.campos[k]]));
    const [line] = r.lineas.length === 1 ? r.lineas : [];
    return { estado: "EXTRAIDA", version: r.version, formato: r.formato, sha256: r.archivo.sha256, campos,
      requiere_correccion_manual: r.requiere_correccion_manual.slice(0, 20),
      linea_unica: line ? { cantidad: line.cantidad ?? null, precio_unitario: line.precio_unitario ?? null,
        confianza: line.confianza ?? 0 } : null,
      // Todas las líneas (hasta 200): una factura de varias líneas nunca se reduce en silencio a una sola.
      lineas: r.lineas.slice(0, 200).map(l => ({ descripcion: l.descripcion ?? null, cantidad: l.cantidad ?? null,
        unidad: l.unidad ?? null, precio_unitario: l.precio_unitario ?? null, valor: l.valor ?? null, confianza: l.confianza ?? 0 })),
      comparacion_precios: r.comparacion_precios.slice(0, 200).filter(c => !c.error).map(c => ({
        descripcion: c.descripcion ?? null, estado: c.estado ?? null, efecto_motor: c.efecto_motor ?? null,
        precio_referencia: c.precio_referencia ?? null, diferencia_pct: c.diferencia_pct ?? null,
        version_modelo: c.version_modelo ?? null })),
      moneda: r.moneda ?? null };
  } catch (e) {
    return { estado: "NO_DISPONIBLE", motivo: reason(e) };
  }
}

export async function evaluateModels(input: ModelInput): Promise<Models> {
  const base = modelBase();
  let result;
  try {
    result = base ? await real(base, input) : input.demo && process.env.DEMO_MODE === "true"
      ? simulated(input) : unavailable(input, "SIN_CONFIGURACION");
  } catch {
    result = unavailable(input, "SERVICIO_NO_DISPONIBLE");
  }
  return { ...result, huella: fingerprint(input), evaluado_en: new Date().toISOString() };
}
