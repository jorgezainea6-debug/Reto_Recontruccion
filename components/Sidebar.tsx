"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSesion } from "@/components/Sesion";
import type { Rol } from "@/lib/escudo";

// roles: quién ve el enlace. Es solo navegación: cada endpoint vuelve a autorizar en el servidor.
const TODOS: Rol[] = ["ACTOR", "COORDINADOR", "REVISOR", "AUDITOR"];
const GESTION: Rol[] = ["COORDINADOR", "REVISOR", "AUDITOR"];

const SECCIONES: { titulo: string; items: { href: string; label: string; icono: string; roles: Rol[] }[] }[] = [
  {
    titulo: "Operación",
    items: [
      { href: "/", label: "Centro de Control", icono: "📊", roles: TODOS },
      { href: "/actores", label: "Actores y Financiación", icono: "🤝", roles: ["ACTOR", "COORDINADOR", "AUDITOR"] },
      { href: "/rubros", label: "Rubros y Presupuesto", icono: "💰", roles: TODOS },
      { href: "/proveedores", label: "Proveedores", icono: "🏢", roles: TODOS },
      { href: "/asignaciones", label: "Solicitudes y Asignaciones", icono: "📝", roles: TODOS },
      { href: "/facturas", label: "Facturas, Recibidos y Pagos", icono: "🧾", roles: TODOS },
      { href: "/revisiones", label: "Alertas y Revisión", icono: "🚦", roles: TODOS },
    ],
  },
  {
    titulo: "Análisis y Gobernanza",
    items: [
      { href: "/laboratorio", label: "Laboratorio de Inteligencia", icono: "🔬", roles: TODOS },
      { href: "/territorial", label: "Impacto Territorial", icono: "🗺️", roles: TODOS },
      { href: "/auditoria", label: "Auditoría y Gobernanza", icono: "🔍", roles: GESTION },
      { href: "/demo", label: "Demo para el video", icono: "🎬", roles: TODOS },
    ],
  },
];

export default function Sidebar() {
  const ruta = usePathname();
  const { usuario, emergencia, emergencias, elegirEmergencia, cerrarSesion } = useSesion();
  return (
    <aside className="w-full shrink-0 bg-institucional px-3 py-4 text-white lg:min-h-screen lg:w-64 lg:px-4 lg:py-6">
      <div className="mb-4 px-2 lg:mb-8">
        <p className="text-base font-bold tracking-tight sm:text-lg"><span aria-hidden>🛡️</span> ESCUDO RECONSTRUCCIÓN</p>
        <p className="mt-1 text-xs text-white/70">Control previo. Impacto real.</p>
      </div>
      <div className="mb-4 rounded-md bg-white/10 px-2 py-2 text-xs lg:mb-6">
        {usuario ? (<>
          <p className="font-semibold">{usuario.rol}{usuario.actor ? ` · ${usuario.actor}` : ""}</p>
          {emergencias.length > 1 ? (
            <select aria-label="Emergencia" value={emergencia?.id} onChange={(e) => elegirEmergencia(e.target.value)}
                    className="mt-1 w-full rounded bg-white px-1 py-0.5 text-institucional">
              {emergencias.map((e) => <option key={e.id} value={e.id}>{e.codigo}</option>)}
            </select>
          ) : <p className="mt-0.5 text-white/80">{emergencia?.codigo ?? "Sin emergencia"}</p>}
          <button onClick={cerrarSesion} className="mt-2 underline hover:no-underline">Cerrar sesión</button>
        </>) : <Link href="/ingresar" className="font-semibold underline">Ingresar</Link>}
      </div>
      {SECCIONES.map((s) => (
        <nav key={s.titulo} aria-label={s.titulo} className="mb-2 lg:mb-6">
          <p className="mb-2 hidden px-2 text-[11px] uppercase tracking-wider text-white/60 lg:block">{s.titulo}</p>
          <ul className="flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-0.5">
            {s.items.filter((it) => !usuario || it.roles.includes(usuario.rol)).map((it) => {
              const activo = ruta === it.href;
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    aria-current={activo ? "page" : undefined}
                    className={`flex w-max items-center gap-2 whitespace-nowrap rounded-md px-2 py-1.5 text-sm transition-colors lg:w-full ${
                      activo ? "bg-white text-institucional font-semibold" : "text-white/90 hover:bg-white/10"
                    }`}
                  >
                    <span aria-hidden>{it.icono}</span>
                    {it.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ))}
    </aside>
  );
}
