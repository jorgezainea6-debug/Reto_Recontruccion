"use client";

import { useMemo, useState } from "react";
import Grafico, { SERIES } from "@/components/Grafico";
import GraficoEquidad from "@/components/GraficoEquidad";
import MapaTerritorial, { esSintetico, type ResumenMunicipio } from "@/components/MapaTerritorial";
import { Cargando, Estado, Sintetico, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Kpi, Tarjeta } from "@/components/ui";
import { consulta, numero, useConsulta, valor } from "@/lib/escudo";

type Necesidad = { necesidad_id: string; periodo: { inicio: string; fin: string };
  municipio: { id: string; nombre: string; departamento: string; fuente: string }; rubro: { codigo: string }; producto: { id: string; nombre: string };
  unidad: string; urgencia: number; cantidad_necesaria: string; cantidad_asignada_vigente: string; cantidad_recibida_validada: string;
  brecha_asignacion: string; brecha_entrega: string; cobertura: string; cobertura_entrega: string; estado: string; alerta: string | null; fuente: string };
type Equidad = { agrupacion: string; solicitudes: number; sinteticas: number; origen_modelos: Record<string, number>; advertencias: string[];
  grupos: { grupo: string; muestra: number; muestra_pequena: boolean; decision_inicial: Record<string, number>; decision_final: Record<string, number>;
    bloqueo_presupuestal: number; revision_estadistica: number; aprobacion_humana: number; asignadas: number; tasa_bloqueo_presupuestal: string | null;
    tasa_revision_estadistica: string | null; tasa_asignacion: string | null; revisiones_resueltas: number; mediana_minutos_revision: string | null }[] };

export default function Territorial() {
  return (
    <div className="mx-auto max-w-[1500px]">
      <Encabezado titulo="Impacto territorial y equidad" subtitulo="Cobertura de necesidades por municipio, producto y periodo; equidad por solicitud única" />
      <ConSesion>{({ emergencia }) => <Panel emergencia={emergencia.id} />}</ConSesion>
    </div>
  );
}

