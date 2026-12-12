"use client";

import { useState, type FormEvent } from "react";
import { DecisionBadge, EnConstruccion, Encabezado, Tarjeta } from "@/components/ui";
import { formatoCOP, postApi } from "@/lib/api";

type Resultado = {
  valor_total: number;
  decision: "ELEGIBLE" | "REVISION" | "BLOQUEADA";
  bloqueos: string[];
  alertas: string[];
};

const CAMPOS_NUM = [
  ["cantidad", "Cantidad", 100],
  ["precio_unitario", "Precio unitario (COP)", 25000],
  ["saldo_global", "Saldo global", 1_000_000_000],
  ["saldo_rubro", "Saldo del rubro", 50_000_000],
  ["saldo_actor", "Saldo del actor", 50_000_000],
  ["cupo_disponible_proveedor", "Cupo del proveedor", 50_000_000],
] as const;

const entrada = "mt-1 w-full rounded-md border border-borde bg-white px-3 py-1.5 text-sm";

export default function Asignaciones() {
  const [resultado, setResultado] = useState<Resultado>();
  const [error, setError] = useState<string>();

  async function evaluar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const cuerpo: Record<string, unknown> = {};
    CAMPOS_NUM.forEach(([k]) => (cuerpo[k] = Number(f.get(k))));
    cuerpo.estado_rubro = f.get("estado_rubro");
    cuerpo.documentos_validos = f.get("documentos_validos") === "on";
    cuerpo.verificacion_proveedor_oficial = f.get("verificacion_proveedor_oficial") === "on";
    cuerpo.alerta_sobrecosto = f.get("alerta_sobrecosto") === "on";
    cuerpo.score_anomalia_proveedor = Number(f.get("score_anomalia_proveedor"));
    try {
      setError(undefined);
      setResultado(await postApi<Resultado>("/asignaciones/simular", cuerpo));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <Encabezado titulo="Asignaciones" subtitulo="Evaluación preventiva ANTES de comprometer recursos" />
      <p className="mb-4 rounded-md bg-institucional-claro px-4 py-2 text-sm text-texto">
        Simulador del motor de decisión (no guarda nada). La versión conectada leerá los saldos de PostgreSQL
        con bloqueo de filas dentro de una transacción.
      </p>

      <Tarjeta titulo="Simular asignación">
        <form onSubmit={evaluar} className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            {CAMPOS_NUM.map(([k, etiqueta, def]) => (
              <label key={k} className="text-sm text-texto-2">
                {etiqueta}
                <input name={k} type="number" min={0} step="any" defaultValue={def} className={entrada} />
              </label>
            ))}
            <label className="text-sm text-texto-2">
              Estado del rubro
              <select name="estado_rubro" defaultValue="ABIERTO" className={entrada}>
                <option>ABIERTO</option><option>LLENO</option><option>EXCEDIDO</option>
              </select>
            </label>
            <label className="text-sm text-texto-2">
              Score anomalía proveedor (Modelo 2, 0–1)
              <input name="score_anomalia_proveedor" type="number" min={0} max={1} step={0.01}
                     defaultValue={0.2} className={entrada} />
            </label>
          </div>
          <div className="flex flex-wrap gap-6 text-sm text-texto">
            <label className="flex items-center gap-2"><input type="checkbox" name="documentos_validos" defaultChecked /> Documentos válidos</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="verificacion_proveedor_oficial" /> Verificación oficial del proveedor</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="alerta_sobrecosto" /> Alerta de sobrecosto (Modelo 1)</label>
          </div>
          <button type="submit" className="rounded-md bg-institucional px-4 py-2 text-sm font-semibold text-white hover:opacity-90">
            Evaluar
          </button>
        </form>
      </Tarjeta>

      {error && <p className="mb-4 text-sm text-red-700">{error}</p>}
      {resultado && (
        <Tarjeta titulo="Resultado">
          <div className="flex items-center gap-4 mb-3">
            <DecisionBadge decision={resultado.decision} />
            <span className="text-texto-2 text-sm">Valor total: <b className="text-texto">{formatoCOP(resultado.valor_total)}</b></span>
          </div>
          <ul className="space-y-1 text-sm">
            {resultado.bloqueos.map((b) => <li key={b}>⛔ <b>Bloqueo:</b> {b}</li>)}
            {resultado.alertas.map((a) => <li key={a}>⚠ <b>Revisión:</b> {a}</li>)}
          </ul>
        </Tarjeta>
      )}

      <EnConstruccion responsable="Persona 1" pendientes={[
        "Formulario real: actor, rubro, municipio, proveedor, producto, cantidad, precio, justificación",
        "POST /api/py/asignaciones: transacción + SELECT FOR UPDATE + auditoría",
        "Bandeja de revisión humana para REVISION / RETENIDA",
      ]} />
    </>
  );
}
