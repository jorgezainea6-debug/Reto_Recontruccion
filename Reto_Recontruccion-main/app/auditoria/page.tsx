"use client";

import { useMemo, useState } from "react";
import { EnConstruccion, Encabezado, FuenteDatos, Kpi, Tarjeta, Tabla } from "@/components/ui";
import { formatoNum, useApi } from "@/lib/api";
import { DEMO_AUDITORIA } from "@/lib/demo";
import type { RegistroAuditoria } from "@/lib/tipos";

const json = (valor: unknown) => valor == null ? "Sin detalle disponible" : JSON.stringify(valor, null, 2);

export default function Auditoria() {
  const { datos, error, cargando, esDemo } = useApi<RegistroAuditoria[]>("/auditoria", DEMO_AUDITORIA);
  const [busqueda, setBusqueda] = useState("");
  const [fecha, setFecha] = useState("");
  const registros = datos?.length ? datos : DEMO_AUDITORIA;
  const usandoDemo = esDemo || !datos?.length;
  const filtrados = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase("es");
    return registros.filter((registro) => {
      const texto = `${registro.usuario} ${registro.operacion} ${registro.entidad} ${registro.entidad_id ?? ""} ${registro.justificacion ?? ""}`.toLocaleLowerCase("es");
      return (!termino || texto.includes(termino)) && (!fecha || registro.fecha.slice(0, 10) === fecha);
    });
  }, [registros, busqueda, fecha]);

  return (
    <>
      <Encabezado titulo="Auditoría y gobernanza" subtitulo="Trazabilidad de operaciones, decisiones automáticas y revisión humana" />
      <FuenteDatos esDemo={usandoDemo} error={error} />
      {cargando && <p className="-mt-3 mb-4 text-xs text-texto-3">Consultando el registro de auditoría…</p>}

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Registros en vista" valor={formatoNum(filtrados.length)} />
        <Kpi etiqueta="Usuarios distintos" valor={formatoNum(new Set(registros.map((fila) => fila.usuario)).size)} />
        <Kpi etiqueta="Operaciones distintas" valor={formatoNum(new Set(registros.map((fila) => fila.operacion)).size)} />
      </div>

      <Tarjeta titulo="Buscar en el historial">
        <div className="grid gap-4 sm:grid-cols-[minmax(220px,1fr)_minmax(180px,0.5fr)_auto] sm:items-end">
          <label className="text-sm font-medium">Usuario, operación, entidad o motivo
            <input value={busqueda} onChange={(evento) => setBusqueda(evento.target.value)} className="mt-1 block w-full rounded-lg border border-borde bg-white px-3 py-2 text-sm outline-none focus:border-institucional" placeholder="Buscar en la bitácora…" />
          </label>
          <label className="text-sm font-medium">Fecha
            <input type="date" value={fecha} onChange={(evento) => setFecha(evento.target.value)} className="mt-1 block w-full rounded-lg border border-borde bg-white px-3 py-2 text-sm outline-none focus:border-institucional" />
          </label>
          <button type="button" onClick={() => { setBusqueda(""); setFecha(""); }} disabled={!busqueda && !fecha} className="rounded-lg border border-borde px-4 py-2 text-sm font-medium text-texto-2 hover:bg-superficie-2 disabled:opacity-45">Limpiar</button>
        </div>
      </Tarjeta>

      <Tarjeta titulo="Registro de operaciones">
        <Tabla<RegistroAuditoria> filas={filtrados} columnas={[
          { clave: "fecha", titulo: "Fecha y hora", formato: (valor) => {
            const fechaRegistro = new Date(valor as string);
            return Number.isNaN(fechaRegistro.getTime()) ? "Fecha inválida" : fechaRegistro.toLocaleString("es-CO");
          } },
          { clave: "usuario", titulo: "Usuario" },
          { clave: "operacion", titulo: "Operación" },
          { clave: "entidad", titulo: "Entidad" },
          { clave: "entidad_id", titulo: "ID" },
          { clave: "justificacion", titulo: "Motivo" },
          { clave: "modelo", titulo: "Modelo" },
          { clave: "politica", titulo: "Política" },
          { clave: "resultado_revision", titulo: "Revisión humana" },
        ]} />
        {!filtrados.length && <p className="py-6 text-center text-sm text-texto-2">No hay registros para estos filtros.</p>}
      </Tarjeta>

      <Tarjeta titulo="Cambios antes y después">
        {filtrados.length ? <div className="space-y-3">{filtrados.map((registro) => <details key={registro.id} className="rounded-lg border border-borde px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">{registro.operacion} · {registro.entidad} · {registro.entidad_id ?? "sin ID"}</summary>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div><p className="mb-1 text-xs font-semibold uppercase text-texto-2">Valor anterior</p><pre className="overflow-auto rounded-lg bg-superficie-2 p-3 text-xs">{json(registro.estado_anterior)}</pre></div>
            <div><p className="mb-1 text-xs font-semibold uppercase text-texto-2">Valor nuevo</p><pre className="overflow-auto rounded-lg bg-superficie-2 p-3 text-xs">{json(registro.estado_nuevo)}</pre></div>
          </div>
        </details>)}</div> : <p className="text-sm text-texto-2">Sin movimientos para mostrar.</p>}
      </Tarjeta>

      <EnConstruccion responsable="Persona 1 · registros transaccionales" pendientes={[
        "La API actual entrega operaciones pero aún no expone estado_anterior y estado_nuevo",
        "Los registros de muestra no son una bitácora real ni prueban que una transacción haya ocurrido",
      ]} />
    </>
  );
}
