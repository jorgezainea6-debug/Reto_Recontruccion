import { getApi, postApi } from "@/lib/api";
import type { Factura, Proveedor, RegistroAuditoria, Resumen, Rubro, SaldoActor } from "@/lib/tipos";

/** Error explícito: nunca confirma operaciones que Persona 1 aún no ha conectado. */
export class IntegracionPendienteError extends Error {
  constructor(operacion: string) {
    super(`${operacion}: endpoint de escritura pendiente de confirmación con Persona 1. No se envió ni guardó información.`);
    this.name = "IntegracionPendienteError";
  }
}

export const consultarPresupuesto = () => getApi<Resumen>("/resumen");
export const consultarRubros = () => getApi<Rubro[]>("/rubros");
export const consultarActores = () => getApi<SaldoActor[]>("/actores");
export const consultarProveedores = () => getApi<Proveedor[]>("/proveedores");
export const consultarAuditoria = () => getApi<RegistroAuditoria[]>("/auditoria");

/** Evaluación disponible: simula reglas con los saldos explícitos del formulario y no persiste. */
export const simularAsignacion = (entrada: unknown) => postApi<{
  valor_total: number;
  decision: "ELEGIBLE" | "REVISION" | "BLOQUEADA";
  bloqueos: string[];
  alertas: string[];
}>("/asignaciones/simular", entrada);

/** Contrato reservado. Persona 1 debe confirmar la ruta y las reglas transaccionales. */
export async function registrarAporte(_actorId: number, _entrada: unknown): Promise<never> {
  throw new IntegracionPendienteError("Registrar aporte");
}

/** Contrato reservado. La evaluación simulada no aprueba ni crea asignaciones reales. */
export async function crearAsignacion(_entrada: unknown): Promise<never> {
  throw new IntegracionPendienteError("Crear asignación");
}

/** Contrato reservado; aún no existe una ruta de facturas en FastAPI. */
export async function consultarFacturas(): Promise<Factura[]> {
  throw new IntegracionPendienteError("Consultar facturas");
}

export async function registrarFactura(_entrada: unknown): Promise<never> {
  throw new IntegracionPendienteError("Registrar factura");
}
