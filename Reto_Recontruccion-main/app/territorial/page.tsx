"use client";

import { useMemo, useState } from "react";
import Grafico, { SECUENCIAL_AZUL } from "@/components/Grafico";
import { Badge, Encabezado, FuenteDatos, Kpi, Tarjeta } from "@/components/ui";
import { DEMO_MUNICIPIOS } from "@/lib/demo";
import { formatoCOP, formatoNum, useApi } from "@/lib/api";
import type { Municipio } from "@/lib/tipos";

const FORMATO_PORCENTAJE = new Intl.NumberFormat("es-CO", {
  style: "percent",
  maximumFractionDigits: 0,
});

export default function Territorial() {
  const { datos, error, cargando, esDemo } = useApi<Municipio[]>("/municipios", DEMO_MUNICIPIOS);
  const [busqueda, setBusqueda] = useState("");
  const [departamento, setDepartamento] = useState("Todos");

  const municipios: Municipio[] = datos?.length ? datos : DEMO_MUNICIPIOS;
  const usandoDemo = esDemo || !datos?.length;
  const departamentos = useMemo(
    () => [...new Set(municipios.map((m) => m.departamento))].sort((a, b) => a.localeCompare(b, "es")),
    [municipios],
  );
  const filtrados = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase("es");
    return municipios
      .filter((m) => departamento === "Todos" || m.departamento === departamento)
      .filter((m) => !termino || `${m.nombre} ${m.cod_dane} ${m.departamento}`.toLocaleLowerCase("es").includes(termino))
      .sort((a, b) => (b.personas_afectadas ?? 0) - (a.personas_afectadas ?? 0));
  }, [municipios, busqueda, departamento]);

  const resumen = useMemo(() => {
    const afectados = filtrados.reduce((suma, m) => suma + (m.personas_afectadas ?? 0), 0);
    const asignado = filtrados.reduce((suma, m) => suma + (m.asignado ?? 0), 0);
    const indices = filtrados.flatMap((m) => m.indice_vulnerabilidad == null ? [] : [m.indice_vulnerabilidad]);
    const vulnerabilidad = indices.length ? indices.reduce((suma, valor) => suma + valor, 0) / indices.length : null;
    const brechas = filtrados.filter((m) => m.necesidad_estimada != null && m.recursos_recibidos != null);
    const brecha = brechas.length
      ? brechas.reduce((suma, m) => suma + Math.max(0, (m.necesidad_estimada ?? 0) - (m.recursos_recibidos ?? 0)), 0)
      : null;
    return { afectados, asignado, vulnerabilidad, brecha };
  }, [filtrados]);

  const grafico = useMemo(() => {
    const principales = filtrados.slice(0, 8).reverse();
    return [{
      type: "bar" as const,
      orientation: "h" as const,
      x: principales.map((m) => m.personas_afectadas ?? 0),
      y: principales.map((m) => m.nombre),
      marker: {
        color: principales.map((m) => m.indice_vulnerabilidad ?? 0),
        colorscale: SECUENCIAL_AZUL,
        cmin: 0,
        cmax: 1,
        colorbar: { title: { text: "Vulnerabilidad" }, thickness: 12 },
        line: { color: "#ffffff", width: 1 },
      },
      customdata: principales.map((m) => [m.departamento, m.indice_vulnerabilidad ?? 0]),
      hovertemplate: "%{y} · %{customdata[0]}<br>Afectados: %{x:,}<br>Vulnerabilidad: %{customdata[1]:.0%}<extra></extra>",
    }];
  }, [filtrados]);

  const mapa = useMemo(() => {
    const ubicados = filtrados.filter((m) => m.latitud != null && m.longitud != null);
    return [{
      type: "scattergeo" as const,
      mode: "markers+text" as const,
      lon: ubicados.map((m) => m.longitud ?? 0),
      lat: ubicados.map((m) => m.latitud ?? 0),
      text: ubicados.map((m) => m.nombre),
      textposition: "top center" as const,
      customdata: ubicados.map((m) => [m.departamento, m.personas_afectadas ?? 0, m.indice_prioridad ?? 0]),
      marker: {
        size: ubicados.map((m) => Math.max(8, Math.min(24, Math.sqrt((m.personas_afectadas ?? 0) / 1500)))),
        color: ubicados.map((m) => m.indice_vulnerabilidad ?? 0),
        colorscale: SECUENCIAL_AZUL,
        cmin: 0,
        cmax: 1,
        colorbar: { title: { text: "Vulnerabilidad" }, thickness: 12 },
        line: { color: "#ffffff", width: 1 },
        opacity: 0.88,
      },
      hovertemplate: "%{text} · %{customdata[0]}<br>Afectados: %{customdata[1]:,}<br>Prioridad: %{customdata[2]:.0%}<extra></extra>",
    }];
  }, [filtrados]);

  const borrarFiltros = () => {
    setBusqueda("");
    setDepartamento("Todos");
  };

  return (
    <div className="mx-auto max-w-[1500px]">
      <Encabezado
        titulo="Impacto territorial y equidad"
        subtitulo="Explora las necesidades, la vulnerabilidad y los recursos asignados por municipio."
      />
      <FuenteDatos esDemo={usandoDemo} haySinteticos={Boolean(datos?.some((m) => m.es_sintetico))} error={error} />
      {cargando && <p className="-mt-3 mb-4 text-xs text-texto-3">Actualizando datos desde la API…</p>}

      <section aria-label="Resumen territorial" className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi etiqueta="Municipios en vista" valor={formatoNum(filtrados.length)} />
        <Kpi etiqueta="Personas afectadas" valor={formatoNum(resumen.afectados)} />
        <Kpi etiqueta="Recursos asignados" valor={formatoCOP(resumen.asignado)} />
        <Kpi etiqueta="Vulnerabilidad promedio" valor={resumen.vulnerabilidad == null ? "—" : FORMATO_PORCENTAJE.format(resumen.vulnerabilidad)} />
        <Kpi etiqueta="Brecha estimada (COP)" valor={resumen.brecha == null ? "Sin dato" : formatoCOP(resumen.brecha)} />
      </section>

      <Tarjeta>
        <div className="grid gap-4 md:grid-cols-[minmax(220px,1fr)_minmax(220px,0.7fr)_auto] md:items-end">
          <label className="block text-sm font-medium text-texto">
            Buscar municipio o código DANE
            <input
              value={busqueda}
              onChange={(evento) => setBusqueda(evento.target.value)}
              placeholder="Ej. Cartagena o 13001"
              className="mt-1.5 block w-full rounded-lg border border-borde bg-white px-3 py-2 font-normal outline-none transition focus:border-institucional focus:ring-2 focus:ring-institucional/20"
            />
          </label>
          <label className="block text-sm font-medium text-texto">
            Departamento
            <select
              value={departamento}
              onChange={(evento) => setDepartamento(evento.target.value)}
              className="mt-1.5 block w-full rounded-lg border border-borde bg-white px-3 py-2 outline-none transition focus:border-institucional focus:ring-2 focus:ring-institucional/20"
            >
              <option value="Todos">Todos los departamentos</option>
              {departamentos.map((nombre) => <option key={nombre} value={nombre}>{nombre}</option>)}
            </select>
          </label>
          <button
            type="button"
            onClick={borrarFiltros}
            disabled={!busqueda && departamento === "Todos"}
            className="rounded-lg border border-borde px-4 py-2 text-sm font-medium text-texto-2 transition hover:bg-superficie-2 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Limpiar filtros
          </button>
        </div>
      </Tarjeta>

      <div className="grid gap-0 xl:grid-cols-[minmax(0,1.65fr)_minmax(280px,0.8fr)] xl:gap-6">
        <Tarjeta titulo="Municipios con más personas afectadas">
          <p className="-mt-2 mb-2 text-sm text-texto-2">Hasta 8 municipios · el color representa el índice de vulnerabilidad.</p>
          {filtrados.length ? (
            <Grafico data={grafico} alto={Math.max(280, Math.min(filtrados.length, 8) * 46)} layout={{
              margin: { t: 8, r: 48, b: 40, l: 120 },
              xaxis: { title: { text: "Personas afectadas" }, rangemode: "tozero" },
              yaxis: { automargin: true },
              showlegend: false,
            }} />
          ) : (
            <p className="py-12 text-center text-sm text-texto-2">No hay municipios que coincidan con estos filtros.</p>
          )}
        </Tarjeta>

        <Tarjeta titulo="Lectura del indicador">
          <div className="space-y-4 text-sm text-texto-2">
            <div>
              <p className="font-semibold text-texto">Índice de vulnerabilidad</p>
              <p className="mt-1">Resume el valor disponible entre 0 y 1. Un valor mayor señala mayor vulnerabilidad según la fuente cargada.</p>
            </div>
            <div className="flex items-center gap-3" aria-label="Escala de vulnerabilidad de baja a alta">
              <span className="text-xs">Baja</span>
              <span className="h-2 flex-1 rounded-full bg-gradient-to-r from-[#bce8e2] via-[#0d9488] to-[#153d46]" />
              <span className="text-xs">Alta</span>
            </div>
            <div className="rounded-lg bg-superficie-2 p-3">
              <p className="font-semibold text-texto">Cómo leer esta vista</p>
              <p className="mt-1">El orden prioriza personas afectadas. La asignación de recursos y la vulnerabilidad son indicadores separados; por sí solos no determinan elegibilidad.</p>
            </div>
          </div>
        </Tarjeta>
      </div>

      <Tarjeta titulo={usandoDemo ? "Mapa territorial · ejemplo" : "Mapa territorial"}>
        {usandoDemo && <div className="mb-2"><Badge tipo="sintetico">UBICACIONES Y VALORES DE DEMOSTRACIÓN</Badge></div>}
        {filtrados.some((m) => m.latitud != null && m.longitud != null) ? <Grafico data={mapa} alto={440} layout={{
          margin: { t: 8, r: 24, b: 8, l: 24 },
          showlegend: false,
          geo: {
            scope: "south america",
            center: { lat: 4.6, lon: -74 },
            projection: { type: "mercator" },
            fitbounds: "locations",
            showland: true,
            landcolor: "#f1f6f5",
            showcountries: true,
            countrycolor: "#c9d8d5",
            showocean: true,
            oceancolor: "#eaf3f5",
            bgcolor: "rgba(0,0,0,0)",
          },
        }} /> : <p className="py-10 text-center text-sm text-texto-2">No hay coordenadas disponibles para los municipios filtrados.</p>}
        <p className="mt-2 text-xs text-texto-2">El tamaño del punto representa personas afectadas y el color representa vulnerabilidad. Los indicadores solo se comparan cuando la fuente está disponible.</p>
      </Tarjeta>

      <Tarjeta titulo="Detalle por municipio">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-texto-2">
          <p>Mostrando {formatoNum(filtrados.length)} de {formatoNum(municipios.length)} municipios</p>
          <p>Orden: personas afectadas, de mayor a menor</p>
        </div>
        {filtrados.length ? (
          <div className="overflow-x-auto rounded-lg border border-borde">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-superficie-2 text-xs uppercase tracking-wide text-texto-2">
                <tr>
                  <th scope="col" className="px-3 py-3 font-medium">Código DANE</th>
                  <th scope="col" className="px-3 py-3 font-medium">Municipio</th>
                  <th scope="col" className="px-3 py-3 font-medium">Departamento</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">Población</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">Afectados</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">Necesidad estimada</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">Recibido</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">Brecha</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">Prioridad</th>
                  <th scope="col" className="px-3 py-3 font-medium">Vulnerabilidad</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">Asignado</th>
                  <th scope="col" className="px-3 py-3 font-medium">Fuente</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((municipio) => {
                  const valor = municipio.indice_vulnerabilidad;
                  const porcentaje = valor == null ? null : Math.max(0, Math.min(1, valor)) * 100;
                  return (
                    <tr key={municipio.cod_dane} className="border-t border-borde/70 transition hover:bg-superficie-2">
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-texto-2">{municipio.cod_dane}</td>
                      <th scope="row" className="whitespace-nowrap px-3 py-3 font-semibold text-texto">{municipio.nombre}</th>
                      <td className="whitespace-nowrap px-3 py-3 text-texto-2">{municipio.departamento}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatoNum(municipio.poblacion)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">{formatoNum(municipio.personas_afectadas)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatoCOP(municipio.necesidad_estimada)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatoCOP(municipio.recursos_recibidos)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{municipio.necesidad_estimada == null || municipio.recursos_recibidos == null ? "—" : formatoCOP(Math.max(0, (municipio.necesidad_estimada ?? 0) - (municipio.recursos_recibidos ?? 0)))}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{municipio.indice_prioridad == null ? "—" : FORMATO_PORCENTAJE.format(municipio.indice_prioridad)}</td>
                      <td className="min-w-40 px-3 py-3">
                        {porcentaje == null ? <span className="text-texto-3">Sin dato</span> : (
                          <div className="flex items-center gap-2">
                            <span className="h-1.5 w-20 overflow-hidden rounded-full bg-superficie-2" aria-hidden="true">
                              <span className="block h-full rounded-full bg-institucional" style={{ width: `${porcentaje}%` }} />
                            </span>
                            <span className="tabular-nums">{FORMATO_PORCENTAJE.format(valor ?? 0)}</span>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatoCOP(municipio.asignado)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-texto-2">
                        {municipio.es_sintetico ? <Badge tipo="sintetico" /> : municipio.fuente || "Sin fuente"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-lg bg-superficie-2 px-4 py-10 text-center text-sm text-texto-2">No encontramos municipios con esos filtros. Prueba otro nombre o departamento.</p>
        )}
      </Tarjeta>
    </div>
  );
}
