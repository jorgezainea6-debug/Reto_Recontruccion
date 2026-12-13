"use client";

import { useState, type FormEvent } from "react";
import Grafico, { SERIES } from "@/components/Grafico";
import { Badge, EnConstruccion, Encabezado, FuenteDatos, Kpi, Tarjeta, Tabla } from "@/components/ui";
import { formatoCOP, formatoNum, useApi } from "@/lib/api";
import { DEMO_ACTORES, DEMO_APORTES } from "@/lib/demo";
import type { MovimientoAporte, SaldoActor } from "@/lib/tipos";

type BorradorAporte = {
  actor: string; nit: string; tipo: string; monto: number; fecha: string; soporte: string;
};

const entrada = "mt-1 block w-full rounded-lg border border-borde bg-white px-3 py-2 text-sm outline-none focus:border-institucional focus:ring-2 focus:ring-institucional/15";

export default function Actores() {
  const { datos, error, cargando, esDemo } = useApi<SaldoActor[]>("/actores", DEMO_ACTORES);
  const [borrador, setBorrador] = useState<BorradorAporte | null>(null);
  const [mensaje, setMensaje] = useState("");
  const actores = datos?.length ? datos : DEMO_ACTORES;
  const usandoDemo = esDemo || !datos?.length;

  function prepararBorrador(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const form = new FormData(evento.currentTarget);
    const archivo = form.get("soporte");
    const nuevo = {
      actor: String(form.get("nombre") ?? "").trim(),
      nit: String(form.get("nit") ?? "").trim(),
      tipo: String(form.get("tipo") ?? ""),
      monto: Number(form.get("monto")),
      fecha: String(form.get("fecha") ?? ""),
      soporte: archivo instanceof File && archivo.size ? archivo.name : "Sin adjunto",
    };
    if (archivo instanceof File && archivo.size > 10 * 1024 * 1024) {
      setMensaje("El documento supera 10 MB. Reduce el tamaño para preparar el borrador.");
      setBorrador(null);
      return;
    }
    setBorrador(nuevo);
    setMensaje("Vista previa local lista. No se envió ni se guardó el actor o el aporte.");
  }

  const totalAportes = actores.reduce((total, actor) => total + actor.aportes, 0);
  const totalDisponible = actores.reduce((total, actor) => total + actor.saldo_disponible, 0);

  return (
    <>
      <Encabezado titulo="Actores y financiación" subtitulo="Organizaciones aportantes, movimientos y saldo disponible" />
      <FuenteDatos esDemo={usandoDemo} error={error} />
      {cargando && <p className="-mt-3 mb-4 text-xs text-texto-3">Consultando el registro de actores…</p>}

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Actores en vista" valor={formatoNum(actores.length)} />
        <Kpi etiqueta="Aportes registrados" valor={formatoCOP(totalAportes)} />
        <Kpi etiqueta="Saldo disponible" valor={formatoCOP(totalDisponible)} />
      </div>

      <Tarjeta titulo="Preparar registro de actor y aporte">
        <p className="mb-4 text-sm text-texto-2">Completa los datos para revisar el formulario. El endpoint de escritura aún no está conectado, así que esta vista previa permanece en el navegador y no registra movimientos.</p>
        <form onSubmit={prepararBorrador} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <label className="text-sm font-medium">Nombre del actor
            <input name="nombre" required maxLength={120} className={entrada} placeholder="Nombre de la organización" />
          </label>
          <label className="text-sm font-medium">NIT
            <input name="nit" required pattern="[0-9.\-]{8,15}" title="Entre 8 y 15 números, puntos o guion" className={entrada} placeholder="900.000.000-1" />
          </label>
          <label className="text-sm font-medium">Tipo de organización
            <select name="tipo" required defaultValue="" className={entrada}>
              <option value="" disabled>Selecciona un tipo</option>
              <option>Entidad pública</option><option>Fundación</option><option>ONG</option>
              <option>Cooperación internacional</option><option>Organización comunitaria</option><option>Empresa privada</option>
            </select>
          </label>
          <label className="text-sm font-medium">Monto del aporte (COP)
            <input name="monto" required type="number" min="1" step="1000" className={entrada} placeholder="0" />
          </label>
          <label className="text-sm font-medium">Fecha del aporte
            <input name="fecha" required type="date" defaultValue="2026-12-12" className={entrada} />
          </label>
          <label className="text-sm font-medium">Documento de soporte
            <input name="soporte" type="file" accept=".pdf,.png,.jpg,.jpeg" className={`${entrada} file:mr-3 file:rounded file:border-0 file:bg-superficie-2 file:px-2 file:py-1`} />
          </label>
          <div className="sm:col-span-2 xl:col-span-3">
            <button type="submit" className="rounded-lg bg-institucional px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90">Revisar borrador</button>
          </div>
        </form>
        {mensaje && <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">{mensaje}</p>}
        {borrador && <dl className="mt-3 grid gap-2 rounded-lg bg-superficie-2 p-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
          <div><dt className="text-texto-2">Actor</dt><dd className="font-medium">{borrador.actor}</dd></div>
          <div><dt className="text-texto-2">NIT</dt><dd className="font-medium">{borrador.nit}</dd></div>
          <div><dt className="text-texto-2">Tipo</dt><dd>{borrador.tipo}</dd></div>
          <div><dt className="text-texto-2">Monto</dt><dd>{formatoCOP(borrador.monto)}</dd></div>
          <div><dt className="text-texto-2">Fecha</dt><dd>{borrador.fecha}</dd></div>
          <div><dt className="text-texto-2">Soporte seleccionado</dt><dd className="break-all">{borrador.soporte}</dd></div>
        </dl>}
      </Tarjeta>

      <Tarjeta titulo="Saldo por actor">
        <Tabla<SaldoActor> filas={actores} columnas={[
          { clave: "nombre", titulo: "Actor" },
          { clave: "nit", titulo: "NIT" },
          { clave: "tipo", titulo: "Tipo" },
          { clave: "aportes", titulo: "Aportes", formato: (v) => formatoCOP(v as number) },
          { clave: "retiros", titulo: "Retiros", formato: (v) => formatoCOP(v as number) },
          { clave: "comprometido", titulo: "Comprometido", formato: (v) => formatoCOP(v as number) },
          { clave: "saldo_disponible", titulo: "Saldo disponible", formato: (v) => formatoCOP(v as number) },
          { clave: "estado", titulo: "Estado" },
        ]} />
      </Tarjeta>

      <Tarjeta titulo="Historial de aportes">
        <div className="mb-3"><Badge tipo="sintetico">MOVIMIENTOS DE EJEMPLO · NO REGISTRADOS</Badge></div>
        <Tabla<MovimientoAporte> filas={DEMO_APORTES} columnas={[
          { clave: "id", titulo: "Referencia" },
          { clave: "actor", titulo: "Actor" },
          { clave: "fecha", titulo: "Fecha" },
          { clave: "monto", titulo: "Monto", formato: (v) => formatoCOP(v as number) },
          { clave: "estado", titulo: "Estado" },
          { clave: "soporte", titulo: "Soporte" },
        ]} />
        <p className="mt-3 text-xs text-texto-2">El historial de esta tabla es una muestra sintética; la API de actores todavía no expone movimientos.</p>
      </Tarjeta>

      <Tarjeta titulo="Aportes por organización · muestra">
        <div className="mb-2"><Badge tipo="sintetico">SERIE FICTICIA</Badge></div>
        <Grafico alto={260} data={[{
          type: "bar", orientation: "h", y: DEMO_APORTES.map((aporte) => aporte.actor), x: DEMO_APORTES.map((aporte) => aporte.monto),
          marker: { color: SERIES[0] }, hovertemplate: "%{y}<br>Aporte de ejemplo: %{x:$,.0f}<extra></extra>",
        }]} layout={{ xaxis: { tickprefix: "$", tickformat: ".2s", title: { text: "COP · datos sintéticos" } }, yaxis: { automargin: true } }} />
      </Tarjeta>

      <EnConstruccion responsable="Persona 1 · integración de escritura" pendientes={[
        "Confirmar POST de actores y aportes antes de habilitar el guardado",
        "Historial real de movimientos y soporte documental con hash SHA-256",
        "Retiros autorizados: validación de saldo y auditoría en una transacción",
      ]} />
    </>
  );
}
