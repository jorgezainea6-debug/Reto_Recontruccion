"use client";

import Link from "next/link";
import { useState } from "react";
import Grafico, { SERIES } from "@/components/Grafico";
import { Boton, Cargando, Confirmado, ErrorApi, Estado, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Kpi, Tarjeta } from "@/components/ui";
import { api, ApiError, cop, useConsulta, useOperacion, valor } from "@/lib/escudo";

type Rubro = { rubro_id: string; codigo: string; nombre: string; es_reserva: boolean; activo: boolean; porcentaje_maximo: string; piso_minimo: string;
  tope: string; asignado_acumulado: string; pagado: string; comprometido_pendiente: string; saldo: string; deficit: string; disponible?: string; estado: string };
type Presupuesto = { presupuesto_total: string; asignado_acumulado: string; pagado: string; comprometido_pendiente: string; saldo_global: string;
  saldo_operativo_neto: string; disponible_operativo: string; reserva_contingencia: string; deficit_global: string; deficit_por_rubro: string;
  saldo_no_distribuido: string };
type Simulacion = { version: string; porcentaje_total: string; valida: boolean; restricciones: string[];
  rubros: { rubro_id: string; codigo: string; porcentaje_anterior: string; porcentaje_propuesto: string; tope_anterior: string; tope_nuevo: string;
    saldo_resultante: string; deficit: string; estado_resultante: string; restricciones: string[] }[] };

/** "30.0000" → "30"; "12.5000" → "12.5". Solo presentación: al servidor se envía la cadena tal cual. */
const pct = (v: string | null | undefined) => v == null || v === "" ? "—" : v.includes(".") ? v.replace(/\.?0+$/, "") : v;
/** Utilización = asignado / tope (solo visual). */
function utilizacion(x: Rubro) {
  const tope = valor(x.tope);
  return tope > 0 ? (valor(x.asignado_acumulado) / tope) * 100 : null;
}
const EXPLICACION: Record<string, (x: Rubro) => string> = {
  ABIERTO: () => "Tiene saldo: admite nuevas asignaciones hasta su tope.",
  LLENO: () => "Saldo cero: no admite nuevas asignaciones hasta redistribuir topes o aumentar el presupuesto habilitado.",
  EXCEDIDO: x => `Déficit de ${cop(x.deficit)}: lo asignado supera el tope vigente (p. ej., tras reducir el presupuesto). Bloquea nuevas compras de este rubro aunque el total global tenga saldo; las asignaciones existentes no se borran.`,
  RESERVADO: () => "Reserva de contingencia: no es operativa ni se asigna directamente.",
  INACTIVO: () => "Rubro inactivo: tope 0.",
};

export default function Rubros() {
  return (
    <>
      <Encabezado titulo="Rubros y presupuesto" subtitulo="Topes dinámicos por porcentaje del presupuesto habilitado, con reserva de contingencia" />
      <ConSesion>{({ emergencia }) => <Panel emergencia={emergencia.id} />}</ConSesion>
    </>
  );
}

