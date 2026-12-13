"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/*
 * Cliente de la API transaccional de Next.js (mismo origen, cookie HttpOnly de sesión).
 * - Los montos y cantidades llegan y se envían como cadenas decimales: aquí solo se formatean para mostrar.
 * - Una operación se muestra como confirmada únicamente cuando el servidor responde ok: true.
 * - La interfaz oculta acciones según el rol, pero cada endpoint vuelve a autorizar en el servidor.
 */
export type Rol = "ACTOR" | "COORDINADOR" | "REVISOR" | "AUDITOR";
export type Usuario = { id: string; rol: Rol; actor_id: string | null; actor: string | null };
export type Emergencia = { id: string; codigo: string; nombre: string; estado: string; es_demo: boolean };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
    this.name = "ApiError";
  }
  /** Motivos del bloqueo confirmado por el servidor (409 con evidencia), si existen. */
  get motivos(): string[] {
    const d = this.details as { motivos?: unknown } | undefined;
    return Array.isArray(d?.motivos) ? d.motivos.map(String) : [];
  }
}

export async function api<T>(ruta: string, cuerpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api${ruta}`, {
      method: cuerpo === undefined ? "GET" : "POST", credentials: "same-origin", cache: "no-store",
      headers: cuerpo === undefined ? undefined : { "Content-Type": "application/json" },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
  } catch {
    throw new ApiError(0, "SIN_CONEXION", "No hubo respuesta del servidor. La operación puede reintentarse con la misma clave.");
  }
  const json = await r.json().catch(() => null) as
    { ok: boolean; data?: T; error?: { code: string; message: string; details?: unknown } } | null;
  if (!json) throw new ApiError(r.status, "RESPUESTA_INVALIDA", `Respuesta no válida (HTTP ${r.status}).`);
  if (!json.ok) throw new ApiError(r.status, json.error?.code ?? "ERROR", json.error?.message ?? "Error", json.error?.details);
  return json.data as T;
}

export const consulta = (ruta: string, params: Record<string, string | number | undefined | null>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  return `${ruta}?${q}`;
};

export type Consulta<T> = { datos?: T; error?: ApiError; cargando: boolean; recargar: () => void };
/** GET con estado de carga y error. Sin datos de respaldo: si falla, se muestra el error. */
export function useConsulta<T>(ruta: string | null): Consulta<T> {
  const [version, setVersion] = useState(0);
  const clave = ruta === null ? null : `${ruta}#${version}`;
  // El estado guarda la clave que respondió: "cargando" se deriva sin setState dentro del efecto.
  const [res, setRes] = useState<{ clave?: string; datos?: T; error?: ApiError }>({});
  useEffect(() => {
    if (!ruta || !clave) return;
    let vigente = true;
    api<T>(ruta).then(datos => vigente && setRes({ clave, datos }))
      .catch((error: ApiError) => vigente && setRes({ clave, error }));
    return () => { vigente = false; };
  }, [ruta, clave]);
  const recargar = useCallback(() => setVersion(v => v + 1), []);
  const cargando = clave !== null && res.clave !== clave;
  return { datos: res.datos, error: cargando ? undefined : res.error, cargando, recargar };
}

/**
 * Escritura idempotente: la misma clave se reutiliza mientras el usuario reintenta la misma operación
 * (por ejemplo, tras un corte de red) y se renueva cuando el servidor da una respuesta definitiva.
 */
export function useOperacion<T>() {
  const clave = useRef<string | null>(null);
  const [estado, setEstado] = useState<{ enviando: boolean; resultado?: T; error?: ApiError }>({ enviando: false });
  const ejecutar = useCallback(async (ruta: string, cuerpo: Record<string, unknown>) => {
    clave.current ??= crypto.randomUUID();
    setEstado({ enviando: true });
    try {
      const resultado = await api<T>(ruta, { ...cuerpo, clave_idempotencia: clave.current });
      clave.current = null;
      setEstado({ enviando: false, resultado });
      return resultado;
    } catch (e) {
      const error = e as ApiError;
      if (error.status !== 0) clave.current = null; // Respuesta definitiva: un nuevo intento es otra operación.
      setEstado({ enviando: false, error });
      return undefined;
    }
  }, []);
  const limpiar = useCallback(() => { clave.current = null; setEstado({ enviando: false }); }, []);
  return { ...estado, ejecutar, limpiar };
}

const COP = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 2 });
const NUM = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 4 });
// Solo presentación: Intl recibe la cadena decimal tal como llega del servidor.
type Decimal = string | number | null | undefined;
export const cop = (v: Decimal) => v === null || v === undefined || v === "" ? "—"
  : COP.format(v as unknown as number);
export const numero = (v: Decimal) => v === null || v === undefined || v === "" ? "—" : NUM.format(v as unknown as number);
export const fecha = (v: string | null | undefined) => v ? new Date(v).toLocaleString("es-CO") : "—";
/** Conversión para gráficos (solo visual, nunca para decisiones). */
export const valor = (v: Decimal) => v === null || v === undefined || v === "" ? 0 : Number(v);

/** Lee un archivo del navegador como soporte { nombre_archivo, tipo_mime, contenido_base64 }. */
export async function soporte(archivo: File) {
  const tipos = ["application/pdf", "image/png", "image/jpeg", "application/xml"];
  const tipo = archivo.type === "text/xml" ? "application/xml" : archivo.type;
  if (!tipos.includes(tipo)) throw new ApiError(422, "SOPORTE_INVALIDO", "Solo PDF, PNG, JPEG o XML.");
  if (archivo.size > 2 * 1024 * 1024) throw new ApiError(422, "SOPORTE_INVALIDO", "El soporte supera 2 MB.");
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { nombre_archivo: archivo.name.slice(0, 200), tipo_mime: tipo, contenido_base64: btoa(binario) };
}
