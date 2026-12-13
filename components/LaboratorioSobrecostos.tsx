"use client";

import { useMemo } from "react";
import Grafico, { SERIES } from "@/components/Grafico";
import { Aviso, Kpi, Tarjeta } from "@/components/ui";
import { formatoCOP, formatoNum, useApi } from "@/lib/api";
import type { ResumenModelo1 } from "@/lib/tipos";

const METRICAS: [string, string, (v: number) => string][] = [
  ["n", "Compras evaluadas", (v) => formatoNum(v)],
  ["pct_con_referencia", "Con referencia comparable", (v) => `${formatoNum(v)} %`],
  ["tasa_alerta_iqr", "Tasa de alerta IQR", (v) => `${formatoNum(v * 100)} %`],
  ["tasa_alerta_gb", "Tasa de aviso Gradient Boosting", (v) => `${formatoNum(v * 100)} %`],
  ["cobertura_intervalo_90", "Cobertura intervalo P05–P95 (meta 90 %)", (v) => `${formatoNum(v * 100)} %`],
  ["error_mediano_p50_pct", "Error mediano de la mediana estimada", (v) => `${formatoNum(v)} %`],
  ["pinball_log_q95", "Pérdida pinball P95 (log)", (v) => formatoNum(v)],
];

const COLUMNAS_PERIODO: [string, string, "num" | "cop" | "txt"][] = [
  ["periodo", "Periodo", "txt"], ["compras", "Compras", "num"], ["atencion", "Atención", "num"],
  ["riesgo_alto", "Riesgo alto", "num"], ["critico", "Crítico", "num"], ["evidencia_insuficiente", "Evid. insuficiente", "num"],
  ["valor_compras_cop", "Valor compras", "cop"], ["exceso_estimado_cop", "Exceso estimado", "cop"],
];

function celda(v: string | number | null | undefined, tipo: "num" | "cop" | "txt") {
  if (v === null || v === undefined) return "—";
  if (tipo === "cop") return formatoCOP(Number(v));
  if (tipo === "num") return formatoNum(Number(v));
  return String(v);
}

