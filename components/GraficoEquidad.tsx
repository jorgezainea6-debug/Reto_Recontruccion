"use client";

import { useMemo } from "react";
import type { Data } from "plotly.js-dist-min";
import Grafico, { ESTADOS } from "@/components/Grafico";

export type GrupoEquidad = {
  grupo: string; muestra: number; muestra_pequena: boolean;
  tasa_bloqueo_presupuestal: string | null; tasa_revision_estadistica: string | null; tasa_asignacion: string | null;
};

// Las tres tasas reutilizan los colores de estado de la app (validados para daltonismo).
const TASAS = [
  { campo: "tasa_bloqueo_presupuestal", nombre: "Bloqueo presupuestal", color: ESTADOS.BLOQUEADA },
  { campo: "tasa_revision_estadistica", nombre: "Revisión estadística", color: ESTADOS.REVISION },
  { campo: "tasa_asignacion", nombre: "Asignación", color: ESTADOS.ELEGIBLE },
] as const;

/**
 * Tasas por grupo en barras horizontales agrupadas. Cada grupo muestra su n en la etiqueta;
 * los grupos con muestra pequeña (n < 30) llevan trama diagonal y menor opacidad para que su
 * inestabilidad no dependa solo del color. Las tasas se convierten a número solo para dibujar.
 */
export default function GraficoEquidad({ grupos }: { grupos: GrupoEquidad[] }) {
  const data = useMemo<Data[]>(() => {
    const etiquetas = grupos.map(g => `${g.grupo} (n=${g.muestra})${g.muestra_pequena ? " ⚠" : ""}`);
    return TASAS.map(t => ({
      type: "bar", orientation: "h", name: t.nombre,
      y: etiquetas,
      x: grupos.map(g => (g[t.campo] === null ? null : Number(g[t.campo]))),
      customdata: grupos.map(g => [g[t.campo] ?? "sin dato", g.muestra, g.muestra_pequena ? "Muestra pequeña: tasa inestable" : ""]),
      hovertemplate: `<b>%{y}</b><br>${t.nombre}: %{customdata[0]} %<br>Solicitudes: %{customdata[1]}<br>%{customdata[2]}<extra></extra>`,
      marker: {
        color: t.color,
        opacity: grupos.map(g => (g.muestra_pequena ? 0.55 : 1)),
        pattern: { shape: grupos.map(g => (g.muestra_pequena ? "/" : "")), fillmode: "overlay", fgcolor: "#ffffff", size: 6, solidity: 0.35 },
        line: { width: 0 },
      },
    }) as Data);
  }, [grupos]);

  if (!grupos.length) return <p className="text-sm text-texto-3">Sin solicitudes para comparar en esta agrupación.</p>;

  return (
    <Grafico data={data} alto={Math.max(220, 70 * grupos.length + 90)} layout={{
      barmode: "group", bargap: 0.3, bargroupgap: 0.08,
      margin: { t: 40, r: 20, b: 50, l: 190 },
      xaxis: { title: { text: "Tasa sobre las solicitudes del grupo (%)" }, range: [0, 100], ticksuffix: " %" },
      yaxis: { autorange: "reversed", automargin: true },
      legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom" },
    }} />
  );
}
