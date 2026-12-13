"use client";

import { useMemo, useState, type FormEvent } from "react";
import { ResultadoMotor, type Resultado } from "@/components/Evaluacion";
import { Boton, Cargando, Confirmado, ErrorApi, Estado, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Tarjeta } from "@/components/ui";
import { api, ApiError, cop, useConsulta, useOperacion, type Usuario } from "@/lib/escudo";

type Actor = { id: string; nombre: string; estado: string };
type Rubro = { rubro_id: string; codigo: string; nombre: string; es_reserva: boolean; saldo: string; estado: string };
type Proveedor = { proveedor_id: string; nit: string; razon_social: string; estado_validacion: string; cupo_disponible: string };
type Catalogo = { productos: { id: string; codigo: string; nombre: string; unidad_medida: string }[];
  municipios: { codigo_divipola: string; nombre: string; departamento: string; es_demo: boolean }[] };
type Necesidad = { necesidad_id: string; municipio: { id: string }; producto: { id: string }; rubro: { id: string };
  cantidad_necesaria: string; brecha_asignacion: string; estado: string; periodo: { inicio: string; fin: string } };
type Asignacion = { id: string; codigo: string; estado: string; monto_aprobado: string; monto_cancelado: string;
  proveedor_id: string; actor_id: string; municipio_id: string; fecha_aprobacion: string };

export default function Asignaciones() {
  return (
    <>
      <Encabezado titulo="Solicitudes y asignaciones" subtitulo="Evaluación preventiva y reserva transaccional ANTES de comprometer recursos" />
      <p className="mb-5 rounded-lg border border-borde bg-superficie-2 px-4 py-3 text-sm text-texto">
        Las <b>restricciones obligatorias</b> (saldo, topes, cupo, financiación, documentos) <b>bloquean</b>. Sobrecosto, proveedor atípico o
        evidencia insuficiente envían a <b>revisión humana</b>. Solo una solicitud elegible reserva dinero, dentro de una transacción con bloqueo.
      </p>
      <ConSesion>{({ emergencia, usuario }) => <Panel emergencia={emergencia.id} usuario={usuario} />}</ConSesion>
    </>
  );
}

