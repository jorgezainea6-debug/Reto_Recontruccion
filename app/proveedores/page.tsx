"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Boton, Cargando, Confirmado, ErrorApi, Estado, Origen, Sintetico, TablaApi, entrada } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Kpi, Tarjeta } from "@/components/ui";
import { cop, useConsulta, useOperacion } from "@/lib/escudo";

type Proveedor = { proveedor_id: string; nit: string; razon_social: string; departamento: string; municipio: string; tamano: string;
  fecha_inscripcion: string; estado_validacion: string; origen_validacion: string; rut_validado: boolean; beneficiarios_finales_verificados: boolean;
  cupo_autorizado: string; asignado_acumulado: string; cupo_disponible: string; pagado: string;
  rues: { estado?: string; oficial?: boolean } | null; modelo: { estado?: string; origen?: string; efecto?: string; advertencias?: string[] } | null;
  inscripcion_tardia: boolean | string | null };

export default function Proveedores() {
  return (
    <>
      <Encabezado titulo="Proveedores" subtitulo="Inscripción por emergencia, verificación RUES simulada, cupo y señal del Modelo 2" />
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-texto-2"><Sintetico />
        RUES es <b>simulado</b> (no oficial). El departamento y el tamaño de los proveedores demo son ficticios.</p>
      <ConSesion>{({ emergencia }) => <Panel emergencia={emergencia.id} />}</ConSesion>
    </>
  );
}

/**
 * Perfil del proveedor para lectura rápida. Se deriva solo de campos del servidor y no decide nada:
 * la falta de historial es prudencia (cupo inicial reducido), no sospecha; «atípico» es una señal
 * estadística que envía a revisión humana, no una prueba de fraude.
 */
type Perfil = { clave: string; etiqueta: string; detalle: string; clase: string; icono: string };
const PERFILES: Record<string, Omit<Perfil, "clave">> = {
  INHABILITADO: { etiqueta: "Inhabilitado", detalle: "Decisión formal de validación: no puede recibir asignaciones.", clase: "border-red-300 bg-red-50 text-red-950", icono: "⛔" },
  NUEVO: { etiqueta: "Nuevo · pendiente", detalle: "Inscrito en la emergencia; un revisor distinto de quien lo inscribió debe validarlo antes de asignarle.", clase: "border-slate-300 bg-slate-50 text-slate-900", icono: "•" },
  ATIPICO: { etiqueta: "Atípico · a revisión", detalle: "Señal estadística del Modelo 2: sus solicitudes van a revisión humana. No es una prueba de fraude.", clase: "border-amber-300 bg-amber-50 text-amber-950", icono: "⚠" },
  SIN_HISTORIAL: { etiqueta: "Sin historial suficiente", detalle: "Hay poca evidencia para comparar: el cupo empieza reducido y crece con entregas validadas. No es sospecha.", clase: "border-sky-300 bg-sky-50 text-sky-950", icono: "ℹ" },
  VALIDADO: { etiqueta: "Validado", detalle: "Validación documental completa (RUES simulado).", clase: "border-emerald-300 bg-emerald-50 text-emerald-950", icono: "✔" },
};
function perfil(x: Proveedor): Perfil {
  const clave = ["INHABILITADO", "RECHAZADO"].includes(x.estado_validacion) ? "INHABILITADO"
    : x.estado_validacion === "PENDIENTE" ? "NUEVO"
    : x.modelo?.estado === "ATIPICO" ? "ATIPICO"
    : x.modelo?.estado === "INSUFICIENTE" ? "SIN_HISTORIAL"
    : "VALIDADO";
  return { clave, ...PERFILES[clave] };
}
const tardia = (x: Proveedor) => x.inscripcion_tardia === true || x.inscripcion_tardia === "true";
const orden = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

