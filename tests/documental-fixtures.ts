import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { demoId as id } from "../database/demo-ids";
import { type Context } from "../src/server/services/base";
import { fixtures, syntheticCufe } from "../src/server/integrations/dian";
import { invoice } from "../src/server/services/facturas";
import { receipt } from "../src/server/services/recibidos";
import { createEmergency } from "../src/server/services/emergencias";
import { createItem } from "../src/server/services/rubros";
import { reserve } from "../src/server/services/asignaciones";
import { cmd, enable, next, order } from "./budget-fixtures";

// PDF mínimo con contenido único: la huella cambia en cada llamada salvo que se fije la etiqueta.
export const pdf = (tag: string = randomUUID()) => ({
  nombre_archivo: "soporte.pdf", tipo_mime: "application/pdf" as const,
  contenido_base64: Buffer.from(`%PDF-1.4\n% ${tag}\n%%EOF\n`).toString("base64"),
});
export const fixture = (numero: string) => {
  const f = fixtures.find(x => x.numero === numero);
  if (!f) throw Error("Fixture inexistente " + numero);
  return f;
};
export function bill(asignacion_id: string, numero = "FE-1001", overrides: Record<string, unknown> = {},
  emergencia_id?: string) {
  const f = fixture(numero);
  return invoice.parse({
    ...cmd(emergencia_id), asignacion_id, nit_emisor: f.nit, numero, cufe: syntheticCufe(f),
    producto_id: id("producto"), cantidad: String(Number(f.total) / 1500), precio_unitario: "1500",
    fecha_factura: f.fecha, soporte: pdf(), ...overrides,
  });
}
export function delivery(factura_id: string, cantidad: string, overrides: Record<string, unknown> = {},
  emergencia_id?: string) {
  return receipt.parse({
    ...cmd(emergencia_id), factura_id, numero_constancia: "REC-" + randomUUID().slice(0, 8), cantidad_recibida: cantidad,
    fecha_recibido: "2026-06-12", municipio_id: "D0001", producto_id: id("producto"),
    responsable: "Responsable logístico DEMO", soporte: pdf(), ...overrides,
  });
}
// Extrae el resultado exitoso de un servicio que puede devolver un bloqueo confirmado.
export function ok<T extends object>(r: T) {
  if ("bloqueo" in r) throw Error("Bloqueo inesperado " + JSON.stringify(r));
  return r as Exclude<T, { bloqueo: unknown }>;
}
export function blocked<T extends object>(r: T) {
  if (!("bloqueo" in r)) throw Error("Se esperaba un bloqueo " + JSON.stringify(r));
  return r as Extract<T, { bloqueo: unknown }>;
}

// Emergencia independiente con agua (30 %), dos actores y los proveedores 0 y 1 inscritos.
export async function isolatedEmergency(c: Context, db: PoolClient) {
  const event = await createEmergency(next(c), {
    codigo: "TEST-" + randomUUID(), nombre: "Documental", tipo: "SISMO", descripcion: "Solo PostgreSQL local",
    fecha_inicio: "2026-06-01", clave_idempotencia: randomUUID(), justificacion: "Escenario independiente",
  });
  const e: string = event.id;
  const contribution = await enable(c, id("actor"), "450000000", e);
  await enable(c, id("actor", 1), "550000000", e);
  const water = await createItem(next(c), { ...cmd(e), codigo: "AGUA", nombre: "Agua",
    porcentaje_maximo: "30.0000", piso_minimo: "0.00" });
  await createItem(next(c), { ...cmd(e), codigo: "OTRO", nombre: "Otro", porcentaje_maximo: "65.0000", piso_minimo: "0.00" });
  await db.query(`INSERT INTO escudo.proveedor_emergencia
    (proveedor_id,emergencia_id,fecha_inscripcion,estado_validacion,existencia_legal,rut_validado,
    inhabilidad_confirmada,beneficiarios_finales_verificados,cupo_autorizado,evidencia_validacion,origen_validacion)
    SELECT proveedor_id,$1,fecha_inscripcion,estado_validacion,existencia_legal,rut_validado,
    inhabilidad_confirmada,beneficiarios_finales_verificados,300000000,evidencia_validacion,origen_validacion
    FROM escudo.proveedor_emergencia WHERE emergencia_id=$2 AND proveedor_id IN ($3,$4)`,
  [e, "dd1d192d-8c35-5ca5-b2cd-25115aa9711c", id("proveedor"), id("proveedor", 1)]);
  const r = await reserve(next(c), order({ ...cmd(e), rubro_id: water.rubro_id }));
  if (!("asignacion_id" in r)) throw Error("Sin asignación de prueba");
  return { e, asignacion: r.asignacion_id as string, aporte: contribution.id as string, rubro: water.rubro_id as string };
}
