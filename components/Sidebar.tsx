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
      { href: "/demo", label: "Demo para el video", icono: "🎬" },
    ],
  },
];

export default function Sidebar() {
  const ruta = usePathname();
  return (
    <aside className="w-64 shrink-0 bg-institucional text-white min-h-screen px-4 py-6">
      <div className="mb-8 px-2">
        <p className="text-lg font-bold tracking-tight">🛡️ ESCUDO</p>
        <p className="text-lg font-bold tracking-tight -mt-1">RECONSTRUCCIÓN</p>
        <p className="text-xs text-white/70 mt-1">Control preventivo de recursos</p>
      </div>
      {SECCIONES.map((s) => (
        <nav key={s.titulo} className="mb-6">
          <p className="px-2 mb-2 text-[11px] uppercase tracking-wider text-white/60">{s.titulo}</p>
          <ul className="space-y-0.5">
            {s.items.map((it) => {
              const activo = ruta === it.href;
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors ${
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
