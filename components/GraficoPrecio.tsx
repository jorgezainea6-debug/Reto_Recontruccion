"use client";

import { useMemo } from "react";
import type { Data, Layout } from "plotly.js-dist-min";
import Grafico, { SERIES } from "@/components/Grafico";
import { formatoCOP } from "@/lib/api";
import type { EvaluacionPrecio } from "@/lib/tipos";

const CRITICO = "#d03b3b";

/** Distribución histórica (cada punto = 2 % de las compras comparables) + banda esperada + compra ofertada. */
export default function GraficoPrecio({ e }: { e: EvaluacionPrecio }) {
  const fig = useMemo(() => {
    const d = e.distribucion_referencia;
    if (!d || !e.intervalo_esperado || e.precio_ofertado == null || e.precio_referencia == null) return null;
    const v = d.valores, of = e.precio_ofertado;
    const [q1, lim] = e.intervalo_esperado;
    const ancho = (Math.max(v[v.length - 1], of) - v[0]) / 34;
    const pilas = new Map<number, number>();
    const xs: number[] = [], ys: number[] = [], txt: string[] = [];
    v.slice(1).forEach((x, i) => {
      const b = Math.floor((x - v[0]) / ancho);
      pilas.set(b, (pilas.get(b) ?? 0) + 1);
      xs.push(v[0] + (b + 0.5) * ancho); ys.push(pilas.get(b)!);
      txt.push(`≈ ${formatoCOP(x)} · percentil ${d.percentiles[i + 1]}`);
    });
    const alto = Math.max(...pilas.values()) + 2.5;
    const data: Data[] = [
        { type: "scatter" as const, mode: "markers" as const, x: xs, y: ys, name: "Compras comparables", text: txt,
          marker: { color: SERIES[0], size: 14, line: { color: "#ffffff", width: 2 } }, hovertemplate: "%{text}<extra></extra>" },
        { type: "scatter" as const, mode: "markers" as const, x: [of], y: [alto * 0.45], name: "Precio ofertado",
          marker: { color: CRITICO, size: 26, line: { color: "#ffffff", width: 3 } },
          hovertemplate: `Precio ofertado ${formatoCOP(of)}<extra></extra>` },
    ];
    const layout: Partial<Layout> = {
        showlegend: false, margin: { t: 30, r: 20, b: 60, l: 20 },
        yaxis: { visible: false, range: [-1.5, alto] },
        xaxis: { tickprefix: "$", tickformat: ",.0f", gridcolor: "rgba(0,0,0,0)" },
        shapes: [
          { type: "rect" as const, x0: q1, x1: lim, y0: -1.5, y1: alto, fillcolor: "#cde2fb", opacity: 0.55, line: { width: 0 }, layer: "below" as const },
          { type: "line" as const, x0: e.precio_referencia, x1: e.precio_referencia, y0: -1.5, y1: alto, line: { color: "#52514e", width: 1.5, dash: "dash" as const } },
          { type: "line" as const, x0: lim, x1: lim, y0: -1.5, y1: alto, line: { color: "#0b0b0b", width: 2 } },
        ],
        annotations: [
          { x: q1, y: alto, xanchor: "left" as const, yanchor: "top" as const, showarrow: false,
            text: `Rango esperado: ${formatoCOP(q1)} – ${formatoCOP(lim)}`, font: { color: "#52514e", size: 13 } },
          { x: e.precio_referencia, y: -1.2, showarrow: false, text: `Mediana ${formatoCOP(e.precio_referencia)}`,
            bgcolor: "#fcfcfb", font: { color: "#52514e", size: 12 } },
          { x: lim, y: -1.2, xanchor: "right" as const, showarrow: false, text: "Límite Q3 + 1,5×IQR", bgcolor: "#fcfcfb", font: { size: 12 } },
          { x: of, y: alto * 0.45, ax: -40, ay: -70, showarrow: true, arrowcolor: "#52514e", bgcolor: "#ffffff",
            text: `<b>${formatoCOP(of)} · ${(e.veces_mediana ?? 0).toFixed(1).replace(".", ",")} veces la mediana</b>`,
            font: { size: 13, color: "#0b0b0b" } },
        ],
    };
    return { data, layout };
  }, [e]);
  if (!fig) return null;
  return (
    <>
      <Grafico data={fig.data} layout={fig.layout} alto={340} />
      <p className="text-xs text-texto-2">Cada punto azul = 2 % de las compras públicas comparables (pesos constantes). Banda = rango esperado; línea negra = límite de revisión.</p>
    </>
  );
}
