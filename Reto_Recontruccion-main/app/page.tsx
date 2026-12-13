"use client";

import Grafico, { ESTADOS, SERIES } from "@/components/Grafico";
import { EnConstruccion, Encabezado, FuenteDatos, Kpi, Tabla, Tarjeta, Badge } from "@/components/ui";
import { formatoCOP, useApi } from "@/lib/api";
import { DEMO_RESUMEN } from "@/lib/demo";
import type { Resumen, Rubro } from "@/lib/tipos";

const EVOLUCION_DEMO = [
  { mes: "Jul", valor: 1_200_000_000 }, { mes: "Ago", valor: 1_650_000_000 },
  { mes: "Sep", valor: 2_100_000_000 }, { mes: "Oct", valor: 2_800_000_000 },
  { mes: "Nov", valor: 2_350_000_000 }, { mes: "Dic", valor: 1_800_000_000 },
];
const ALERTAS_DEMO = [
  { tipo: "Precio de referencia", cantidad: 2 }, { tipo: "Documentos", cantidad: 1 },
  { tipo: "Verificación", cantidad: 1 }, { tipo: "Disponibilidad", cantidad: 1 },
];

export default function CentroDeControl() {
  const { datos, error, cargando, esDemo } = useApi<Resumen>("/resumen", DEMO_RESUMEN);
  const resumen = datos?.rubros.length ? datos : DEMO_RESUMEN;
  const usandoDemo = esDemo || !datos?.rubros.length;
  const ejecucion = resumen.kpis.presupuesto_total
    ? (resumen.kpis.asignado / resumen.kpis.presupuesto_total) * 100
    : 0;
  const comprasEvaluadas = resumen.decisiones.reduce((total, decision) => total + decision.n, 0);

  return (
    <>
      <Encabezado titulo="Centro de Control" subtitulo="Panorama consolidado de recursos, alertas y cobertura" />
      <FuenteDatos esDemo={usandoDemo} error={error} />
      {cargando && <p className="-mt-3 mb-4 text-xs text-texto-3">Actualizando el resumen desde la API…</p>}
      {resumen && (
        <>
          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
            <Kpi etiqueta="Presupuesto consolidado" valor={formatoCOP(resumen.kpis.presupuesto_total)} />
            <Kpi etiqueta="Asignado" valor={formatoCOP(resumen.kpis.asignado)} />
            <Kpi etiqueta="Disponible" valor={formatoCOP(resumen.kpis.disponible)} />
            <Kpi etiqueta="Pagado" valor={formatoCOP(resumen.kpis.pagado)} />
          </div>
          <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-5">
            <Kpi etiqueta="Ejecución" valor={`${ejecucion.toLocaleString("es-CO", { maximumFractionDigits: 1 })}%`} />
            <Kpi etiqueta="Actores" valor={resumen.kpis.actores} />
            <Kpi etiqueta="Proveedores" valor={resumen.kpis.proveedores} />
            <Kpi etiqueta="Alertas activas" valor={resumen.kpis.alertas} />
            <Kpi etiqueta="Compras evaluadas" valor={comprasEvaluadas} />
          </div>

          <Tarjeta titulo="Estado de los rubros (COP)">
            <Grafico
              data={[
                {
                  type: "bar", name: "Asignado", x: resumen.rubros.map((r) => r.nombre), y: resumen.rubros.map((r) => r.asignado),
                  marker: { color: SERIES[0], line: { color: "#ffffff", width: 2 } },
                  hovertemplate: "%{x}<br>Asignado: $%{y:,.0f}<extra></extra>",
                },
                {
                  type: "bar", name: "Saldo disponible", x: resumen.rubros.map((r) => r.nombre), y: resumen.rubros.map((r) => r.saldo),
                  marker: { color: SERIES[1], line: { color: "#ffffff", width: 2 } },
                  hovertemplate: "%{x}<br>Saldo: $%{y:,.0f}<extra></extra>",
                },
              ]}
              layout={{ barmode: "stack", yaxis: { tickprefix: "$", tickformat: ".2s" } }}
            />
            <Tabla<Rubro>
              filas={resumen.rubros}
              columnas={[
                { clave: "nombre", titulo: "Rubro" },
                { clave: "tope", titulo: "Tope", formato: (v) => formatoCOP(v as number) },
                { clave: "asignado", titulo: "Asignado", formato: (v) => formatoCOP(v as number) },
                { clave: "saldo", titulo: "Saldo", formato: (v) => formatoCOP(v as number) },
                { clave: "estado", titulo: "Estado" },
              ]}
            />
          </Tarjeta>

          <div className="grid gap-0 xl:grid-cols-2 xl:gap-6">
            <Tarjeta titulo="Decisiones del motor">
              {resumen.decisiones.length ? <Grafico
                alto={230}
                data={[{
                  type: "bar", orientation: "h",
                  y: resumen.decisiones.map((d) => d.decision), x: resumen.decisiones.map((d) => d.n),
                  marker: { color: resumen.decisiones.map((d) => ESTADOS[d.decision]) },
                  text: resumen.decisiones.map((d) => String(d.n)), textposition: "outside",
                  hovertemplate: "%{y}: %{x}<extra></extra>",
                }]}
                layout={{ margin: { t: 10, r: 30, b: 30, l: 90 }, xaxis: { title: { text: "Solicitudes" }, rangemode: "tozero" } }}
              /> : <p className="py-12 text-center text-sm text-texto-2">No hay decisiones para mostrar.</p>}
            </Tarjeta>

            <Tarjeta titulo="Evolución de asignaciones">
              {usandoDemo ? <>
                <div className="mb-2"><Badge tipo="sintetico">SERIE DE EJEMPLO</Badge></div>
                <Grafico
                  data={[{
                    type: "scatter", mode: "lines+markers", name: "Asignaciones de ejemplo",
                    x: EVOLUCION_DEMO.map((p) => p.mes), y: EVOLUCION_DEMO.map((p) => p.valor),
                    line: { color: SERIES[0], width: 3 }, marker: { size: 8 },
                    hovertemplate: "%{x}<br>%{y:$,.0f}<extra></extra>",
                  }]}
                  layout={{
                    yaxis: { tickprefix: "$", tickformat: ".2s", title: { text: "COP" } },
                  }}
                />
              </> : <p className="rounded-lg bg-superficie-2 px-4 py-10 text-center text-sm text-texto-2">La API aún no entrega una serie histórica de asignaciones para este gráfico.</p>}
            </Tarjeta>
          </div>

          <Tarjeta titulo="Distribución de alertas">
            {usandoDemo ? <>
              <div className="mb-2"><Badge tipo="sintetico">CONTEOS DE EJEMPLO · NO SON ALERTAS REALES</Badge></div>
              <Grafico alto={250} data={[{
                type: "bar", orientation: "h", y: ALERTAS_DEMO.map((a) => a.tipo), x: ALERTAS_DEMO.map((a) => a.cantidad),
                marker: { color: [SERIES[1], "#c2413a", "#d89a25", SERIES[0] ] },
                hovertemplate: "%{y}: %{x}<extra></extra>",
              }]} layout={{ xaxis: { title: { text: "Alertas de ejemplo" }, rangemode: "tozero" }, yaxis: { automargin: true } }} />
            </> : <p className="text-sm text-texto-2">La API informa {resumen.kpis.alertas} alertas activas, pero aún no expone su clasificación. Se mostrará cuando exista ese campo en el contrato.</p>}
          </Tarjeta>
        </>
      )}
      <EnConstruccion responsable="Persona 1 + Persona 3" pendientes={[
        "Sobrecostos identificados (desde resultados del Modelo 1)",
        "Indicadores de cobertura territorial",
      ]} />
    </>
  );
}
