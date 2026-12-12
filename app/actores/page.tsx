"use client";

import { Aviso, EnConstruccion, Encabezado, Tabla, Tarjeta } from "@/components/ui";
import { formatoCOP, useApi } from "@/lib/api";
import type { SaldoActor } from "@/lib/tipos";

const cop = (v: unknown) => formatoCOP(v as number);

export default function Actores() {
  const { datos, error, cargando } = useApi<SaldoActor[]>("/actores");
  return (
    <>
      <Encabezado titulo="Actores y Financiación" subtitulo="Organizaciones aportantes, aportes, retiros y saldos" />
      <Aviso error={error} cargando={cargando} />
      {datos && (
        <Tarjeta titulo="Saldo por actor">
          <Tabla<SaldoActor> filas={datos} columnas={[
            { clave: "nombre", titulo: "Actor" },
            { clave: "tipo", titulo: "Tipo" },
            { clave: "aportes", titulo: "Aportes", formato: cop },
            { clave: "retiros", titulo: "Retiros", formato: cop },
            { clave: "comprometido", titulo: "Comprometido", formato: cop },
            { clave: "saldo_disponible", titulo: "Saldo disponible", formato: cop },
          ]} />
        </Tarjeta>
      )}
      <EnConstruccion responsable="Persona 1" pendientes={[
        "POST /api/py/actores — registrar organización",
        "POST /api/py/actores/{id}/aportes — aporte con soporte (hash SHA-256)",
        "POST /api/py/actores/{id}/retiros — retiro autorizado (valida saldo) + auditoría",
        "Historial de movimientos por actor",
      ]} />
    </>
  );
}
