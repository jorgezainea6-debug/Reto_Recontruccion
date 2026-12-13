import type { ReactNode } from "react";

export function Encabezado({ titulo, subtitulo }: { titulo: string; subtitulo?: string }) {
  return (
    <header className="mb-6 border-l-4 border-institucional bg-superficie-2 rounded px-4 py-3">
      <h1 className="text-2xl font-bold text-institucional">{titulo}</h1>
      {subtitulo && <p className="text-sm text-texto-2 mt-0.5">{subtitulo}</p>}
    </header>
  );
}

export function Kpi({ etiqueta, valor }: { etiqueta: string; valor: ReactNode }) {
  return (
    <div className="rounded-lg border border-borde bg-white px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-texto-2">{etiqueta}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-texto">{valor}</p>
    </div>
  );
}

export function Tarjeta({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-borde bg-white p-4 mb-6">
      {titulo && <h2 className="text-base font-semibold text-texto mb-3">{titulo}</h2>}
      {children}
    </section>
  );
}

/** Marca obligatoria para datos sintéticos y verificaciones simuladas. */
export function Badge({ tipo, children }: { tipo: "sintetico" | "simulado"; children?: ReactNode }) {
  const estilos = tipo === "sintetico" ? "bg-institucional" : "bg-amber-900";
  const texto = children ?? (tipo === "sintetico" ? "DATO SINTÉTICO" : "VERIFICACIÓN SIMULADA · NO OFICIAL");
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold text-white ${estilos}`}>
      {texto}
    </span>
  );
}

/** Identifica el origen de la vista; un fallback nunca se presenta como dato real. */
export function FuenteDatos({ esDemo, haySinteticos, error }: { esDemo: boolean; haySinteticos?: boolean; error?: string }) {
  return (
    <div className={`mb-5 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
      esDemo ? "border-amber-200 bg-amber-50 text-amber-950" : "border-emerald-200 bg-emerald-50 text-emerald-950"
    }`}>
      {esDemo ? <Badge tipo="sintetico">MODO DEMO · DATOS FICTICIOS</Badge> : <span className="font-semibold">API respondió · revisa la fuente registrada</span>}
      {!esDemo && haySinteticos && <Badge tipo="sintetico">Incluye registros sintéticos</Badge>}
      {!esDemo && <span className="text-xs">Una respuesta de API no garantiza que el dato sea oficial.</span>}
      {error && (
        <details className="text-xs">
          <summary className="cursor-pointer font-medium">Estado de conexión</summary>
          <p className="mt-1 max-w-xl break-words">{error}</p>
        </details>
      )}
    </div>
  );
}

const DECISION = {
  ELEGIBLE: { color: "var(--estado-bien)", icono: "✔" },
  REVISION: { color: "var(--estado-alerta)", icono: "⚠" },
  BLOQUEADA: { color: "var(--estado-critico)", icono: "⛔" },
} as const;

/** Estado de decisión: color + ícono + texto (nunca solo color). */
export function DecisionBadge({ decision }: { decision: keyof typeof DECISION }) {
  const d = DECISION[decision];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold text-texto"
          style={{ borderColor: d.color }}>
      <span aria-hidden style={{ color: d.color }}>{d.icono}</span>
      {decision}
    </span>
  );
}

export function EnConstruccion({ responsable, pendientes }: { responsable: string; pendientes: string[] }) {
  return (
    <details className="rounded-lg border border-dashed border-borde bg-superficie-2 px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium text-texto-2">
        🚧 En construcción — responsable: {responsable}
      </summary>
      <ul className="mt-2 list-disc pl-6 text-texto-2 space-y-0.5">
        {pendientes.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </details>
  );
}

export function Aviso({ error, cargando }: { error?: string; cargando?: boolean }) {
  if (cargando) return <p className="text-sm text-texto-3 mb-4">Cargando…</p>;
  if (!error) return null;
  return (
    <div className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-semibold">No se pudo consultar la API</p>
      <p>{error}</p>
      <p className="mt-1 text-amber-800">La información de demostración, si aparece, es ficticia y no representa cambios guardados.</p>
    </div>
  );
}

export type Columna<T> = { clave: keyof T & string; titulo: string; formato?: (v: T[keyof T], fila: T) => ReactNode };

export function Tabla<T extends Record<string, unknown>>({ filas, columnas }: { filas: T[]; columnas: Columna<T>[] }) {
  if (!filas.length) return <p className="text-sm text-texto-3">Sin registros.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-borde text-left text-xs uppercase tracking-wide text-texto-2">
            {columnas.map((c) => (
              <th key={c.clave} className="py-2 pr-4 font-medium">{c.titulo}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i} className="border-b border-borde/60 hover:bg-superficie-2">
              {columnas.map((c) => (
                <td key={c.clave} className="py-2 pr-4 tabular-nums">
                  {c.formato ? c.formato(f[c.clave], f) : String(f[c.clave] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
