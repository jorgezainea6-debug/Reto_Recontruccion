import "server-only";
import { createHash } from "node:crypto";

/*
 * Simulación determinista de la consulta de facturas electrónicas.
 * NO existe integración con la DIAN: no se consulta ni se hace scraping de ningún servicio.
 * Solo los CUFE del catálogo sintético pueden resultar VALIDADA_SIMULADA.
 */
export type DianResult = "VALIDADA_SIMULADA" | "NO_ENCONTRADA_SIMULADA" | "DATOS_INCONSISTENTES" | "NO_DISPONIBLE";
type Fixture = { nit: string; numero: string; fecha: string; total: string; servicio_caido?: true };

export const normalizeNit = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, "");
export const normalizeNumber = (v: string) => v.toUpperCase().replace(/[\s-]+/g, "");
const key = "ESCUDO-CATALOGO-SINTETICO-NO-OFICIAL";
export const syntheticCufe = (f: Fixture) => createHash("sha384")
  .update([key, normalizeNit(f.nit), normalizeNumber(f.numero), f.fecha, f.total].join("|"))
  .digest("hex").toUpperCase();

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
