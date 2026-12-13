"use client";

import { useMemo, useState, type FormEvent } from "react";
import Grafico, { SERIES } from "@/components/Grafico";
import { EnConstruccion, Encabezado, FuenteDatos, Kpi, Tarjeta, Tabla } from "@/components/ui";
import { formatoCOP, formatoNum, useApi } from "@/lib/api";
import { DEMO_RUBROS } from "@/lib/demo";
import type { Rubro } from "@/lib/tipos";

type Operacion = "APORTE" | "RETIRO" | "PORCENTAJE";
type VistaProyeccion = { monto: number; operacion: Operacion; codigo: string; porcentaje: number };

const entrada = "mt-1 block w-full rounded-lg border border-borde bg-white px-3 py-2 text-sm outline-none focus:border-institucional focus:ring-2 focus:ring-institucional/15";

export default function Rubros() {
  const { datos, error, cargando, esDemo } = useApi<Rubro[]>("/rubros", DEMO_RUBROS);
  const [operacion, setOperacion] = useState<Operacion>("APORTE");
  const [proyeccion, setProyeccion] = useState<VistaProyeccion | null>(null);
  const [mensaje, setMensaje] = useState("");
  const rubros = datos?.length ? datos : DEMO_RUBROS;
  const usandoDemo = esDemo || !datos?.length;
  const presupuestoBase = rubros.reduce((suma, rubro) => suma + rubro.tope, 0);
  const porcentajesBase = useMemo(() => rubros.map((rubro) => (
    rubro.porcentaje ?? (presupuestoBase > 0 ? rubro.tope / presupuestoBase : 0)
  )), [rubros, presupuestoBase]);
  const asignadoTotal = rubros.reduce((suma, rubro) => suma + rubro.asignado, 0);
  const saldoTotal = rubros.reduce((suma, rubro) => suma + rubro.saldo, 0);

  function simular(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const form = new FormData(evento.currentTarget);
    const monto = Number(form.get("monto"));
    const codigo = String(form.get("rubro"));
    const porcentaje = Number(form.get("porcentaje")) / 100;
    if (operacion === "RETIRO" && monto > presupuestoBase) {
      setMensaje("El retiro propuesto supera el presupuesto actual; no se generó la proyección.");
      setProyeccion(null);
      return;
    }
    if (operacion === "PORCENTAJE" && (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > 1)) {
      setMensaje("El porcentaje debe estar entre 0 % y 100 %.");
      setProyeccion(null);
      return;
    }
    setMensaje("Proyección local únicamente. No se cambió el presupuesto ni se guardó ninguna operación.");
    setProyeccion({ monto: monto || 0, operacion, codigo, porcentaje });
  }

  const escenario = useMemo(() => {
    if (!proyeccion) return null;
    const nuevoPresupuesto = proyeccion.operacion === "APORTE"
      ? presupuestoBase + proyeccion.monto
      : proyeccion.operacion === "RETIRO"
        ? presupuestoBase - proyeccion.monto
        : presupuestoBase;
    let pcts = [...porcentajesBase];
    if (proyeccion.operacion === "PORCENTAJE") {
      const indice = rubros.findIndex((rubro) => rubro.codigo === proyeccion.codigo);
      if (indice >= 0) {
        const anterior = pcts[indice] ?? 0;
        const resto = pcts.reduce((suma, valor, i) => suma + (i === indice ? 0 : valor), 0);
        pcts = pcts.map((valor, i) => i === indice
          ? proyeccion.porcentaje
          : resto > 0 ? valor * (1 - proyeccion.porcentaje) / resto : valor);
        // Si no hay otros rubros, conserva el total de 100 % en el seleccionado.
        if (resto === 0) pcts[indice] = 1;
        if (anterior === 0 && proyeccion.porcentaje === 0) pcts[indice] = 0;
      }
    }
    const filas = rubros.map((rubro, indice) => {
      const porcentaje = pcts[indice] ?? 0;
      const tope = nuevoPresupuesto * porcentaje;
      const saldo = tope - rubro.asignado;
      const estado: Rubro["estado"] = saldo < 0 ? "EXCEDIDO" : saldo === 0 ? "LLENO" : "ABIERTO";
      return { ...rubro, porcentaje, tope, saldo, estado };
    });
    return { presupuesto: nuevoPresupuesto, filas };
  }, [proyeccion, presupuestoBase, porcentajesBase, rubros]);

  const fuenteGrafico = escenario?.filas ?? rubros;

  return (
    <>
      <Encabezado titulo="Presupuesto y cupos" subtitulo="Topes por rubro, compromisos y saldo disponible" />
      <FuenteDatos esDemo={usandoDemo} error={error} />
      {cargando && <p className="-mt-3 mb-4 text-xs text-texto-3">Consultando topes y saldos…</p>}

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Presupuesto por rubros" valor={formatoCOP(presupuestoBase)} />
        <Kpi etiqueta="Asignado" valor={formatoCOP(asignadoTotal)} />
        <Kpi etiqueta="Saldo disponible" valor={formatoCOP(saldoTotal)} />
      </div>

      <Tarjeta titulo="Simular un cambio presupuestal">
        <p className="mb-4 text-sm text-texto-2">Esta herramienta recalcula topes en el navegador para revisar escenarios. No reemplaza el motor transaccional ni guarda cambios.</p>
        <form onSubmit={simular} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:items-end">
          <label className="text-sm font-medium">Tipo de escenario
            <select value={operacion} onChange={(evento) => setOperacion(evento.target.value as Operacion)} className={entrada}>
              <option value="APORTE">Simular aporte al presupuesto</option>
              <option value="RETIRO">Simular retiro del presupuesto</option>
              <option value="PORCENTAJE">Cambiar porcentaje de un rubro</option>
            </select>
          </label>
          <label className="text-sm font-medium">Rubro de referencia
            <select name="rubro" defaultValue={rubros[0]?.codigo} className={entrada}>
              {rubros.map((rubro) => <option key={rubro.codigo ?? rubro.nombre} value={rubro.codigo}>{rubro.nombre}</option>)}
            </select>
          </label>
          {operacion === "PORCENTAJE" ? (
            <label className="text-sm font-medium">Nuevo porcentaje (%)
              <input name="porcentaje" type="number" min="0" max="100" step="0.1" required className={entrada} placeholder="20" />
            </label>
          ) : (
            <label className="text-sm font-medium">Monto (COP)
              <input name="monto" type="number" min="1" step="1000" required className={entrada} placeholder="0" />
            </label>
          )}
          <button type="submit" className="rounded-lg bg-institucional px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90">Calcular escenario</button>
        </form>
        {mensaje && <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">{mensaje}</p>}
      </Tarjeta>

      {escenario && <Tarjeta titulo="Proyección (sin guardar)">
        <div className="mb-3 flex flex-wrap items-center gap-2"><Kpi etiqueta="Presupuesto proyectado" valor={formatoCOP(escenario.presupuesto)} /><span className="text-xs text-texto-2">La simulación conserva las asignaciones actuales.</span></div>
        <Tabla<Rubro> filas={escenario.filas} columnas={[
          { clave: "nombre", titulo: "Rubro" },
          { clave: "porcentaje", titulo: "Distribución", formato: (v) => `${formatoNum((v as number) * 100)} %` },
          { clave: "tope", titulo: "Tope proyectado", formato: (v) => formatoCOP(v as number) },
          { clave: "asignado", titulo: "Asignado", formato: (v) => formatoCOP(v as number) },
          { clave: "saldo", titulo: "Saldo proyectado", formato: (v) => formatoCOP(v as number) },
          { clave: "estado", titulo: "Estado" },
        ]} />
      </Tarjeta>}

      <Tarjeta titulo={escenario ? "Distribución del escenario" : "Topes y saldos por rubro"}>
        <Grafico data={[{
          type: "bar", name: "Asignado", x: fuenteGrafico.map((r) => r.nombre), y: fuenteGrafico.map((r) => r.asignado),
          marker: { color: SERIES[0] }, hovertemplate: "%{x}<br>Asignado: %{y:$,.0f}<extra></extra>",
        }, {
          type: "bar", name: "Saldo", x: fuenteGrafico.map((r) => r.nombre), y: fuenteGrafico.map((r) => Math.max(r.saldo, 0)),
          marker: { color: SERIES[1] }, hovertemplate: "%{x}<br>Saldo: %{y:$,.0f}<extra></extra>",
        }]} layout={{ barmode: "stack", xaxis: { tickangle: -20 }, yaxis: { tickprefix: "$", tickformat: ".2s" } }} />
        <Tabla<Rubro> filas={rubros} columnas={[
          { clave: "codigo", titulo: "Código" },
          { clave: "nombre", titulo: "Rubro" },
          { clave: "porcentaje", titulo: "Distribución", formato: (v) => v == null ? "—" : `${formatoNum((v as number) * 100)} %` },
          { clave: "tope", titulo: "Tope", formato: (v) => formatoCOP(v as number) },
          { clave: "asignado", titulo: "Asignado", formato: (v) => formatoCOP(v as number) },
          { clave: "saldo", titulo: "Saldo", formato: (v) => formatoCOP(v as number) },
          { clave: "estado", titulo: "Estado" },
        ]} />
      </Tarjeta>

      <EnConstruccion responsable="Persona 1 · reglas presupuestales" pendientes={[
        "Guardar cambios solo con endpoint transaccional, autorización y auditoría",
        "Confirmar reglas de ajuste de topes antes de habilitar escritura real",
      ]} />
    </>
  );
}
