"use client";

import { useState } from "react";
import { Boton, Cargando, Confirmado, ErrorApi, Estado, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Tarjeta } from "@/components/ui";
import { consulta, fecha, useConsulta, useOperacion } from "@/lib/escudo";

type Alerta = { id: string; solicitud_id: string | null; factura_id: string | null; tipo: string; severidad: string; estado: string;
  descripcion: string; bloquea_pago: boolean; version_modelo: string | null; version_politica: string | null; created_at: string;
  codigo: string | null; estado_solicitud: string | null; requiere_revision: boolean; detalle: Record<string, unknown> | null; motivos: string[] };
type Revision = { id: string; alerta_id: string; solicitud_id: string | null; usuario_revisor: string; decision: string; justificacion: string;
  fecha: string; version_politica: string | null; version_modelo: string | null };

export default function Revisiones() {
  return (
    <>
      <Encabezado titulo="Alertas y revisión humana" subtitulo="Semáforo de hallazgos: la aprobación vuelve a validar saldos antes de reservar" />
      <p className="mb-5 rounded-lg border border-borde bg-superficie-2 px-4 py-3 text-sm">
        Una aprobación <b>no puede ignorar restricciones financieras</b>: con la última aprobación el servidor revalida saldos, topes y cupos
        dentro de la transacción. Si ya no alcanzan, la solicitud queda <b>BLOQUEADA</b>. Quien creó la solicitud no puede revisarla (control dual).
      </p>
      <ConSesion>{({ emergencia }) => <Panel emergencia={emergencia.id} />}</ConSesion>
    </>
  );
}

function Panel({ emergencia }: { emergencia: string }) {
  const { puede } = useSesion();
  const [estado, setEstado] = useState<string>("ABIERTA");
  const alertas = useConsulta<Alerta[]>(consulta("/alertas", { emergencia_id: emergencia, estado, limite: 100 }));
  const revisiones = useConsulta<Revision[]>(puede("COORDINADOR", "REVISOR", "AUDITOR") ? consulta("/revisiones", { emergencia_id: emergencia, limite: 50 }) : null);
  const op = useOperacion<{ asignacion_id?: string; estado?: string }>();
  const [justificacion, setJustificacion] = useState("");

  async function decidir(alerta: Alerta, decision: string) {
    if (justificacion.trim().length < 3) { alert("Escribe una justificación (mínimo 3 caracteres)."); return; }
    const r = await op.ejecutar("/revisiones", { emergencia_id: emergencia, alerta_id: alerta.id, decision, justificacion });
    if (r !== undefined) setJustificacion("");
    alertas.recargar(); revisiones.recargar();
  }

  return (
    <>
      <Tarjeta titulo="Alertas">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium">Estado
            <select value={estado} onChange={e => setEstado(e.target.value)} className={entrada}>
              <option value="">Todas</option><option value="ABIERTA">Abiertas</option><option value="EN_REVISION">En aclaración</option><option value="CERRADA">Cerradas</option>
            </select></label>
          {puede("REVISOR", "COORDINADOR") && <label className="min-w-80 flex-1 text-sm font-medium">Justificación de la decisión
            <input value={justificacion} onChange={e => setJustificacion(e.target.value)} className={entrada} placeholder="Evidencia revisada y motivo" /></label>}
        </div>
        <ErrorApi error={op.error} />
        {op.resultado !== undefined && <Confirmado>Decisión registrada{op.resultado && "asignacion_id" in op.resultado && op.resultado.asignacion_id ? `; asignación ${op.resultado.asignacion_id} creada tras revalidar saldos` : ""}.</Confirmado>}
        <Cargando cargando={alertas.cargando} error={alertas.error} />
        <TablaApi filas={alertas.datos ?? []} clave={a => a.id} columnas={[
          { titulo: "Tipo", celda: a => <><code className="text-xs">{a.tipo}</code>{a.bloquea_pago && <span className="ml-1 text-xs text-red-800">bloquea pago</span>}</> },
          { titulo: "Severidad", celda: a => a.severidad },
          { titulo: "Estado", celda: a => <Estado valor={a.estado} /> },
          { titulo: "Solicitud", celda: a => a.codigo ? <><code className="text-xs">{a.codigo.slice(0, 16)}</code> <Estado valor={a.estado_solicitud} /></> : "—" },
          { titulo: "Evidencia", celda: a => <details className="max-w-md text-xs"><summary className="cursor-pointer">{a.descripcion}</summary>
            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-superficie-2 p-2">{JSON.stringify({ detalle: a.detalle, motivos: a.motivos, modelo: a.version_modelo, politica: a.version_politica }, null, 2)}</pre></details> },
          { titulo: "Fecha", celda: a => fecha(a.created_at) },
          { titulo: "", celda: a => a.estado !== "CERRADA" && a.requiere_revision && a.solicitud_id && puede("REVISOR", "COORDINADOR") ? (
            <div className="flex flex-wrap gap-1">
              <Boton enviando={op.enviando} onClick={() => decidir(a, "APROBAR")}>Aprobar</Boton>
              <Boton peligro enviando={op.enviando} onClick={() => decidir(a, "RECHAZAR")}>Rechazar</Boton>
              <Boton peligro enviando={op.enviando} onClick={() => decidir(a, "SOLICITAR_ACLARACION")}>Aclarar</Boton>
            </div>) : null },
        ]} />
      </Tarjeta>
      {revisiones.datos && (
        <Tarjeta titulo="Decisiones registradas">
          <TablaApi filas={revisiones.datos} clave={r => r.id} columnas={[
            { titulo: "Decisión", celda: r => <Estado valor={r.decision} /> }, { titulo: "Justificación", celda: r => r.justificacion },
            { titulo: "Política", celda: r => r.version_politica ?? "—" }, { titulo: "Modelo", celda: r => <span className="text-xs">{r.version_modelo ?? "—"}</span> },
            { titulo: "Fecha", celda: r => fecha(r.fecha) },
          ]} />
        </Tarjeta>
      )}
    </>
  );
}
