import type { EvaluacionProveedor, NivelProveedor } from "@/lib/tipos";
import { formatoCOP } from "@/lib/api";
import { Etiqueta } from "@/components/Sobrecosto";

const ESTILO: Record<NivelProveedor, { color: string; icono: string; texto: string }> = {
  BAJO: { color: "var(--estado-bien)", icono: "✔", texto: "Bajo" },
  MEDIO: { color: "var(--estado-alerta)", icono: "ℹ", texto: "Medio (aviso)" },
  ALTO: { color: "var(--estado-critico)", icono: "⚠", texto: "Alto (revisión)" },
  HISTORIAL_INSUFICIENTE: { color: "var(--texto-3)", icono: "?", texto: "Historial insuficiente (aviso)" },
};

/** Ficha de evaluar_proveedor(): nivel, percentil y razones en lenguaje claro. */
export default function Proveedor({ e }: { e: EvaluacionProveedor }) {
  return (
    <div className="text-sm space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Etiqueta {...ESTILO[e.nivel]} />
        <span className="text-texto-2">NIT {e.nit} · corte {e.fecha_corte ?? "—"}</span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ["Percentil", e.percentil != null ? `${Math.round(e.percentil * 100)}` : "—"],
          ["Contratos observados", String(e.n_contratos)],
          ["Valor total (pesos constantes)", formatoCOP(e.valor_total)],
          ["Historia observable", e.antiguedad_dias != null ? `${Math.round(e.antiguedad_dias / 30.4)} meses` : "—"],
        ].map(([t, v]) => (
          <div key={t} className="rounded-md bg-superficie-2 px-3 py-2">
            <p className="text-xs text-texto-2">{t}</p>
            <p className="font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <p className="text-texto">{e.explicacion}</p>
      {e.variables_atipicas.length > 0 && (
        <ul className="list-disc pl-5 text-texto">{e.variables_atipicas.map((v) => <li key={v.variable}>{v.texto}</li>)}</ul>
      )}
      <ul className="text-xs text-texto-2 space-y-0.5">{e.advertencias.map((a) => <li key={a}>· {a}</li>)}</ul>
      <p className="text-xs text-texto-3">{e.version_modelo}</p>
    </div>
  );
}
