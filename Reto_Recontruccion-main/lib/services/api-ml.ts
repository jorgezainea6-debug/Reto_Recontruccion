import { DEMO_MUNICIPIOS, DEMO_PROVEEDORES, ETIQUETA_DEMO } from "@/lib/demo";
import type { BrechaDemo, Municipio, ResultadoPrecioDemo } from "@/lib/tipos";

/**
 * Adaptador temporal para la interfaz. No llama ni sustituye los modelos de Persona 2.
 * Cada resultado lleva fuente/flag sintético y no debe usarse para una decisión real.
 */
export function evaluarPrecio(entrada: {
  precioOfertado: number;
  precioReferencia: number;
  limiteSuperior?: number;
  q1?: number;
  q3?: number;
}): ResultadoPrecioDemo {
  const precioReferencia = Math.max(0, entrada.precioReferencia);
  const limiteCalculado = entrada.q1 != null && entrada.q3 != null
    ? entrada.q3 + 1.5 * Math.max(0, entrada.q3 - entrada.q1)
    : entrada.limiteSuperior ?? precioReferencia;
  const desviacion = precioReferencia > 0
    ? ((entrada.precioOfertado - precioReferencia) / precioReferencia) * 100
    : 0;
  return {
    precio_ofertado: entrada.precioOfertado,
    precio_referencia: precioReferencia,
    limite_superior: limiteCalculado,
    desviacion_porcentual: desviacion,
    alerta: entrada.precioOfertado > limiteCalculado,
    fuente: `${ETIQUETA_DEMO} No se consultó el Modelo 1.`,
    es_sintetico: true,
  };
}

export function evaluarProveedor(nit: string) {
  const proveedor = DEMO_PROVEEDORES.find((item) => item.nit === nit);
  return {
    nit,
    score_anomalia: proveedor?.score_anomalia ?? null,
    fuente: `${ETIQUETA_DEMO} No se consultó el Modelo 2.`,
    es_sintetico: true as const,
  };
}

export function calcularBrecha(entrada: {
  codigoDane: string;
  necesidadEstimada: number;
  recursosRecibidos: number;
}): BrechaDemo {
  const necesidad = Math.max(0, entrada.necesidadEstimada);
  const recibidos = Math.max(0, entrada.recursosRecibidos);
  return {
    codigo_dane: entrada.codigoDane,
    necesidad_estimada: necesidad,
    recursos_recibidos: recibidos,
    brecha: Math.max(0, necesidad - recibidos),
    cobertura: necesidad === 0 ? 0 : Math.min(1, recibidos / necesidad),
    fuente: ETIQUETA_DEMO,
    es_sintetico: true,
  };
}

export function obtenerIndicadoresEquidad(municipios: Municipio[] = DEMO_MUNICIPIOS) {
  return municipios.map((municipio) => ({
    codigo_dane: municipio.cod_dane,
    nombre: municipio.nombre,
    indice_prioridad: municipio.indice_prioridad,
    indice_vulnerabilidad: municipio.indice_vulnerabilidad,
    brecha: calcularBrecha({
      codigoDane: municipio.cod_dane,
      necesidadEstimada: municipio.necesidad_estimada ?? 0,
      recursosRecibidos: municipio.recursos_recibidos ?? 0,
    }),
    fuente: ETIQUETA_DEMO,
    es_sintetico: true as const,
  }));
}
