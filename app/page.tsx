"use client";

import Grafico, { ESTADOS, SERIES } from "@/components/Grafico";
import { Aviso, EnConstruccion, Encabezado, Kpi, Tabla, Tarjeta } from "@/components/ui";
import { formatoCOP, useApi } from "@/lib/api";
import type { Resumen, Rubro } from "@/lib/tipos";

export default function CentroDeControl() {
  const { datos, error, cargando } = useApi<Resumen>("/resumen");

  return (
    <>
      <Encabezado titulo="Centro de Control" subtitulo="Panorama consolidado de recursos, alertas y cobertura" />
      <Aviso error={error} cargando={cargando} />
      {datos && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
            <Kpi etiqueta="Presupuesto consolidado" valor={formatoCOP(datos.kpis.presupuesto_total)} />
            <Kpi etiqueta="Asignado" valor={formatoCOP(datos.kpis.asignado)} />
            <Kpi etiqueta="Disponible" valor={formatoCOP(datos.kpis.disponible)} />
            <Kpi etiqueta="Pagado" valor={formatoCOP(datos.kpis.pagado)} />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <Kpi etiqueta="Actores" valor={datos.kpis.actores} />
            <Kpi etiqueta="Proveedores" valor={datos.kpis.proveedores} />
            <Kpi etiqueta="Alertas activas" valor={datos.kpis.alertas} />
            <Kpi etiqueta="Compras retenidas" valor={datos.kpis.retenidas} />
          </div>

          <Tarjeta titulo="Estado de los rubros (COP)">
            <Grafico
              data={[
                {
                  type: "bar", name: "Asignado", x: datos.rubros.map((r) => r.nombre), y: datos.rubros.map((r) => r.asignado),
                  marker: { color: SERIES[0], line: { color: "#ffffff", width: 2 } },
                  hovertemplate: "%{x}<br>Asignado: $%{y:,.0f}<extra></extra>",
                },
                {
                  type: "bar", name: "Saldo disponible", x: datos.rubros.map((r) => r.nombre), y: datos.rubros.map((r) => r.saldo),
                  marker: { color: SERIES[1], line: { color: "#ffffff", width: 2 } },
                  hovertemplate: "%{x}<br>Saldo: $%{y:,.0f}<extra></extra>",
                },
              ]}
              layout={{ barmode: "stack", yaxis: { tickprefix: "$", tickformat: ".2s" } }}
            />
            <Tabla<Rubro>
              filas={datos.rubros}
              columnas={[
                { clave: "nombre", titulo: "Rubro" },
                { clave: "tope", titulo: "Tope", formato: (v) => formatoCOP(v as number) },
                { clave: "asignado", titulo: "Asignado", formato: (v) => formatoCOP(v as number) },
                { clave: "saldo", titulo: "Saldo", formato: (v) => formatoCOP(v as number) },
                { clave: "estado", titulo: "Estado" },
              ]}
            />
          </Tarjeta>

          {datos.decisiones.length > 0 && (
            <Tarjeta titulo="Decisiones del motor (número de asignaciones)">
              <Grafico
                alto={200}
                data={[{
                  type: "bar", orientation: "h",
                  y: datos.decisiones.map((d) => d.decision), x: datos.decisiones.map((d) => d.n),
                  marker: { color: datos.decisiones.map((d) => ESTADOS[d.decision]) },
                  text: datos.decisiones.map((d) => String(d.n)), textposition: "outside",
                  hovertemplate: "%{y}: %{x}<extra></extra>",
                }]}
                layout={{ margin: { t: 10, r: 30, b: 30, l: 90 } }}
              />
            </Tarjeta>
          )}
        </>
      )}
      <EnConstruccion responsable="Persona 1 + Persona 3" pendientes={[
        "Sobrecostos identificados (desde resultados del Modelo 1)",
        "Indicadores de cobertura territorial",
      ]} />
    </>
  );
}
