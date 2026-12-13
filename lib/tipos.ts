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
  nit?: string; estado?: string; fuente?: string; es_sintetico?: boolean;
};

export type MovimientoAporte = {
  id: string; actor: string; fecha: string; monto: number; estado: string;
  soporte: string; fuente: string; es_sintetico: boolean;
};

export type Proveedor = {
  id: number; nit: string; razon_social: string; tamano: string | null;
  verificacion_estado: "PENDIENTE" | "SIMULADA" | "OFICIAL" | "RECHAZADA";
  verificacion_fuente: string | null; score_anomalia: number | null;
  cupo_maximo: number; cupo_usado: number; cupo_disponible: number;
  sector?: string; estado_documental?: string; fuente?: string; es_sintetico?: boolean;
};

export type ResultadoRues = {
  fuente: string;
  consultado_en: string;
  encontrado: boolean;
  nit: string;
  entidad: {
    razon_social: string | null;
    estado_matricula: string | null;
    categoria: string | null;
    tipo_sociedad: string | null;
    camara: string | null;
    numero_matricula: string | null;
    ultima_renovacion_anio: number | null;
    actividad_principal: string | null;
  } | null;
  request_id: string | null;
  creditos_restantes: string | null;
};

export type Municipio = {
  cod_dane: string; nombre: string; departamento: string; poblacion: number | null;
  personas_afectadas: number | null; indice_vulnerabilidad: number | null;
  indice_prioridad: number | null; latitud: number | null; longitud: number | null;
  fuente: string; es_sintetico: boolean; asignado: number;
  necesidad_estimada?: number | null; recursos_recibidos?: number | null;
};

export type RegistroAuditoria = {
  id: number; usuario: string; fecha: string; operacion: string; entidad: string;
  entidad_id: string | null; justificacion: string | null; modelo: string | null;
  version_modelo: string | null; politica: string | null; resultado_revision: string | null;
  estado_anterior?: unknown; estado_nuevo?: unknown;
};

export type Factura = {
  id: string; numero: string; cufe: string | null; proveedor: string; nit: string;
  valor: number; fecha: string; asignacion: string; recibido: boolean;
  estado: "BORRADOR" | "PENDIENTE" | "VALIDADA" | "OBSERVADA" | "PAGADA";
  fuente: string; es_sintetico: boolean;
};

export type AsignacionDemo = {
  id: string; municipio: string; departamento: string; rubro: string; producto: string;
  proveedor: string; valor: number; estado: "ELEGIBLE" | "REVISION" | "BLOQUEADA" | "APROBADA";
  fecha: string; fuente: string; es_sintetico: boolean;
};

export type ResultadoPrecioDemo = {
  precio_ofertado: number; precio_referencia: number; limite_superior: number;
  desviacion_porcentual: number; alerta: boolean; fuente: string; es_sintetico: true;
};

export type BrechaDemo = {
  codigo_dane: string; necesidad_estimada: number; recursos_recibidos: number;
  brecha: number; cobertura: number; fuente: string; es_sintetico: true;
};

// ---------------------------------------------------------------- Modelos (contrato de integración)
export type EstadoPrecio = "NORMAL" | "ATENCION" | "RIESGO_ALTO" | "CRITICO" | "EVIDENCIA_INSUFICIENTE";
export type NivelProveedor = "BAJO" | "MEDIO" | "ALTO" | "HISTORIAL_INSUFICIENTE";
export type Efecto = "NINGUNO" | "AVISO" | "REVISION";

export type EvaluacionPrecio = {
  estado: EstadoPrecio; precio_ofertado: number | null; precio_referencia: number | null;
  intervalo_esperado: [number, number] | null; diferencia_pct: number | null; diferencia_economica: number | null;
  n_observaciones: number; explicacion: string; limitaciones: string[]; version_modelo: string; efecto_motor: Efecto;
  producto_nombre: string | null; unidad_comparacion: string | null;
  nivel_referencia: "municipio" | "departamento" | "nacional" | null; gb_p95?: number | null;
  veces_mediana?: number; distribucion_referencia?: { percentiles: number[]; valores: number[] } | null;
};

export type ResumenImpacto = {
  generado: string; nota: string;
  escala: Record<string, number>;
  cali: { municipio: string; poblacion_2018: number; compras_evaluadas: number; a_revision: number;
          valor_compras_cop: number; exceso_estimado_cop: number; estados: Record<string, number> };
  precios_fuera_de_muestra_2025_2026: { compras: number; exceso_estimado_cop: number; pct_marcadas: number; pct_a_revision: number };
  proveedores: { niveles: Record<string, number>; contratos_con_proveedor_alto: number; valor_con_proveedor_alto_cop: number; ratio_equidad_pyme: number };
};

export type EvaluacionProveedor = {
  nit: string; n_contratos: number; valor_total: number | null; antiguedad_dias: number | null;
  anomaly_score: number | null; percentil: number | null; nivel: NivelProveedor;
  variables_atipicas: { variable: string; percentil_riesgo: number; texto: string }[];
  explicacion: string; advertencias: string[]; version_modelo: string; fecha_corte: string | null; efecto_motor: Efecto;
};

export type ResultadoSimulacion = {
  valor_total: number;
  decision: "ELEGIBLE" | "REVISION" | "BLOQUEADA";
  bloqueos: string[]; alertas: string[]; avisos: string[];
  precio: EvaluacionPrecio | null; proveedor: EvaluacionProveedor | null;
};

type Fila = Record<string, string | number | null>;
export type ResumenModelo1 = {
  modelo: string; version: string; generado: string; fecha_corte_datos: string; politica: string;
  municipio_foco: { cod_dane: string; nombre: string };
  periodos: Record<string, { anios: number[]; contexto: string }>;
  n_entrenamiento: number; referencias: number;
  validacion: { nacional: Record<string, number | null>; cali: Record<string, number | null> };
  inyeccion: { factor: number; escenario: string; n: number; marcada: number; revision: number; pct_evidencia_insuficiente: number }[];
  sensibilidad_atencion: Fila[];
  por_periodo: Fila[]; niveles: Fila[]; top: Fila[]; contexto: Fila[];
  equidad: { nacional: Record<string, number | null>; cali: Record<string, number | null> };
};

export type ResumenModelo2 = {
  modelo: string; version: string; generado: string; fecha_corte: string;
  politica: { min_contratos: number; percentil_medio: number; percentil_alto: number };
  variables: string[]; n_referencia: number; proveedores_evaluados: number; niveles: Record<string, number>;
  validacion_temporal: { corte: string; poblacion: number; sancionados_despues_del_corte: number; sancionados_alguna_vez_en_poblacion: number };
  validacion_sintetica: { escenario: string; n: number; medio_o_alto: number; alto: number }[];
  sensibilidad: Fila[];
  equidad: { sin_calibrar: Record<string, number | null>; calibrado_por_segmento: Record<string, number | null> };
  ejemplos: Record<string, { n_contratos: number; percentil: number | null; explicacion: string }>;
  segmentos_calibrados: Record<string, number>;
};
