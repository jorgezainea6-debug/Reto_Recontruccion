"use client";

import { useState } from "react";
import Grafico, { SERIES } from "@/components/Grafico";
import { Boton, Cargando, Confirmado, ErrorApi, Estado, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Tarjeta } from "@/components/ui";
import { api, ApiError, cop, useConsulta, useOperacion, valor } from "@/lib/escudo";

type Rubro = { rubro_id: string; codigo: string; nombre: string; es_reserva: boolean; activo: boolean; porcentaje_maximo: string; piso_minimo: string;
  tope: string; asignado_acumulado: string; pagado: string; comprometido_pendiente: string; saldo: string; deficit: string; estado: string };
type Simulacion = { version: string; porcentaje_total: string; valida: boolean; restricciones: string[];
  rubros: { rubro_id: string; codigo: string; porcentaje_anterior: string; porcentaje_propuesto: string; tope_anterior: string; tope_nuevo: string;
    saldo_resultante: string; deficit: string; estado_resultante: string; restricciones: string[] }[] };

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
  const activos = (r.datos ?? []).filter(x => x.activo);
  const [propuesta, setPropuesta] = useState<Record<string, string>>({});
  const [sim, setSim] = useState<{ datos?: Simulacion; error?: ApiError }>({});
  const op = useOperacion<unknown>();
  const porcentajes = () => activos.map(x => ({ rubro_id: x.rubro_id, porcentaje_maximo: propuesta[x.rubro_id] ?? x.porcentaje_maximo }));

  async function simular() {
    setSim({}); op.limpiar();
    try { setSim({ datos: await api<Simulacion>("/rubros/simular", { emergencia_id: emergencia, porcentajes: porcentajes() }) }); }
    catch (e) { setSim({ error: e as ApiError }); }
  }
  async function confirmar() {
    const justificacion = prompt("Justificación de la redistribución");
    if (!justificacion || !sim.datos) return;
    if (await op.ejecutar("/rubros/reasignar", { emergencia_id: emergencia, porcentajes: porcentajes(), version: sim.datos.version, justificacion })) {
      setSim({}); setPropuesta({}); r.recargar();
    }
  }

  return (
    <>
      <Tarjeta titulo="Topes, asignado y saldo por rubro">
        <Cargando cargando={r.cargando} error={r.error} />
        {activos.length > 0 && <Grafico data={[
          { type: "bar", name: "Asignado", x: activos.map(x => x.nombre), y: activos.map(x => valor(x.asignado_acumulado)), marker: { color: SERIES[0] } },
          { type: "bar", name: "Saldo", x: activos.map(x => x.nombre), y: activos.map(x => valor(x.saldo)), marker: { color: SERIES[1] } },
        ]} layout={{ barmode: "stack", yaxis: { tickprefix: "$", tickformat: ".2s" } }} />}
        <TablaApi filas={activos} clave={x => x.rubro_id} columnas={[
          { titulo: "Rubro", celda: x => <>{x.nombre}{x.es_reserva && <span className="ml-1 text-xs text-texto-3">(contingencia)</span>}</> },
          { titulo: "% máximo", celda: x => puede("COORDINADOR")
            ? <input aria-label={`Porcentaje ${x.codigo}`} inputMode="decimal" className={`${entrada} w-24`} value={propuesta[x.rubro_id] ?? x.porcentaje_maximo}
                onChange={e => { setPropuesta(p => ({ ...p, [x.rubro_id]: e.target.value })); setSim({}); }} />
            : x.porcentaje_maximo, derecha: true },
          { titulo: "Tope", celda: x => cop(x.tope), derecha: true },
          { titulo: "Asignado", celda: x => cop(x.asignado_acumulado), derecha: true },
          { titulo: "Pagado", celda: x => cop(x.pagado), derecha: true },
          { titulo: "Saldo", celda: x => cop(x.saldo), derecha: true },
          { titulo: "Déficit", celda: x => cop(x.deficit), derecha: true },
          { titulo: "Estado", celda: x => <Estado valor={x.estado} /> },
        ]} />
        {puede("COORDINADOR") && <div className="mt-3 flex gap-2"><Boton type="button" onClick={simular}>Simular redistribución</Boton></div>}
      </Tarjeta>
      {(sim.datos || sim.error || op.error || op.resultado !== undefined) && (
        <Tarjeta titulo="Simulación (no modifica nada hasta confirmar)">
          <ErrorApi error={sim.error ?? op.error} />
          {op.resultado !== undefined && <Confirmado>Redistribución aplicada y auditada.</Confirmado>}
          {sim.datos && <>
            <p className="mb-2 text-sm">Total {sim.datos.porcentaje_total} % · <Estado valor={sim.datos.valida ? "VALIDA" : "BLOQUEADA"} />
              {sim.datos.restricciones.map(x => <code key={x} className="ml-2 text-xs">{x}</code>)}</p>
            <TablaApi filas={sim.datos.rubros} clave={x => x.rubro_id} columnas={[
              { titulo: "Rubro", celda: x => x.codigo }, { titulo: "% anterior", celda: x => x.porcentaje_anterior, derecha: true },
              { titulo: "% propuesto", celda: x => x.porcentaje_propuesto, derecha: true }, { titulo: "Tope nuevo", celda: x => cop(x.tope_nuevo), derecha: true },
              { titulo: "Saldo resultante", celda: x => cop(x.saldo_resultante), derecha: true }, { titulo: "Estado", celda: x => <Estado valor={x.estado_resultante} /> },
              { titulo: "Restricciones", celda: x => x.restricciones.join(", ") || "—" },
            ]} />
            {sim.datos.valida && <div className="mt-3"><Boton type="button" enviando={op.enviando} onClick={confirmar}>Confirmar redistribución</Boton></div>}
          </>}
        </Tarjeta>
      )}
    </>
  );
}
