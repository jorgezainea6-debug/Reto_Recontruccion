import type { AsignacionDemo, Factura, Municipio, MovimientoAporte, Proveedor, RegistroAuditoria, Resumen, Rubro, SaldoActor } from "@/lib/tipos";

export const ETIQUETA_DEMO = "Muestra sintética de interfaz; no representa datos oficiales ni operaciones guardadas.";

export const DEMO_RUBROS: Rubro[] = [
  { codigo: "ALBER", nombre: "Albergue temporal", porcentaje: 0.2, tope: 4_000_000_000, asignado: 2_400_000_000, saldo: 1_600_000_000, estado: "ABIERTO" },
  { codigo: "SALUD", nombre: "Salud y atención", porcentaje: 0.2, tope: 4_000_000_000, asignado: 3_300_000_000, saldo: 700_000_000, estado: "ABIERTO" },
  { codigo: "AGUA", nombre: "Agua y saneamiento", porcentaje: 0.15, tope: 3_000_000_000, asignado: 900_000_000, saldo: 2_100_000_000, estado: "ABIERTO" },
  { codigo: "LOGIS", nombre: "Logística", porcentaje: 0.1, tope: 2_000_000_000, asignado: 1_800_000_000, saldo: 200_000_000, estado: "ABIERTO" },
  { codigo: "ALIM", nombre: "Alimentación", porcentaje: 0.2, tope: 4_000_000_000, asignado: 2_100_000_000, saldo: 1_900_000_000, estado: "ABIERTO" },
  { codigo: "RECON", nombre: "Reconstrucción", porcentaje: 0.15, tope: 3_000_000_000, asignado: 1_400_000_000, saldo: 1_600_000_000, estado: "ABIERTO" },
];

export const DEMO_RESUMEN: Resumen = {
  kpis: {
    presupuesto_total: 20_000_000_000,
    asignado: 11_900_000_000,
    disponible: 8_100_000_000,
    pagado: 2_800_000_000,
    actores: 6,
    proveedores: 4,
    retenidas: 3,
    alertas: 5,
  },
  rubros: DEMO_RUBROS,
  decisiones: [
    { decision: "ELEGIBLE", n: 18 },
    { decision: "REVISION", n: 5 },
    { decision: "BLOQUEADA", n: 3 },
  ],
};

