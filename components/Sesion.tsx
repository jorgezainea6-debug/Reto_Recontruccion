"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type Emergencia, type Rol, type Usuario } from "@/lib/escudo";

type Estado = {
  usuario?: Usuario; emergencia?: Emergencia; emergencias: Emergencia[]; cargando: boolean; error?: ApiError;
  elegirEmergencia: (id: string) => void; recargarSesion: () => void; cerrarSesion: () => Promise<void>;
  puede: (...roles: Rol[]) => boolean;
};
const Contexto = createContext<Estado | null>(null);
const LIBRES = ["/ingresar", "/laboratorio", "/demo"];

/** Sesión del usuario (cookie HttpOnly) y emergencia de trabajo. La autorización real ocurre en el servidor. */
export function Sesion({ children }: { children: ReactNode }) {
  const ruta = usePathname();
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [estado, setEstado] = useState<{ usuario?: Usuario; emergencias: Emergencia[]; cargando: boolean; error?: ApiError }>(
    { emergencias: [], cargando: true });
  // Solo cliente: el menú de emergencias se muestra después de cargar la sesión, así que no afecta la hidratación.
  const [elegida, setElegida] = useState<string | undefined>(() =>
    typeof window === "undefined" ? undefined : localStorage.getItem("escudo.emergencia") ?? undefined);

  useEffect(() => {
    let vigente = true;
    (async () => {
      try {
        const usuario = await api<Usuario>("/sesion");
        const emergencias = await api<Emergencia[]>("/emergencias?limite=100");
        if (vigente) setEstado({ usuario, emergencias, cargando: false });
      } catch (e) {
        if (!vigente) return;
        setEstado({ emergencias: [], cargando: false, error: e as ApiError });
      }
    })();
    return () => { vigente = false; };
  }, [version]);

  useEffect(() => {
    if (!estado.cargando && !estado.usuario && !LIBRES.includes(ruta)) router.replace("/ingresar");
  }, [estado.cargando, estado.usuario, ruta, router]);

  const emergencia = estado.emergencias.find(e => e.id === elegida) ?? estado.emergencias[0];

  const elegirEmergencia = useCallback((id: string) => { localStorage.setItem("escudo.emergencia", id); setElegida(id); }, []);
  const recargarSesion = useCallback(() => setVersion(v => v + 1), []);
  const cerrarSesion = useCallback(async () => {
    await fetch("/api/sesion", { method: "DELETE", credentials: "same-origin" }).catch(() => undefined);
    setEstado({ emergencias: [], cargando: false });
    router.replace("/ingresar");
  }, [router]);
  const puede = useCallback((...roles: Rol[]) => Boolean(estado.usuario && roles.includes(estado.usuario.rol)), [estado.usuario]);

  return (
    <Contexto.Provider value={{ ...estado, emergencia, elegirEmergencia, recargarSesion, cerrarSesion, puede }}>
      {children}
    </Contexto.Provider>
  );
}

export function useSesion() {
  const c = useContext(Contexto);
  if (!c) throw Error("useSesion fuera de <Sesion>");
  return c;
}

/** Contenido que exige sesión y emergencia seleccionada. */
export function ConSesion({ children, roles }: { children: (s: { emergencia: Emergencia; usuario: Usuario }) => ReactNode; roles?: Rol[] }) {
  const s = useSesion();
  if (s.cargando) return <p className="text-sm text-texto-3">Cargando sesión…</p>;
  if (!s.usuario) return <p className="text-sm text-texto-2">Inicia sesión para continuar.</p>;
  if (roles && !roles.includes(s.usuario.rol))
    return <p className="rounded-lg border border-borde bg-superficie-2 px-4 py-3 text-sm text-texto-2">Esta vista no está disponible para el rol {s.usuario.rol}.</p>;
  if (!s.emergencia) return <p className="text-sm text-texto-2">No hay emergencias demo visibles para este usuario.</p>;
  return <>{children({ emergencia: s.emergencia, usuario: s.usuario })}</>;
}
