"use client";

import { useEffect, useState } from "react";

/** Prefijo de la API FastAPI (mismo dominio; Next/Vercel reescriben /api/py/*). */
export const API = "/api/py";

export type EstadoApi<T> = { datos?: T; error?: string; cargando: boolean };

/** GET simple contra la API con estados de carga/error. */
export function useApi<T>(ruta: string): EstadoApi<T> {
  const [estado, setEstado] = useState<EstadoApi<T>>({ cargando: true });

  useEffect(() => {
    let vigente = true;
    fetch(`${API}${ruta}`)
      .then(async (r) => {
        const cuerpo = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(cuerpo?.detail ?? `Error ${r.status}`);
        return cuerpo as T;
      })
      .then((datos) => vigente && setEstado({ datos, cargando: false }))
      .catch((e: Error) => vigente && setEstado({ error: e.message, cargando: false }));
    return () => {
      vigente = false;
    };
  }, [ruta]);

  return estado;
}

export async function postApi<T>(ruta: string, cuerpo: unknown): Promise<T> {
  const r = await fetch(`${API}${ruta}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof json?.detail === "string" ? json.detail : `Error ${r.status}`);
  return json as T;
}

const COP = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const NUM = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

export const formatoCOP = (v: number | null | undefined) => (v == null ? "—" : COP.format(v));
export const formatoNum = (v: number | null | undefined) => (v == null ? "—" : NUM.format(v));
