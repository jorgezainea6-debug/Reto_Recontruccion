"use client";

import Grafico, { ESTADOS, SERIES } from "@/components/Grafico";
import { Cargando, Estado, Sintetico, TablaApi } from "@/components/Operacion";
import { useState } from "react";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Kpi, Tarjeta } from "@/components/ui";
import { cop, numero, useConsulta, valor } from "@/lib/escudo";

type Presupuesto = Record<"presupuesto_total" | "asignado_acumulado" | "pagado" | "comprometido_pendiente" | "saldo_global"
  | "reserva_contingencia" | "disponible_operativo" | "deficit_global", string>;
type Rubro = { rubro_id: string; codigo: string; nombre: string; es_reserva: boolean; tope: string; asignado_acumulado: string;
  pagado: string; comprometido_pendiente: string; saldo: string; estado: string };
type Tablero = {
  ejecucion_documental: Record<string, string | number | boolean>;
  solicitudes: { estado: string; total: number; monto: string }[];
  alertas: { tipo: string; estado: string; total: number; requieren_revision: number; bloquean_pago: number }[];
  cola_revision: number;
  necesidades: Record<string, number>;
  outbox: { estado: string; total: number }[];
};

export default function CentroDeControl() {
  return (
    <>
      <Encabezado titulo="Centro de Control" subtitulo="Panorama consolidado de recursos, alertas y cobertura" />
      <ConSesion>{({ emergencia }) => <Panel emergencia={emergencia.id} />}</ConSesion>
    </>
  );
}

const colorEstado = (e: string) => e === "ASIGNADA" ? ESTADOS.ELEGIBLE : ESTADOS[e as keyof typeof ESTADOS] ?? SERIES[0];

