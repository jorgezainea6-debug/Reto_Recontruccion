"use client";

import { Fragment } from "react";
import { DecisionBadge } from "@/components/ui";
import { Estado, Origen } from "@/components/Operacion";
import { cop, numero } from "@/lib/escudo";

export type Senal = {
  estado: string; origen: string; efecto: string; explicacion: string; version: string | null; senales: string[];
  precio_ofertado?: string; precio_referencia?: string | null; limite_superior?: string | null; desviacion_pct?: string | null;
  observaciones?: number | null; precio_comparable?: string | null; unidad_comparacion?: string | null;
  nivel_referencia?: string | null; score_anomalia?: string | null; percentil_anomalia?: string | null;
  fecha_evaluacion?: string | null; advertencias?: string[];
};
export type Resultado = {
  estado: string; motivos: string[]; monto_total: string; resultado_presupuestal?: string;
  saldo_rubro?: string; saldo_actor?: string; cupo_proveedor?: string; disponible_operativo?: string; limite_efectivo?: string;
  hallazgos?: { tipo: string; severidad: string; requiere_revision: boolean }[];
  modelos?: { precio: Senal; proveedor: Senal }; controles_estadisticos?: string; riesgo_integral?: string;
  territorial?: { estado: string; sobrecobertura: boolean }; version_modelo?: string | null; version_politica?: string;
  solicitud_id?: string; asignacion_id?: string;
};

const DECISIONES = ["ELEGIBLE", "REVISION", "BLOQUEADA"] as const;

/** Resultado del motor integrado: restricciones (bloquean) separadas de las señales estadísticas (revisión). */
export function ResultadoMotor({ r }: { r: Resultado }) {
  const decision = DECISIONES.find(d => d === r.estado);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {decision ? <DecisionBadge decision={decision} /> : <Estado valor={r.estado} />}
        <span className="text-sm text-texto-2">Monto: <b className="text-texto">{cop(r.monto_total)}</b></span>
        {r.controles_estadisticos && <span className="text-sm text-texto-2">Controles estadísticos: <Estado valor={r.controles_estadisticos} /></span>}
        {r.riesgo_integral && <span className="text-sm text-texto-2">Riesgo integral: <Estado valor={r.riesgo_integral} /></span>}
      </div>
      {r.motivos.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-950">
          <p className="font-semibold">⛔ Restricciones obligatorias incumplidas (bloquean)</p>
          <ul className="list-disc pl-5">{r.motivos.map(m => <li key={m}><code>{m}</code></li>)}</ul>
        </div>
      )}
      {(r.hallazgos?.length ?? 0) > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <p className="font-semibold">⚠ Hallazgos (no bloquean; envían a revisión humana si lo requieren)</p>
          <ul className="list-disc pl-5">{r.hallazgos!.map((h, i) => <li key={i}><code>{h.tipo}</code> · {h.severidad}{h.requiere_revision ? " · requiere revisión" : " · aviso"}</li>)}</ul>
        </div>
      )}
      {r.saldo_rubro !== undefined && (
        <dl className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-5">
          {[["Saldo del rubro", r.saldo_rubro], ["Saldo del actor", r.saldo_actor], ["Cupo del proveedor", r.cupo_proveedor],
            ["Disponible operativo", r.disponible_operativo], ["Límite efectivo", r.limite_efectivo]].map(([k, v]) => (
            <div key={k} className="rounded-lg bg-superficie-2 px-3 py-2"><dt className="text-xs text-texto-2">{k}</dt><dd className="font-semibold tabular-nums">{cop(v)}</dd></div>
          ))}
        </dl>
      )}
      {r.modelos && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Modelo titulo="Modelo 1 · Sobrecostos" s={r.modelos.precio} filas={[
            ["Precio ofertado", cop(r.modelos.precio.precio_ofertado)],
            ["Referencia (mediana)", r.modelos.precio.precio_referencia ? cop(r.modelos.precio.precio_referencia) : "—"],
            ["Límite superior", r.modelos.precio.limite_superior ? cop(r.modelos.precio.limite_superior) : "—"],
            ["Desviación", r.modelos.precio.desviacion_pct ? `${r.modelos.precio.desviacion_pct} %` : "—"],
            ["Observaciones comparables", numero(r.modelos.precio.observaciones)],
            ["Unidad de comparación", r.modelos.precio.unidad_comparacion ?? "—"],
            ["Nivel de referencia", r.modelos.precio.nivel_referencia ?? "—"],
          ]} />
          <Modelo titulo="Modelo 2 · Proveedor (Isolation Forest)" s={r.modelos.proveedor} filas={[
            ["Score de anomalía", r.modelos.proveedor.score_anomalia ?? "—"],
            ["Percentil de anomalía", r.modelos.proveedor.percentil_anomalia ?? "—"],
            ["Fecha de corte", r.modelos.proveedor.fecha_evaluacion ?? "—"],
          ]} />
          <p className="text-xs text-texto-2 lg:col-span-2">El percentil compara al proveedor con su segmento: no es una probabilidad de fraude ni prueba una irregularidad. Las señales solo envían a revisión humana.</p>
        </div>
      )}
      {r.territorial && <p className="text-xs text-texto-2">Territorial: {r.territorial.estado}{r.territorial.sobrecobertura ? " · sobrecobertura (revisión)" : ""}</p>}
      <p className="text-xs text-texto-3">Política {r.version_politica ?? "—"} · modelos {r.version_modelo ?? "—"}</p>
    </div>
  );
}

function Modelo({ titulo, s, filas }: { titulo: string; s: Senal; filas: [string, string][] }) {
  return (
    <section className="rounded-lg border border-borde p-3 text-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2"><b>{titulo}</b><Estado valor={s.estado} /><Origen valor={s.origen} /><span className="text-xs text-texto-2">efecto: {s.efecto}</span></div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">{filas.map(([k, v]) => <Fragment key={k}><dt className="text-texto-2">{k}</dt><dd className="tabular-nums">{v}</dd></Fragment>)}</dl>
      {s.explicacion && <p className="mt-2 text-texto-2">{s.explicacion}</p>}
      {s.senales.length > 0 && <p className="mt-1 text-xs text-texto-3">Señales: {s.senales.join(" · ")}</p>}
      {(s.advertencias?.length ?? 0) > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-texto-3">{s.advertencias!.map(a => <li key={a}>{a}</li>)}</ul>}
      <p className="mt-1 text-xs text-texto-3">Versión {s.version ?? "—"}</p>
    </section>
  );
}
