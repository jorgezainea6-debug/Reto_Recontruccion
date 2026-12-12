"use client";

import { useEffect, useState } from "react";
import GraficoPrecio from "@/components/GraficoPrecio";
import Proveedor from "@/components/Proveedor";
import Sobrecosto from "@/components/Sobrecosto";
import { Aviso, DecisionBadge, Encabezado, Kpi, Tarjeta } from "@/components/ui";
import { API, formatoCOP, formatoNum, postApi, useApi } from "@/lib/api";
import type { EvaluacionPrecio, EvaluacionProveedor, ResultadoSimulacion, ResumenImpacto } from "@/lib/tipos";

const entrada = "mt-1 w-full rounded-md border border-borde bg-white px-3 py-1.5 text-sm";
const HOLGADO = { saldo_global: 1e10, saldo_rubro: 1e9, saldo_actor: 1e9, cupo_disponible_proveedor: 1e9,
                  verificacion_proveedor_oficial: true, documentos_validos: true, cod_dane: "76001" };

type FormPrecio = { producto: string; cantidad: number; precio_unitario: number };
const consultar = (f: FormPrecio) =>
  postApi<EvaluacionPrecio>("/evaluar/precio", { ...f, region: "76001", incluir_distribucion: true });

function CasoPrecio() {
  const [form, setForm] = useState<FormPrecio>({ producto: "COLCHONETA SENCILLA", cantidad: 450, precio_unitario: 520000 });
  const [r, setR] = useState<EvaluacionPrecio>();
  const [error, setError] = useState<string>();
  async function evaluar() {
    try {
      setError(undefined);
      setR(await consultar(form));
    } catch (e) { setError((e as Error).message); }
  }
  useEffect(() => {
    consultar({ producto: "COLCHONETA SENCILLA", cantidad: 450, precio_unitario: 520000 })
      .then(setR).catch((e: Error) => setError(e.message));
  }, []);
  return (
    <Tarjeta titulo="1 · Precio: ¿la compra supera lo esperado?">
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 mb-3 items-end">
        <label className="text-sm text-texto-2 lg:col-span-2">Producto<input className={entrada} value={form.producto}
          onChange={(e) => setForm({ ...form, producto: e.target.value })} /></label>
        <label className="text-sm text-texto-2">Cantidad<input type="number" className={entrada} value={form.cantidad}
          onChange={(e) => setForm({ ...form, cantidad: Number(e.target.value) })} /></label>
        <label className="text-sm text-texto-2">Precio unitario (COP)<input type="number" className={entrada} value={form.precio_unitario}
          onChange={(e) => setForm({ ...form, precio_unitario: Number(e.target.value) })} /></label>
      </div>
      <button onClick={evaluar} className="mb-3 rounded-md bg-institucional px-4 py-1.5 text-sm font-semibold text-white">Evaluar precio</button>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {r && <><GraficoPrecio e={r} /><Sobrecosto e={r} /></>}
    </Tarjeta>
  );
}

function CasoProveedor() {
  const [nivel, setNivel] = useState("ALTO");
  const { datos, error, cargando } = useApi<EvaluacionProveedor>(`/evaluar/proveedor-ejemplo/${nivel}`);
  return (
    <Tarjeta titulo="2 · Proveedor: score, percentil y razones (caso anonimizado)">
      <div className="flex gap-2 mb-3">
        {["ALTO", "BAJO", "HISTORIAL_INSUFICIENTE"].map((n) => (
          <button key={n} onClick={() => setNivel(n)}
            className={`rounded-full border px-3 py-1 text-xs ${n === nivel ? "bg-institucional text-white border-institucional" : "border-borde text-texto-2"}`}>
            {n.replace("_", " ").toLowerCase()}
          </button>
        ))}
      </div>
      <Aviso error={error} cargando={cargando} />
      {datos && <Proveedor e={datos} />}
    </Tarjeta>
  );
}

function CasoEvidencia() {
  const [r, setR] = useState<ResultadoSimulacion>();
  useEffect(() => {
    postApi<ResultadoSimulacion>("/asignaciones/simular",
      { ...HOLGADO, cantidad: 200, precio_unitario: 180000, producto: "KIT ALIMENTARIO FAMILIAR" }).then(setR).catch(() => undefined);
  }, []);
  return (
    <Tarjeta titulo="3 · Evidencia insuficiente: va a revisión, sin bloquear">
      <p className="text-sm text-texto-2 mb-3">Kit alimentario familiar · 200 × {formatoCOP(180000)} · Cali</p>
      {r && (
        <div className="space-y-3">
          <div className="flex items-center gap-3"><DecisionBadge decision={r.decision} />
            <span className="text-sm text-texto-2">Decisión del motor: revisión humana, nunca bloqueo por falta de datos</span></div>
          {r.precio && <Sobrecosto e={r.precio} />}
        </div>
      )}
    </Tarjeta>
  );
}

export default function Demo() {
  const { datos: d, error, cargando } = useApi<ResumenImpacto>("/impacto");
  return (
    <>
      <Encabezado titulo="Demo · control previo en acción" subtitulo="Los tres casos de la guía con datos y modelos reales · foco Santiago de Cali" />
      <Aviso error={error} cargando={cargando} />
      {d && (
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-6">
          <Kpi etiqueta="Contratos analizados" valor={formatoNum(d.escala.contratos_analizados)} />
          <Kpi etiqueta="Proveedores evaluados" valor={formatoNum(d.escala.proveedores_evaluados)} />
          <Kpi etiqueta="Compras por ítem" valor={formatoNum(d.escala.compras_tvec_analizadas)} />
          <Kpi etiqueta="Compras de Cali evaluadas" valor={formatoNum(d.cali.compras_evaluadas)} />
          <Kpi etiqueta="A revisión en Cali" valor={formatoNum(d.cali.a_revision)} />
          <Kpi etiqueta="Exceso estimado en Cali" valor={formatoCOP(d.cali.exceso_estimado_cop)} />
        </div>
      )}
      <CasoPrecio />
      <CasoProveedor />
      <CasoEvidencia />
      {d && <p className="text-xs text-texto-3">{d.nota} Imágenes para el video: <code>docs/video/</code> · API: <code>{API}/docs</code></p>}
    </>
  );
}