function Panel({ emergencia }: { emergencia: string }) {
  const { puede } = useSesion();
  const q = `?emergencia_id=${emergencia}`;
  const p = useConsulta<Presupuesto>(`/presupuesto${q}`);
  const r = useConsulta<Rubro[]>(`/rubros${q}`);
  const t = useConsulta<Tablero>(puede("COORDINADOR", "REVISOR", "AUDITOR") ? `/dashboard${q}` : null);
  const rubros = (r.datos ?? []).filter(x => !x.es_reserva);
  const doc = t.datos?.ejecucion_documental;

  return (
    <>
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-texto-2"><Sintetico /> Escenario demo en PostgreSQL. Las cifras se calculan en el servidor con aritmética decimal.</p>
      <Cargando cargando={p.cargando} error={p.error} />
      {p.datos && (
        <>
          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
            <Kpi etiqueta="Presupuesto habilitado" valor={cop(p.datos.presupuesto_total)} />
            <Kpi etiqueta="Asignado" valor={cop(p.datos.asignado_acumulado)} />
            <Kpi etiqueta="Pagado (simulado)" valor={cop(p.datos.pagado)} />
            <Kpi etiqueta="Comprometido pendiente" valor={cop(p.datos.comprometido_pendiente)} />
          </div>
          <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
            <Kpi etiqueta="Saldo global" valor={cop(p.datos.saldo_global)} />
            <Kpi etiqueta="Reserva de contingencia" valor={cop(p.datos.reserva_contingencia)} />
            <Kpi etiqueta="Disponible operativo" valor={cop(p.datos.disponible_operativo)} />
            <Kpi etiqueta="Alertas en cola de revisión" valor={t.datos ? numero(t.datos.cola_revision) : "—"} />
          </div>
        </>
      )}

      {p.datos && t.datos && doc && <ImpactoMonetario asignado={p.datos.asignado_acumulado} doc={doc} solicitudes={t.datos.solicitudes} />}

      <Tarjeta titulo="Estado de los rubros (COP)">
        <Cargando cargando={r.cargando} error={r.error} />
        {rubros.length > 0 && <>
          <Grafico
            data={[
              { type: "bar", name: "Asignado", x: rubros.map(x => x.nombre), y: rubros.map(x => valor(x.asignado_acumulado)),
                marker: { color: SERIES[0], line: { color: "#ffffff", width: 2 } }, hovertemplate: "%{x}<br>Asignado: $%{y:,.0f}<extra></extra>" },
              { type: "bar", name: "Saldo", x: rubros.map(x => x.nombre), y: rubros.map(x => valor(x.saldo)),
                marker: { color: SERIES[1], line: { color: "#ffffff", width: 2 } }, hovertemplate: "%{x}<br>Saldo: $%{y:,.0f}<extra></extra>" },
            ]}
            layout={{ barmode: "stack", yaxis: { tickprefix: "$", tickformat: ".2s" } }}
          />
          <TablaApi filas={r.datos ?? []} clave={x => x.rubro_id} columnas={[
            { titulo: "Rubro", celda: x => <>{x.nombre}{x.es_reserva && <span className="ml-1 text-xs text-texto-3">(reserva)</span>}</> },
            { titulo: "Tope", celda: x => cop(x.tope), derecha: true },
            { titulo: "Asignado", celda: x => cop(x.asignado_acumulado), derecha: true },
            { titulo: "Pagado", celda: x => cop(x.pagado), derecha: true },
            { titulo: "Saldo", celda: x => cop(x.saldo), derecha: true },
            { titulo: "Estado", celda: x => <Estado valor={x.estado} /> },
          ]} />
        </>}
      </Tarjeta>

      {t.error && <Cargando cargando={false} error={t.error} />}
      {t.datos && doc && (
        <>
          <div className="grid gap-0 xl:grid-cols-2 xl:gap-6">
            <Tarjeta titulo="Decisiones del motor (solicitudes por estado)">
              {t.datos.solicitudes.length ? <Grafico alto={240} data={[{
                type: "bar", orientation: "h", y: t.datos.solicitudes.map(d => d.estado), x: t.datos.solicitudes.map(d => d.total),
                marker: { color: t.datos.solicitudes.map(d => colorEstado(d.estado)) },
                text: t.datos.solicitudes.map(d => String(d.total)), textposition: "outside", hovertemplate: "%{y}: %{x}<extra></extra>",
              }]} layout={{ margin: { t: 10, r: 30, b: 30, l: 100 }, xaxis: { title: { text: "Solicitudes" }, rangemode: "tozero" } }} />
                : <p className="py-12 text-center text-sm text-texto-2">No hay solicitudes registradas.</p>}
            </Tarjeta>
            <Tarjeta titulo="Ejecución documental (agregada por factura)">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {([["Facturas", numero(doc.facturas as number)],
                  ["Facturado vigente", cop(doc.monto_facturado as string)],
                  ["Facturado validado", cop(doc.monto_facturado_validado as string)],
                  ["Recibido validado (valorizado)", cop(doc.monto_recibido_validado as string)],
                  ["Pagado (simulado)", cop(doc.monto_pagado as string)],
                  ["Disponible para pago", cop(doc.monto_disponible_por_factura as string)]] as const).map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-superficie-2 px-3 py-2"><dt className="text-xs text-texto-2">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
                ))}
              </dl>
              <p className="mt-2 text-xs text-texto-3">Pagos simulados: no se mueve dinero real.</p>
            </Tarjeta>
          </div>
          <div className="grid gap-0 xl:grid-cols-2 xl:gap-6">
            <Tarjeta titulo="Alertas por tipo y estado">
              <TablaApi filas={t.datos.alertas} clave={a => a.tipo + a.estado} columnas={[
                { titulo: "Tipo", celda: a => <code className="text-xs">{a.tipo}</code> },
                { titulo: "Estado", celda: a => <Estado valor={a.estado} /> },
                { titulo: "Total", celda: a => a.total, derecha: true },
                { titulo: "Requieren revisión", celda: a => a.requieren_revision, derecha: true },
                { titulo: "Bloquean pago", celda: a => a.bloquean_pago, derecha: true },
              ]} />
            </Tarjeta>
            <Tarjeta titulo="Cobertura de necesidades">
              <dl className="grid grid-cols-3 gap-3 text-sm">
                {Object.entries(t.datos.necesidades).map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-superficie-2 px-3 py-2"><dt className="text-xs text-texto-2">{k.replaceAll("_", " ")}</dt><dd className="font-semibold">{v}</dd></div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-texto-3">Eventos del outbox: {t.datos.outbox.map(o => `${o.estado} ${o.total}`).join(" · ") || "sin eventos"}</p>
              {t.datos.outbox.some(o => o.estado !== "PROCESADO" && o.total > 0) && (
                <p className="mt-1 text-xs text-amber-700">Aviso operativo: hay eventos sin sincronizar con ClickHouse. Se conservan y se reintentan; no afectan a las asignaciones confirmadas.</p>
              )}
            </Tarjeta>
          </div>
        </>
      )}
    </>
  );
}

