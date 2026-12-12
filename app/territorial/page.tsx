"use client";

import Grafico, { SECUENCIAL_AZUL } from "@/components/Grafico";
import { Aviso, Badge, EnConstruccion, Encabezado, Tabla, Tarjeta } from "@/components/ui";
import { formatoCOP, formatoNum, useApi } from "@/lib/api";
import type { Municipio } from "@/lib/tipos";

export default function Territorial() {
  const { datos, error, cargando } = useApi<Municipio[]>("/municipios");
  const haySinteticos = datos?.some((m) => m.es_sintetico);

  return (
    <>
      <Encabezado titulo="Impacto Territorial y Equidad"
        subtitulo="Necesidades, vulnerabilidad, recursos y brechas por municipio" />
      {haySinteticos && <div className="mb-4"><Badge tipo="sintetico">Contiene municipios con DATOS SINTÉTICOS</Badge></div>}
      <Aviso error={error} cargando={cargando} />
      {datos && datos.length > 0 && (
        <>
          <Tarjeta titulo="Personas afectadas por municipio (color: índice de vulnerabilidad)">
            <Grafico
              data={[{
                type: "bar",
                x: datos.map((m) => m.nombre),
                y: datos.map((m) => m.personas_afectadas ?? 0),
                marker: {
                  color: datos.map((m) => m.indice_vulnerabilidad ?? 0),
                  colorscale: SECUENCIAL_AZUL, cmin: 0, cmax: 1,
                  colorbar: { title: { text: "Vulnerabilidad" }, thickness: 12 },
                  line: { color: "#ffffff", width: 2 },
                },
                customdata: datos.map((m) => [m.departamento, m.indice_vulnerabilidad ?? 0]),
                hovertemplate: "%{x} (%{customdata[0]})<br>Afectados: %{y:,}<br>Vulnerabilidad: %{customdata[1]:.2f}<extra></extra>",
              }]}
            />
          </Tarjeta>
          <Tarjeta titulo="Detalle">
            <Tabla<Municipio> filas={datos} columnas={[
              { clave: "cod_dane", titulo: "DANE" },
              { clave: "nombre", titulo: "Municipio" },
              { clave: "departamento", titulo: "Departamento" },
              { clave: "personas_afectadas", titulo: "Afectados", formato: (v) => formatoNum(v as number) },
              { clave: "indice_vulnerabilidad", titulo: "Vulnerabilidad", formato: (v) => formatoNum(v as number) },
              { clave: "asignado", titulo: "Asignado", formato: (v) => formatoCOP(v as number) },
              { clave: "es_sintetico", titulo: "Fuente", formato: (v, f) => v ? <Badge tipo="sintetico" /> : f.fuente },
            ]} />
          </Tarjeta>
        </>
      )}
      <EnConstruccion responsable="Persona 3" pendientes={[
        "Cargar base municipal DANE real (scripts/cargar_dane.py)",
        "Índice de prioridad y brechas (asignado vs. recibido)",
        "Mapa por municipio (lat/lon)",
        "Indicadores de equidad",
      ]} />
    </>
  );
}
