"use client";

import { useState } from "react";
import { Boton, Cargando, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Tarjeta } from "@/components/ui";
import { consulta, cop, fecha, useConsulta } from "@/lib/escudo";

type Registro = { id: string; usuario_id: string | null; accion: string; entidad: string; entidad_id: string | null; justificacion: string | null;
  correlation_id: string | null; created_at: string; valor_anterior: unknown; valor_nuevo: unknown; monto?: string; tipo?: string;
  motivos?: unknown; resultado?: string };
const PAGINA = 50;

export default function Auditoria() {
  return (
    <>
      <Encabezado titulo="Auditoría y Gobernanza" subtitulo="Registro inmutable de operaciones, modelos y revisiones humanas" />
      <ConSesion roles={["COORDINADOR", "REVISOR", "AUDITOR"]}>{({ emergencia }) => <Panel emergencia={emergencia.id} />}</ConSesion>
    </>
  );
}

function Panel({ emergencia }: { emergencia: string }) {
  const { puede } = useSesion();
  const completo = puede("COORDINADOR", "AUDITOR");
  const [tipo, setTipo] = useState(completo ? "auditoria" : "observadas");
  const [pagina, setPagina] = useState(0);
  const r = useConsulta<Registro[]>(consulta("/auditoria", { emergencia_id: emergencia, tipo, limite: PAGINA, desplazamiento: pagina * PAGINA }));
  return (
    <Tarjeta>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium">Registro
          <select value={tipo} onChange={e => { setTipo(e.target.value); setPagina(0); }} className={entrada}>
            {completo && <option value="auditoria">Auditoría de operaciones</option>}
            {completo && <option value="movimientos">Movimientos presupuestales</option>}
            <option value="observadas">Operaciones bloqueadas u observadas</option>
          </select></label>
        <Boton type="button" disabled={pagina === 0} onClick={() => setPagina(p => p - 1)}>Anterior</Boton>
        <Boton type="button" disabled={(r.datos?.length ?? 0) < PAGINA} onClick={() => setPagina(p => p + 1)}>Siguiente</Boton>
        <span className="text-sm text-texto-2">Página {pagina + 1}</span>
      </div>
      <Cargando cargando={r.cargando} error={r.error} />
      <TablaApi filas={r.datos ?? []} clave={x => x.id} columnas={[
        { titulo: "Fecha", celda: x => fecha(x.created_at) },
        { titulo: "Acción", celda: x => <code className="text-xs">{x.accion ?? x.tipo ?? x.resultado}</code> },
        { titulo: "Entidad", celda: x => x.entidad ?? "—" },
        { titulo: "Monto", celda: x => x.monto ? cop(x.monto) : "—", derecha: true },
        { titulo: "Justificación", celda: x => x.justificacion ?? "—" },
        { titulo: "Detalle", celda: x => <details className="max-w-md text-xs"><summary className="cursor-pointer">Antes / después</summary>
          <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-superficie-2 p-2">{JSON.stringify({ antes: x.valor_anterior, despues: x.valor_nuevo, motivos: x.motivos, correlacion: x.correlation_id }, null, 2)}</pre></details> },
      ]} />
    </Tarjeta>
  );
}
