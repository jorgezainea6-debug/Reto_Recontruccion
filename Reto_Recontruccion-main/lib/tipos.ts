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
