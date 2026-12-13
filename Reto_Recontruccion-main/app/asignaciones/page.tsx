"use client";

import { useState, type FormEvent } from "react";
import { DecisionBadge, EnConstruccion, Encabezado, FuenteDatos, Tarjeta } from "@/components/ui";
import { formatoCOP, useApi } from "@/lib/api";
import { DEMO_ACTORES, DEMO_MUNICIPIOS, DEMO_PROVEEDORES, DEMO_RESUMEN, DEMO_RUBROS } from "@/lib/demo";
import { evaluarPrecio } from "@/lib/services/api-ml";
import type { Municipio, Proveedor, Resumen, Rubro, SaldoActor } from "@/lib/tipos";
import { simularAsignacion } from "@/lib/services/api-backend";

type Decision = "ELEGIBLE" | "REVISION" | "BLOQUEADA";
type Resultado = {
  valor_total: number; decision: Decision; bloqueos: string[]; alertas: string[];
  municipio: string; proveedor: string; rubro: string; producto: string;
  justificacion: string; precioReferencia: number; limitePrecio: number; desviacion: number; esDemo: boolean;
};

const entrada = "mt-1 block w-full rounded-lg border border-borde bg-white px-3 py-2 text-sm outline-none focus:border-institucional focus:ring-2 focus:ring-institucional/15";

