"use client";

import { useState } from "react";
import Grafico, { SERIES } from "@/components/Grafico";
import { Badge, Encabezado, FuenteDatos, Kpi, Tarjeta, Tabla } from "@/components/ui";
import { formatoCOP } from "@/lib/api";
import { DEMO_MUNICIPIOS, DEMO_PROVEEDORES, ETIQUETA_DEMO } from "@/lib/demo";
import { evaluarPrecio, obtenerIndicadoresEquidad } from "@/lib/services/api-ml";

const PESTANAS = ["Fuentes", "EDA", "M1 · Sobrecostos", "M2 · Proveedores", "M3 · Prioridad", "M4 · Equidad", "Evaluación", "Limitaciones"] as const;
type Pestana = typeof PESTANAS[number];
const Q1_DEMO = 20_000;
const Q3_DEMO = 30_000;

export default function Laboratorio() {
  const [activa, setActiva] = useState<Pestana>("Fuentes");
  const [ofertado, setOfertado] = useState(48_000);
  const resultado = evaluarPrecio({ precioOfertado: ofertado, precioReferencia: 25_000, q1: Q1_DEMO, q3: Q3_DEMO });
  const indicadores = obtenerIndicadoresEquidad();

  function contenido() {
    switch (activa) {
      case "Fuentes":
        return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[
            ["SECOP II", "Contratos y compras públicas", "Carga y homologación pendientes de Persona 2"],
            ["TVEC", "Acuerdos marco y compras por catálogo", "Fuente histórica pendiente de conectar"],
            ["DANE · IPC", "Índice de precios al consumidor", "Serie y ajustes por año pendientes de validar"],
            ["DANE · DIVIPOLA", "Códigos y nombres territoriales", "La carga municipal se prepara con Persona 3"],
            ["Resultados de modelos", "Scores y precios de referencia", "Contrato de lectura pendiente de Persona 2"],
            ["Proveniencia", "Fuente, fecha y versión de cada dato", "Campo obligatorio antes de publicar un resultado"],
          ].map(([nombre, descripcion, estado]) => <article key={nombre} className="rounded-lg border border-borde bg-superficie-2 p-4">
            <h3 className="font-semibold">{nombre}</h3><p className="mt-1 text-sm text-texto-2">{descripcion}</p><p className="mt-3 text-xs text-texto-3">{estado}</p>
          </article>)}
        </div>;
      case "EDA":
        return <>
          <p className="mb-3 text-sm text-texto-2">El análisis exploratorio necesita contratos históricos homologados. Esta curva solo muestra la forma del componente; no representa compras ni precios observados.</p>
          <Badge tipo="sintetico">SERIE DE DEMOSTRACIÓN</Badge>
          <Grafico data={[{
            type: "scatter", mode: "lines+markers", x: ["Jul", "Ago", "Sep", "Oct", "Nov", "Dic"],
            y: [18_000, 21_500, 23_000, 20_000, 29_000, 24_000],
            line: { color: SERIES[0], width: 3 }, marker: { size: 8 },
            hovertemplate: "%{x}<br>Precio sintético: %{y:$,.0f}<extra></extra>",
          }]} layout={{ yaxis: { tickprefix: "$", title: { text: "COP por unidad · demo" } } }} />
        </>;
      case "M1 · Sobrecostos":
        return <>
          <p className="mb-4 text-sm text-texto-2">Regla didáctica IQR para explicar una posible alerta. Los cuartiles de abajo son inventados; el Modelo 1 real todavía no está conectado.</p>
          <div className="mb-4"><Badge tipo="sintetico">CUARTILES SINTÉTICOS · NO SON BENCHMARK OFICIAL</Badge></div>
          <div className="mb-5 grid gap-3 sm:grid-cols-3">
            <Kpi etiqueta="Q1 de ejemplo" valor={formatoCOP(Q1_DEMO)} />
            <Kpi etiqueta="Q3 de ejemplo" valor={formatoCOP(Q3_DEMO)} />
            <Kpi etiqueta="Límite superior · Q3 + 1,5 × IQR" valor={formatoCOP(resultado.limite_superior)} />
          </div>
          <label className="block max-w-sm text-sm font-medium">Precio ofertado para el escenario (COP)
            <input type="number" min="1" value={ofertado} onChange={(evento) => setOfertado(Number(evento.target.value))} className="mt-1 block w-full rounded-lg border border-borde px-3 py-2" />
          </label>
          <div role="status" className={`mt-4 rounded-lg border p-4 text-sm ${resultado.alerta ? "border-amber-300 bg-amber-50 text-amber-950" : "border-emerald-200 bg-emerald-50 text-emerald-950"}`}>
            <b>{resultado.alerta ? "El escenario supera el límite de ejemplo" : "El escenario no supera el límite de ejemplo"}</b>
            <p className="mt-1">Desviación frente a la referencia sintética de {formatoCOP(resultado.precio_referencia)}: {resultado.desviacion_porcentual.toLocaleString("es-CO", { maximumFractionDigits: 1 })} %.</p>
            <p className="mt-1 text-xs">Resultado de interfaz; no es una evaluación de compra real ni una salida del modelo.</p>
          </div>
        </>;
      case "M2 · Proveedores": {
        const puntuados = DEMO_PROVEEDORES.filter((proveedor) => proveedor.score_anomalia != null);
        return <>
          <div className="mb-3"><Badge tipo="sintetico">SCORES DE EJEMPLO · NO CALCULADOS POR ISOLATION FOREST</Badge></div>
          <Grafico alto={250} data={[{
            type: "bar", x: puntuados.map((proveedor) => proveedor.razon_social), y: puntuados.map((proveedor) => proveedor.score_anomalia ?? 0),
            marker: { color: puntuados.map((proveedor) => proveedor.score_anomalia ?? 0), colorscale: [[0, SERIES[0]], [1, "#c2413a"]], cmin: 0, cmax: 1 },
            hovertemplate: "%{x}<br>Score demo: %{y:.2f}<extra></extra>",
          }]} layout={{ yaxis: { range: [0, 1], title: { text: "Score de muestra" } }, xaxis: { tickangle: -12 } }} />
          <p className="mt-3 text-sm text-texto-2">Las puntuaciones no son evidencia de fraude y no deben justificar exclusiones automáticas. La revisión humana y el contexto del proveedor son necesarios.</p>
        </>;
      }
      case "M3 · Prioridad": {
        const ordenados = [...DEMO_MUNICIPIOS].sort((a, b) => (b.indice_prioridad ?? 0) - (a.indice_prioridad ?? 0)).slice(0, 8).reverse();
        return <>
          <div className="mb-3"><Badge tipo="sintetico">ÍNDICES SINTÉTICOS · METODOLOGÍA PENDIENTE DE VALIDACIÓN</Badge></div>
          <Grafico data={[{
            type: "bar", orientation: "h", y: ordenados.map((municipio) => municipio.nombre), x: ordenados.map((municipio) => municipio.indice_prioridad ?? 0),
            marker: { color: ordenados.map((municipio) => municipio.indice_prioridad ?? 0), colorscale: [[0, "#bce8e2"], [1, "#153d46"]], cmin: 0, cmax: 1 },
            hovertemplate: "%{y}<br>Índice demo: %{x:.2f}<extra></extra>",
          }]} layout={{ xaxis: { range: [0, 1], title: { text: "Índice de ejemplo" } }, yaxis: { automargin: true } }} />
        </>;
      }
      case "M4 · Equidad": {
        const cobertura = indicadores.filter((fila) => fila.brecha.necesidad_estimada > 0).sort((a, b) => a.brecha.cobertura - b.brecha.cobertura).slice(0, 8).reverse();
        return <>
          <div className="mb-3"><Badge tipo="sintetico">NECESIDAD Y RECIBIDOS DE EJEMPLO · NO SON CIFRAS OFICIALES</Badge></div>
          <Grafico data={[{
            type: "bar", orientation: "h", y: cobertura.map((fila) => fila.nombre), x: cobertura.map((fila) => fila.brecha.cobertura * 100),
            marker: { color: SERIES[0] }, hovertemplate: "%{y}<br>Cobertura demo: %{x:.0f} %<extra></extra>",
          }]} layout={{ xaxis: { range: [0, 100], title: { text: "Cobertura de ejemplo (%)" } }, yaxis: { automargin: true } }} />
          <Tabla filas={cobertura.map((fila) => ({ municipio: fila.nombre, necesidad: fila.brecha.necesidad_estimada, recibidos: fila.brecha.recursos_recibidos, brecha: fila.brecha.brecha }))} columnas={[
            { clave: "municipio", titulo: "Municipio" },
            { clave: "necesidad", titulo: "Necesidad estimada", formato: (valor) => formatoCOP(valor as number) },
            { clave: "recibidos", titulo: "Recursos recibidos", formato: (valor) => formatoCOP(valor as number) },
            { clave: "brecha", titulo: "Brecha", formato: (valor) => formatoCOP(valor as number) },
          ]} />
        </>;
      }
      case "Evaluación":
        return <>
          <p className="mb-4 text-sm text-texto-2">No publicamos métricas de rendimiento hasta tener entrenamiento, conjunto de validación, fecha y responsables confirmados.</p>
          <Tabla filas={[
            { modelo: "M1 · Precio", metodologia: "IQR / línea base", variables: "Pendientes de homologación", fecha: "No entrenado", metricas: "No disponibles", estado: "Diseño" },
            { modelo: "M2 · Proveedor", metodologia: "Isolation Forest (propuesto)", variables: "Pendientes de confirmar", fecha: "No entrenado", metricas: "No disponibles", estado: "Diseño" },
            { modelo: "M3 · Prioridad", metodologia: "Índice territorial", variables: "Pendientes de validación", fecha: "No calibrado", metricas: "No disponibles", estado: "Diseño" },
          ]} columnas={[
            { clave: "modelo", titulo: "Componente" }, { clave: "metodologia", titulo: "Metodología" },
            { clave: "variables", titulo: "Variables" }, { clave: "fecha", titulo: "Fecha" },
            { clave: "metricas", titulo: "Métricas" }, { clave: "estado", titulo: "Estado" },
          ]} />
        </>;
      case "Limitaciones":
        return <ul className="list-disc space-y-2 pl-5 text-sm text-texto-2">
          <li>Los valores demo no proceden de SECOP, TVEC, DANE, proveedores ni operaciones reales.</li>
          <li>Un indicador o score no prueba irregularidad ni reemplaza una revisión humana.</li>
          <li>La comparación de precios requiere homologar unidad, calidad, ubicación, fecha, impuestos y logística.</li>
          <li>Los datos territoriales deben incluir fuente, fecha de referencia y metodología reproducible.</li>
          <li>El historial de modelos y los resultados de Persona 2 todavía no están conectados a la API.</li>
        </ul>;
    }
  }

  return (
    <>
      <Encabezado titulo="Laboratorio de inteligencia" subtitulo="Fuentes, análisis y revisión de señales; los modelos no toman decisiones automáticamente" />
      <FuenteDatos esDemo error={`${ETIQUETA_DEMO} SECOP/TVEC y salidas de modelos todavía no tienen un contrato de API disponible.`} />
      <div role="tablist" aria-label="Apartados del laboratorio" className="mb-4 flex gap-1 overflow-x-auto border-b border-borde">
        {PESTANAS.map((pestana) => <button key={pestana} role="tab" aria-selected={activa === pestana} onClick={() => setActiva(pestana)}
          className={`shrink-0 border-b-2 px-3 py-2 text-sm transition ${activa === pestana ? "border-institucional font-semibold text-institucional" : "border-transparent text-texto-2 hover:text-texto"}`}>
          {pestana}
        </button>)}
      </div>
      <Tarjeta><div role="tabpanel" className="text-sm text-texto">{contenido()}</div></Tarjeta>
      <p className="mb-5 rounded-lg bg-superficie-2 px-4 py-3 text-xs text-texto-2">{ETIQUETA_DEMO}</p>
    </>
  );
}
