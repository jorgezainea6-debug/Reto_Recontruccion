import type { EvaluacionSobrecosto } from "@/lib/tipos";
import { formatoCOP } from "@/lib/api";

const NIVEL: Record<string, string> = { municipio: "Cali / municipio", departamento: "Departamento", nacional: "Nacional" };
const UNIDAD: Record<string, string> = { L: "litro", KG: "kilo", UND: "unidad", UND_CATALOGO: "unidad de catálogo" };

/** Detalle del Modelo 1 para una compra: referencia IQR (obligatoria) + aviso GB (informativo). */
export default function Sobrecosto({ e }: { e: EvaluacionSobrecosto }) {
  if (!e.evaluable) {
    return (
      <p className="text-sm text-texto-2">
        Modelo 1 no evaluó este precio: {e.motivo}
        {e.producto_nombre && <> · producto reconocido: <b>{e.producto_nombre}</b></>}
      </p>
    );
  }
  const u = UNIDAD[e.unidad_comparacion ?? ""] ?? e.unidad_comparacion;
  return (
    <div className="text-sm space-y-3">
      <p className="text-texto-2">
        <b className="text-texto">{e.producto_nombre}</b> · grupo {e.grupo_comparacion} · referencia{" "}
        {NIVEL[e.nivel_referencia ?? ""]} ({e.n_referencia} compras) · modelo {e.modelo} {e.version}
      </p>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          ["Precio ofertado", e.precio_base_real],
          ["Mediana", e.mediana_ref],
          ["Límite IQR", e.limite_iqr],
          ["P95 Gradient Boosting", e.gb_p95],
        ].map(([t, v]) => (
          <div key={t as string} className="rounded-md bg-superficie-2 px-3 py-2">
            <p className="text-xs text-texto-2">{t} / {u}</p>
            <p className="font-semibold tabular-nums">{formatoCOP(v as number | null)}</p>
          </div>
        ))}
        <div className="rounded-md bg-superficie-2 px-3 py-2">
          <p className="text-xs text-texto-2">Frente a la mediana</p>
          <p className="font-semibold tabular-nums">
            {(e.sobrecosto_vs_mediana_pct ?? 0) > 0 ? "+" : ""}{e.sobrecosto_vs_mediana_pct} %
          </p>
        </div>
      </div>
      <ul className="space-y-1">
        <li>{e.alerta_iqr ? "⚠ " : "✔ "}<b>IQR (revisión obligatoria):</b>{" "}
          {e.alerta_iqr ? "precio por encima del límite Q3 + 1,5 × IQR" : "dentro del rango histórico"}</li>
        <li>{e.aviso_gb ? "ℹ " : "· "}<b>Gradient Boosting (informativo):</b>{" "}
          {e.aviso_gb ? "precio por encima del P95 esperado" : e.alerta_iqr ? "absorbido por la alerta IQR" : "sin aviso"}</li>
      </ul>
      <p className="text-xs text-texto-3">Precios por {u} en pesos constantes (IPC). Una alerta no prueba irregularidad: prioriza la revisión humana.</p>
    </div>
  );
}
