// Tipos de las respuestas de la API (espejo de escudo/api/rutas/*).

export type Rubro = {
  id?: number; codigo?: string; nombre: string; porcentaje?: number;
  tope: number; asignado: number; saldo: number; estado: "ABIERTO" | "LLENO" | "EXCEDIDO";
};

export type Resumen = {
  kpis: {
    presupuesto_total: number; asignado: number; disponible: number; pagado: number;
    actores: number; proveedores: number; retenidas: number; alertas: number;
  };
  rubros: Rubro[];
  decisiones: { decision: "ELEGIBLE" | "REVISION" | "BLOQUEADA"; n: number }[];
};

export type SaldoActor = {
  actor_id: number; nombre: string; tipo: string;
  aportes: number; retiros: number; comprometido: number; saldo_disponible: number;
};

export type Proveedor = {
  id: number; nit: string; razon_social: string; tamano: string | null;
  verificacion_estado: "PENDIENTE" | "SIMULADA" | "OFICIAL" | "RECHAZADA";
  verificacion_fuente: string | null; score_anomalia: number | null;
  cupo_maximo: number; cupo_usado: number; cupo_disponible: number;
};

export type Municipio = {
  cod_dane: string; nombre: string; departamento: string; poblacion: number | null;
  personas_afectadas: number | null; indice_vulnerabilidad: number | null;
  indice_prioridad: number | null; latitud: number | null; longitud: number | null;
  fuente: string; es_sintetico: boolean; asignado: number;
};

export type RegistroAuditoria = {
  id: number; usuario: string; fecha: string; operacion: string; entidad: string;
  entidad_id: string | null; justificacion: string | null; modelo: string | null;
  version_modelo: string | null; politica: string | null; resultado_revision: string | null;
};