function Panel({ emergencia }: { emergencia: string }) {
  const { puede } = useSesion();
  const n = useConsulta<Necesidad[]>(consulta("/necesidades", { emergencia_id: emergencia, limite: 500 }));
  const [producto, setProducto] = useState("");
  const [estado, setEstado] = useState("");
  const [agrupar, setAgrupar] = useState("tamano");
  const eq = useConsulta<Equidad>(puede("COORDINADOR", "REVISOR", "AUDITOR") ? consulta("/equidad", { emergencia_id: emergencia, agrupar }) : null);
  const todas = useMemo(() => n.datos ?? [], [n.datos]);
  const productos = useMemo(() => [...new Map(todas.map(x => [x.producto.id, `${x.producto.nombre} (${x.unidad})`])).entries()], [todas]);
  const filtradas = useMemo(() => todas.filter(x => (!producto || x.producto.id === producto) && (!estado || x.estado === estado)), [todas, producto, estado]);
  const sinteticas = todas.some(x => /DEMO/i.test(x.municipio.fuente) || /DEMO|sint/i.test(x.fuente));
  // Las cantidades solo se suman dentro de un mismo producto (misma unidad): nunca botellas con colchonetas.
  const elegido = productos.find(([id]) => id === producto);
  // Resumen por municipio para el mapa: cuenta necesidades, no suma cantidades de unidades distintas.
  const resumen = useMemo(() => {
    const porMunicipio = new Map<string, ResumenMunicipio>();
    for (const x of filtradas) {
      const r = porMunicipio.get(x.municipio.id) ?? { municipio: x.municipio, necesidades: 0, sinCobertura: 0 };
      r.necesidades += 1;
      if (x.estado === "SIN_COBERTURA") r.sinCobertura += 1;
      porMunicipio.set(x.municipio.id, r);
    }
    return [...porMunicipio.values()];
  }, [filtradas]);

  return (
    <>
      {sinteticas && <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-texto-2"><Sintetico />
        Necesidades y municipios del escenario demo (D0001…): <b>no son datos oficiales del DANE</b>.</p>}
      <Cargando cargando={n.cargando} error={n.error} />
      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi etiqueta="Necesidades en vista" valor={filtradas.length} />
        <Kpi etiqueta="Sin cobertura" valor={filtradas.filter(x => x.estado === "SIN_COBERTURA").length} />
        <Kpi etiqueta="Brechas urgentes" valor={filtradas.filter(x => x.alerta === "BRECHA_URGENTE").length} />
        <Kpi etiqueta="Sobrecobertura (revisión)" valor={filtradas.filter(x => x.estado === "SOBRECOBERTURA").length} />
      </section>

      <Tarjeta>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-sm font-medium">Producto (una sola unidad de medida)
            <select value={producto} onChange={e => setProducto(e.target.value)} className={entrada}>
              <option value="">Todos (sin sumar cantidades)</option>{productos.map(([id, t]) => <option key={id} value={id}>{t}</option>)}
            </select></label>
          <label className="text-sm font-medium">Estado de cobertura
            <select value={estado} onChange={e => setEstado(e.target.value)} className={entrada}>
              <option value="">Todos</option>{["SIN_COBERTURA", "PARCIAL", "CUBIERTA", "SOBRECOBERTURA"].map(s => <option key={s}>{s}</option>)}
            </select></label>
        </div>
      </Tarjeta>

      {n.datos && (
        <Tarjeta titulo="Mapa territorial · referencia DANE">
          <MapaTerritorial resumen={resumen} />
        </Tarjeta>
      )}

      {elegido && filtradas.length > 0 && (
        <Tarjeta titulo={`Necesidad, asignación y entrega · ${elegido[1]}`}>
          <Grafico data={[
            { type: "bar", name: "Necesaria", x: filtradas.map(x => `${x.municipio.nombre} ${x.periodo.inicio}`), y: filtradas.map(x => valor(x.cantidad_necesaria)), marker: { color: "#94a3b8" } },
            { type: "bar", name: "Asignada vigente", x: filtradas.map(x => `${x.municipio.nombre} ${x.periodo.inicio}`), y: filtradas.map(x => valor(x.cantidad_asignada_vigente)), marker: { color: SERIES[0] } },
            { type: "bar", name: "Recibida validada", x: filtradas.map(x => `${x.municipio.nombre} ${x.periodo.inicio}`), y: filtradas.map(x => valor(x.cantidad_recibida_validada)), marker: { color: SERIES[1] } },
          ]} layout={{ barmode: "group", yaxis: { title: { text: elegido[1] } } }} />
        </Tarjeta>
      )}
      {eq.datos && (
        <Tarjeta titulo="Equidad del control (una fila por solicitud única)">
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium">Agrupar por
              <select value={agrupar} onChange={e => setAgrupar(e.target.value)} className={entrada}>
                <option value="tamano">Tamaño del proveedor</option><option value="departamento">Departamento del proveedor</option><option value="municipio">Municipio de la solicitud</option>
              </select></label>
            <p className="text-sm text-texto-2">Muestra: <b>{eq.datos.solicitudes}</b> solicitudes ({eq.datos.sinteticas} sintéticas) · origen de modelos: {Object.entries(eq.datos.origen_modelos).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
          </div>
          <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="note">
            <b>Lectura descriptiva, no prueba de discriminación.</b> Las diferencias entre grupos describen lo ocurrido en esta muestra;
            no demuestran trato desigual. Los grupos con menos de 30 solicitudes llevan trama diagonal y ⚠: sus tasas son inestables.
            {eq.datos.sinteticas > 0 && <> Incluye {eq.datos.sinteticas} solicitudes sintéticas.</>}
          </div>
          <GraficoEquidad grupos={eq.datos.grupos} />
          <TablaApi filas={eq.datos.grupos} clave={g => g.grupo} columnas={[
            { titulo: "Grupo", celda: g => <>{g.grupo}{g.muestra_pequena && <div className="text-xs text-amber-900">muestra pequeña</div>}</> },
            { titulo: "Solicitudes", celda: g => g.muestra, derecha: true },
            { titulo: "Bloqueo presupuestal", celda: g => `${g.bloqueo_presupuestal} (${g.tasa_bloqueo_presupuestal ?? "—"} %)`, derecha: true },
            { titulo: "Revisión estadística", celda: g => `${g.revision_estadistica} (${g.tasa_revision_estadistica ?? "—"} %)`, derecha: true },
            { titulo: "Aprobación humana", celda: g => g.aprobacion_humana, derecha: true },
            { titulo: "Asignadas", celda: g => `${g.asignadas} (${g.tasa_asignacion ?? "—"} %)`, derecha: true },
            { titulo: "Mediana revisión (min)", celda: g => g.mediana_minutos_revision ?? "—", derecha: true },
            { titulo: "Decisión inicial → final", celda: g => <span className="text-xs">{conteos(g.decision_inicial)} → {conteos(g.decision_final)}</span> },
          ]} />
          <ul className="mt-3 list-disc pl-5 text-xs text-texto-2">{eq.datos.advertencias.map(a => <li key={a}>{a}</li>)}</ul>
        </Tarjeta>
      )}
      {eq.error && <Cargando cargando={false} error={eq.error} />}
      {!puede("COORDINADOR", "REVISOR", "AUDITOR") && (
        <Tarjeta titulo="Equidad del control">
          <p className="text-sm text-texto-2">Los indicadores de equidad están disponibles para los roles coordinador, revisor y auditor.</p>
        </Tarjeta>
      )}

      <Tarjeta titulo="Cobertura por necesidad">
        <TablaApi filas={filtradas} clave={x => x.necesidad_id} columnas={[
          { titulo: "Municipio", celda: x => <div className="whitespace-nowrap">{x.municipio.nombre}
            <div className="text-xs text-texto-3">{x.municipio.id} · {esSintetico(x.municipio)
              ? <span className="font-semibold text-amber-900">sintético</span>
              : <>{x.municipio.departamento} · <span className="font-semibold text-teal-800">DIVIPOLA</span></>}</div></div> },
          { titulo: "Producto", celda: x => <>{x.producto.nombre}<br /><span className="text-xs text-texto-3">{x.rubro.codigo} · {x.unidad}</span></> },
          { titulo: "Periodo", celda: x => <span className="whitespace-nowrap text-xs">{x.periodo.inicio}<br />{x.periodo.fin}</span> },
          { titulo: "Urgencia", celda: x => x.urgencia, derecha: true },
          { titulo: "Necesaria", celda: x => numero(x.cantidad_necesaria), derecha: true },
          { titulo: "Asignada", celda: x => numero(x.cantidad_asignada_vigente), derecha: true },
          { titulo: "Recibida", celda: x => numero(x.cantidad_recibida_validada), derecha: true },
          { titulo: "Brecha asignación", celda: x => numero(x.brecha_asignacion), derecha: true },
          { titulo: "Brecha entrega", celda: x => numero(x.brecha_entrega), derecha: true },
          { titulo: "Cobertura", celda: x => `${x.cobertura} %`, derecha: true },
          { titulo: "Estado", celda: x => <><Estado valor={x.estado} />{x.alerta && <div className="text-xs text-amber-900">{x.alerta}</div>}</> },
        ]} />
      </Tarjeta>

    </>
  );
}

/** {"ELEGIBLE":3,"REVISION":1} → "ELEGIBLE 3 · REVISION 1" */
const conteos = (c: Record<string, number>) => Object.entries(c).map(([k, v]) => `${k} ${v}`).join(" · ") || "—";
