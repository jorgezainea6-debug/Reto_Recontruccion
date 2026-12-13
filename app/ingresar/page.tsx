"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useSesion } from "@/components/Sesion";
import { Boton, ErrorApi, entrada } from "@/components/Operacion";
import { Encabezado, Tarjeta } from "@/components/ui";
import { api, ApiError, type Usuario } from "@/lib/escudo";

/** Ingreso demo: la credencial la entrega el coordinador del equipo; nunca se guarda en el navegador. */
export default function Ingresar() {
  const router = useRouter();
  const { recargarSesion, usuario } = useSesion();
  const [error, setError] = useState<ApiError>();
  const [enviando, setEnviando] = useState(false);

  async function ingresar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const credencial = String(new FormData(e.currentTarget).get("credencial") ?? "");
    setEnviando(true); setError(undefined);
    try {
      await api<Usuario>("/sesion", { credencial });
      recargarSesion();
      router.replace("/");
    } catch (err) { setError(err as ApiError); } finally { setEnviando(false); }
  }

  return (
    <div className="mx-auto max-w-lg">
      <Encabezado titulo="Ingresar" subtitulo="Acceso de demostración con cuatro roles: actor, coordinador, revisor y auditor" />
      {usuario && <p className="mb-4 text-sm text-texto-2">Ya tienes una sesión como <b>{usuario.rol}</b>.</p>}
      <Tarjeta>
        <form onSubmit={ingresar} className="space-y-4">
          <label className="block text-sm font-medium">Credencial demo
            <input name="credencial" type="password" autoComplete="off" required maxLength={256} className={entrada} />
          </label>
          <ErrorApi error={error} />
          <Boton type="submit" enviando={enviando}>Ingresar</Boton>
          <p className="text-xs text-texto-3">La sesión usa una cookie HttpOnly firmada que vence en una hora. Los datos de la plataforma son sintéticos.</p>
        </form>
      </Tarjeta>
    </div>
  );
}