function Panel({ emergencia }: { emergencia: string }) {
  const { puede } = useSesion();
  const p = useConsulta<Proveedor[]>(`/proveedores?emergencia_id=${emergencia}&limite=100`);
  const op = useOperacion<{ inscripcion: { estado_validacion: string; cupo_autorizado: string }; cupo_reducido?: boolean }>();
  const filas = useMemo(() => [...(p.datos ?? [])].sort((a, b) => orden.compare(a.razon_social, b.razon_social)), [p.datos]);
  const conteo = useMemo(() => filas.reduce<Record<string, number>>((c, x) => { const k = perfil(x).clave; c[k] = (c[k] ?? 0) + 1; return c; }, {}), [filas]);

  async function validar(x: Proveedor) {
    const cupo = prompt("Cupo autorizado (COP)");
    if (!cupo) return;
    const justificacion = prompt("Justificación de la validación");
    if (!justificacion) return;
    if (await op.ejecutar("/proveedores/validar", { emergencia_id: emergencia, proveedor_id: x.proveedor_id, rut_validado: true,
      beneficiarios_finales_verificados: confirm("¿Beneficiarios finales verificados?"), cupo_autorizado: cupo, justificacion })) p.recargar();
  }

  return (
    <>
      <section className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Object.entries(PERFILES).map(([k, v]) => <Kpi key={k} etiqueta={v.etiqueta} valor={conteo[k] ?? 0} />)}
      </section>

      {puede("COORDINADOR") && <Inscribir emergencia={emergencia} alInscribir={p.recargar} />}

      <Tarjeta titulo="Proveedores inscritos">
        <ErrorApi error={op.error} />
        {op.resultado && <Confirmado>Validación registrada: {op.resultado.inscripcion.estado_validacion}, cupo {cop(op.resultado.inscripcion.cupo_autorizado)}{op.resultado.cupo_reducido ? " (cupo inicial reducido por inscripción tardía o historial insuficiente)" : ""}.</Confirmado>}
        <Cargando cargando={p.cargando} error={p.error} />
        <TablaApi filas={filas} clave={x => x.proveedor_id} columnas={[
          { titulo: "Proveedor", celda: x => <><b>{x.razon_social}</b><br /><span className="text-xs text-texto-3">NIT {x.nit} · {x.tamano}</span></> },
          { titulo: "Perfil", celda: x => { const f = perfil(x); return <>
            <span title={f.detalle} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${f.clase}`}>
              <span aria-hidden>{f.icono}</span>{f.etiqueta}</span>
            {tardia(x) && <span className="block text-[11px] text-texto-3">Inscripción tardía: cupo inicial reducido</span>}</>; } },
          { titulo: "Inscripción", celda: x => <span className="whitespace-nowrap text-xs">{String(x.fecha_inscripcion ?? "—").slice(0, 10)}</span> },
          { titulo: "Validación", celda: x => <><Estado valor={x.estado_validacion} /><br /><span className="text-xs text-texto-3">{x.origen_validacion}</span></> },
          { titulo: "RUES", celda: x => x.rues ? <span className="text-xs">{x.rues.estado} · {x.rues.oficial ? "oficial" : "simulado"}</span> : "—" },
          { titulo: "Modelo 2", celda: x => x.modelo ? <><Estado valor={x.modelo.estado} /> <Origen valor={x.modelo.origen} />{x.modelo.advertencias?.some(a => a.includes("ANONIMIZADO")) && <span className="block text-[11px] text-texto-3" title={x.modelo.advertencias.join(" ")}>Perfil anonimizado de un proveedor real: no es historial propio</span>}</> : <span className="text-xs text-texto-3">Se evalúa en cada solicitud</span> },
          { titulo: "Cupo autorizado", celda: x => cop(x.cupo_autorizado), derecha: true },
          { titulo: "Asignado", celda: x => cop(x.asignado_acumulado), derecha: true },
          { titulo: "Disponible", celda: x => cop(x.cupo_disponible), derecha: true },
          { titulo: "", celda: x => x.estado_validacion === "PENDIENTE" && puede("REVISOR", "COORDINADOR")
            ? <Boton enviando={op.enviando} onClick={() => validar(x)}>Validar</Boton> : null },
        ]} />
        <p className="mt-3 text-xs text-texto-2">
          El perfil resume datos del servidor y no decide nada. «Sin historial suficiente» significa poca evidencia para comparar
          (cupo prudente que crece con entregas validadas), no sospecha. «Atípico» es una señal estadística que envía a revisión humana.
        </p>
      </Tarjeta>
    </>
  );
}

const TAMANOS = [["MICRO", "Micro"], ["PEQUENA", "Pequeña"], ["MEDIANA", "Mediana"], ["GRANDE", "Grande"]] as const;
const VACIO = { nit: "", razon_social: "", fecha_constitucion: "", actividad_economica: "", departamento: "", municipio: "",
  tamano: "", cupo_solicitado: "", justificacion: "" };

/** Inscripción durante la emergencia (solo COORDINADOR). El servidor valida, deja la inscripción PENDIENTE y audita. */
function Inscribir({ emergencia, alInscribir }: { emergencia: string; alInscribir: () => void }) {
  const [f, setF] = useState(VACIO);
  const op = useOperacion<{ inscripcion: { estado_validacion: string; fecha_inscripcion: string }; proveedor_id: string }>();
  const hoy = new Date().toISOString().slice(0, 10);
  const campo = (k: keyof typeof VACIO) => ({ value: f[k], onChange: (e: { target: { value: string } }) => { setF(v => ({ ...v, [k]: e.target.value })); } });

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const { justificacion, ...datos } = f;
    const r = await op.ejecutar("/proveedores", { emergencia_id: emergencia, ...datos, nit: datos.nit.trim(), cupo_solicitado: datos.cupo_solicitado.trim(), justificacion });
    if (r) { setF(VACIO); alInscribir(); }
  }

  return (
    <Tarjeta titulo="Inscribir proveedor durante la emergencia">
      <p className="mb-3 text-sm text-texto-2">
        La inscripción queda <b>PENDIENTE</b> y sin cupo hasta que un revisor, distinto de quien inscribe, la valide.
        Si la inscripción es tardía o el Modelo 2 no tiene historial suficiente, el cupo inicial se reduce por prudencia y crece con entregas validadas.
        En este prototipo el registro se marca como demostrativo.
      </p>
      <ErrorApi error={op.error} />
      {op.resultado && <Confirmado>Proveedor inscrito: estado {op.resultado.inscripcion.estado_validacion}. Ya aparece en la lista para validación.</Confirmado>}
      <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <label className="text-sm font-medium">NIT
          <input required {...campo("nit")} pattern="[0-9A-Za-z .\-]{3,40}" title="Entre 3 y 40 caracteres: dígitos, letras, espacio, punto o guion" className={entrada} placeholder="900123456-7" autoComplete="off" />
        </label>
        <label className="text-sm font-medium">Razón social
          <input required maxLength={250} {...campo("razon_social")} className={entrada} />
        </label>
        <label className="text-sm font-medium">Fecha de constitución
          <input required type="date" max={hoy} {...campo("fecha_constitucion")} className={entrada} />
        </label>
        <label className="text-sm font-medium">Actividad económica
          <input required maxLength={250} {...campo("actividad_economica")} className={entrada} placeholder="Ej.: comercio de alimentos" />
        </label>
        <label className="text-sm font-medium">Departamento
          <input required maxLength={250} {...campo("departamento")} className={entrada} />
        </label>
        <label className="text-sm font-medium">Municipio
          <input required maxLength={250} {...campo("municipio")} className={entrada} />
        </label>
        <label className="text-sm font-medium">Tamaño
          <select required {...campo("tamano")} className={entrada}>
            <option value="">Selecciona…</option>{TAMANOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Cupo solicitado (COP)
          <input required inputMode="decimal" pattern="(0|[1-9]\d{0,17})(\.\d{1,2})?" title="Número sin separadores de miles; hasta 2 decimales con punto" {...campo("cupo_solicitado")} className={entrada} placeholder="50000000" />
        </label>
        <label className="text-sm font-medium sm:col-span-2 xl:col-span-1">Justificación
          <input required minLength={3} maxLength={1500} {...campo("justificacion")} className={entrada} placeholder="Motivo de la inscripción" />
        </label>
        <div className="sm:col-span-2 xl:col-span-3"><Boton type="submit" enviando={op.enviando}>Inscribir proveedor</Boton></div>
      </form>
    </Tarjeta>
  );
}
