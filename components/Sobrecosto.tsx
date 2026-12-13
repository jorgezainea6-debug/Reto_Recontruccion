import type { EstadoPrecio, EvaluacionPrecio } from "@/lib/tipos";
import { formatoCOP } from "@/lib/api";

const UNIDAD: Record<string, string> = { L: "litro", KG: "kilo", UND: "unidad", UND_CATALOGO: "unidad de catálogo" };
export const ESTILO_ESTADO: Record<EstadoPrecio, { color: string; icono: string; texto: string }> = {
  NORMAL: { color: "var(--estado-bien)", icono: "✔", texto: "Normal" },
  ATENCION: { color: "var(--estado-alerta)", icono: "ℹ", texto: "Atención (aviso)" },
  RIESGO_ALTO: { color: "var(--estado-critico)", icono: "⚠", texto: "Riesgo alto (revisión)" },
  CRITICO: { color: "var(--estado-critico)", icono: "⚠", texto: "Crítico (revisión prioritaria)" },
  EVIDENCIA_INSUFICIENTE: { color: "var(--texto-3)", icono: "?", texto: "Evidencia insuficiente (revisión)" },
};

export function Etiqueta({ color, icono, texto }: { color: string; icono: string; texto: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold" style={{ borderColor: color }}>
      <span aria-hidden style={{ color }}>{icono}</span>{texto}
    </span>
  );
}

/** Resultado de evaluar_precio(): estado + explicación + cifras clave. */
export default function Sobrecosto({ e }: { e: EvaluacionPrecio }) {
  const u = UNIDAD[e.unidad_comparacion ?? ""] ?? e.unidad_comparacion ?? "unidad";
  return (
    <div className="text-sm space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Etiqueta {...ESTILO_ESTADO[e.estado]} />
        {e.producto_nombre && <span className="text-texto-2">{e.producto_nombre} · referencia {e.nivel_referencia ?? "—"} · {e.n_observaciones} compras</span>}
      </div>
      <p className="text-texto">{e.explicacion}</p>
      {e.precio_referencia != null && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            ["Precio ofertado", formatoCOP(e.precio_ofertado)],
            ["Mediana de referencia", formatoCOP(e.precio_referencia)],
            ["Rango esperado", e.intervalo_esperado ? `${formatoCOP(e.intervalo_esperado[0])} – ${formatoCOP(e.intervalo_esperado[1])}` : "—"],
            ["Diferencia", e.diferencia_pct != null ? `${e.diferencia_pct > 0 ? "+" : ""}${e.diferencia_pct} %` : "—"],
            ["Sobre la mediana (compra)", formatoCOP(e.diferencia_economica)],
          ].map(([t, v]) => (
            <div key={t} className="rounded-md bg-superficie-2 px-3 py-2">
              <p className="text-xs text-texto-2">{t}{t !== "Diferencia" && t !== "Sobre la mediana (compra)" ? ` / ${u}` : ""}</p>
              <p className="font-semibold tabular-nums">{v}</p>
            </div>
          ))}
        </div>
      )}
      <details className="text-xs text-texto-2">
        <summary className="cursor-pointer">Limitaciones · {e.version_modelo}</summary>
        <ul className="list-disc pl-5 mt-1">{e.limitaciones.map((l) => <li key={l}>{l}</li>)}</ul>
      </details>
    </div>
  );
}