function TablaSimple({ filas, columnas }: { filas: Record<string, string | number | null>[]; columnas: [string, string, "num" | "cop" | "txt"][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-borde text-left text-xs uppercase tracking-wide text-texto-2">
            {columnas.map(([k, t]) => <th key={k} className="py-2 pr-4 font-medium">{t}</th>)}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i} className="border-b border-borde/60">
              {columnas.map(([k, , tipo]) => <td key={k} className="py-2 pr-4 tabular-nums">{celda(f[k], tipo)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LaboratorioSobrecostos() {
  const { datos: d, error, cargando } = useApi<ResumenModelo1>("/laboratorio/sobrecostos");

  const curva = useMemo(() => {
    if (!d) return [];
    const x = d.inyeccion.map((f) => (f.factor === 1 ? "Precio observado" : `+${Math.round((f.factor - 1) * 100)} %`));
    const serie = (nombre: string, clave: "marcada" | "revision", color: string) => ({
      type: "scatter" as const, mode: "lines+markers" as const, name: nombre, x,
      y: d.inyeccion.map((f) => f[clave] * 100),
      line: { color, width: 2 }, marker: { color, size: 9, line: { color: "#ffffff", width: 2 } },
      hovertemplate: `${nombre}<br>%{x}: %{y:.0f} % detectado<extra></extra>`,
    });
    return [serie("Marcada (ATENCIÓN o más)", "marcada", SERIES[0]),
            serie("A revisión (RIESGO ALTO / CRÍTICO)", "revision", SERIES[1])];
  }, [d]);

  if (!d) return <Aviso error={error} cargando={cargando} />;

  return (
    <div className="space-y-0">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi etiqueta="Versión" valor={d.version} />
        <Kpi etiqueta="Compras de entrenamiento" valor={formatoNum(d.n_entrenamiento)} />
        <Kpi etiqueta="Referencias de precio" valor={formatoNum(d.referencias)} />
        <Kpi etiqueta="Datos hasta" valor={d.fecha_corte_datos} />
      </div>
      <p className="mb-4 rounded-md bg-institucional-claro px-4 py-2 text-sm">
        <b>Política de decisión:</b> {d.politica}. Foco: {d.municipio_foco.nombre} ({d.municipio_foco.cod_dane}).
      </p>

      <Tarjeta titulo="Método">
        <ol className="list-decimal pl-5 text-sm space-y-1 text-texto">
          <li>Precio por unidad base (litro, kilo, unidad o ítem de catálogo) llevado a pesos constantes con el IPC.</li>
          <li>Comparación con compras públicas del mismo producto y presentación (TVEC), primero de Cali; si hay menos de 8, del Valle del Cauca; si no, nacionales.</li>
          <li><b>RIESGO ALTO / CRÍTICO:</b> precio sobre Q3 + 1,5 × IQR (crítico si además ≥ 3 veces la mediana) → <b>REVISIÓN</b>.</li>
          <li><b>ATENCIÓN:</b> precio sobre el P95 del Gradient Boosting cuantílico → aviso informativo.</li>
          <li><b>EVIDENCIA INSUFICIENTE:</b> menos de 30 compras comparables → revisión, sin bloquear.</li>
        </ol>
      </Tarjeta>

      <Tarjeta titulo="Validación sintética: ¿cuántos sobrecostos simulados recibe una señal? (prueba 2025–2026)">
        <Grafico data={curva} alto={300}
          layout={{ yaxis: { title: { text: "% de compras detectadas" }, range: [0, 100], ticksuffix: " %" },
                    xaxis: { title: { text: "Sobrecosto simulado" } }, hovermode: "x unified" }} />
        <p className="text-xs text-texto-2">
          <b>Validación sintética, no desempeño real.</b> Entrena con compras anteriores a 2025 y prueba con 2025–2026,
          inflando los precios. ATENCIÓN (aviso) usa el P95 del Gradient Boosting; la revisión obligatoria usa el límite IQR.
        </p>
      </Tarjeta>

      <Tarjeta titulo="Sensibilidad de la regla ATENCIÓN (validación sintética: % de compras marcadas)">
        <TablaSimple filas={d.sensibilidad_atencion.map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) =>
          [k, typeof v === "number" ? `${(v * 100).toFixed(1)} %` : v])))}
          columnas={Object.keys(d.sensibilidad_atencion[0] ?? {}).map((k) => [k, k === "regla_atencion" ? "Regla" : k, "txt"])} />
        <p className="mt-2 text-xs text-texto-2">Se eligió el P95 del Gradient Boosting: menos marcas sobre precios normales y mejor aumento al inflar el precio.</p>
      </Tarjeta>

      <Tarjeta titulo="Validación temporal (entrena con compras antes de 2025, evalúa 2025–2026)">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-borde text-left text-xs uppercase tracking-wide text-texto-2">
              <th className="py-2 pr-4 font-medium">Métrica</th><th className="py-2 pr-4 font-medium">Nacional</th><th className="py-2 pr-4 font-medium">Cali</th>
            </tr>
          </thead>
          <tbody>
            {METRICAS.map(([k, t, fmt]) => (
              <tr key={k} className="border-b border-borde/60">
                <td className="py-2 pr-4">{t}</td>
                <td className="py-2 pr-4 tabular-nums">{d.validacion.nacional[k] == null ? "—" : fmt(d.validacion.nacional[k] as number)}</td>
                <td className="py-2 pr-4 tabular-nums">{d.validacion.cali[k] == null ? "—" : fmt(d.validacion.cali[k] as number)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Tarjeta>

      <Tarjeta titulo={`Resultados en ${d.municipio_foco.nombre} por periodo de estudio`}>
        <ul className="mb-3 text-xs text-texto-2 space-y-0.5">
          {Object.entries(d.periodos).map(([k, p]) => <li key={k}><b>{k}:</b> {p.contexto}</li>)}
        </ul>
        <TablaSimple filas={d.por_periodo} columnas={COLUMNAS_PERIODO} />
        <p className="mt-2 text-xs text-texto-2">
          Sin autocomparación: las referencias excluyen las compras de Cali de los años evaluados. 2010–2011 no tiene
          precios unitarios (la Tienda Virtual del Estado empezó en 2013).
        </p>
      </Tarjeta>

      <Tarjeta titulo="Compras con mayor exceso estimado (alerta IQR) — pistas para revisión, no pruebas">
        <TablaSimple filas={d.top} columnas={[
          ["fecha", "Fecha", "txt"], ["entidad", "Entidad", "txt"], ["proveedor", "Proveedor", "txt"],
          ["producto", "Producto", "txt"], ["precio_unitario", "Precio unitario", "cop"], ["cantidad", "Cantidad", "num"],
          ["nivel_referencia", "Referencia", "txt"], ["sobre_mediana", "Sobre mediana", "txt"],
          ["exceso_estimado_cop", "Exceso estimado", "cop"],
        ]} />
      </Tarjeta>

      <div className="grid lg:grid-cols-2 gap-x-6">
        <Tarjeta titulo="Contexto: contratos de emergencia en Cali (SECOP)">
          <TablaSimple filas={d.contexto} columnas={[["periodo", "Periodo", "txt"], ["fuente", "Fuente", "txt"],
            ["contratos", "Contratos", "num"], ["valor_cop", "Valor", "cop"]]} />
        </Tarjeta>
        <Tarjeta titulo="Equidad: tasa de alerta IQR por tamaño del proveedor">
          <TablaSimple
            filas={[
              { ambito: "Validación nacional", ...d.equidad.nacional },
              { ambito: "Cali (periodos de estudio)", ...d.equidad.cali },
            ]}
            columnas={[["ambito", "Ámbito", "txt"], ["n_pyme", "Compras PYME", "num"], ["tasa_alerta_pyme", "Alerta PYME", "num"],
              ["n_no_pyme", "Compras no PYME", "num"], ["tasa_alerta_no_pyme", "Alerta no PYME", "num"],
              ["ratio_alerta_pyme_vs_no_pyme", "Razón PYME/no PYME", "num"]]} />
          <p className="mt-2 text-xs text-texto-2">Razón &gt; 1 indicaría que las PYME reciben más alertas (riesgo de exclusión).</p>
        </Tarjeta>
      </div>
    </div>
  );
}
