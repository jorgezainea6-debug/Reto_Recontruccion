"use client";

import { useEffect, useMemo, useState } from "react";
import type { Data } from "plotly.js-dist-min";
import Grafico, { SECUENCIAL_AZUL } from "@/components/Grafico";

/** Municipio tal como llega en /api/necesidades. */
export type MunicipioApi = { id: string; nombre: string; departamento: string; fuente: string };
/** Resumen de la emergencia por municipio, calculado en la página a partir de las necesidades. */
export type ResumenMunicipio = { municipio: MunicipioApi; necesidades: number; sinCobertura: number };

type Dane = { c: string; n: string; d: string; la: number; lo: number; p: number | null; i: number | null };
type ArchivoDane = { fuente: string; municipios: Dane[] };

/**
 * Un municipio solo se ubica con coordenadas del DANE si su código es DIVIPOLA (5 dígitos),
 * existe en el archivo de referencia y su fuente no es de demostración.
 * Los D0001…D0008 del seed son sintéticos y nunca se dibujan como si fueran del DANE.
 */
export const esSintetico = (m: MunicipioApi) => !/^\d{5}$/.test(m.id) || /DEMO|sint/i.test(m.fuente);

const fmt = new Intl.NumberFormat("es-CO");

export default function MapaTerritorial({ resumen }: { resumen: ResumenMunicipio[] }) {
  const [dane, setDane] = useState<ArchivoDane | null>(null);
  const [error, setError] = useState(false);

  // Carga diferida: el archivo de referencia (≈115 KB) solo se descarga en esta vista.
  useEffect(() => {
    let vivo = true;
    import("@/lib/dane-municipios.json")
      .then(m => vivo && setDane(m.default as ArchivoDane))
      .catch(() => vivo && setError(true));
    return () => { vivo = false; };
  }, []);

  const porCodigo = useMemo(() => new Map((dane?.municipios ?? []).map(m => [m.c, m])), [dane]);
  const ubicados = resumen.filter(r => !esSintetico(r.municipio) && porCodigo.has(r.municipio.id));
  const sinteticos = resumen.filter(r => esSintetico(r.municipio));
  const sinHomologar = resumen.filter(r => !esSintetico(r.municipio) && dane && !porCodigo.has(r.municipio.id));

  const data = useMemo<Data[]>(() => {
    if (!dane) return [];
    const ctx = dane.municipios.filter(m => m.i !== null);
    const capas: Data[] = [{
      type: "scattergeo", name: "Municipios DANE (contexto)", showlegend: false,
      lon: ctx.map(m => m.lo), lat: ctx.map(m => m.la),
      customdata: ctx.map(m => [m.n, m.d, m.i, m.p === null ? "sin dato" : fmt.format(m.p)]),
      hovertemplate: "<b>%{customdata[0]}</b> · %{customdata[1]}<br>IPM: %{customdata[2]} %<br>Población 2018: %{customdata[3]}<extra>DANE</extra>",
      mode: "markers",
      marker: {
        size: 6, opacity: 0.85, color: ctx.map(m => m.i as number), colorscale: SECUENCIAL_AZUL, cmin: 0, cmax: 100,
        line: { width: 0 },
        colorbar: { title: { text: "IPM (%)" }, thickness: 10, len: 0.6, outlinewidth: 0 },
      },
    }];
    const marcados = ubicados.map(r => ({ r, d: porCodigo.get(r.municipio.id)! }));
    if (marcados.length) capas.push({
      type: "scattergeo", name: "Municipios de la emergencia", showlegend: true,
      lon: marcados.map(x => x.d.lo), lat: marcados.map(x => x.d.la),
      customdata: marcados.map(x => [x.d.n, x.d.d, x.r.necesidades, x.r.sinCobertura, x.d.i ?? "sin dato"]),
      hovertemplate: "<b>%{customdata[0]}</b> · %{customdata[1]}<br>Necesidades: %{customdata[2]} (sin cobertura: %{customdata[3]})<br>IPM: %{customdata[4]} %<extra></extra>",
      mode: "markers",
      // Anillo de superficie de 2px para separarlos de la capa de contexto.
      marker: { size: 13, color: "#e2a62b", line: { width: 2, color: "#ffffff" } },
    });
    return capas;
  }, [dane, ubicados, porCodigo]);

  if (error) return <p className="text-sm text-red-800">No se pudo cargar la referencia del DANE.</p>;
  if (!dane) return <p className="text-sm text-texto-3">Cargando referencia DANE…</p>;

  return (
    <div>
      <p className="mb-2 text-xs text-texto-2">
        Contexto real: los {fmt.format(dane.municipios.length)} municipios de Colombia coloreados por índice de pobreza
        multidimensional (IPM). Fuente: {dane.fuente}.
      </p>
      <Grafico data={data} alto={480} layout={{
        margin: { t: 0, r: 0, b: 0, l: 0 },
        legend: { orientation: "h", y: 0, x: 0 },
        geo: {
          scope: "south america", resolution: 50, showcountries: true, countrycolor: "#c9c6bd",
          showland: true, landcolor: "#f6f5f1", showocean: false, showlakes: false, bgcolor: "rgba(0,0,0,0)",
          lonaxis: { range: [-82.5, -66] }, lataxis: { range: [-4.5, 13.8] }, projection: { type: "mercator" },
        },
      }} />
      {ubicados.length > 0 && (
        <p className="mt-2 text-sm text-texto-2">
          <b>{ubicados.length}</b> municipio(s) de la emergencia homologados con DIVIPOLA aparecen resaltados.
        </p>
      )}
      {sinteticos.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="note">
          <p className="font-semibold">
            {sinteticos.length} municipio(s) de esta emergencia son sintéticos y no se ubican en el mapa
          </p>
          <p className="mt-1">
            Sus códigos (D0001…) no son DIVIPOLA. Se mostrarán en el mapa cuando se homologuen con un municipio real del DANE.
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {sinteticos.map(r => (
              <li key={r.municipio.id} className="rounded-full border border-amber-300 bg-white px-2 py-0.5 text-xs">
                {r.municipio.id} · {r.municipio.nombre} · {r.necesidades} necesidades
              </li>
            ))}
          </ul>
        </div>
      )}
      {sinHomologar.length > 0 && (
        <p className="mt-2 text-sm text-red-800">
          Sin coincidencia en la referencia DANE: {sinHomologar.map(r => r.municipio.id).join(", ")}.
        </p>
      )}
    </div>
  );
}
