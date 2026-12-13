"use client";

import { useEffect, useRef } from "react";
import type { Config, Data, Layout } from "plotly.js-dist-min";

/** Layout base: ejes y grilla recesivos, tipografía de la app, tooltips activos. */
const BASE: Partial<Layout> = {
  font: { family: "var(--font-geist-sans), Arial, sans-serif", size: 12, color: "#52514e" },
  paper_bgcolor: "rgba(0,0,0,0)",
  plot_bgcolor: "rgba(0,0,0,0)",
  margin: { t: 10, r: 10, b: 40, l: 60 },
  xaxis: { gridcolor: "#eceae4", zeroline: false, linecolor: "#dfe5ec" },
  yaxis: { gridcolor: "#eceae4", zeroline: false, linecolor: "#dfe5ec" },
  legend: { orientation: "h", y: -0.18 },
  hoverlabel: { bgcolor: "#ffffff", bordercolor: "#dfe5ec", font: { color: "#0b0b0b" } },
  barcornerradius: 4,
  separators: ",.",
};

const CONFIG: Partial<Config> = { displaylogo: false, responsive: true, locale: "es" };

/** Wrapper mínimo de Plotly (carga diferida, sin SSR). */
export default function Grafico({ data, layout, alto = 320, etiqueta = "Gráfico interactivo; los valores también están en la tabla o el texto de esta tarjeta" }: { data: Data[]; layout?: Partial<Layout>; alto?: number; etiqueta?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    let vivo = true;
    import("plotly.js-dist-min").then((Plotly) => {
      if (!vivo || !el) return;
      Plotly.react(el, data, {
        ...BASE,
        ...layout,
        xaxis: { ...BASE.xaxis, ...layout?.xaxis },
        yaxis: { ...BASE.yaxis, ...layout?.yaxis },
        height: alto,
      }, CONFIG);
    });
    return () => {
      vivo = false;
      if (el) import("plotly.js-dist-min").then((Plotly) => Plotly.purge(el));
    };
  }, [data, layout, alto]);

  return <div ref={ref} role="figure" aria-label={etiqueta} style={{ minHeight: alto }} />;
}

/** Colores de datos (validados para daltonismo: ver skill dataviz). */
export const SERIES = ["#0d9488", "#e2a62b"];
export const ESTADOS = { ELEGIBLE: "#0d9488", REVISION: "#d89a25", BLOQUEADA: "#c2413a" } as const;
export const SECUENCIAL_AZUL: [number, string][] = [
  [0, "#bce8e2"], [0.5, "#0d9488"], [1, "#153d46"],
];
