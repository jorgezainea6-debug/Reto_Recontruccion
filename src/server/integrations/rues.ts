import "server-only";
import { normalizeNit } from "./dian";

/*
 * Consulta simulada de existencia legal e inhabilidades. NO hay acceso a RUES ni a otro registro oficial:
 * el resultado sale de un catálogo ficticio fijo y siempre se marca origen SIMULADA, oficial false.
 */
export type RuesResult = "ACTIVA_SIMULADA" | "CANCELADA_SIMULADA" | "INHABILITADA_SIMULADA" | "NO_ENCONTRADA_SIMULADA";
const catalog = new Map<string, RuesResult>([
  ...Array.from({ length: 20 }, (_, i) => [normalizeNit(`DEMO-P-${i + 1}`), i === 19 ? "INHABILITADA_SIMULADA" : "ACTIVA_SIMULADA"] as const),
  ...Array.from({ length: 5 }, (_, i) => [normalizeNit(`DEMO-N-${i + 1}`), "ACTIVA_SIMULADA"] as const),
  [normalizeNit("DEMO-N-6"), "CANCELADA_SIMULADA"],
  [normalizeNit("DEMO-N-7"), "INHABILITADA_SIMULADA"],
]);

export function consultRues(nit: string) {
  const resultado = catalog.get(normalizeNit(nit)) ?? "NO_ENCONTRADA_SIMULADA";
  return { resultado, origen: "SIMULADA", oficial: false, catalogo: "rues-sintetico-v1",
    advertencia: "Catálogo ficticio. No se consultó RUES ni ningún registro oficial." };
}
