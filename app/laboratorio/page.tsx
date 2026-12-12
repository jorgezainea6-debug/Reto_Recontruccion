"use client";

import { useState } from "react";
import LaboratorioProveedores from "@/components/LaboratorioProveedores";
import LaboratorioSobrecostos from "@/components/LaboratorioSobrecostos";
import { EnConstruccion, Encabezado, Tarjeta } from "@/components/ui";

const PESTANAS: Record<string, React.ReactNode> = {
  Fuentes: (
    <ul className="list-disc pl-6 space-y-1">
      <li><b>SECOP II</b> y <b>TVEC</b> (compras por ítem) — datos.gov.co</li>
      <li><b>IPC</b> — DANE</li>
      <li><b>Base municipal</b> — DANE</li>
      <li>Datos sintéticos claramente identificados</li>
    </ul>
  ),
  EDA: <p>Análisis exploratorio de precios históricos (ClickHouse).</p>,
  "M1 · Sobrecostos": <LaboratorioSobrecostos />,
  "M2 · Anomalías proveedores": <LaboratorioProveedores />,
  "M3 · Prioridad territorial": <p>Pendiente de definición.</p>,
  "M4 · Equidad": <p>Pendiente de definición.</p>,
  Limitaciones: <p>Pendiente.</p>,
};

export default function Laboratorio() {
  const [activa, setActiva] = useState("M1 · Sobrecostos");
  return (
    <>
      <Encabezado titulo="Laboratorio de Inteligencia" subtitulo="Metodología, modelos, métricas y limitaciones" />
      <div className="flex flex-wrap gap-1 border-b border-borde mb-4">
        {Object.keys(PESTANAS).map((p) => (
          <button key={p} onClick={() => setActiva(p)}
            className={`px-3 py-2 text-sm -mb-px border-b-2 ${activa === p
              ? "border-institucional text-institucional font-semibold" : "border-transparent text-texto-2 hover:text-texto"}`}>
            {p}
          </button>
        ))}
      </div>
      {activa === "M1 · Sobrecostos" || activa === "M2 · Anomalías proveedores"
        ? PESTANAS[activa]
        : <Tarjeta><div className="text-sm text-texto">{PESTANAS[activa]}</div></Tarjeta>}
      <EnConstruccion responsable="Persona 2" pendientes={[
        "EDA y entrenamiento en notebooks/ (requirements-dev.txt)",
        "Guardar modelos en modelos_entrenados/ (joblib) y resultados en escudo.resultados_modelos",
        "La API en Vercel NO carga scikit-learn: consume scores precalculados",
      ]} />
    </>
  );
}
