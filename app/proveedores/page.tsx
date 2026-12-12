"use client";

import { Aviso, Badge, EnConstruccion, Encabezado, Tabla, Tarjeta } from "@/components/ui";
import { formatoCOP, formatoNum, useApi } from "@/lib/api";
import type { Proveedor } from "@/lib/tipos";

const cop = (v: unknown) => formatoCOP(v as number);

export default function Proveedores() {
  const { datos, error, cargando } = useApi<Proveedor[]>("/proveedores");
  return (
    <>
      <Encabezado titulo="Proveedores" subtitulo="Registro, verificación, cupos y señales de riesgo" />
      <div className="mb-4"><Badge tipo="simulado">Verificaciones RUES/DIAN marcadas SIMULADA no son oficiales</Badge></div>
      <Aviso error={error} cargando={cargando} />
      {datos && (
        <Tarjeta>
          <Tabla<Proveedor> filas={datos} columnas={[
            { clave: "nit", titulo: "NIT" },
            { clave: "razon_social", titulo: "Razón social" },
            { clave: "tamano", titulo: "Tamaño" },
            { clave: "verificacion_estado", titulo: "Verificación",
              formato: (v, f) => v === "SIMULADA"
                ? <Badge tipo="simulado">SIMULADA · {f.verificacion_fuente}</Badge> : String(v) },
            { clave: "score_anomalia", titulo: "Score anomalía", formato: (v) => formatoNum(v as number | null) },
            { clave: "cupo_maximo", titulo: "Cupo", formato: cop },
            { clave: "cupo_disponible", titulo: "Cupo disponible", formato: cop },
          ]} />
        </Tarjeta>
      )}
      <EnConstruccion responsable="Persona 1 + Persona 2" pendientes={[
        "Registro de proveedor y documentos",
        "Histórico contractual desde ClickHouse (contratos_proveedor)",
        "Score de anomalía (Modelo 2) precalculado y guardado en proveedores.score_anomalia",
        "Cuidar exclusión injustificada de pequeños proveedores",
      ]} />
    </>
  );
}