export default function Asignaciones() {
  const apiActores = useApi<SaldoActor[]>("/actores", DEMO_ACTORES);
  const apiRubros = useApi<Rubro[]>("/rubros", DEMO_RUBROS);
  const apiProveedores = useApi<Proveedor[]>("/proveedores", DEMO_PROVEEDORES);
  const apiMunicipios = useApi<Municipio[]>("/municipios", DEMO_MUNICIPIOS);
  const apiResumen = useApi<Resumen>("/resumen", DEMO_RESUMEN);
  const actores = apiActores.datos?.length ? apiActores.datos : DEMO_ACTORES;
  const rubros = apiRubros.datos?.length ? apiRubros.datos : DEMO_RUBROS;
  const proveedores = apiProveedores.datos?.length ? apiProveedores.datos : DEMO_PROVEEDORES;
  const municipios = apiMunicipios.datos?.length ? apiMunicipios.datos : DEMO_MUNICIPIOS;
  const presupuesto = apiResumen.datos ?? DEMO_RESUMEN;
  const usaDemo = apiActores.esDemo || !apiActores.datos?.length
    || apiRubros.esDemo || !apiRubros.datos?.length
    || apiProveedores.esDemo || !apiProveedores.datos?.length
    || apiMunicipios.esDemo || !apiMunicipios.datos?.length
    || apiResumen.esDemo || !apiResumen.datos;
  const errorApi = [apiActores, apiRubros, apiProveedores, apiMunicipios, apiResumen].find((api) => api.error)?.error;

  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function evaluar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const formulario = new FormData(evento.currentTarget);
    const actor = actores.find((item) => item.actor_id === Number(formulario.get("actor"))) ?? actores[0];
    const rubro = rubros.find((item) => item.codigo === String(formulario.get("rubro"))) ?? rubros[0];
    const proveedor = proveedores.find((item) => item.id === Number(formulario.get("proveedor"))) ?? proveedores[0];
    const municipio = municipios.find((item) => item.cod_dane === String(formulario.get("municipio"))) ?? municipios[0];
    const producto = String(formulario.get("producto") ?? "").trim();
    const cantidad = Number(formulario.get("cantidad"));
    const precioUnitario = Number(formulario.get("precio_unitario"));
    const precioReferencia = Number(formulario.get("precio_referencia"));
    const justificacion = String(formulario.get("justificacion") ?? "").trim();
    if (!actor || !rubro || !proveedor || !municipio || !producto || justificacion.length < 12 || cantidad <= 0 || precioUnitario <= 0 || precioReferencia <= 0) {
      setError("Completa todos los campos requeridos con valores válidos.");
      setResultado(null);
      return;
    }

    const precio = evaluarPrecio({
      precioOfertado: precioUnitario,
      precioReferencia,
      limiteSuperior: precioReferencia * 1.5,
    });
    const documento = formulario.get("documentos_validos") === "on";
    const escenarioDemo = usaDemo || actor.es_sintetico === true || proveedor.es_sintetico === true || municipio.es_sintetico;
    setEnviando(true);
    setError(null);
    setResultado(null);
    try {
      const evaluacion = await simularAsignacion({
        cantidad,
        precio_unitario: precioUnitario,
        saldo_global: presupuesto.kpis.disponible,
        saldo_rubro: rubro.saldo,
        estado_rubro: rubro.estado,
        saldo_actor: actor.saldo_disponible,
        cupo_disponible_proveedor: proveedor.cupo_disponible,
        documentos_validos: documento,
        verificacion_proveedor_oficial: proveedor.verificacion_estado === "OFICIAL",
        alerta_sobrecosto: precio.alerta,
        score_anomalia_proveedor: proveedor.score_anomalia,
      });
      setResultado({
        ...evaluacion,
        municipio: `${municipio.nombre} · ${municipio.departamento}`,
        proveedor: proveedor.razon_social,
        rubro: rubro.nombre,
        producto,
        justificacion,
        precioReferencia: precio.precio_referencia,
        limitePrecio: precio.limite_superior,
        desviacion: precio.desviacion_porcentual,
        esDemo: escenarioDemo || precio.es_sintetico,
      });
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo consultar el motor de evaluación.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <Encabezado titulo="Asignaciones" subtitulo="Revisión preventiva antes de comprometer recursos" />
      <FuenteDatos esDemo={usaDemo} error={errorApi} />
      <p className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        La evaluación usa el motor disponible, pero no guarda ni aprueba solicitudes. Si aparecen datos demo, los saldos y puntajes de entrada son ficticios.
      </p>

      <Tarjeta titulo="Preparar solicitud">
        <form onSubmit={evaluar} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <label className="text-sm font-medium">Actor solicitante
            <select name="actor" required className={entrada}>{actores.map((actor) => <option key={actor.actor_id} value={actor.actor_id}>{actor.nombre}</option>)}</select>
          </label>
          <label className="text-sm font-medium">Rubro presupuestal
            <select name="rubro" required className={entrada}>{rubros.map((rubro, i) => <option key={rubro.codigo ?? i} value={rubro.codigo}>{rubro.nombre}</option>)}</select>
          </label>
          <label className="text-sm font-medium">Proveedor
            <select name="proveedor" required className={entrada}>{proveedores.map((proveedor) => <option key={proveedor.id} value={proveedor.id}>{proveedor.razon_social} · {proveedor.nit}</option>)}</select>
          </label>
          <label className="text-sm font-medium">Municipio
            <select name="municipio" required className={entrada}>{municipios.map((municipio) => <option key={municipio.cod_dane} value={municipio.cod_dane}>{municipio.nombre} · {municipio.departamento}</option>)}</select>
          </label>
          <label className="text-sm font-medium">Producto o servicio
            <input name="producto" required maxLength={120} className={entrada} placeholder="Ej. kit de agua potable" />
          </label>
          <label className="text-sm font-medium">Cantidad
            <input name="cantidad" required type="number" min="1" step="1" defaultValue="100" className={entrada} />
          </label>
          <label className="text-sm font-medium">Precio unitario ofertado (COP)
            <input name="precio_unitario" required type="number" min="1" step="100" defaultValue="25000" className={entrada} />
          </label>
          <label className="text-sm font-medium">Precio de referencia (demo, COP)
            <input name="precio_referencia" required type="number" min="1" step="100" defaultValue="22000" className={entrada} />
          </label>
          <label className="text-sm font-medium">Soportes
            <input name="soporte" type="file" accept=".pdf,.png,.jpg,.jpeg" className={`${entrada} file:mr-2 file:rounded file:border-0 file:bg-superficie-2 file:px-2 file:py-1`} />
          </label>
          <label className="text-sm font-medium sm:col-span-2 xl:col-span-3">Justificación
            <textarea name="justificacion" required minLength={12} maxLength={1000} rows={3} className={entrada} placeholder="Describe la necesidad y el resultado esperado para la comunidad." />
          </label>
          <label className="flex items-start gap-2 text-sm text-texto-2 sm:col-span-2 xl:col-span-3">
            <input type="checkbox" name="documentos_validos" className="mt-0.5" />
            Documentación revisada para el escenario (no sustituye una verificación real)
          </label>
          <div className="sm:col-span-2 xl:col-span-3">
            <button type="submit" disabled={enviando} className="rounded-lg bg-institucional px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
              {enviando ? "Evaluando…" : "Evaluar escenario · no guardar"}
            </button>
          </div>
        </form>
        <p className="mt-3 text-xs text-texto-2">Los documentos se seleccionan localmente y no se suben. La operación definitiva requiere el endpoint transaccional de Persona 1.</p>
      </Tarjeta>

      {error && <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"><b>No se pudo evaluar el escenario.</b> {error}</div>}
      {resultado && <Tarjeta titulo="Resultado de evaluación · no persistido">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <DecisionBadge decision={resultado.decision} />
          <span className="text-sm text-texto-2">Valor total <b className="text-texto">{formatoCOP(resultado.valor_total)}</b></span>
          <span className="text-sm text-texto-2">Precio de referencia demo <b className="text-texto">{formatoCOP(resultado.precioReferencia)}</b></span>
          {resultado.esDemo && <span className="rounded-full bg-institucional px-3 py-1 text-xs font-semibold text-white">ESCENARIO CON DATOS SINTÉTICOS</span>}
        </div>
        <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <div><dt className="text-texto-2">Municipio</dt><dd className="font-medium">{resultado.municipio}</dd></div>
          <div><dt className="text-texto-2">Rubro</dt><dd className="font-medium">{resultado.rubro}</dd></div>
          <div><dt className="text-texto-2">Proveedor</dt><dd className="font-medium">{resultado.proveedor}</dd></div>
          <div><dt className="text-texto-2">Producto</dt><dd className="font-medium">{resultado.producto}</dd></div>
          <div className="sm:col-span-2 xl:col-span-4"><dt className="text-texto-2">Justificación ingresada</dt><dd className="mt-1">{resultado.justificacion}</dd></div>
          <div><dt className="text-texto-2">Límite de precio demo</dt><dd>{formatoCOP(resultado.limitePrecio)}</dd></div>
          <div><dt className="text-texto-2">Desviación frente a referencia</dt><dd>{resultado.desviacion.toLocaleString("es-CO", { maximumFractionDigits: 1 })} %</dd></div>
        </dl>
        {!resultado.alertas.length && !resultado.bloqueos.length && <p className="mb-3 text-sm text-texto-2">El motor no reportó alertas para los valores recibidos. Esto no equivale a una aprobación.</p>}
        <ul className="space-y-1 text-sm">{resultado.bloqueos.map((bloqueo) => <li key={bloqueo}>⛔ <b>Bloqueo:</b> {bloqueo}</li>)}{resultado.alertas.map((alerta) => <li key={alerta}>⚠ <b>Revisión:</b> {alerta}</li>)}</ul>
        <p className="mt-4 text-xs font-medium text-texto-2">Una decisión simulada no crea, aprueba ni reserva una asignación.</p>
      </Tarjeta>}

      <EnConstruccion responsable="Persona 1 · guardado y aprobación" pendientes={[
        "POST transaccional con SELECT FOR UPDATE y registro de auditoría",
        "Carga persistente de soportes y bandeja de revisión humana",
        "Mapear el contrato confirmado de Persona 2 para precio y riesgo del proveedor",
      ]} />
    </>
  );
}
