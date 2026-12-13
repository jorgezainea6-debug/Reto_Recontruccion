"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SECCIONES = [
  {
    titulo: "Operación",
    items: [
      { href: "/", label: "Centro de Control", icono: "📊" },
      { href: "/actores", label: "Actores y Financiación", icono: "🤝" },
      { href: "/rubros", label: "Rubros y Presupuesto", icono: "💰" },
      { href: "/proveedores", label: "Proveedores", icono: "🏢" },
      { href: "/asignaciones", label: "Asignaciones", icono: "📝" },
      { href: "/facturas", label: "Facturas y Recibidos", icono: "🧾" },
    ],
  },
  {
    titulo: "Análisis y Gobernanza",
    items: [
      { href: "/laboratorio", label: "Laboratorio de Inteligencia", icono: "🔬" },
      { href: "/territorial", label: "Impacto Territorial", icono: "🗺️" },
      { href: "/auditoria", label: "Auditoría y Gobernanza", icono: "🔍" },
    ],
  },
];

export default function Sidebar() {
  const ruta = usePathname();
  return (
    <aside className="w-full shrink-0 bg-institucional px-3 py-4 text-white lg:min-h-screen lg:w-64 lg:px-4 lg:py-6">
      <div className="mb-4 px-2 lg:mb-8">
        <p className="text-base font-bold tracking-tight sm:text-lg">🛡️ ESCUDO RECONSTRUCCIÓN</p>
        <p className="mt-1 text-xs text-white/70">Control previo. Impacto real.</p>
      </div>
      {SECCIONES.map((s) => (
        <nav key={s.titulo} aria-label={s.titulo} className="mb-2 lg:mb-6">
          <p className="mb-2 hidden px-2 text-[11px] uppercase tracking-wider text-white/60 lg:block">{s.titulo}</p>
          <ul className="flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-0.5">
            {s.items.map((it) => {
              const activo = ruta === it.href;
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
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
