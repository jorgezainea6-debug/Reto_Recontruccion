"use client";

import { useMemo, useState, type FormEvent } from "react";
import Grafico, { SERIES } from "@/components/Grafico";
import { Badge, EnConstruccion, Encabezado, FuenteDatos, Kpi, Tarjeta, Tabla } from "@/components/ui";
import { formatoCOP, formatoNum, postApi, useApi } from "@/lib/api";
import { DEMO_PROVEEDORES } from "@/lib/demo";
import type { Proveedor, ResultadoRues } from "@/lib/tipos";

const entrada = "mt-1 block w-full rounded-lg border border-borde bg-white px-3 py-2 text-sm outline-none focus:border-institucional focus:ring-2 focus:ring-institucional/15";
const cop = (valor: unknown) => formatoCOP(valor as number);

export default function Proveedores() {
  const { datos, error, cargando, esDemo } = useApi<Proveedor[]>("/proveedores", DEMO_PROVEEDORES);
  const [busqueda, setBusqueda] = useState("");
  const [nitConsulta, setNitConsulta] = useState("");
  const [seleccionadoId, setSeleccionadoId] = useState<number | null>(null);
  const [consultandoNit, setConsultandoNit] = useState<string | null>(null);
  const [resultadoRues, setResultadoRues] = useState<ResultadoRues | null>(null);
  const [errorRues, setErrorRues] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<string | null>(null);
  const proveedores = datos?.length ? datos : DEMO_PROVEEDORES;
  const usandoDemo = esDemo || !datos?.length;
  const filtrados = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase("es");
    return proveedores.filter((proveedor) =>
      `${proveedor.nit} ${proveedor.razon_social} ${proveedor.sector ?? ""}`.toLocaleLowerCase("es").includes(termino),
    );
  }, [proveedores, busqueda]);
  const seleccionado = proveedores.find((proveedor) => proveedor.id === seleccionadoId) ?? filtrados[0] ?? proveedores[0];
  const scores = filtrados.filter((proveedor) => proveedor.score_anomalia != null);
  const cupoDisponible = proveedores.reduce((total, proveedor) => total + proveedor.cupo_disponible, 0);
  const nitNormalizado = nitConsulta.replace(/\D/g, "");
  const nitValido = nitNormalizado.length >= 8 && nitNormalizado.length <= 15;

  async function consultarRues(nit: string) {
    setConsultandoNit(nit);
    setResultadoRues(null);
    setErrorRues(null);
    try {
      const resultado = await postApi<ResultadoRues>(`/proveedores/${encodeURIComponent(nit)}/rues`, {});
      setResultadoRues(resultado);
    } catch (fallo) {
      setErrorRues(fallo instanceof Error ? fallo.message : "No se pudo consultar RUES.");
    } finally {
      setConsultandoNit(null);
    }
  }

  function prepararProveedor(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const formulario = new FormData(evento.currentTarget);
    const razon = String(formulario.get("razon_social") ?? "").trim();
    const nit = String(formulario.get("nit") ?? "").trim();
    setBorrador(`${razon} · NIT ${nit}. Borrador local; aún no se envió ni registró.`);
  }

  return (
    <>
      <Encabezado titulo="Proveedores" subtitulo="Consulta registral, cupos y señales de riesgo para revisión humana" />
      <FuenteDatos esDemo={usandoDemo} error={error} />
      {cargando && <p className="-mt-3 mb-4 text-xs text-texto-3">Actualizando proveedores…</p>}
      <p className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        Los scores, estados y NIT de ejemplo son sintéticos. Consultar RUES por Croma es una llamada externa que consume 10 créditos; el resultado registral por sí solo no determina elegibilidad.
      </p>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Proveedores en vista" valor={formatoNum(proveedores.length)} />
        <Kpi etiqueta="Cupo disponible agregado" valor={formatoCOP(cupoDisponible)} />
        <Kpi etiqueta="Scores disponibles" valor={formatoNum(scores.length)} />
      </div>

      <Tarjeta titulo="Registrar proveedor · borrador">
        <form onSubmit={prepararProveedor} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-sm font-medium">Razón social
            <input name="razon_social" required maxLength={140} className={entrada} placeholder="Nombre legal" />
          </label>
          <label className="text-sm font-medium">NIT
            <input name="nit" required pattern="[0-9.\-]{8,15}" className={entrada} placeholder="900.000.000-1" />
          </label>
          <label className="text-sm font-medium">Tamaño
            <select name="tamano" defaultValue="" required className={entrada}>
              <option value="" disabled>Selecciona</option><option>Micro</option><option>Pequeña</option><option>Mediana</option><option>Grande</option>
            </select>
          </label>
          <label className="text-sm font-medium">Documentación
            <input name="soporte" type="file" accept=".pdf,.png,.jpg,.jpeg" className={`${entrada} file:mr-2 file:rounded file:border-0 file:bg-superficie-2 file:px-2 file:py-1`} />
          </label>
          <div className="sm:col-span-2 xl:col-span-4 flex flex-wrap items-center gap-3">
            <button type="submit" className="rounded-lg bg-institucional px-4 py-2 text-sm font-semibold text-white hover:opacity-90">Preparar borrador</button>
            {borrador && <p role="status" className="text-sm text-texto-2">{borrador}</p>}
          </div>
        </form>
        <p className="mt-3 text-xs text-texto-2">El registro y la carga documental no se envían: Persona 1 debe habilitar el endpoint y el almacenamiento.</p>
      </Tarjeta>

      <Tarjeta titulo="Directorio y verificación">
        <label className="mb-4 block max-w-lg text-sm font-medium">Buscar por NIT, razón social o sector
          <input value={busqueda} onChange={(evento) => setBusqueda(evento.target.value)} className={entrada} placeholder="Buscar proveedor…" />
        </label>
        <Tabla<Proveedor> filas={filtrados} columnas={[
          { clave: "nit", titulo: "NIT", formato: (valor, fila) => {
            const registroDemo = usandoDemo || fila.es_sintetico === true || /demo|simulad/i.test(`${fila.razon_social} ${fila.verificacion_fuente ?? ""}`);
            return <div className="flex min-w-32 flex-col items-start gap-1">
              <span className="font-mono text-xs">{String(valor)}</span>
              <button type="button" onClick={() => void consultarRues(fila.nit)} disabled={consultandoNit !== null || registroDemo}
                title={registroDemo ? "Los NIT de demostración no se consultan en RUES" : "La consulta consume 10 créditos de Croma"}
                className="rounded-md bg-institucional px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                {registroDemo ? "NIT de muestra" : consultandoNit === fila.nit ? "Consultando…" : "Consultar RUES"}
              </button>
            </div>;
          } },
          { clave: "razon_social", titulo: "Razón social", formato: (valor, fila) => <button type="button" onClick={() => setSeleccionadoId(fila.id)} className="text-left font-semibold text-institucional underline-offset-2 hover:underline">{String(valor)}</button> },
          { clave: "sector", titulo: "Sector" },
          { clave: "tamano", titulo: "Tamaño" },
          { clave: "verificacion_estado", titulo: "Verificación", formato: (valor, fila) => valor === "SIMULADA" || fila.es_sintetico
            ? <Badge tipo="simulado">SIMULADA · NO OFICIAL</Badge> : String(valor) },
          { clave: "score_anomalia", titulo: "Score de anomalía", formato: (valor, fila) => valor == null
            ? "Sin dato" : <span className="inline-flex items-center gap-2"><span>{formatoNum(valor as number)}</span>{(usandoDemo || fila.es_sintetico) && <Badge tipo="sintetico" />}</span> },
          { clave: "cupo_disponible", titulo: "Cupo disponible", formato: cop },
        ]} />
        {!filtrados.length && <p className="py-8 text-center text-sm text-texto-2">No hay proveedores que coincidan con la búsqueda.</p>}
      </Tarjeta>

      <Tarjeta titulo="Consulta RUES bajo demanda">
        <p className="mb-3 text-sm text-texto-2">Usa un NIT real solo cuando necesites consultar el registro. Cada consulta consume 10 créditos de Croma; no se ejecuta automáticamente al abrir la página.</p>
        <div className="flex max-w-xl flex-col gap-3 sm:flex-row">
          <label className="flex-1 text-sm font-medium">NIT para consultar
            <input value={nitConsulta} onChange={(evento) => setNitConsulta(evento.target.value)} inputMode="numeric" className={entrada} placeholder="8 a 15 dígitos" />
          </label>
          <button type="button" onClick={() => void consultarRues(nitNormalizado)} disabled={!nitValido || consultandoNit !== null}
            className="self-end rounded-lg bg-institucional px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45">
            {consultandoNit === nitNormalizado ? "Consultando…" : "Consultar NIT"}
          </button>
        </div>
      </Tarjeta>

      {seleccionado && <Tarjeta titulo="Ficha del proveedor">
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div><dt className="text-xs uppercase text-texto-2">Razón social</dt><dd className="mt-1 font-semibold">{seleccionado.razon_social}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">NIT</dt><dd className="mt-1 font-mono">{seleccionado.nit}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Estado documental</dt><dd className="mt-1">{seleccionado.estado_documental ?? "Sin información en API"}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Score / riesgo</dt><dd className="mt-1">{seleccionado.score_anomalia == null ? "Sin evaluación" : formatoNum(seleccionado.score_anomalia)} {usandoDemo && <Badge tipo="sintetico" />}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Cupo máximo</dt><dd className="mt-1">{cop(seleccionado.cupo_maximo)}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Cupo usado</dt><dd className="mt-1">{cop(seleccionado.cupo_usado)}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Cupo disponible</dt><dd className="mt-1">{cop(seleccionado.cupo_disponible)}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Historial contractual</dt><dd className="mt-1">{usandoDemo ? <Badge tipo="sintetico">Sin contratos oficiales en demo</Badge> : "Endpoint histórico pendiente"}</dd></div>
        </dl>
      </Tarjeta>}

      {scores.length > 0 && <Tarjeta titulo="Distribución de scores reportados">
        {usandoDemo && <div className="mb-2"><Badge tipo="sintetico">PUNTAJES DE EJEMPLO · NO SON RESULTADOS DEL MODELO 2</Badge></div>}
        <Grafico alto={250} data={[{
          type: "bar", x: scores.map((proveedor) => proveedor.razon_social), y: scores.map((proveedor) => proveedor.score_anomalia ?? 0),
          marker: { color: scores.map((proveedor) => proveedor.score_anomalia ?? 0), colorscale: [[0, SERIES[0]], [1, "#c2413a"]], cmin: 0, cmax: 1 },
          hovertemplate: "%{x}<br>Score: %{y:.2f}<extra></extra>",
        }]} layout={{ yaxis: { range: [0, 1], title: { text: "Score de referencia" } }, xaxis: { tickangle: -15 } }} />
      </Tarjeta>}

      {errorRues && <div role="alert" className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"><p className="font-semibold">No se pudo consultar RUES con Croma</p><p>{errorRues}</p></div>}
      {resultadoRues && <Tarjeta titulo="Resultado de consulta registral RUES">
        <p className="mb-4 text-sm text-texto-2">NIT {resultadoRues.nit} · {new Date(resultadoRues.consultado_en).toLocaleString("es-CO")} · Fuente: {resultadoRues.fuente}</p>
        {!resultadoRues.encontrado || !resultadoRues.entidad ? <p className="text-sm">No se encontró una matrícula para el NIT consultado.</p> : <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div><dt className="text-xs uppercase text-texto-2">Razón social registrada</dt><dd>{resultadoRues.entidad.razon_social ?? "Sin dato"}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Estado de matrícula</dt><dd>{resultadoRues.entidad.estado_matricula ?? "Sin dato"}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Tipo de sociedad</dt><dd>{resultadoRues.entidad.tipo_sociedad ?? "Sin dato"}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Cámara y matrícula</dt><dd>{resultadoRues.entidad.camara ?? "Sin dato"} · {resultadoRues.entidad.numero_matricula ?? "Sin dato"}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Última renovación</dt><dd>{resultadoRues.entidad.ultima_renovacion_anio ?? "Sin dato"}</dd></div>
          <div><dt className="text-xs uppercase text-texto-2">Actividad principal</dt><dd>{resultadoRues.entidad.actividad_principal ?? "Sin dato"}</dd></div>
        </dl>}
        <p className="mt-4 text-xs text-texto-2">El estado registral no es una decisión de elegibilidad. Referencia de solicitud: {resultadoRues.request_id ?? "No disponible"}.</p>
      </Tarjeta>}

      <EnConstruccion responsable="Persona 1 + Persona 2" pendientes={[
        "Registro y documentación del proveedor: endpoint aún no confirmado",
        "Histórico contractual desde ClickHouse y score precalculado por el Modelo 2",
        "Revisión humana antes de usar señales de riesgo; no excluir automáticamente a pequeños proveedores",
      ]} />
    </>
  );
}
