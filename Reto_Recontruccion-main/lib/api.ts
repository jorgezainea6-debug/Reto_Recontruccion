"use client";

import { useEffect, useState } from "react";

/** Prefijo de la API FastAPI (mismo dominio; Next/Vercel reescriben /api/py/*). */
export const API = "/api/py";

export type EstadoApi<T> = { datos?: T; error?: string; cargando: boolean; esDemo: boolean };

function detalleError(cuerpo: unknown, estado: number): string {
  if (cuerpo && typeof cuerpo === "object" && "detail" in cuerpo) {
    const detalle = (cuerpo as { detail?: unknown }).detail;
    if (typeof detalle === "string") return detalle;
    if (detalle && typeof detalle === "object" && "mensaje" in detalle) {
      const mensaje = (detalle as { mensaje?: unknown }).mensaje;
      if (typeof mensaje === "string") return mensaje;
    }
  }
  return `Error ${estado}`;
}

/** GET compartido para adaptadores y pantallas. Nunca oculta errores del servicio. */
export async function getApi<T>(ruta: string): Promise<T> {
  const respuesta = await fetch(`${API}${ruta}`);
  const cuerpo: unknown = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(detalleError(cuerpo, respuesta.status));
  return cuerpo as T;
}

/** GET con estado de carga y un fallback demo opcional, siempre rotulado. */
export function useApi<T>(ruta: string, demo?: T): EstadoApi<T> {
  const [estado, setEstado] = useState<EstadoApi<T>>(() => ({
    ...(demo === undefined ? {} : { datos: demo }),
    cargando: true,
    esDemo: demo !== undefined,
  }));

  useEffect(() => {
    let vigente = true;
    getApi<T>(ruta)
      .then((datos) => vigente && setEstado({ datos, cargando: false, esDemo: false }))
      .catch((e: Error) => vigente && setEstado({
        ...(demo === undefined ? {} : { datos: demo }),
        error: e.message,
        cargando: false,
        esDemo: demo !== undefined,
      }));
    return () => {
      vigente = false;
    };
  }, [ruta, demo]);

  return estado;
}

export async function postApi<T>(ruta: string, cuerpo: unknown): Promise<T> {
  const r = await fetch(`${API}${ruta}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(detalleError(json, r.status));
  return json as T;
}

const COP = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const NUM = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

export const formatoCOP = (v: number | null | undefined) => (v == null ? "—" : COP.format(v));
export const formatoNum = (v: number | null | undefined) => (v == null ? "—" : NUM.format(v));
