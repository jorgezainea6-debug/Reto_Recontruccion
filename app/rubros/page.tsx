"use client";

import { Aviso, EnConstruccion, Encabezado, Tabla, Tarjeta } from "@/components/ui";
import { formatoCOP, useApi } from "@/lib/api";
import type { Rubro } from "@/lib/tipos";

const cop = (v: unknown) => formatoCOP(v as number);

export default function Rubros() {
  const { datos, error, cargando } = useApi<Rubro[]>("/rubros");
  return (
    <>
      <Encabezado titulo="Rubros y Presupuesto"
        subtitulo="Tope = Presupuesto total × % del rubro · Saldo = Tope − Asignaciones vigentes" />
      <Aviso error={error} cargando={cargando} />
      {datos && (
        <Tarjeta titulo="Topes y saldos (recalculados automáticamente)">
          <Tabla<Rubro> filas={datos} columnas={[
            { clave: "codigo", titulo: "Código" },
            { clave: "nombre", titulo: "Rubro" },
            { clave: "porcentaje", titulo: "%", formato: (v) => `${((v as number) * 100).toFixed(1)} %` },
            { clave: "tope", titulo: "Tope", formato: cop },
            { clave: "asignado", titulo: "Asignado", formato: cop },
            { clave: "saldo", titulo: "Saldo", formato: cop },
            { clave: "estado", titulo: "Estado" },
          ]} />
          <p className="mt-3 text-xs text-texto-2">Rubro EXCEDIDO ⇒ nuevas asignaciones bloqueadas.</p>
        </Tarjeta>
      )}
      <EnConstruccion responsable="Persona 1" pendientes={[
        "Modificar porcentajes con autorización y auditoría (suma ≤ 100 %)",
      ]} />
    </>
  );
}