function Panel({ emergencia, usuario }: { emergencia: string; usuario: Usuario }) {
  const { puede } = useSesion();
  const q = `?emergencia_id=${emergencia}`;
  const actores = useConsulta<Actor[]>(usuario.rol === "COORDINADOR" ? "/actores?limite=100" : null);
  const rubros = useConsulta<Rubro[]>(`/rubros${q}`);
  const proveedores = useConsulta<Proveedor[]>(`/proveedores${q}&limite=100`);
  const catalogo = useConsulta<Catalogo>(`/catalogos${q}`);
  const necesidades = useConsulta<Necesidad[]>(`/necesidades${q}&limite=200`);
  const asignaciones = useConsulta<Asignacion[]>(`/asignaciones${q}&limite=50`);
  const [form, setForm] = useState({ actor_id: usuario.actor_id ?? "", rubro_id: "", proveedor_id: "", producto_id: "",
    municipio_id: "", necesidad_id: "", cantidad: "", precio_unitario: "", autorizar_demo: true });
  const [evaluacion, setEvaluacion] = useState<{ r?: Resultado; error?: ApiError; cargando: boolean }>({ cargando: false });
  const reserva = useOperacion<Resultado>();
  const cancelar = useOperacion<unknown>();

  const listaActores: Actor[] = usuario.rol === "ACTOR" ? [{ id: usuario.actor_id ?? "", nombre: usuario.actor ?? "Mi organización", estado: "ACTIVO" }] : actores.datos ?? [];
  const nombres = useMemo(() => new Map([...(proveedores.datos ?? []).map(p => [p.proveedor_id, p.razon_social] as const),
    ...(actores.datos ?? []).map(a => [a.id, a.nombre] as const)]), [proveedores.datos, actores.datos]);
  const compatibles = (necesidades.datos ?? []).filter(n => n.municipio.id === form.municipio_id && n.producto.id === form.producto_id && n.rubro.id === form.rubro_id);
  const cuerpo = () => ({ emergencia_id: emergencia, actor_id: form.actor_id, rubro_id: form.rubro_id, proveedor_id: form.proveedor_id,
    producto_id: form.producto_id, municipio_id: form.municipio_id, necesidad_id: form.necesidad_id || null,
    cantidad: form.cantidad.trim(), precio_unitario: form.precio_unitario.trim(), autorizar_demo: form.autorizar_demo });
  const cambiar = (k: keyof typeof form, v: string | boolean) => { setForm(f => ({ ...f, [k]: v })); setEvaluacion({ cargando: false }); reserva.limpiar(); };

  async function evaluar(e: FormEvent) {
    e.preventDefault();
    setEvaluacion({ cargando: true });
    try { setEvaluacion({ r: await api<Resultado>("/asignaciones/evaluar", cuerpo()), cargando: false }); }
    catch (err) { setEvaluacion({ error: err as ApiError, cargando: false }); }
  }
  async function reservar(justificacion: string) {
    const r = await reserva.ejecutar("/asignaciones", { ...cuerpo(), justificacion });
    if (r) asignaciones.recargar();
    rubros.recargar(); proveedores.recargar();
  }
  // Un 409 RESERVA_RECHAZADA trae la evaluación confirmada: puede ser BLOQUEADA o REVISION (retenida para revisión humana).
  const retenida = reserva.error?.code === "RESERVA_RECHAZADA" ? reserva.error.details as Resultado : undefined;

  const sel = (k: keyof typeof form, etiqueta: string, opciones: { v: string; t: string }[]) => (
    <label className="text-sm font-medium">{etiqueta}
      <select required value={String(form[k])} onChange={e => cambiar(k, e.target.value)} className={entrada}>
        <option value="">Selecciona…</option>{opciones.map(o => <option key={o.v} value={o.v}>{o.t}</option>)}
      </select>
    </label>
  );

  return (
    <>
      {!puede("ACTOR", "COORDINADOR") && (
        <Tarjeta titulo="Preparar solicitud">
          <p className="text-sm text-texto-2">Solo un actor financiador o el coordinador pueden evaluar y reservar solicitudes.
            Con el rol {usuario.rol} esta vista es de consulta: abajo están las asignaciones registradas.</p>
        </Tarjeta>
      )}
      {puede("ACTOR", "COORDINADOR") && <Tarjeta titulo="Preparar solicitud">
        <Cargando cargando={rubros.cargando || catalogo.cargando} error={rubros.error ?? catalogo.error ?? proveedores.error ?? actores.error} />
        <form onSubmit={evaluar} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {sel("actor_id", "Actor que financia", listaActores.map(a => ({ v: a.id, t: a.nombre })))}
          {sel("rubro_id", "Rubro", (rubros.datos ?? []).filter(r => !r.es_reserva).map(r => ({ v: r.rubro_id, t: `${r.nombre} · saldo ${cop(r.saldo)}` })))}
          {sel("proveedor_id", "Proveedor", (proveedores.datos ?? []).map(p => ({ v: p.proveedor_id, t: `${p.razon_social} · ${p.estado_validacion} · cupo ${cop(p.cupo_disponible)}` })))}
          {sel("producto_id", "Producto", (catalogo.datos?.productos ?? []).map(p => ({ v: p.id, t: `${p.nombre} (${p.unidad_medida})` })))}
          {sel("municipio_id", "Municipio", (catalogo.datos?.municipios ?? []).map(m => ({ v: m.codigo_divipola, t: `${m.nombre} · ${m.codigo_divipola}${m.es_demo ? " (demo)" : ""}` })))}
          <label className="text-sm font-medium">Necesidad vinculada (opcional)
            <select value={form.necesidad_id} onChange={e => cambiar("necesidad_id", e.target.value)} className={entrada}>
              <option value="">Sin necesidad vinculada</option>
              {compatibles.map(n => <option key={n.necesidad_id} value={n.necesidad_id}>{n.periodo.inicio}–{n.periodo.fin} · brecha {n.brecha_asignacion} · {n.estado}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">Cantidad
            <input required inputMode="decimal" pattern="\d+(\.\d{1,4})?" value={form.cantidad} onChange={e => cambiar("cantidad", e.target.value)} className={entrada} placeholder="10000" />
          </label>
          <label className="text-sm font-medium">Precio unitario (COP)
            <input required inputMode="decimal" pattern="\d+(\.\d{1,4})?" value={form.precio_unitario} onChange={e => cambiar("precio_unitario", e.target.value)} className={entrada} placeholder="1500" />
          </label>
          <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" checked={form.autorizar_demo} onChange={e => cambiar("autorizar_demo", e.target.checked)} />
            Autorización demo (sin ella, una solicitud limpia queda en revisión)</label>
          <div className="sm:col-span-2 xl:col-span-3"><Boton type="submit" enviando={evaluacion.cargando}>Evaluar (no reserva dinero)</Boton></div>
        </form>
      </Tarjeta>}

      {(evaluacion.r || evaluacion.error) && (
        <Tarjeta titulo="Resultado de la evaluación">
          <ErrorApi error={evaluacion.error} />
          {evaluacion.r && <>
            <ResultadoMotor r={evaluacion.r} />
            {puede("ACTOR", "COORDINADOR") && <Reservar onReservar={reservar} enviando={reserva.enviando} estado={evaluacion.r.estado} />}
          </>}
        </Tarjeta>
      )}

      {(reserva.resultado || reserva.error) && (
        <Tarjeta titulo="Resultado de la reserva">
          {reserva.resultado && <Confirmado>Asignación {reserva.resultado.asignacion_id} registrada. El saldo del rubro ya se descontó.</Confirmado>}
          {retenida?.estado === "REVISION" ? (
            <p role="status" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              ⚠ Solicitud retenida para revisión humana. No se reservó dinero. Un revisor distinto debe aprobarla en «Alertas y Revisión».
            </p>
          ) : <ErrorApi error={reserva.error} />}
          {(reserva.resultado ?? retenida) && <ResultadoMotor r={(reserva.resultado ?? retenida)!} />}
        </Tarjeta>
      )}

      <Tarjeta titulo="Asignaciones registradas">
        <ErrorApi error={cancelar.error} />
        {cancelar.resultado !== undefined && <Confirmado>Cancelación aplicada; el saldo se liberó.</Confirmado>}
        <Cargando cargando={asignaciones.cargando} error={asignaciones.error} />
        <TablaApi filas={asignaciones.datos ?? []} clave={a => a.id} columnas={[
          { titulo: "Código", celda: a => <code className="text-xs">{a.codigo.slice(0, 16)}…</code> },
          { titulo: "Actor", celda: a => nombres.get(a.actor_id) ?? "—" },
          { titulo: "Proveedor", celda: a => nombres.get(a.proveedor_id) ?? "—" },
          { titulo: "Municipio", celda: a => a.municipio_id },
          { titulo: "Aprobado", celda: a => cop(a.monto_aprobado), derecha: true },
          { titulo: "Cancelado", celda: a => cop(a.monto_cancelado), derecha: true },
          { titulo: "Estado", celda: a => <Estado valor={a.estado} /> },
          { titulo: "", celda: a => puede("COORDINADOR") && a.estado === "VIGENTE" ? (
            <Boton peligro enviando={cancelar.enviando} onClick={async () => {
              const justificacion = prompt("Justificación de la cancelación");
              if (justificacion) { await cancelar.ejecutar("/asignaciones/cancelar", { emergencia_id: emergencia, asignacion_id: a.id, justificacion }); asignaciones.recargar(); rubros.recargar(); }
            }}>Cancelar</Boton>) : null },
        ]} />
        <p className="mt-2 text-xs text-texto-3">Se muestran las 50 más recientes.</p>
      </Tarjeta>
    </>
  );
}

function Reservar({ onReservar, enviando, estado }: { onReservar: (j: string) => void; enviando: boolean; estado: string }) {
  const [justificacion, setJustificacion] = useState("");
  return (
    <form className="mt-4 flex flex-wrap items-end gap-3 border-t border-borde pt-4" onSubmit={e => { e.preventDefault(); onReservar(justificacion); }}>
      <label className="min-w-72 flex-1 text-sm font-medium">Justificación
        <input required minLength={3} value={justificacion} onChange={e => setJustificacion(e.target.value)} className={entrada} />
      </label>
      <Boton type="submit" enviando={enviando}>{estado === "ELEGIBLE" ? "Reservar recursos" : "Registrar solicitud (quedará retenida o bloqueada)"}</Boton>
      <p className="w-full text-xs text-texto-3">La reserva vuelve a evaluar todo dentro de la transacción: el resultado definitivo es el que confirma el servidor.</p>
    </form>
  );
}
