"use client";

import type { ReactNode } from "react";
import type { ApiError } from "@/lib/escudo";

// Componentes de la Fase D sobre el estilo de Persona 3 (components/ui.tsx).
export const entrada = "mt-1 block w-full rounded-lg border border-borde bg-white px-3 py-2 text-sm font-normal outline-none focus:border-institucional focus:ring-2 focus:ring-institucional/15";

const SEMAFORO: Record<string, { color: string; icono: string }> = {
  verde: { color: "var(--estado-bien)", icono: "✔" },
  amarillo: { color: "var(--estado-alerta)", icono: "⚠" },
  rojo: { color: "var(--estado-critico)", icono: "⛔" },
  gris: { color: "#8a94a6", icono: "•" },
};
const TONOS: Record<string, keyof typeof SEMAFORO> = {
  ELEGIBLE: "verde", ASIGNADA: "verde", VIGENTE: "verde", VALIDADA: "verde", VALIDADO: "verde", HABILITADO: "verde",
  CONFIRMADO: "verde", PAGADA: "verde", CUBIERTA: "verde", NORMAL: "verde", BAJO: "verde", APROBAR: "verde",
  HABILITADA: "verde", CERRADA: "gris", REGISTRABLE: "verde", CUMPLE: "verde", EVALUADOS: "verde",
  ABIERTO: "verde", VALIDA: "verde", LLENO: "amarillo", EXCEDIDO: "rojo", RESERVADO: "gris", INACTIVO: "gris",
  REVISION: "amarillo", PENDIENTE: "amarillo", PROMETIDO: "amarillo", VERIFICADO: "amarillo", ABIERTA: "amarillo",
  EN_REVISION: "amarillo", PARCIAL: "amarillo", AVISO: "amarillo", ATIPICO: "amarillo", INSUFICIENTE: "amarillo",
  PENDIENTE_PAGO: "amarillo", PENDIENTE_ENTREGA: "amarillo", PENDIENTE_FACTURA: "amarillo", SIMULADOS: "amarillo",
  SOBRECOBERTURA: "amarillo", SOLICITAR_ACLARACION: "amarillo", PARCIALMENTE_CANCELADA: "amarillo",
  BLOQUEADA: "rojo", BLOQUEADO: "rojo", RECHAZADA: "rojo", RECHAZADO: "rojo", RETIRADO: "rojo", DUPLICADA: "rojo",
  NO_DISPONIBLE: "rojo", NO_DISPONIBLES: "rojo", SIN_COBERTURA: "rojo", RECHAZAR: "rojo", INHABILITADO: "rojo",
  CANCELADA: "gris", NO_EVALUADO: "gris",
};

/** Estado con color, ícono y texto (nunca solo color). */
export function Estado({ valor }: { valor: string | null | undefined }) {
  const v = valor ?? "—";
  const s = SEMAFORO[TONOS[v] ?? "gris"];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold text-texto"
          style={{ borderColor: s.color }}>
      <span aria-hidden style={{ color: s.color }}>{s.icono}</span>{v}
    </span>
  );
}

/** Origen del dato analítico: REAL, SIMULADO (fixture), NO_EVALUADO… Siempre visible. */
export function Origen({ valor }: { valor: string | null | undefined }) {
  const real = valor === "REAL";
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${real ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-950"}`}>
      {valor === "SIMULADO" ? "SIMULADO · fixture demo" : valor ?? "SIN ORIGEN"}
    </span>
  );
}

/** Error devuelto por la API con su código y, si es un bloqueo confirmado, sus motivos. */
export function ErrorApi({ error }: { error?: ApiError }) {
  if (!error) return null;
  const bloqueo = error.status === 409;
  return (
    <div role="alert" className={`mb-4 rounded-lg border px-4 py-3 text-sm ${bloqueo ? "border-red-300 bg-red-50 text-red-950" : "border-amber-300 bg-amber-50 text-amber-950"}`}>
      <p className="font-semibold">{bloqueo ? "⛔ Operación bloqueada" : "No se completó la operación"} · <code>{error.code}</code></p>
      <p>{error.message}</p>
      {error.motivos.length > 0 && <ul className="mt-1 list-disc pl-5">{error.motivos.map(m => <li key={m}><code>{m}</code></li>)}</ul>}
      {bloqueo && <p className="mt-1 text-xs">El bloqueo y su evidencia quedaron registrados en la auditoría. No se descontó dinero.</p>}
      {error.status === 0 && <p className="mt-1 text-xs">Puedes reintentar: se enviará con la misma clave de idempotencia.</p>}
    </div>
  );
}

/** Confirmación mostrada solo después de la respuesta del servidor. */
export function Confirmado({ children }: { children: ReactNode }) {
  return <div role="status" className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">✔ Confirmado por el servidor · {children}</div>;
}

export function Boton({ children, enviando, peligro, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { enviando?: boolean; peligro?: boolean }) {
  return (
    <button {...p} disabled={enviando || p.disabled}
      className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${peligro ? "border border-red-300 text-red-800 hover:bg-red-50" : "bg-institucional text-white hover:opacity-90"} ${p.className ?? ""}`}>
      {enviando ? "Enviando…" : children}
    </button>
  );
}

export function Cargando({ cargando, error, vacio }: { cargando: boolean; error?: ApiError; vacio?: boolean }) {
  if (cargando) return <p className="text-sm text-texto-3">Cargando…</p>;
  if (error) return <ErrorApi error={error} />;
  if (vacio) return <p className="text-sm text-texto-3">Sin registros.</p>;
  return null;
}

/** Tabla simple de objetos de la API (columnas explícitas). */
export function TablaApi<T>({ filas, columnas, clave }: {
  filas: T[]; clave: (f: T) => string; columnas: { titulo: string; celda: (f: T) => ReactNode; derecha?: boolean }[];
}) {
  if (!filas.length) return <p className="text-sm text-texto-3">Sin registros.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-borde text-left text-xs uppercase tracking-wide text-texto-2">
          {columnas.map(c => <th key={c.titulo} scope="col" className={`py-2 pr-4 font-medium ${c.derecha ? "text-right" : ""}`}>{c.titulo}</th>)}
        </tr></thead>
        <tbody>{filas.map(f => (
          <tr key={clave(f)} className="border-b border-borde/60 align-top hover:bg-superficie-2">
            {columnas.map(c => <td key={c.titulo} className={`py-2 pr-4 ${c.derecha ? "text-right tabular-nums" : ""}`}>{c.celda(f)}</td>)}
          </tr>))}
        </tbody>
      </table>
    </div>
  );
}

export const Sintetico = () => <span className="rounded-full bg-institucional px-2 py-0.5 text-[11px] font-semibold text-white">DATO SINTÉTICO</span>;
