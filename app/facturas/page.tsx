"use client";

import { useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { Boton, Cargando, Confirmado, ErrorApi, Estado, Sintetico, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Tarjeta } from "@/components/ui";
import { api, ApiError, cop, numero, soporte, useConsulta, useOperacion } from "@/lib/escudo";

type Conciliacion = { asignacion_id: string; codigo: string; producto_id: string; estado_asignacion: string; monto_asignado_vigente: string;
  cantidad_autorizada: string; monto_facturado: string; monto_facturado_validado: string; monto_recibido_validado: string;
  monto_pagado: string; monto_habilitado_pago: string; respaldo_suficiente: boolean; estado_conciliacion: string;
  facturas: { id: string; numero: string; estado: string }[] };
type Factura = { id: string; asignacion_id: string; numero: string; nit_emisor: string | null; cantidad: string; precio_unitario: string;
  monto_total: string; estado: string; producto_id: string | null; validacion_dian: { resultado?: string; origen?: string } | null;
  documento_id: string | null; soporte: string; usuario_registro_id: string | null; observaciones: unknown[] };
type Recibido = { id: string; factura_id: string; numero_constancia: string; cantidad_recibida: string; fecha_recibido: string;
  municipio_id: string; estado: string; documento_id: string | null; soporte: string };
type Pago = { id: string; factura_id: string; monto: string; fecha_pago: string; estado: string; referencia: string; es_simulado: boolean };

const PESTANAS = ["Conciliación", "Facturas", "Recibidos", "Pagos"] as const;

export default function Documental() {
  const [pestana, setPestana] = useState<(typeof PESTANAS)[number]>("Conciliación");
  return (
    <>
      <Encabezado titulo="Facturas, recibidos y pagos" subtitulo="Conciliación factura ↔ asignación ↔ recibido antes del pago simulado" />
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-texto-2"><Sintetico />
        DIAN y pagos son <b>simulados</b>: no hay consulta oficial ni movimiento de dinero. Los soportes se guardan con su huella SHA-256.</p>
      <div role="tablist" className="mb-4 flex flex-wrap gap-2">
        {PESTANAS.map(p => <button key={p} role="tab" aria-selected={p === pestana} onClick={() => setPestana(p)}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium ${p === pestana ? "bg-institucional text-white" : "border border-borde text-texto-2 hover:bg-superficie-2"}`}>{p}</button>)}
      </div>
      <ConSesion>{({ emergencia }) => <Panel emergencia={emergencia.id} pestana={pestana} />}</ConSesion>
    </>
  );
}

function Panel({ emergencia, pestana }: { emergencia: string; pestana: string }) {
  const q = `?emergencia_id=${emergencia}&limite=100`;
  const c = useConsulta<Conciliacion[]>(`/conciliacion${q}`);
  const f = useConsulta<Factura[]>(`/facturas${q}`);
  const r = useConsulta<Recibido[]>(`/recibidos${q}`);
  const p = useConsulta<Pago[]>(`/pagos${q}`);
  const recargar = () => { c.recargar(); f.recargar(); r.recargar(); p.recargar(); };
  if (pestana === "Conciliación") return <Conciliar c={c.datos} cargando={c.cargando} error={c.error} />;
  if (pestana === "Facturas") return <Facturas emergencia={emergencia} facturas={f.datos ?? []} asignaciones={c.datos ?? []} cargando={f.cargando} error={f.error} recargar={recargar} />;
  if (pestana === "Recibidos") return <Recibidos emergencia={emergencia} recibidos={r.datos ?? []} facturas={f.datos ?? []} cargando={r.cargando} error={r.error} recargar={recargar} />;
  return <Pagos emergencia={emergencia} pagos={p.datos ?? []} facturas={f.datos ?? []} cargando={p.cargando} error={p.error} recargar={recargar} />;
}

function Conciliar({ c, cargando, error }: { c?: Conciliacion[]; cargando: boolean; error?: ApiError }) {
  return (
    <Tarjeta titulo="Conciliación por asignación">
      <Cargando cargando={cargando} error={error} />
      <TablaApi filas={c ?? []} clave={x => x.asignacion_id} columnas={[
        { titulo: "Asignación", celda: x => <code className="text-xs">{x.codigo.slice(0, 18)}</code> },
        { titulo: "Vigente", celda: x => cop(x.monto_asignado_vigente), derecha: true },
        { titulo: "Facturado validado", celda: x => cop(x.monto_facturado_validado), derecha: true },
        { titulo: "Recibido validado", celda: x => cop(x.monto_recibido_validado), derecha: true },
        { titulo: "Pagado", celda: x => cop(x.monto_pagado), derecha: true },
        { titulo: "Habilitado para pago", celda: x => <b>{cop(x.monto_habilitado_pago)}</b>, derecha: true },
        { titulo: "Respaldo", celda: x => x.respaldo_suficiente ? "Suficiente" : <span className="text-red-800">Insuficiente</span> },
        { titulo: "Estado", celda: x => <Estado valor={x.estado_conciliacion} /> },
      ]} />
      <p className="mt-2 text-xs text-texto-3">Habilitado = mín(facturado validado, recibido valorizado) − pagado, solo si la asignación está vigente, sin alertas que bloqueen pago y con respaldo financiero.</p>
    </Tarjeta>
  );
}

function Archivo({ nombre }: { nombre: string }) {
  return <label className="text-sm font-medium">Soporte (PDF, PNG, JPEG o XML; máx. 2 MB)<input name={nombre} type="file" required accept=".pdf,.png,.jpg,.jpeg,.xml" className={entrada} /></label>;
}
const Descargar = ({ id }: { id: string | null }) => id ? <a className="text-institucional underline" href={`/api/documentos/${id}`}>Soporte</a> : <span className="text-xs text-texto-3">Legado sin archivo</span>;
const campo = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function Formulario({ titulo, children, onSubmit, op, confirmado }: { titulo: string; children: ReactNode; onSubmit: (fd: FormData) => Promise<void>;
  op: { enviando: boolean; error?: ApiError }; confirmado?: ReactNode }) {
  const [errorLocal, setErrorLocal] = useState<ApiError>();
  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErrorLocal(undefined);
    try { await onSubmit(new FormData(e.currentTarget)); } catch (err) { setErrorLocal(err as ApiError); }
  }
  return (
    <Tarjeta titulo={titulo}>
      <form onSubmit={enviar} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {children}
        <div className="sm:col-span-2 xl:col-span-3"><Boton type="submit" enviando={op.enviando}>Registrar</Boton></div>
      </form>
      <div className="mt-3"><ErrorApi error={errorLocal ?? op.error} />{confirmado}</div>
    </Tarjeta>
  );
}

// Extracción asistida (extractor de Persona 2). Llena el formulario para que el usuario lo revise y corrija;
// al registrar, el servidor vuelve a extraer el mismo archivo y guarda la extracción y las correcciones como evidencia.
type Extraida = { formato: string; campos: Record<string, { valor: string | number | null; confianza: number; fuente: string; detalle?: string }>;
  lineas: { descripcion?: string | null; cantidad?: string | null; precio_unitario?: string | null; confianza?: number }[];
  requiere_correccion_manual: string[]; validacion_dian?: { advertencia?: string }; nota?: string | null };
const DESTINO: Record<string, string> = { cufe: "cufe", numero: "numero", fecha: "fecha_factura", nit_emisor: "nit_emisor" };
const ETIQUETA: Record<string, string> = { cufe: "CUFE", numero: "Número", fecha: "Fecha", nit_emisor: "NIT emisor",
  nit_adquiriente: "NIT adquiriente", subtotal: "Subtotal", impuestos: "Impuestos", total: "Total" };

function Extraccion() {
  const [x, setX] = useState<Extraida>();
  const [error, setError] = useState<string>();
  const [cargando, setCargando] = useState(false);
  async function extraer(e: MouseEvent<HTMLButtonElement>) {
    const form = e.currentTarget.form;
    const archivo = (form?.elements.namedItem("soporte") as HTMLInputElement | null)?.files?.[0];
    setError(undefined); setX(undefined);
    if (!form || !archivo) { setError("Primero elige el soporte."); return; }
    setCargando(true);
    try {
      const r = await fetch("/api/py/facturas/extraer", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(await soporte(archivo)) });
      const j = await r.json().catch(() => null) as (Extraida & { detail?: unknown }) | null;
      if (!r.ok || !j?.campos) throw Error(typeof j?.detail === "string" ? j.detail : `El extractor no respondió (HTTP ${r.status}). Digita los campos.`);
      const poner = (nombre: string, v: unknown) => {
        const el = form.elements.namedItem(nombre) as HTMLInputElement | null;
        if (el && v !== null && v !== undefined && v !== "") el.value = String(v);
      };
      for (const [k, nombre] of Object.entries(DESTINO)) poner(nombre, j.campos[k]?.valor);
      if (j.lineas.length === 1) { poner("cantidad", j.lineas[0].cantidad); poner("precio_unitario", j.lineas[0].precio_unitario); }
      poner("extraccion_asistida", "1");
      setX(j);
    } catch (err) { setError((err as Error).message); } finally { setCargando(false); }
  }
  const revisar = (k: string, c: number) => c < 0.8 || x?.requiere_correccion_manual.includes(k);
  return (
    <div className="rounded-lg border border-borde p-3 sm:col-span-2 xl:col-span-3">
      <input type="hidden" name="extraccion_asistida" defaultValue="" />
      <div className="flex flex-wrap items-center gap-3">
        <Boton type="button" enviando={cargando} onClick={extraer}>Extraer datos del soporte</Boton>
        <span className="text-xs text-texto-2">Opcional. Llena el formulario con lo que se lee del archivo; revisa y corrige antes de registrar.</span>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
      {x && <div className="mt-3 text-sm">
        <p className="mb-2 text-xs text-texto-2">Formato: <b>{x.formato}</b>. Los campos marcados «Revisar» tienen confianza baja o no se leyeron.
          Al registrar se guardan la extracción y tus correcciones como evidencia en la auditoría.</p>
        <table className="w-full text-left text-xs">
          <thead><tr className="text-texto-2"><th className="py-1">Campo</th><th>Valor extraído</th><th className="text-right">Confianza</th><th></th></tr></thead>
          <tbody>{Object.entries(x.campos).map(([k, c]) => (
            <tr key={k} className="border-t border-borde">
              <td className="py-1">{ETIQUETA[k] ?? k}</td>
              <td className="max-w-xs truncate font-mono" title={c.detalle}>{c.valor ?? "—"}</td>
              <td className="text-right tabular-nums">{Math.round(c.confianza * 100)} %</td>
              <td>{revisar(k, c.confianza) && <span className="rounded bg-amber-100 px-1.5 text-amber-900">Revisar</span>}</td>
            </tr>))}
          </tbody>
        </table>
        {x.lineas.length > 0 && <p className="mt-2 text-xs">Líneas leídas: {x.lineas.length}
          {x.lineas.length === 1 ? " (cantidad y precio unitario copiados al formulario)" : " (varias líneas: digita cantidad y precio de la asignación)"}.</p>}
        {x.nota && <p className="mt-1 text-xs text-amber-900">{x.nota}</p>}
        {x.validacion_dian?.advertencia && <p className="mt-1 text-xs text-texto-3">{x.validacion_dian.advertencia}</p>}
      </div>}
    </div>
  );
}

// Comparación factura ↔ asignación con la vista previa del servidor (POST /api/facturas/evaluar: no escribe).
// El resultado y los motivos vienen del backend; las diferencias numéricas son solo de presentación.
type Previa = { estado: string; motivos: string[]; observaciones: string[]; criterios_duplicidad: string[]; monto_total: string;
  precio_aprobado: string; validacion_dian: { resultado?: string; origen?: string } | null };
const MOTIVO: Record<string, string> = {
  ASIGNACION_NO_VIGENTE: "La asignación no está vigente.",
  PROVEEDOR_NO_AUTORIZADO: "El proveedor no está validado o tiene una inhabilidad confirmada.",
  NIT_EMISOR_DISTINTO: "El NIT emisor no coincide con el proveedor de la asignación.",
  PRODUCTO_DISTINTO: "El producto facturado no es el de la asignación.",
  FECHA_INVALIDA: "La fecha de la factura está fuera del periodo de la asignación.",
  MONTO_INVALIDO: "El total (cantidad × precio unitario) no es válido.",
  CANTIDAD_EXCEDIDA: "Con las facturas previas, la cantidad supera la autorizada.",
  MONTO_EXCEDIDO: "Con las facturas previas, el monto supera el valor vigente de la asignación.",
  DIAN_NO_ENCONTRADA: "La DIAN simulada no encuentra la factura.",
  DIAN_DATOS_INCONSISTENTES: "Los datos no coinciden con la DIAN simulada.",
  PRECIO_DIFERENTE: "El precio unitario difiere del aprobado: se registra, pero queda en revisión humana y no habilita pago.",
  DIAN_NO_DISPONIBLE: "La validación DIAN simulada no respondió: queda en revisión.",
};
const RESULTADO: Record<string, string> = {
  REGISTRABLE: "Cumple las reglas: puede registrarse (queda pendiente de validación por otro usuario).",
  REVISION: "Puede registrarse, pero quedará en revisión humana por las observaciones.",
  BLOQUEADA: "No puede registrarse: incumple restricciones obligatorias.",
  DUPLICADA: "No puede registrarse: coincide con una factura ya registrada.",
};

function CompararAsignacion({ emergencia, vigentes }: { emergencia: string; vigentes: Conciliacion[] }) {
  const [previa, setPrevia] = useState<{ r: Previa; asignacion: Conciliacion; cantidad: string; precio: string }>();
  const [error, setError] = useState<ApiError>();
  const [cargando, setCargando] = useState(false);
  async function comparar(e: MouseEvent<HTMLButtonElement>) {
    const form = e.currentTarget.form;
    setError(undefined); setPrevia(undefined);
    if (!form) return;
    const fd = new FormData(form);
    const asignacion = vigentes.find(a => a.asignacion_id === campo(fd, "asignacion_id"));
    const archivo = fd.get("soporte") as File | null;
    const faltan = [!asignacion && "asignación", !campo(fd, "nit_emisor") && "NIT emisor", !campo(fd, "numero") && "número",
      !campo(fd, "cufe") && "CUFE", !campo(fd, "fecha_factura") && "fecha", !campo(fd, "cantidad") && "cantidad",
      !campo(fd, "precio_unitario") && "precio unitario", !archivo?.size && "soporte"].filter(Boolean);
    if (faltan.length || !asignacion || !archivo) { setError(new ApiError(0, "FALTAN_DATOS", `Completa antes de comparar: ${faltan.join(", ")}.`)); return; }
    setCargando(true);
    try {
      const r = await api<Previa>("/facturas/evaluar", { emergencia_id: emergencia, asignacion_id: asignacion.asignacion_id,
        nit_emisor: campo(fd, "nit_emisor"), numero: campo(fd, "numero"), cufe: campo(fd, "cufe"), producto_id: asignacion.producto_id,
        cantidad: campo(fd, "cantidad"), precio_unitario: campo(fd, "precio_unitario"), fecha_factura: campo(fd, "fecha_factura"),
        soporte: await soporte(archivo) });
      setPrevia({ r, asignacion, cantidad: campo(fd, "cantidad"), precio: campo(fd, "precio_unitario") });
    } catch (err) { setError(err as ApiError); } finally { setCargando(false); }
  }
  const dif = (a: string, b: string) => { const d = Number(b) - Number(a); return Number.isFinite(d) ? (d > 0 ? "+" : "") + numero(d.toFixed(2)) : "—"; };
  const marca = (claves: string[]) => {
    const m = previa?.r.motivos.find(x => claves.includes(x)); if (m) return { estado: "BLOQUEADA", texto: MOTIVO[m] };
    const o = previa?.r.observaciones.find(x => claves.includes(x)); if (o) return { estado: "REVISION", texto: MOTIVO[o] };
    return { estado: "CUMPLE", texto: "" };
  };
  const filas = previa ? [
    { campo: "Cantidad", autorizado: numero(previa.asignacion.cantidad_autorizada), facturado: numero(previa.cantidad),
      diferencia: dif(previa.asignacion.cantidad_autorizada, previa.cantidad), ...marca(["CANTIDAD_EXCEDIDA"]) },
    { campo: "Precio unitario", autorizado: cop(previa.r.precio_aprobado), facturado: cop(previa.precio),
      diferencia: dif(previa.r.precio_aprobado, previa.precio), ...marca(["PRECIO_DIFERENTE"]) },
    { campo: "Monto total", autorizado: cop(previa.asignacion.monto_asignado_vigente), facturado: cop(previa.r.monto_total),
      diferencia: dif(previa.asignacion.monto_asignado_vigente, previa.r.monto_total), ...marca(["MONTO_EXCEDIDO", "MONTO_INVALIDO"]) },
  ] : [];
  const otros = previa ? [...previa.r.motivos, ...previa.r.observaciones].filter(x => !["CANTIDAD_EXCEDIDA", "PRECIO_DIFERENTE", "MONTO_EXCEDIDO", "MONTO_INVALIDO"].includes(x)) : [];

  return (
    <div className="rounded-lg border border-borde p-3 sm:col-span-2 xl:col-span-3">
      <div className="flex flex-wrap items-center gap-3">
        <Boton type="button" enviando={cargando} onClick={comparar}>Comparar con la asignación (no registra)</Boton>
        <span className="text-xs text-texto-2">Vista previa del servidor: aplica las mismas reglas del registro sin guardar nada.</span>
      </div>
      <div className="mt-2"><ErrorApi error={error} /></div>
      {previa && <div className="mt-3 text-sm">
        <p className="mb-2 flex flex-wrap items-center gap-2"><Estado valor={previa.r.estado} /> <span>{RESULTADO[previa.r.estado] ?? ""}</span></p>
        <table className="w-full text-left text-xs">
          <thead><tr className="text-texto-2"><th className="py-1">Campo</th><th className="text-right">Autorizado</th><th className="text-right">Facturado</th>
            <th className="text-right">Diferencia</th><th className="pl-3">Resultado</th></tr></thead>
          <tbody>{filas.map(f => (
            <tr key={f.campo} className="border-t border-borde align-top">
              <td className="py-1">{f.campo}</td><td className="text-right tabular-nums">{f.autorizado}</td>
              <td className="text-right tabular-nums">{f.facturado}</td><td className="text-right tabular-nums">{f.diferencia}</td>
              <td className="pl-3"><Estado valor={f.estado} />{f.texto && <span className="block text-texto-2">{f.texto}</span>}</td>
            </tr>))}
          </tbody>
        </table>
        <p className="mt-1 text-[11px] text-texto-3">La cantidad y el monto se comparan además con las facturas previas de la asignación; el resultado es el del servidor.</p>
        {otros.length > 0 && <ul className="mt-2 space-y-1">{otros.map(m => (
          <li key={m} className="flex flex-wrap items-center gap-2"><Estado valor={previa.r.motivos.includes(m) ? "BLOQUEADA" : "REVISION"} />
            <span>{MOTIVO[m] ?? m}</span></li>))}</ul>}
        {previa.r.criterios_duplicidad.length > 0 && <p className="mt-2 text-red-900">Duplicidad detectada por: <b>{previa.r.criterios_duplicidad.join(", ")}</b> (CUFE, emisor + número o huella del archivo).</p>}
        <div className="mt-2 grid gap-1 text-xs text-texto-2 sm:grid-cols-2">
          <p><b>Restricciones obligatorias</b> (bloquean): vigencia, proveedor, NIT, producto, fecha, cantidad, monto, duplicidad y DIAN.</p>
          <p><b>Observaciones</b> (revisión humana, no bloquean): precio distinto del aprobado o DIAN no disponible. No son prueba de fraude.</p>
        </div>
        <p className="mt-1 text-xs text-texto-3">DIAN simulada: {previa.r.validacion_dian?.resultado ?? "—"}. La comparación con precios históricos (Modelo 1) se hace en la solicitud; ver «Laboratorio».</p>
      </div>}
    </div>
  );
}

function Decidir({ ruta, cuerpo, recargar }: { ruta: string; cuerpo: Record<string, unknown>; recargar: () => void }) {
  const op = useOperacion<unknown>();
  const decidir = async (decision: string) => {
    const justificacion = prompt(`Justificación para ${decision}`);
    if (justificacion && await op.ejecutar(ruta, { ...cuerpo, decision, justificacion })) recargar();
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-1"><Boton enviando={op.enviando} onClick={() => decidir("APROBAR")}>Aprobar</Boton><Boton peligro enviando={op.enviando} onClick={() => decidir("RECHAZAR")}>Rechazar</Boton></div>
      {op.error && <span className="text-xs text-red-800">{op.error.code}</span>}
    </div>
  );
}

function Facturas({ emergencia, facturas, asignaciones, cargando, error, recargar }: { emergencia: string; facturas: Factura[]; asignaciones: Conciliacion[];
  cargando: boolean; error?: ApiError; recargar: () => void }) {
  const { puede, usuario } = useSesion();
  const op = useOperacion<{ factura: Factura; estado: string; validacion_dian: { resultado: string };
    extraccion: { estado: string; correcciones: { campo: string }[] } | null }>();
  const vigentes = asignaciones.filter(a => a.estado_asignacion === "VIGENTE");
  async function registrar(fd: FormData) {
    const asignacion = vigentes.find(a => a.asignacion_id === campo(fd, "asignacion_id"));
    const archivo = fd.get("soporte") as File;
    const r = await op.ejecutar("/facturas", { emergencia_id: emergencia, asignacion_id: campo(fd, "asignacion_id"),
      nit_emisor: campo(fd, "nit_emisor"), numero: campo(fd, "numero"), cufe: campo(fd, "cufe"), producto_id: asignacion?.producto_id,
      cantidad: campo(fd, "cantidad"), precio_unitario: campo(fd, "precio_unitario"), fecha_factura: campo(fd, "fecha_factura"),
      soporte: await soporte(archivo), justificacion: campo(fd, "justificacion"),
      extraccion_asistida: campo(fd, "extraccion_asistida") === "1" });
    if (r) recargar();
  }
  return (
    <>
      {puede("ACTOR", "COORDINADOR") && (
        <Formulario titulo="Registrar factura" onSubmit={registrar} op={op} confirmado={op.resultado &&
          <Confirmado>Factura {op.resultado.factura.numero} registrada en estado {op.resultado.estado} · DIAN simulada: {op.resultado.validacion_dian.resultado}. Falta la validación de otro usuario.
            {op.resultado.extraccion && <> Extracción: {op.resultado.extraccion.estado}{op.resultado.extraccion.correcciones.length
              ? ` · campos corregidos o digitados: ${op.resultado.extraccion.correcciones.map(c => c.campo).join(", ")}` : " · sin correcciones"}.</>}</Confirmado>}>
          <label className="text-sm font-medium">Asignación vigente<select name="asignacion_id" required className={entrada}>
            <option value="">Selecciona…</option>{vigentes.map(a => <option key={a.asignacion_id} value={a.asignacion_id}>{a.codigo.slice(0, 18)} · {cop(a.monto_asignado_vigente)}</option>)}</select></label>
          <label className="text-sm font-medium">NIT emisor<input name="nit_emisor" required className={entrada} /></label>
          <label className="text-sm font-medium">Número<input name="numero" required className={entrada} /></label>
          <label className="text-sm font-medium xl:col-span-2">CUFE (96 caracteres hexadecimales)<input name="cufe" required pattern="[0-9A-Fa-f]{96}" className={entrada} /></label>
          <label className="text-sm font-medium">Fecha<input name="fecha_factura" type="date" required className={entrada} /></label>
          <label className="text-sm font-medium">Cantidad<input name="cantidad" required inputMode="decimal" className={entrada} /></label>
          <label className="text-sm font-medium">Precio unitario<input name="precio_unitario" required inputMode="decimal" className={entrada} /></label>
          <Archivo nombre="soporte" />
          <Extraccion />
          <CompararAsignacion emergencia={emergencia} vigentes={vigentes} />
          <label className="text-sm font-medium sm:col-span-2 xl:col-span-3">Justificación<input name="justificacion" required minLength={3} className={entrada} /></label>
        </Formulario>
      )}
      <Tarjeta titulo="Facturas">
        <Cargando cargando={cargando} error={error} />
        <TablaApi filas={facturas} clave={x => x.id} columnas={[
          { titulo: "Número", celda: x => x.numero }, { titulo: "NIT", celda: x => x.nit_emisor ?? "—" },
          { titulo: "Cantidad", celda: x => numero(x.cantidad), derecha: true }, { titulo: "Total", celda: x => cop(x.monto_total), derecha: true },
          { titulo: "DIAN (simulada)", celda: x => x.validacion_dian?.resultado ?? "—" },
          { titulo: "Estado", celda: x => <Estado valor={x.estado} /> },
          { titulo: "Soporte", celda: x => <Descargar id={x.documento_id} /> },
          { titulo: "", celda: x => x.estado === "PENDIENTE" && puede("REVISOR", "COORDINADOR") && x.usuario_registro_id !== usuario?.id
            ? <Decidir ruta="/facturas/validar" cuerpo={{ emergencia_id: emergencia, factura_id: x.id }} recargar={recargar} /> : null },
        ]} />
      </Tarjeta>
    </>
  );
}

function Recibidos({ emergencia, recibidos, facturas, cargando, error, recargar }: { emergencia: string; recibidos: Recibido[]; facturas: Factura[];
  cargando: boolean; error?: ApiError; recargar: () => void }) {
  const { puede } = useSesion();
  const op = useOperacion<{ recibido: Recibido; estado: string; alcance: string }>();
  const activas = facturas.filter(x => ["PENDIENTE", "VALIDADA"].includes(x.estado));
  async function registrar(fd: FormData) {
    const factura = activas.find(x => x.id === campo(fd, "factura_id"));
    const r = await op.ejecutar("/recibidos", { emergencia_id: emergencia, factura_id: campo(fd, "factura_id"),
      numero_constancia: campo(fd, "numero_constancia"), cantidad_recibida: campo(fd, "cantidad_recibida"), fecha_recibido: campo(fd, "fecha_recibido"),
      municipio_id: campo(fd, "municipio_id"), producto_id: factura?.producto_id, responsable: campo(fd, "responsable"),
      soporte: await soporte(fd.get("soporte") as File), justificacion: campo(fd, "justificacion") });
    if (r) recargar();
  }
  return (
    <>
      {puede("ACTOR", "COORDINADOR") && (
        <Formulario titulo="Registrar constancia de recibido" onSubmit={registrar} op={op}
          confirmado={op.resultado && <Confirmado>Constancia {op.resultado.recibido.numero_constancia} registrada ({op.resultado.estado}). {op.resultado.alcance}</Confirmado>}>
          <label className="text-sm font-medium">Factura<select name="factura_id" required className={entrada}>
            <option value="">Selecciona…</option>{activas.map(x => <option key={x.id} value={x.id}>{x.numero} · {numero(x.cantidad)} unidades</option>)}</select></label>
          <label className="text-sm font-medium">Número de constancia<input name="numero_constancia" required className={entrada} /></label>
          <label className="text-sm font-medium">Cantidad recibida<input name="cantidad_recibida" required inputMode="decimal" className={entrada} /></label>
          <label className="text-sm font-medium">Fecha<input name="fecha_recibido" type="date" required className={entrada} /></label>
          <label className="text-sm font-medium">Municipio (código)<input name="municipio_id" required pattern="\d{5}|D\d{4}" className={entrada} /></label>
          <label className="text-sm font-medium">Responsable<input name="responsable" required minLength={3} className={entrada} /></label>
          <Archivo nombre="soporte" />
          <label className="text-sm font-medium sm:col-span-2">Justificación<input name="justificacion" required minLength={3} className={entrada} /></label>
        </Formulario>
      )}
      <Tarjeta titulo="Constancias de recibido">
        <Cargando cargando={cargando} error={error} />
        <TablaApi filas={recibidos} clave={x => x.id} columnas={[
          { titulo: "Constancia", celda: x => x.numero_constancia },
          { titulo: "Factura", celda: x => facturas.find(f => f.id === x.factura_id)?.numero ?? "—" },
          { titulo: "Cantidad", celda: x => numero(x.cantidad_recibida), derecha: true },
          { titulo: "Fecha", celda: x => x.fecha_recibido }, { titulo: "Municipio", celda: x => x.municipio_id },
          { titulo: "Estado", celda: x => <Estado valor={x.estado} /> }, { titulo: "Soporte", celda: x => <Descargar id={x.documento_id} /> },
          { titulo: "", celda: x => x.estado === "PENDIENTE" && puede("REVISOR", "COORDINADOR")
            ? <Decidir ruta="/recibidos/validar" cuerpo={{ emergencia_id: emergencia, recibido_id: x.id }} recargar={recargar} /> : null },
        ]} />
        <p className="mt-2 text-xs text-texto-3">La validación es documental: no equivale a una inspección física.</p>
      </Tarjeta>
    </>
  );
}

// Condiciones que evalúa el servidor en /pagos/evaluar. La interfaz solo traduce los motivos que devuelve.
const CONDICIONES_PAGO: [string, string, string][] = [
  ["FACTURA_NO_VALIDADA", "Factura validada", "La factura aún no está en estado VALIDADA."],
  ["ASIGNACION_NO_VIGENTE", "Asignación vigente", "La asignación no está vigente o fue cancelada."],
  ["PROVEEDOR_NO_AUTORIZADO", "Proveedor validado y habilitado", "El proveedor no está validado o tiene una inhabilidad confirmada."],
  ["SIN_RECIBIDO_VALIDADO", "Recibido validado", "No hay cantidades recibidas y validadas que respalden el pago."],
  ["ALERTA_BLOQUEANTE", "Sin alertas que bloqueen el pago", "Hay una alerta abierta (p. ej. posible duplicidad) que exige revisión antes de pagar."],
  ["FINANCIACION_SIN_RESPALDO", "Financiación con respaldo", "Los aportes vigentes no respaldan la obligación."],
  ["MONTO_EXCEDE_DISPONIBLE", "Monto dentro del disponible", "El monto supera lo disponible de la factura o el saldo por pagar de la asignación."],
  ["CONCILIACION_INCONSISTENTE", "Cantidades y montos compatibles", "Lo facturado, recibido o pagado no concilia con lo asignado."],
];

function Pagos({ emergencia, pagos, facturas, cargando, error, recargar }: { emergencia: string; pagos: Pago[]; facturas: Factura[];
  cargando: boolean; error?: ApiError; recargar: () => void }) {
  const { puede } = useSesion();
  const [previa, setPrevia] = useState<{ estado: string; motivos: string[]; calculo: Record<string, string>;
    alertas_estadisticas?: { id: string; tipo: string; severidad: string }[] }>();
  const [errorPrevia, setErrorPrevia] = useState<ApiError>();
  const op = useOperacion<{ pago: Pago }>();
  const [sel, setSel] = useState({ factura_id: "", monto: "" });
  const [justificacion, setJustificacion] = useState("");
  const validadas = facturas.filter(x => x.estado === "VALIDADA");
  async function evaluar() {
    setPrevia(undefined); setErrorPrevia(undefined);
    try { setPrevia(await api("/pagos/evaluar", { emergencia_id: emergencia, ...sel })); } catch (e) { setErrorPrevia(e as ApiError); }
  }
  const cambiar = (c: Partial<typeof sel>) => { setSel({ ...sel, ...c }); setPrevia(undefined); op.limpiar(); };
  const conocidos = new Set(CONDICIONES_PAGO.map(c => c[0]));
  const otros = previa?.motivos.filter(m => !conocidos.has(m)) ?? [];
  return (
    <>
      {puede("COORDINADOR", "REVISOR", "AUDITOR") && (
        <Tarjeta titulo="Puerta de pago (simulado)">
          <p className="mb-3 text-sm text-texto-2">Ningún pago es real: es una simulación del control previo. El servidor revisa todas las condiciones;
            el registro solo se habilita si las cumple todas.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-medium">Factura validada<select value={sel.factura_id} onChange={e => cambiar({ factura_id: e.target.value })} className={entrada}>
              <option value="">Selecciona…</option>{validadas.map(x => <option key={x.id} value={x.id}>{x.numero} · {cop(x.monto_total)}</option>)}</select></label>
            <label className="text-sm font-medium">Monto (COP)<input value={sel.monto} inputMode="decimal" onChange={e => cambiar({ monto: e.target.value })} className={entrada} /></label>
            <div className="flex items-end gap-2">
              <Boton type="button" disabled={!sel.factura_id || !sel.monto} onClick={evaluar}>Evaluar condiciones</Boton>
            </div>
          </div>
          {validadas.length === 0 && !cargando && <p className="mt-2 text-sm text-texto-2">No hay facturas validadas para evaluar.</p>}
          <div className="mt-3">
            <ErrorApi error={errorPrevia} />
            {previa && <div className="text-sm">
              <p className="flex items-center gap-2 font-medium">Resultado del servidor: <Estado valor={previa.estado} /></p>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2" aria-label="Condiciones para el pago">
                {CONDICIONES_PAGO.map(([codigo, titulo, motivo]) => {
                  const falla = previa.motivos.includes(codigo);
                  return <li key={codigo} className={`rounded-lg border px-3 py-2 ${falla ? "border-red-300 bg-red-50" : "border-borde"}`}>
                    <span aria-hidden className="mr-1">{falla ? "✗" : "✓"}</span>
                    <span className="font-medium">{titulo}</span> <span className="sr-only">{falla ? "no cumple" : "cumple"}</span>
                    {falla && <span className="block text-xs text-texto-2">{motivo} <code>{codigo}</code></span>}
                  </li>;
                })}
              </ul>
              {(previa.alertas_estadisticas?.length ?? 0) > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Señales estadísticas abiertas (no bloquean y no son prueba de irregularidad; conviene revisarlas):{" "}
                {previa.alertas_estadisticas!.map(a => <code key={a.id} className="ml-1">{a.tipo}{a.severidad ? ` · ${a.severidad}` : ""}</code>)}</p>}
              {otros.length > 0 && <p className="mt-2 text-xs">Otros motivos: {otros.map(m => <code key={m} className="ml-1">{m}</code>)}</p>}
              <dl className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">{Object.entries(previa.calculo ?? {}).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-superficie-2 px-3 py-1"><dt className="text-xs text-texto-2">{k.replaceAll("_", " ")}</dt><dd className="tabular-nums">{typeof v === "string" && /^\d+\.\d{2}$/.test(v) ? cop(v) : String(v)}</dd></div>))}</dl>
              {puede("COORDINADOR") && previa.estado === "HABILITADO" && (
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="grow text-sm font-medium">Justificación del pago simulado
                    <input value={justificacion} onChange={e => setJustificacion(e.target.value)} className={entrada} /></label>
                  <Boton type="button" enviando={op.enviando} disabled={justificacion.trim().length < 5} onClick={async () => {
                    if (await op.ejecutar("/pagos", { emergencia_id: emergencia, ...sel, justificacion })) { setJustificacion(""); recargar(); }
                  }}>Registrar pago simulado</Boton>
                </div>)}
              {previa.estado !== "HABILITADO" && <p className="mt-2 text-sm text-texto-2">El pago no puede registrarse mientras alguna condición no se cumpla.</p>}
            </div>}
            <ErrorApi error={op.error} />
            {op.resultado && <Confirmado>Pago simulado {op.resultado.pago.referencia} confirmado por el servidor por {cop(op.resultado.pago.monto)}. No cambia lo asignado ni el saldo del rubro.</Confirmado>}
          </div>
        </Tarjeta>
      )}
      <Tarjeta titulo="Pagos simulados">
        <Cargando cargando={cargando} error={error} />
        <TablaApi filas={pagos} clave={x => x.id} columnas={[
          { titulo: "Referencia", celda: x => <code className="text-xs">{x.referencia.slice(0, 16)}</code> },
          { titulo: "Factura", celda: x => facturas.find(f => f.id === x.factura_id)?.numero ?? "—" },
          { titulo: "Monto", celda: x => cop(x.monto), derecha: true }, { titulo: "Fecha", celda: x => x.fecha_pago },
          { titulo: "Estado", celda: x => <Estado valor={x.estado} /> }, { titulo: "Simulado", celda: x => x.es_simulado ? "Sí" : "No" },
        ]} />
      </Tarjeta>
    </>
  );
}
