"use client";

import Grafico, { ESTADOS } from "@/components/Grafico";
import { Aviso, Kpi, Tarjeta } from "@/components/ui";
import { formatoNum, useApi } from "@/lib/api";
import type { ResumenModelo2 } from "@/lib/tipos";

const ORDEN = ["BAJO", "MEDIO", "ALTO", "HISTORIAL_INSUFICIENTE"] as const;
const COLOR: Record<string, string> = { BAJO: ESTADOS.ELEGIBLE, MEDIO: ESTADOS.REVISION, ALTO: ESTADOS.BLOQUEADA, HISTORIAL_INSUFICIENTE: "#9a9890" };
const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(1)} %`);

export default function LaboratorioProveedores() {
  const { datos: d, error, cargando } = useApi<ResumenModelo2>("/laboratorio/proveedores");
  if (!d) return <Aviso error={error} cargando={cargando} />;
  const eq = d.equidad;
  return (
    <div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi etiqueta="Versión" valor={d.version} />
        <Kpi etiqueta="Proveedores evaluados" valor={formatoNum(d.proveedores_evaluados)} />
        <Kpi etiqueta="Con historial suficiente" valor={formatoNum(d.n_referencia)} />
        <Kpi etiqueta="Fecha de corte" valor={d.fecha_corte} />
      </div>

      <Tarjeta titulo="Método">
        <ol className="list-decimal pl-5 text-sm space-y-1">
          <li>Variables por NIT <b>con fecha de corte</b> (solo contratos firmados hasta esa fecha): volumen, valores, entidades, categorías, concentración (HHI), contrato más grande, crecimiento reciente, antigüedad y contratación directa.</li>
          <li>Isolation Forest → score → <b>percentil</b> frente a proveedores de su mismo segmento (PYME con PYME).</li>
          <li>ALTO ≥ P{Math.round(d.politica.percentil_alto * 100)} → revisión · MEDIO ≥ P{Math.round(d.politica.percentil_medio * 100)} → aviso · menos de {d.politica.min_contratos} contratos → <b>historial insuficiente</b> (sin score inventado).</li>
        </ol>
      </Tarjeta>

      <Tarjeta titulo="Proveedores por nivel">
        <Grafico alto={220} data={[{
          type: "bar", orientation: "h", y: ORDEN.map((n) => n.replace("_", " ")), x: ORDEN.map((n) => d.niveles[n] ?? 0),
          marker: { color: ORDEN.map((n) => COLOR[n]) }, text: ORDEN.map((n) => formatoNum(d.niveles[n] ?? 0)),
          textposition: "outside", hovertemplate: "%{y}: %{x:,} proveedores<extra></extra>",
        }]} layout={{ margin: { t: 10, r: 60, b: 30, l: 170 }, xaxis: { type: "log", title: { text: "proveedores (escala log)" } } }} />
      </Tarjeta>

      <Tarjeta titulo="Ejemplos de explicación">
        <ul className="space-y-2 text-sm">
          {Object.entries(d.ejemplos).map(([nivel, e]) => (
            <li key={nivel}><b>{nivel.replace("_", " ")}</b> ({e.n_contratos} contratos): {e.explicacion}</li>
          ))}
        </ul>
      </Tarjeta>

      <Tarjeta titulo="Validación sintética (no es desempeño real): perfiles de riesgo inyectados en proveedores BAJO">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-borde text-left text-xs uppercase text-texto-2">
            <th className="py-2 pr-4">Escenario</th><th className="py-2 pr-4">Pasa a MEDIO o ALTO</th><th className="py-2 pr-4">Pasa a ALTO</th></tr></thead>
          <tbody>{d.validacion_sintetica.map((f) => (
            <tr key={f.escenario} className="border-b border-borde/60"><td className="py-2 pr-4">{f.escenario}</td>
              <td className="py-2 pr-4 tabular-nums">{pct(f.medio_o_alto)}</td><td className="py-2 pr-4 tabular-nums">{pct(f.alto)}</td></tr>
          ))}</tbody>
        </table>
        <p className="mt-2 text-xs text-texto-2">
          Con sanciones no se puede validar: de {formatoNum(d.validacion_temporal.poblacion)} proveedores con historial al {d.validacion_temporal.corte},
          {" "}{d.validacion_temporal.sancionados_alguna_vez_en_poblacion} tienen alguna sanción y {d.validacion_temporal.sancionados_despues_del_corte} fueron sancionados después.
        </p>
      </Tarjeta>

      <Tarjeta titulo="Equidad: nivel ALTO en PYME frente a no PYME">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-borde text-left text-xs uppercase text-texto-2">
            <th className="py-2 pr-4">Percentil</th><th className="py-2 pr-4">ALTO PYME</th><th className="py-2 pr-4">ALTO no PYME</th><th className="py-2 pr-4">Razón</th></tr></thead>
          <tbody>
            {([["Sin calibrar (población completa)", eq.sin_calibrar], ["Calibrado por segmento (usado)", eq.calibrado_por_segmento]] as const).map(([t, e]) => (
              <tr key={t} className="border-b border-borde/60"><td className="py-2 pr-4">{t}</td>
                <td className="py-2 pr-4 tabular-nums">{pct(e.tasa_alto_pyme)}</td><td className="py-2 pr-4 tabular-nums">{pct(e.tasa_alto_no_pyme)}</td>
                <td className="py-2 pr-4 tabular-nums">{e.ratio_alto_pyme_vs_no_pyme ?? "—"}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-texto-2">Razón &gt; 1 = las PYME reciben más alertas. La condición de PYME no es variable del modelo; solo define con quién se compara.</p>
      </Tarjeta>
    </div>
  );
}
