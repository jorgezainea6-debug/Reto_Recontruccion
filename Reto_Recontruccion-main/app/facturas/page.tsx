"use client";

import { useState, type FormEvent } from "react";
import { EnConstruccion, Encabezado, FuenteDatos, Kpi, Tarjeta, Tabla } from "@/components/ui";
import { formatoCOP, formatoNum } from "@/lib/api";
import { DEMO_ASIGNACIONES, DEMO_FACTURAS, DEMO_PROVEEDORES } from "@/lib/demo";
import type { Factura } from "@/lib/tipos";

type BorradorFactura = Omit<Factura, "id" | "estado" | "fuente" | "es_sintetico"> & { archivo: string };
const entrada = "mt-1 block w-full rounded-lg border border-borde bg-white px-3 py-2 text-sm outline-none focus:border-institucional focus:ring-2 focus:ring-institucional/15";

export default function Facturas() {
  const [borrador, setBorrador] = useState<BorradorFactura | null>(null);
  const [mensaje, setMensaje] = useState("");
  const pendientes = DEMO_FACTURAS.filter((factura) => factura.estado === "PENDIENTE").length;
  const totalDemo = DEMO_FACTURAS.reduce((suma, factura) => suma + factura.valor, 0);

  function prepararBorrador(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const formulario = new FormData(evento.currentTarget);
    const proveedor = DEMO_PROVEEDORES.find((item) => item.nit === String(formulario.get("nit"))) ?? DEMO_PROVEEDORES[0];
    const asignacion = String(formulario.get("asignacion") ?? "");
    const archivo = formulario.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) {
      setMensaje("Selecciona un documento para revisar el borrador.");
      setBorrador(null);
      return;
    }
    if (archivo.size > 10 * 1024 * 1024) {
      setMensaje("El documento supera el límite local de 10 MB; no se ha cargado.");
      setBorrador(null);
      return;
    }
    const cufe = String(formulario.get("cufe") ?? "").trim();
    if (DEMO_FACTURAS.some((factura) => factura.cufe === cufe)) {
      setMensaje("Ese CUFE aparece en la muestra sintética. La comprobación real de duplicados requiere la base de datos.");
      setBorrador(null);
      return;
    }
    const datos: BorradorFactura = {
      numero: String(formulario.get("numero") ?? "").trim(),
      cufe,
      proveedor: proveedor.razon_social,
      nit: proveedor.nit,
      valor: Number(formulario.get("valor")),
      fecha: String(formulario.get("fecha") ?? ""),
      asignacion,
      recibido: formulario.get("recibido") === "on",
      archivo: archivo.name,
    };
    setBorrador(datos);
    setMensaje("Vista previa local lista. El PDF/XML no se envió ni se almacenó, y la factura no fue registrada.");
  }

  return (
    <>
      <Encabezado titulo="Facturas y recibidos" subtitulo="Conciliación de factura, asignación y constancia de recibido antes del pago" />
      <FuenteDatos esDemo error="El endpoint de facturas y pagos aún no está disponible en FastAPI." />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Facturas en muestra" valor={formatoNum(DEMO_FACTURAS.length)} />
        <Kpi etiqueta="Pendientes" valor={formatoNum(pendientes)} />
        <Kpi etiqueta="Valor de muestra" valor={formatoCOP(totalDemo)} />
      </div>

      <Tarjeta titulo="Preparar registro de factura">
        <p className="mb-4 text-sm text-texto-2">Completa los datos para validar campos y revisar un borrador. No se sube el documento ni se registra la factura porque el servicio de escritura aún está pendiente.</p>
        <form onSubmit={prepararBorrador} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <label className="text-sm font-medium">Número de factura
            <input name="numero" required maxLength={60} className={entrada} placeholder="Número tal como aparece en el documento" />
          </label>
          <label className="text-sm font-medium">CUFE
            <input name="cufe" required minLength={8} maxLength={120} className={entrada} placeholder="Código único de factura" />
          </label>
          <label className="text-sm font-medium">Proveedor
            <select name="nit" required className={entrada}>{DEMO_PROVEEDORES.map((proveedor) => <option key={proveedor.nit} value={proveedor.nit}>{proveedor.razon_social} · {proveedor.nit}</option>)}</select>
          </label>
          <label className="text-sm font-medium">Asignación relacionada
            <select name="asignacion" required className={entrada}>{DEMO_ASIGNACIONES.map((asignacion) => <option key={asignacion.id} value={asignacion.id}>{asignacion.id} · {asignacion.municipio}</option>)}</select>
          </label>
          <label className="text-sm font-medium">Valor de factura (COP)
            <input name="valor" required type="number" min="1" step="100" className={entrada} placeholder="0" />
          </label>
          <label className="text-sm font-medium">Fecha
            <input name="fecha" required type="date" defaultValue="2026-12-12" className={entrada} />
          </label>
          <label className="text-sm font-medium">Documento PDF, XML o imagen (máx. 10 MB)
            <input name="archivo" required type="file" accept=".pdf,.xml,.png,.jpg,.jpeg" className={`${entrada} file:mr-2 file:rounded file:border-0 file:bg-superficie-2 file:px-2 file:py-1`} />
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input name="recibido" type="checkbox" /> Tengo constancia de recibido</label>
          <div className="sm:col-span-2 xl:col-span-3">
            <button type="submit" className="rounded-lg bg-institucional px-4 py-2 text-sm font-semibold text-white hover:opacity-90">Revisar borrador</button>
          </div>
        </form>
        {mensaje && <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">{mensaje}</p>}
      </Tarjeta>

      {borrador && <Tarjeta titulo="Vista previa local · no guardada">
        <dl className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <div><dt className="text-texto-2">Factura</dt><dd className="font-medium">{borrador.numero}</dd></div>
          <div><dt className="text-texto-2">CUFE</dt><dd className="break-all font-mono text-xs">{borrador.cufe}</dd></div>
          <div><dt className="text-texto-2">Proveedor</dt><dd>{borrador.proveedor}</dd></div>
          <div><dt className="text-texto-2">Asignación</dt><dd>{borrador.asignacion}</dd></div>
          <div><dt className="text-texto-2">Valor</dt><dd>{formatoCOP(borrador.valor)}</dd></div>
          <div><dt className="text-texto-2">Fecha</dt><dd>{borrador.fecha}</dd></div>
          <div><dt className="text-texto-2">Constancia de recibido</dt><dd>{borrador.recibido ? "Indicada en formulario" : "No indicada"}</dd></div>
          <div><dt className="text-texto-2">Archivo local</dt><dd className="break-all">{borrador.archivo}</dd></div>
        </dl>
      </Tarjeta>}

      <Tarjeta titulo="Facturas de ejemplo">
        <Tabla<Factura> filas={DEMO_FACTURAS} columnas={[
          { clave: "numero", titulo: "Número" },
          { clave: "cufe", titulo: "CUFE" },
          { clave: "proveedor", titulo: "Proveedor" },
          { clave: "fecha", titulo: "Fecha" },
          { clave: "valor", titulo: "Valor", formato: (valor) => formatoCOP(valor as number) },
          { clave: "asignacion", titulo: "Asignación" },
          { clave: "recibido", titulo: "Recibido", formato: (valor) => valor ? "Sí (demo)" : "No" },
          { clave: "estado", titulo: "Estado" },
        ]} />
        <p className="mt-3 text-xs text-texto-2">Las filas y referencias son ficticias. No corresponden a facturas reales ni habilitan pagos.</p>
      </Tarjeta>

      <EnConstruccion responsable="Persona 1 · API documental y pagos" pendientes={[
        "Endpoint de facturas con validación de CUFE único y hash SHA-256",
        "Almacenamiento seguro de soportes (servicio documental por confirmar)",
        "Conciliar cantidad recibida y facturada antes de habilitar un pago",
      ]} />
    </>
  );
}
