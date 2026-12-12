"use client";

import { useState, type FormEvent } from "react";
import Proveedor from "@/components/Proveedor";
import Sobrecosto from "@/components/Sobrecosto";
import { DecisionBadge, EnConstruccion, Encabezado, Tarjeta } from "@/components/ui";
import { formatoCOP, postApi } from "@/lib/api";
import type { ResultadoSimulacion } from "@/lib/tipos";

const CAMPOS_NUM = [
  ["cantidad", "Cantidad", 100],
  ["precio_unitario", "Precio unitario (COP)", 2600],
  ["saldo_global", "Saldo global", 1_000_000_000],
  ["saldo_rubro", "Saldo del rubro", 50_000_000],
  ["saldo_actor", "Saldo del actor", 50_000_000],
  ["cupo_disponible_proveedor", "Cupo del proveedor", 50_000_000],
] as const;

const entrada = "mt-1 w-full rounded-md border border-borde bg-white px-3 py-1.5 text-sm";

export default function Asignaciones() {
  const [resultado, setResultado] = useState<ResultadoSimulacion>();
  const [error, setError] = useState<string>();

  async function evaluar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const cuerpo: Record<string, unknown> = {};
    CAMPOS_NUM.forEach(([k]) => (cuerpo[k] = Number(f.get(k))));
    cuerpo.producto = String(f.get("producto") ?? "");
    cuerpo.unidad_medida = String(f.get("unidad_medida") ?? "Unidad");
    cuerpo.cod_dane = String(f.get("cod_dane") ?? "76001");
    cuerpo.estado_rubro = f.get("estado_rubro");
    cuerpo.documentos_validos = f.get("documentos_validos") === "on";
    cuerpo.verificacion_proveedor_oficial = f.get("verificacion_proveedor_oficial") === "on";
    cuerpo.nit_proveedor = String(f.get("nit_proveedor") ?? "");
    try {
      setError(undefined);
      setResultado(await postApi<ResultadoSimulacion>("/asignaciones/simular", cuerpo));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <Encabezado titulo="Asignaciones" subtitulo="Evaluación preventiva ANTES de comprometer recursos" />
      <p className="mb-4 rounded-md bg-institucional-claro px-4 py-2 text-sm text-texto">
        Simulador del motor de decisión (no guarda nada). <b>Modelo 1</b> evalúa el precio y <b>Modelo 2</b> el proveedor:
        sus señales generan avisos o revisión humana, nunca bloqueos. Solo las reglas presupuestales bloquean.
      </p>

      <Tarjeta titulo="Simular asignación">
        <form onSubmit={evaluar} className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <label className="text-sm text-texto-2 lg:col-span-2">
              Producto (descripción con presentación)
              <input name="producto" defaultValue="ARROZ BLANCO 500 GR" className={entrada}
                     placeholder="Ej.: AGUA POTABLE BOTELLA 600 ML PACA X 24" />
            </label>
            <label className="text-sm text-texto-2">
              Unidad de medida
              <input name="unidad_medida" defaultValue="Unidad" className={entrada} />
            </label>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            {CAMPOS_NUM.map(([k, etiqueta, def]) => (
              <label key={k} className="text-sm text-texto-2">
                {etiqueta}
                <input name={k} type="number" min={0} step="any" defaultValue={def} className={entrada} />
              </label>
            ))}
            <label className="text-sm text-texto-2">
              Municipio (código DANE)
              <input name="cod_dane" defaultValue="76001" pattern="\d{5}" className={entrada} title="5 dígitos; 76001 = Cali" />
            </label>
            <label className="text-sm text-texto-2">
              Estado del rubro
              <select name="estado_rubro" defaultValue="ABIERTO" className={entrada}>
                <option>ABIERTO</option><option>LLENO</option><option>EXCEDIDO</option>
              </select>
            </label>
            <label className="text-sm text-texto-2">
              NIT del proveedor (Modelo 2)
              <input name="nit_proveedor" defaultValue="" placeholder="Ej.: 900123456" className={entrada} />
            </label>
          </div>
          <div className="flex flex-wrap gap-6 text-sm text-texto">
            <label className="flex items-center gap-2"><input type="checkbox" name="documentos_validos" defaultChecked /> Documentos válidos</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="verificacion_proveedor_oficial" defaultChecked /> Verificación oficial del proveedor</label>
          </div>
          <button type="submit" className="rounded-md bg-institucional px-4 py-2 text-sm font-semibold text-white hover:opacity-90">
            Evaluar
          </button>
        </form>
      </Tarjeta>

      {error && <p className="mb-4 text-sm text-red-700">{error}</p>}
      {resultado && (
        <>
          <Tarjeta titulo="Decisión del motor">
            <div className="flex items-center gap-4 mb-3">
              <DecisionBadge decision={resultado.decision} />
              <span className="text-texto-2 text-sm">Valor total: <b className="text-texto">{formatoCOP(resultado.valor_total)}</b></span>
            </div>
            <ul className="space-y-1 text-sm">
              {resultado.bloqueos.map((b) => <li key={b}>⛔ <b>Bloqueo:</b> {b}</li>)}
              {resultado.alertas.map((a) => <li key={a}>⚠ <b>Revisión:</b> {a}</li>)}
              {resultado.avisos.map((a) => <li key={a} className="text-texto-2">ℹ <b>Aviso (no cambia la decisión):</b> {a}</li>)}
            </ul>
          </Tarjeta>
          {resultado.precio && (
            <Tarjeta titulo="Modelo 1 · Precio (evaluar_precio)">
              <Sobrecosto e={resultado.precio} />
            </Tarjeta>
          )}
          {resultado.proveedor && (
            <Tarjeta titulo="Modelo 2 · Proveedor (evaluar_proveedor)">
              <Proveedor e={resultado.proveedor} />
            </Tarjeta>
          )}
        </>
      )}

      <EnConstruccion responsable="Persona 1" pendientes={[
        "Formulario real: actor, rubro, municipio, proveedor (desde PostgreSQL) y justificación",
        "POST /api/py/asignaciones: transacción + SELECT FOR UPDATE + auditoría (modelo y versión del Modelo 1)",
        "Bandeja de revisión humana para REVISION / RETENIDA",
      ]} />
    </>
  );
}
