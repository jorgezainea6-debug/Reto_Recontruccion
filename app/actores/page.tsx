"use client";

import type { FormEvent } from "react";
import { Boton, Cargando, Confirmado, ErrorApi, Estado, Sintetico, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Kpi, Tarjeta } from "@/components/ui";
import { cop, useConsulta, useOperacion } from "@/lib/escudo";

type Actor = { id: string; nombre: string; tipo: string; departamento: string; municipio: string; estado: string };
type Aporte = { id: string; actor_id: string; monto: string; monto_retirado: string; estado: string; fuente: string; referencia_soporte: string;
  fecha: string; neto: string; comprometido: string; reactivaciones: number };

export default function Actores() {
  return (
    <>
      <Encabezado titulo="Actores y financiación" subtitulo="Aportes: prometido → verificado → habilitado. Solo lo habilitado suma al presupuesto." />
      <ConSesion roles={["ACTOR", "COORDINADOR", "AUDITOR"]}>{({ emergencia }) => <Panel emergencia={emergencia.id} />}</ConSesion>
    </>
  );
}

function Panel({ emergencia }: { emergencia: string }) {
  const { puede, usuario } = useSesion();
  const actores = useConsulta<Actor[]>(puede("COORDINADOR", "AUDITOR") ? "/actores?limite=100" : null);
  const aportes = useConsulta<Aporte[]>(`/aportes?emergencia_id=${emergencia}&limite=100`);
  const op = useOperacion<Aporte | { aporte: Aporte }>();
  const nombre = (id: string) => actores.datos?.find(a => a.id === id)?.nombre ?? (id === usuario?.actor_id ? usuario.actor : null) ?? id.slice(0, 8);
  const lista = aportes.datos ?? [];
  const suma = (k: "neto" | "comprometido") => lista.reduce((t, a) => t + BigInt(a[k].replace(".", "")), BigInt(0));
  const centavos = (v: bigint) => `${v / BigInt(100)}.${String(v % BigInt(100)).padStart(2, "0")}`;

  async function accion(a: Aporte, ruta: string, extra: Record<string, unknown> = {}) {
    const justificacion = prompt("Justificación");
    if (!justificacion) return;
    if (await op.ejecutar(`/aportes/${ruta}`, { emergencia_id: emergencia, aporte_id: a.id, justificacion, ...extra })) aportes.recargar();
  }
  async function registrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formulario = e.currentTarget;
    const f = new FormData(formulario);
    const v = (k: string) => String(f.get(k) ?? "").trim();
    if (await op.ejecutar("/aportes", { emergencia_id: emergencia, actor_id: v("actor_id"), monto: v("monto"), fuente: v("fuente"),
      referencia_soporte: v("referencia_soporte"), fecha: v("fecha"), justificacion: v("justificacion") })) { aportes.recargar(); formulario.reset(); }
  }

  return (
    <>
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-texto-2"><Sintetico /> Actores y aportes del escenario demo.</p>
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Aportes visibles" valor={lista.length} />
        <Kpi etiqueta="Neto habilitado" valor={cop(centavos(suma("neto")))} />
        <Kpi etiqueta="Comprometido" valor={cop(centavos(suma("comprometido")))} />
      </div>
      {puede("COORDINADOR") && actores.datos && (
        <Tarjeta titulo="Registrar aporte (queda PROMETIDO)">
          <form onSubmit={registrar} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <label className="text-sm font-medium">Actor<select name="actor_id" required className={entrada}>
              {actores.datos.filter(a => a.estado === "ACTIVO").map(a => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></label>
            <label className="text-sm font-medium">Monto (COP)<input name="monto" required inputMode="decimal" pattern="\d+(\.\d{1,2})?" className={entrada} /></label>
            <label className="text-sm font-medium">Fecha<input name="fecha" type="date" required className={entrada} /></label>
            <label className="text-sm font-medium">Fuente<input name="fuente" required className={entrada} /></label>
            <label className="text-sm font-medium">Referencia del soporte<input name="referencia_soporte" required className={entrada} /></label>
            <label className="text-sm font-medium">Justificación<input name="justificacion" required minLength={3} className={entrada} /></label>
            <div><Boton type="submit" enviando={op.enviando}>Registrar</Boton></div>
          </form>
        </Tarjeta>
      )}
      <Tarjeta titulo="Aportes">
        <ErrorApi error={op.error} />
        {op.resultado && <Confirmado>Estado del aporte: {"aporte" in op.resultado ? op.resultado.aporte.estado : op.resultado.estado}. El presupuesto se recalculó en el servidor.</Confirmado>}
        <Cargando cargando={aportes.cargando} error={aportes.error ?? actores.error} />
        <TablaApi filas={lista} clave={a => a.id} columnas={[
          { titulo: "Actor", celda: a => nombre(a.actor_id) }, { titulo: "Fecha", celda: a => a.fecha },
          { titulo: "Monto", celda: a => cop(a.monto), derecha: true }, { titulo: "Retirado", celda: a => cop(a.monto_retirado), derecha: true },
          { titulo: "Neto", celda: a => cop(a.neto), derecha: true }, { titulo: "Comprometido", celda: a => cop(a.comprometido), derecha: true },
          { titulo: "Estado", celda: a => <><Estado valor={a.estado} />{a.reactivaciones > 0 && <span className="ml-1 text-xs text-texto-3">reactivado ×{a.reactivaciones}</span>}</> },
          { titulo: "Soporte", celda: a => <span className="text-xs">{a.referencia_soporte}</span> },
          { titulo: "", celda: a => puede("COORDINADOR") ? (
            <div className="flex flex-wrap gap-1">
              {a.estado === "PROMETIDO" && <Boton enviando={op.enviando} onClick={() => accion(a, "verificar")}>Verificar</Boton>}
              {a.estado === "VERIFICADO" && <Boton enviando={op.enviando} onClick={() => accion(a, "habilitar")}>Habilitar</Boton>}
              {["PROMETIDO", "VERIFICADO"].includes(a.estado) && <Boton peligro enviando={op.enviando} onClick={() => accion(a, "rechazar")}>Rechazar</Boton>}
              {a.estado === "HABILITADO" && <Boton peligro enviando={op.enviando} onClick={() => {
                const monto = prompt("Monto a retirar (COP)"); const voluntario = confirm("¿Retiro VOLUNTARIO? (Cancelar = INEVITABLE)");
                if (monto) accion(a, "retirar", { monto, tipo: voluntario ? "VOLUNTARIO" : "INEVITABLE", soporte_retiro: "Soporte del retiro" });
              }}>Retirar</Boton>}
              {["RECHAZADO", "RETIRADO"].includes(a.estado) && <Boton enviando={op.enviando} onClick={() => {
                const referencia_soporte = prompt("Referencia del soporte nuevo"); if (referencia_soporte) accion(a, "reactivar", { referencia_soporte });
              }}>Reactivar</Boton>}
            </div>) : null },
        ]} />
        <p className="mt-2 text-xs text-texto-3">Un retiro voluntario que deje obligaciones sin respaldo se bloquea. Una reactivación devuelve el aporte a PROMETIDO: no suma fondos hasta habilitarse de nuevo.</p>
      </Tarjeta>
    </>
  );
}
