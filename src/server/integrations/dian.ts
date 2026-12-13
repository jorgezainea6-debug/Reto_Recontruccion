import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/*
 * Simulación determinista de la consulta de facturas electrónicas.
 * NO existe integración con la DIAN: no se consulta ni se hace scraping de ningún servicio.
 * Solo pueden resultar VALIDADA_SIMULADA:
 * - los CUFE del catálogo sintético fijo (fixtures);
 * - la serie sintética firmada: números "SIM-…" cuyo CUFE es un HMAC-SHA384 con DIAN_SIM_SECRET
 *   (solo servidor, mínimo 32 caracteres) sobre NIT, número, fecha y total. Sin el secreto nadie
 *   puede emitir un CUFE válido, y cualquier cambio de datos invalida la firma. Sirve para
 *   demostraciones reproducibles sin relajar la unicidad ni reutilizar facturas.
 */
export type DianResult = "VALIDADA_SIMULADA" | "NO_ENCONTRADA_SIMULADA" | "DATOS_INCONSISTENTES" | "NO_DISPONIBLE";
type Fixture = { nit: string; numero: string; fecha: string; total: string; servicio_caido?: true };

export const normalizeNit = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, "");
export const normalizeNumber = (v: string) => v.toUpperCase().replace(/[\s-]+/g, "");
const key = "ESCUDO-CATALOGO-SINTETICO-NO-OFICIAL";
export const syntheticCufe = (f: Fixture) => createHash("sha384")
  .update([key, normalizeNit(f.nit), normalizeNumber(f.numero), f.fecha, f.total].join("|"))
  .digest("hex").toUpperCase();

type Issue = Omit<Fixture, "servicio_caido">;
export const signedSeries = "SIM";
const signingKey = () => {
  const secret = process.env.DIAN_SIM_SECRET ?? "";
  return secret.length >= 32 && process.env.DEMO_MODE === "true" ? secret : null;
};
export const signedCufe = (f: Issue, secret: string) => createHmac("sha384", secret)
  .update(["escudo-dian-sim-v1", normalizeNit(f.nit), normalizeNumber(f.numero), f.fecha, f.total].join("|"))
  .digest("hex").toUpperCase();
function signed(q: DianQuery) {
  const secret = signingKey();
  if (!secret || !normalizeNumber(q.numero).startsWith(signedSeries) || !/^[0-9A-F]{96}$/.test(q.cufe)) return false;
  const expected = Buffer.from(signedCufe({ nit: q.nit_emisor, numero: q.numero, fecha: q.fecha_factura,
    total: q.monto_total }, secret));
  return timingSafeEqual(expected, Buffer.from(q.cufe));
}

// Facturas ficticias del proveedor DEMO-P-1 (agua) y DEMO-P-2 (albergue).
export const fixtures: Fixture[] = [
  { nit: "DEMO-P-1", numero: "FE-1001", fecha: "2026-06-10", total: "15000000.00" },
  { nit: "DEMO-P-1", numero: "FE-1002", fecha: "2026-06-11", total: "6000000.00" },
  { nit: "DEMO-P-1", numero: "FE-1003", fecha: "2026-06-11", total: "9000000.00" },
  { nit: "DEMO-P-1", numero: "FE-1004", fecha: "2026-06-12", total: "16000000.00" },
  { nit: "DEMO-P-1", numero: "FE-1005", fecha: "2026-06-12", total: "1500000.00" },
  { nit: "DEMO-P-1", numero: "FE-1006", fecha: "2026-06-12", total: "1600000.00" },
  { nit: "DEMO-P-1", numero: "FE-1007", fecha: "2026-06-13", total: "15000000.00" },
  { nit: "DEMO-P-1", numero: "FE-1008", fecha: "2026-06-13", total: "7500000.00", servicio_caido: true },
  { nit: "DEMO-P-2", numero: "FE-2001", fecha: "2026-06-10", total: "4750000.00" },
  // Proveedores inscritos durante la emergencia (DEMO-N-*): permiten completar factura → recibido → cupo progresivo.
  { nit: "DEMO-N-1", numero: "FE-3101", fecha: "2026-06-20", total: "4600000.00" },
  { nit: "DEMO-N-2", numero: "FE-3201", fecha: "2026-06-14", total: "1500000.00" },
];
const catalog = new Map(fixtures.map(f => [syntheticCufe(f), f]));

export type DianQuery = { cufe: string; nit_emisor: string; numero: string; fecha_factura: string; monto_total: string };
export function consultDian(q: DianQuery, demo: boolean) {
  const base = { origen: "SIMULADA", oficial: false, catalogo: "sintetico-v1",
    advertencia: "Resultado de un catálogo ficticio. No constituye validación ante la DIAN." };
  const found = demo ? catalog.get(q.cufe) : undefined;
  if (!demo) return { ...base, resultado: "NO_DISPONIBLE" as DianResult, diferencias: [] as string[] };
  // La serie firmada no guarda los datos originales: un cambio aparece como NO_ENCONTRADA_SIMULADA.
  if (!found && signed(q)) return { ...base, catalogo: "sintetico-firmado-v1",
    resultado: "VALIDADA_SIMULADA" as DianResult, diferencias: [] as string[] };
  if (!found) return { ...base, resultado: "NO_ENCONTRADA_SIMULADA" as DianResult, diferencias: [] as string[] };
  if (found.servicio_caido) return { ...base, resultado: "NO_DISPONIBLE" as DianResult, diferencias: [] as string[] };
  const diferencias = [
    normalizeNit(found.nit) !== normalizeNit(q.nit_emisor) && "nit_emisor",
    normalizeNumber(found.numero) !== normalizeNumber(q.numero) && "numero",
    found.fecha !== q.fecha_factura && "fecha_factura",
    found.total !== q.monto_total && "monto_total",
  ].filter((v): v is string => Boolean(v));
  return { ...base, resultado: (diferencias.length ? "DATOS_INCONSISTENTES" : "VALIDADA_SIMULADA") as DianResult, diferencias };
}