// Impacto monetario con lo que ya entrega el servidor. Reglas (docs/impacto_monetario.md):
// las etapas del embudo son el mismo gasto en momentos distintos y no se suman; lo bloqueado no es ahorro.
function ImpactoMonetario({ asignado, doc, solicitudes }: { asignado: string; doc: Tablero["ejecucion_documental"];
  solicitudes: Tablero["solicitudes"] }) {
  const [consultado] = useState(() => new Date());
  const etapas = [
    ["Asignado vigente", asignado],
    ["Facturado validado", doc.monto_facturado_validado as string],
    ["Recibido validado (valorizado)", doc.monto_recibido_validado as string],
    ["Pagado (simulado)", doc.monto_pagado as string],
  ] as const;
  const base = valor(asignado);
  const de = (...estados: string[]) => {
    const f = solicitudes.filter(x => estados.includes(x.estado));
    return f.length ? { n: f.reduce((a, x) => a + x.total, 0), monto: f.reduce((a, x) => a + valor(x.monto), 0) } : undefined;
  };
  const revision = de("REVISION");
  const bloqueado = de("BLOQUEADA", "RECHAZADA");
  return (
    <Tarjeta titulo="Impacto monetario de los controles">
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold">Recorrido del gasto</h3>
          <ul className="space-y-2 text-sm">
            {etapas.map(([k, v]) => {
              const pct = base > 0 ? Math.min(100, (valor(v) / base) * 100) : 0;
              return <li key={k}>
                <div className="flex justify-between gap-2"><span>{k}</span><span className="font-semibold tabular-nums">{cop(v)}</span></div>
                <div className="mt-1 h-2 rounded bg-superficie-2" role="presentation"><div className="h-2 rounded" style={{ width: `${pct}%`, background: SERIES[0] }} /></div>
              </li>;
            })}
          </ul>
          <p className="mt-2 text-xs text-texto-3">Son etapas sucesivas del mismo dinero: no se suman entre sí.</p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Lo que detuvieron los controles</h3>
          <dl className="grid gap-2 text-sm">
            <div className="rounded-lg bg-superficie-2 px-3 py-2"><dt className="text-xs text-texto-2">En revisión humana (solicitudes)</dt>
              <dd className="font-semibold tabular-nums">{revision ? `${cop(revision.monto.toFixed(2))} · ${numero(revision.n)} ${revision.n === 1 ? "solicitud" : "solicitudes"}` : "Sin dato"}</dd>
              <dd className="text-xs text-texto-3">Aún sin decisión: no es ahorro ni hallazgo.</dd></div>
            <div className="rounded-lg bg-superficie-2 px-3 py-2"><dt className="text-xs text-texto-2">Bloqueado o rechazado por el motor (solicitudes)</dt>
              <dd className="font-semibold tabular-nums">{bloqueado ? `${cop(bloqueado.monto.toFixed(2))} · ${numero(bloqueado.n)} ${bloqueado.n === 1 ? "solicitud" : "solicitudes"}` : "Sin dato"}</dd>
              <dd className="text-xs text-texto-3">No se comprometió. No equivale a ahorro: parte pudo corregirse y volver a solicitarse.</dd></div>
            <div className="rounded-lg bg-superficie-2 px-3 py-2"><dt className="text-xs text-texto-2">Ahorro con evidencia</dt>
              <dd className="font-semibold">Sin dato en esta vista</dd>
              <dd className="text-xs text-texto-3">Solo cuenta lo que tiene evidencia (duplicidad, pago en exceso o sobreprecio evitados). Se calcula en la capa analítica.</dd></div>
          </dl>
        </div>
      </div>
      <p className="mt-3 text-xs text-texto-3">Datos de demostración. Consultado el {consultado.toLocaleString("es-CO")}. Fuente: PostgreSQL (servidor); facturas y pagos rechazados no están incluidos en «bloqueado».</p>
    </Tarjeta>
  );
}