function Panel({ emergencia }: { emergencia: string }) {
  const { puede } = useSesion();
  const r = useConsulta<Rubro[]>(`/rubros?emergencia_id=${emergencia}`);
  const b = useConsulta<Presupuesto>(`/presupuesto?emergencia_id=${emergencia}`);
  const activos = (r.datos ?? []).filter(x => x.activo);
  const [propuesta, setPropuesta] = useState<Record<string, string>>({});
  const [justificacion, setJustificacion] = useState("");
  const [sim, setSim] = useState<{ datos?: Simulacion; error?: ApiError }>({});
  const op = useOperacion<unknown>();
  const porcentajes = () => activos.map(x => ({ rubro_id: x.rubro_id, porcentaje_maximo: (propuesta[x.rubro_id] ?? pct(x.porcentaje_maximo)).trim() }));
  const conDeficit = activos.filter(x => x.estado === "EXCEDIDO");

  async function simular() {
    setSim({}); op.limpiar();
    try { setSim({ datos: await api<Simulacion>("/rubros/simular", { emergencia_id: emergencia, porcentajes: porcentajes() }) }); }
    catch (e) { setSim({ error: e as ApiError }); }
  }
  async function confirmar() {
    if (!sim.datos) return;
    if (await op.ejecutar("/rubros/reasignar", { emergencia_id: emergencia, porcentajes: porcentajes(), version: sim.datos.version, justificacion: justificacion.trim() })) {
      setSim({}); setPropuesta({}); setJustificacion(""); r.recargar(); b.recargar();
    }
  }

  return (
    <>
      <Tarjeta titulo="Cuadre presupuestal de la emergencia">
        <Cargando cargando={b.cargando} error={b.error} />
        {b.datos && <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi etiqueta="Presupuesto habilitado" valor={cop(b.datos.presupuesto_total)} />
            <Kpi etiqueta="Asignado (vigente)" valor={cop(b.datos.asignado_acumulado)} />
            <Kpi etiqueta="Compromiso pendiente de pago" valor={cop(b.datos.comprometido_pendiente)} />
            <Kpi etiqueta="Pagado (simulado)" valor={cop(b.datos.pagado)} />
            <Kpi etiqueta="Saldo global" valor={cop(b.datos.saldo_global)} />
            <Kpi etiqueta="Saldo operativo neto" valor={cop(b.datos.saldo_operativo_neto)} />
            <Kpi etiqueta="Reserva de contingencia" valor={cop(b.datos.reserva_contingencia)} />
            <Kpi etiqueta="Disponible para nuevas compras" valor={cop(b.datos.disponible_operativo)} />
          </div>
          {(valor(b.datos.deficit_global) > 0 || valor(b.datos.deficit_por_rubro) > 0) && (
            <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-950">
              ⛔ Déficit global {cop(b.datos.deficit_global)} · déficit por rubro {cop(b.datos.deficit_por_rubro)}. Los déficits de un rubro no se compensan con saldos de otros.
            </p>)}
          <p className="mt-2 text-xs text-texto-3">
            Disponible = mín(saldo operativo neto, saldo global, suma de saldos de rubros ABIERTOS). Calculado por el servidor.
            Aportes prometidos, habilitados y retiros: ver <Link href="/actores" className="underline">Actores y financiación</Link>.
          </p>
        </>}
      </Tarjeta>

      <Tarjeta titulo="Topes, asignado y saldo por rubro">
        <Cargando cargando={r.cargando} error={r.error} />
        {activos.length > 0 && <Grafico data={[
          { type: "bar", name: "Asignado", x: activos.map(x => x.nombre), y: activos.map(x => valor(x.asignado_acumulado)), marker: { color: SERIES[0] } },
          { type: "bar", name: "Saldo", x: activos.map(x => x.nombre), y: activos.map(x => Math.max(0, valor(x.saldo))), marker: { color: SERIES[1] } },
        ]} layout={{ barmode: "stack", yaxis: { tickprefix: "$", tickformat: ".2s" } }} />}
        {conDeficit.length > 0 && (
          <div role="alert" className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-950">
            {conDeficit.map(x => <p key={x.rubro_id}>⛔ <b>{x.nombre}</b>: {EXPLICACION.EXCEDIDO(x)}</p>)}
          </div>)}
        <TablaApi filas={activos} clave={x => x.rubro_id} columnas={[
          { titulo: "Rubro", celda: x => <>{x.nombre}{x.es_reserva && <span className="ml-1 text-xs text-texto-3">(contingencia)</span>}</> },
          { titulo: "% autorizado", celda: x => puede("COORDINADOR")
            ? <input aria-label={`Porcentaje ${x.codigo}`} inputMode="decimal" className={`${entrada} w-20 text-right`} value={propuesta[x.rubro_id] ?? pct(x.porcentaje_maximo)}
                onChange={e => { setPropuesta(p => ({ ...p, [x.rubro_id]: e.target.value })); setSim({}); }} />
            : `${pct(x.porcentaje_maximo)} %`, derecha: true },
          { titulo: "Tope", celda: x => cop(x.tope), derecha: true },
          { titulo: "Asignado", celda: x => cop(x.asignado_acumulado), derecha: true },
          { titulo: "Pagado", celda: x => cop(x.pagado), derecha: true },
          { titulo: "Saldo", celda: x => <span className={valor(x.saldo) < 0 ? "font-semibold text-red-800" : ""}>{cop(x.saldo)}</span>, derecha: true },
          { titulo: "Utilización", celda: x => { const u = utilizacion(x); return u === null ? "—" : (
            <div className="min-w-24 text-right">
              <span className={`tabular-nums ${u > 100 ? "font-semibold text-red-800" : ""}`}>{u.toFixed(1).replace(".", ",")} %</span>
              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200" aria-hidden>
                <div className="h-1.5 rounded-full" style={{ width: `${Math.min(100, u)}%`, background: u > 100 ? "var(--estado-critico)" : u >= 100 ? "var(--estado-alerta)" : SERIES[0] }} />
              </div>
            </div>); }, derecha: true },
          { titulo: "Estado", celda: x => <span title={(EXPLICACION[x.estado] ?? (() => ""))(x)}><Estado valor={x.estado} />
            {x.estado === "LLENO" && <span className="block text-[11px] text-texto-3">Sin saldo para nuevas compras</span>}
            {x.estado === "EXCEDIDO" && <span className="block text-[11px] text-red-800">Déficit {cop(x.deficit)}</span>}</span> },
        ]} />
        <p className="mt-2 text-xs text-texto-3">Tope = presupuesto habilitado × % autorizado. Utilización = asignado ÷ tope. Pasa el cursor sobre el estado para ver su significado.</p>
        {puede("COORDINADOR") && <div className="mt-3 flex flex-wrap items-center gap-3">
          <Boton type="button" onClick={simular}>Simular redistribución</Boton>
          <span className="text-xs text-texto-2">Edita los porcentajes y simula: nada cambia hasta confirmar, y el servidor vuelve a validar.</span>
        </div>}
      </Tarjeta>

      {(sim.datos || sim.error || op.error || op.resultado !== undefined) && (
        <Tarjeta titulo="Simulación de redistribución (no modifica nada hasta confirmar)">
          <ErrorApi error={sim.error ?? op.error} />
          {op.resultado !== undefined && <Confirmado>Redistribución aplicada por el servidor y registrada en la auditoría.</Confirmado>}
          {sim.datos && <>
            <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">Suma de porcentajes: <b>{pct(sim.datos.porcentaje_total)} %</b>
              <Estado valor={sim.datos.valida ? "VALIDA" : "BLOQUEADA"} />
              {sim.datos.restricciones.map(x => <code key={x} className="text-xs">{x}</code>)}</p>
            <TablaApi filas={sim.datos.rubros} clave={x => x.rubro_id} columnas={[
              { titulo: "Rubro", celda: x => <span className={x.porcentaje_anterior !== x.porcentaje_propuesto ? "font-semibold" : ""}>{x.codigo}</span> },
              { titulo: "% anterior → propuesto", celda: x => <span className="whitespace-nowrap">{pct(x.porcentaje_anterior)} % → <b>{pct(x.porcentaje_propuesto)} %</b></span>, derecha: true },
              { titulo: "Tope anterior", celda: x => cop(x.tope_anterior), derecha: true },
              { titulo: "Tope nuevo", celda: x => cop(x.tope_nuevo), derecha: true },
              { titulo: "Cambio de tope", celda: x => { const d = valor(x.tope_nuevo) - valor(x.tope_anterior); return <span className={d < 0 ? "text-red-800" : d > 0 ? "text-emerald-800" : ""}>{d === 0 ? "—" : `${d > 0 ? "+" : "−"}${cop(Math.abs(d).toFixed(2))}`}</span>; }, derecha: true },
              { titulo: "Saldo resultante", celda: x => <span className={valor(x.saldo_resultante) < 0 ? "font-semibold text-red-800" : ""}>{cop(x.saldo_resultante)}</span>, derecha: true },
              { titulo: "Estado", celda: x => <><Estado valor={x.estado_resultante} />{valor(x.deficit) > 0 && <span className="block text-[11px] text-red-800">Déficit {cop(x.deficit)}</span>}</> },
              { titulo: "Restricciones", celda: x => x.restricciones.join(", ") || "—" },
            ]} />
            {sim.datos.valida && <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); confirmar(); }}>
              <label className="min-w-72 flex-1 text-sm font-medium">Justificación (queda en la auditoría)
                <input required minLength={3} maxLength={1500} value={justificacion} onChange={e => setJustificacion(e.target.value)} className={entrada} />
              </label>
              <Boton type="submit" enviando={op.enviando}>Confirmar redistribución</Boton>
            </form>}
          </>}
        </Tarjeta>
      )}
    </>
  );
}
