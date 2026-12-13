"use client";

import { Boton, Cargando, Confirmado, ErrorApi, Estado, Origen, Sintetico, TablaApi } from "@/components/Operacion";
import { ConSesion, useSesion } from "@/components/Sesion";
import { Encabezado, Tarjeta } from "@/components/ui";
import { cop, useConsulta, useOperacion } from "@/lib/escudo";

type Proveedor = { proveedor_id: string; nit: string; razon_social: string; departamento: string; municipio: string; tamano: string;
  fecha_inscripcion: string; estado_validacion: string; origen_validacion: string; rut_validado: boolean; beneficiarios_finales_verificados: boolean;
  cupo_autorizado: string; asignado_acumulado: string; cupo_disponible: string; pagado: string;
  rues: { estado?: string; oficial?: boolean } | null; modelo: { estado?: string; origen?: string; efecto?: string; advertencias?: string[] } | null; inscripcion_tardia: boolean | null };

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

function Panel({ emergencia }: { emergencia: string }) {
  const { puede } = useSesion();
  const p = useConsulta<Proveedor[]>(`/proveedores?emergencia_id=${emergencia}&limite=100`);
  const op = useOperacion<{ inscripcion: { estado_validacion: string; cupo_autorizado: string }; cupo_reducido?: boolean }>();

  async function validar(x: Proveedor) {
    const cupo = prompt("Cupo autorizado (COP)");
    if (!cupo) return;
    const justificacion = prompt("Justificación de la validación");
    if (!justificacion) return;
    if (await op.ejecutar("/proveedores/validar", { emergencia_id: emergencia, proveedor_id: x.proveedor_id, rut_validado: true,
      beneficiarios_finales_verificados: confirm("¿Beneficiarios finales verificados?"), cupo_autorizado: cupo, justificacion })) p.recargar();
  }

  return (
    <Tarjeta titulo="Proveedores inscritos">
      <ErrorApi error={op.error} />
      {op.resultado && <Confirmado>Validación registrada: {op.resultado.inscripcion.estado_validacion}, cupo {cop(op.resultado.inscripcion.cupo_autorizado)}{op.resultado.cupo_reducido ? " (reducido por inscripción tardía)" : ""}.</Confirmado>}
      <Cargando cargando={p.cargando} error={p.error} />
      <TablaApi filas={p.datos ?? []} clave={x => x.proveedor_id} columnas={[
        { titulo: "Proveedor", celda: x => <><b>{x.razon_social}</b><br /><span className="text-xs text-texto-3">NIT {x.nit} · {x.tamano}</span></> },
        { titulo: "Validación", celda: x => <><Estado valor={x.estado_validacion} /><br /><span className="text-xs text-texto-3">{x.origen_validacion}</span></> },
        { titulo: "RUES", celda: x => x.rues ? <span className="text-xs">{x.rues.estado} · {x.rues.oficial ? "oficial" : "simulado"}</span> : "—" },
        { titulo: "Modelo 2", celda: x => x.modelo ? <><Estado valor={x.modelo.estado} /> <Origen valor={x.modelo.origen} />{x.modelo.advertencias?.some(a => a.includes("ANONIMIZADO")) && <span className="block text-[11px] text-texto-3" title={x.modelo.advertencias.join(" ")}>Perfil anonimizado de un proveedor real: no es historial propio</span>}</> : <span className="text-xs text-texto-3">Se evalúa en cada solicitud</span> },
        { titulo: "Cupo", celda: x => cop(x.cupo_autorizado), derecha: true },
        { titulo: "Asignado", celda: x => cop(x.asignado_acumulado), derecha: true },
        { titulo: "Disponible", celda: x => cop(x.cupo_disponible), derecha: true },
        { titulo: "", celda: x => x.estado_validacion === "PENDIENTE" && puede("REVISOR", "COORDINADOR")
          ? <Boton enviando={op.enviando} onClick={() => validar(x)}>Validar</Boton> : null },
      ]} />
    </Tarjeta>
  );
}
