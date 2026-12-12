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

// ---------------------------------------------------------------- Modelo 1 · Sobrecostos
export type EvaluacionSobrecosto = {
  modelo: string; version: string | null; evaluable: boolean; motivo?: string;
  producto?: string; producto_nombre?: string; rubro?: string; grupo_comparacion?: string;
  unidad_comparacion?: string; regla_presentacion?: string; factor_conversion?: number;
  precio_base?: number; precio_base_real?: number; nivel_referencia?: "municipio" | "departamento" | "nacional";
  n_referencia?: number; mediana_ref?: number; q3_ref?: number; limite_iqr?: number;
  sobrecosto_vs_mediana_pct?: number; gb_p50?: number | null; gb_p95?: number | null;
  alerta_iqr: boolean; aviso_gb: boolean;
};

export type ResultadoSimulacion = {
  valor_total: number;
  decision: "ELEGIBLE" | "REVISION" | "BLOQUEADA";
  bloqueos: string[];
  alertas: string[];
  avisos: string[];
  sobrecosto: EvaluacionSobrecosto | null;
};

type Fila = Record<string, string | number | null>;
export type ResumenModelo1 = {
  modelo: string; version: string; generado: string; fecha_corte_datos: string; politica: string;
  municipio_foco: { cod_dane: string; nombre: string };
  periodos: Record<string, { anios: number[]; contexto: string }>;
  n_entrenamiento: number; referencias: number;
  validacion: { nacional: Record<string, number | null>; cali: Record<string, number | null> };
  inyeccion: { factor: number; n: number; deteccion_iqr: number; deteccion_gb: number; deteccion_consenso: number }[];
  por_periodo: Fila[]; niveles: Fila[]; top: Fila[]; contexto: Fila[];
  equidad: { nacional: Record<string, number | null>; cali: Record<string, number | null> };
};
