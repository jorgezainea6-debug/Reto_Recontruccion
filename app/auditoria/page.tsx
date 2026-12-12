"use client";

import { Aviso, Encabezado, Tabla, Tarjeta } from "@/components/ui";
import { useApi } from "@/lib/api";
import type { RegistroAuditoria } from "@/lib/tipos";

export default function Auditoria() {
  const { datos, error, cargando } = useApi<RegistroAuditoria[]>("/auditoria");
  return (
    <>
      <Encabezado titulo="Auditoría y Gobernanza" subtitulo="Registro inmutable de operaciones, modelos y revisiones humanas" />
      <Aviso error={error} cargando={cargando} />
      {datos && (
        <Tarjeta>
          <Tabla<RegistroAuditoria> filas={datos} columnas={[
            { clave: "fecha", titulo: "Fecha", formato: (v) => new Date(v as string).toLocaleString("es-CO") },
            { clave: "usuario", titulo: "Usuario" },
            { clave: "operacion", titulo: "Operación" },
            { clave: "entidad", titulo: "Entidad" },
            { clave: "entidad_id", titulo: "ID" },
            { clave: "modelo", titulo: "Modelo" },
            { clave: "politica", titulo: "Política" },
            { clave: "resultado_revision", titulo: "Revisión humana" },
          ]} />
        </Tarjeta>
      )}
    </>
  );
}