export const DEMO_ACTORES: SaldoActor[] = [
  { actor_id: 1, nombre: "Fundación Horizonte (demo)", tipo: "Fundación", nit: "900000001", aportes: 2_400_000_000, retiros: 0, comprometido: 1_100_000_000, saldo_disponible: 1_300_000_000, estado: "ACTIVO", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { actor_id: 2, nombre: "Cooperación Andina (demo)", tipo: "Cooperación internacional", nit: "900000002", aportes: 3_000_000_000, retiros: 200_000_000, comprometido: 1_800_000_000, saldo_disponible: 1_000_000_000, estado: "ACTIVO", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { actor_id: 3, nombre: "Red Solidaria (demo)", tipo: "ONG", nit: "900000003", aportes: 1_250_000_000, retiros: 0, comprometido: 700_000_000, saldo_disponible: 550_000_000, estado: "ACTIVO", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { actor_id: 4, nombre: "Fondo Regional (demo)", tipo: "Fondo público", nit: "900000004", aportes: 4_000_000_000, retiros: 0, comprometido: 2_200_000_000, saldo_disponible: 1_800_000_000, estado: "ACTIVO", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { actor_id: 5, nombre: "Alianza Comunitaria (demo)", tipo: "Organización comunitaria", nit: "900000005", aportes: 600_000_000, retiros: 25_000_000, comprometido: 300_000_000, saldo_disponible: 275_000_000, estado: "ACTIVO", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { actor_id: 6, nombre: "Agencia de Emergencias (demo)", tipo: "Entidad pública", nit: "900000006", aportes: 5_000_000_000, retiros: 0, comprometido: 2_000_000_000, saldo_disponible: 3_000_000_000, estado: "ACTIVO", fuente: ETIQUETA_DEMO, es_sintetico: true },
];

export const DEMO_APORTES: MovimientoAporte[] = [
  { id: "DEMO-AP01", actor: DEMO_ACTORES[0].nombre, fecha: "2026-11-05", monto: 1_200_000_000, estado: "Recibido (demo)", soporte: "Soporte de ejemplo", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { id: "DEMO-AP02", actor: DEMO_ACTORES[1].nombre, fecha: "2026-11-14", monto: 1_500_000_000, estado: "En revisión (demo)", soporte: "Soporte de ejemplo", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { id: "DEMO-AP03", actor: DEMO_ACTORES[3].nombre, fecha: "2026-11-21", monto: 2_000_000_000, estado: "Recibido (demo)", soporte: "Soporte de ejemplo", fuente: ETIQUETA_DEMO, es_sintetico: true },
];

export const DEMO_PROVEEDORES: Proveedor[] = [
  { id: 1, nit: "900000101", razon_social: "Suministros del Norte (demo)", tamano: "Pequeña", verificacion_estado: "SIMULADA", verificacion_fuente: "Muestra sintética", score_anomalia: 0.18, cupo_maximo: 400_000_000, cupo_usado: 80_000_000, cupo_disponible: 320_000_000, sector: "Alimentos", estado_documental: "Pendiente", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { id: 2, nit: "900000102", razon_social: "Logística Humanitaria (demo)", tamano: "Mediana", verificacion_estado: "SIMULADA", verificacion_fuente: "Muestra sintética", score_anomalia: 0.42, cupo_maximo: 900_000_000, cupo_usado: 250_000_000, cupo_disponible: 650_000_000, sector: "Transporte", estado_documental: "En revisión", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { id: 3, nit: "900000103", razon_social: "Agua Segura Regional (demo)", tamano: "Pequeña", verificacion_estado: "PENDIENTE", verificacion_fuente: null, score_anomalia: null, cupo_maximo: 180_000_000, cupo_usado: 0, cupo_disponible: 180_000_000, sector: "Agua", estado_documental: "Pendiente", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { id: 4, nit: "900000104", razon_social: "Infraestructura Solidaria (demo)", tamano: "Grande", verificacion_estado: "SIMULADA", verificacion_fuente: "Muestra sintética", score_anomalia: 0.76, cupo_maximo: 1_200_000_000, cupo_usado: 600_000_000, cupo_disponible: 600_000_000, sector: "Reconstrucción", estado_documental: "Completo (demo)", fuente: ETIQUETA_DEMO, es_sintetico: true },
];

// La geografía/códigos sirven para navegación; todas las cifras del ejemplo son inventadas.
export const DEMO_MUNICIPIOS: Municipio[] = [
  { cod_dane: "05001", nombre: "Medellín", departamento: "Antioquia", poblacion: 2526795, personas_afectadas: 184000, indice_vulnerabilidad: 0.77, indice_prioridad: 0.91, latitud: 6.2442, longitud: -75.5812, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 8200000000, necesidad_estimada: 1_600_000_000, recursos_recibidos: 720_000_000 },
  { cod_dane: "05088", nombre: "Bello", departamento: "Antioquia", poblacion: 560000, personas_afectadas: 72000, indice_vulnerabilidad: 0.69, indice_prioridad: 0.83, latitud: 6.3373, longitud: -75.5579, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 2900000000, necesidad_estimada: 720_000_000, recursos_recibidos: 230_000_000 },
  { cod_dane: "05360", nombre: "Itagüí", departamento: "Antioquia", poblacion: 290000, personas_afectadas: 28000, indice_vulnerabilidad: 0.48, indice_prioridad: 0.61, latitud: 6.1719, longitud: -75.6114, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 1100000000, necesidad_estimada: 280_000_000, recursos_recibidos: 140_000_000 },
  { cod_dane: "08001", nombre: "Barranquilla", departamento: "Atlántico", poblacion: 1280000, personas_afectadas: 96000, indice_vulnerabilidad: 0.72, indice_prioridad: 0.86, latitud: 10.9685, longitud: -74.7813, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 4600000000, necesidad_estimada: 960_000_000, recursos_recibidos: 440_000_000 },
  { cod_dane: "11001", nombre: "Bogotá, D. C.", departamento: "Bogotá, D. C.", poblacion: 7900000, personas_afectadas: 132000, indice_vulnerabilidad: 0.41, indice_prioridad: 0.63, latitud: 4.711, longitud: -74.0721, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 6800000000, necesidad_estimada: 1_320_000_000, recursos_recibidos: 860_000_000 },
  { cod_dane: "13001", nombre: "Cartagena", departamento: "Bolívar", poblacion: 1050000, personas_afectadas: 117000, indice_vulnerabilidad: 0.84, indice_prioridad: 0.94, latitud: 10.391, longitud: -75.4794, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 5700000000, necesidad_estimada: 1_170_000_000, recursos_recibidos: 400_000_000 },
  { cod_dane: "44001", nombre: "Riohacha", departamento: "La Guajira", poblacion: 190000, personas_afectadas: 64000, indice_vulnerabilidad: 0.92, indice_prioridad: 0.97, latitud: 11.5444, longitud: -72.9072, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 2500000000, necesidad_estimada: 640_000_000, recursos_recibidos: 160_000_000 },
  { cod_dane: "50001", nombre: "Villavicencio", departamento: "Meta", poblacion: 570000, personas_afectadas: 39000, indice_vulnerabilidad: 0.57, indice_prioridad: 0.68, latitud: 4.142, longitud: -73.6266, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 1800000000, necesidad_estimada: 390_000_000, recursos_recibidos: 210_000_000 },
  { cod_dane: "66001", nombre: "Pereira", departamento: "Risaralda", poblacion: 490000, personas_afectadas: 22000, indice_vulnerabilidad: 0.38, indice_prioridad: 0.51, latitud: 4.8087, longitud: -75.6906, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 950000000, necesidad_estimada: 220_000_000, recursos_recibidos: 145_000_000 },
  { cod_dane: "76001", nombre: "Cali", departamento: "Valle del Cauca", poblacion: 2250000, personas_afectadas: 108000, indice_vulnerabilidad: 0.66, indice_prioridad: 0.79, latitud: 3.4516, longitud: -76.532, fuente: ETIQUETA_DEMO, es_sintetico: true, asignado: 5200000000, necesidad_estimada: 1_080_000_000, recursos_recibidos: 540_000_000 },
];

export const DEMO_AUDITORIA: RegistroAuditoria[] = [
  { id: 1, usuario: "operador.demo", fecha: "2026-12-01T14:20:00-05:00", operacion: "SIMULACIÓN", entidad: "asignación", entidad_id: "DEMO-A01", justificacion: "Escenario de interfaz", modelo: "M1-demo", version_modelo: "demo", politica: "sin persistencia", resultado_revision: "Muestra sintética", estado_anterior: { estado: "BORRADOR", valor: 0 }, estado_nuevo: { estado: "ESCENARIO", valor: 82000000 } },
  { id: 2, usuario: "analista.demo", fecha: "2026-12-02T09:10:00-05:00", operacion: "CONSULTA", entidad: "proveedor", entidad_id: "900000101", justificacion: "Prueba de navegación", modelo: null, version_modelo: null, politica: null, resultado_revision: "Muestra sintética", estado_anterior: null, estado_nuevo: { vista: "ficha de proveedor (demo)" } },
  { id: 3, usuario: "operador.demo", fecha: "2026-12-03T16:45:00-05:00", operacion: "VISTA", entidad: "municipio", entidad_id: "05001", justificacion: "Vista territorial de ejemplo", modelo: null, version_modelo: null, politica: null, resultado_revision: "Muestra sintética", estado_anterior: null, estado_nuevo: { fuente: "sintética" } },
];

export const DEMO_FACTURAS: Factura[] = [
  { id: "DEMO-F01", numero: "DEMO-2026-001", cufe: "DEMO-CUFE-001", proveedor: DEMO_PROVEEDORES[0].razon_social, nit: DEMO_PROVEEDORES[0].nit, valor: 82_000_000, fecha: "2026-11-20", asignacion: "DEMO-A01", recibido: true, estado: "PENDIENTE", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { id: "DEMO-F02", numero: "DEMO-2026-002", cufe: "DEMO-CUFE-002", proveedor: DEMO_PROVEEDORES[1].razon_social, nit: DEMO_PROVEEDORES[1].nit, valor: 134_500_000, fecha: "2026-11-26", asignacion: "DEMO-A02", recibido: false, estado: "OBSERVADA", fuente: ETIQUETA_DEMO, es_sintetico: true },
];

export const DEMO_ASIGNACIONES: AsignacionDemo[] = [
  { id: "DEMO-A01", municipio: "Riohacha", departamento: "La Guajira", rubro: "Agua y saneamiento", producto: "Kit de agua", proveedor: DEMO_PROVEEDORES[0].razon_social, valor: 82_000_000, estado: "REVISION", fecha: "2026-11-18", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { id: "DEMO-A02", municipio: "Cartagena", departamento: "Bolívar", rubro: "Albergue temporal", producto: "Carpas familiares", proveedor: DEMO_PROVEEDORES[1].razon_social, valor: 134_500_000, estado: "ELEGIBLE", fecha: "2026-11-25", fuente: ETIQUETA_DEMO, es_sintetico: true },
  { id: "DEMO-A03", municipio: "Bello", departamento: "Antioquia", rubro: "Alimentación", producto: "Raciones", proveedor: DEMO_PROVEEDORES[2].razon_social, valor: 205_000_000, estado: "BLOQUEADA", fecha: "2026-11-29", fuente: ETIQUETA_DEMO, es_sintetico: true },
];
