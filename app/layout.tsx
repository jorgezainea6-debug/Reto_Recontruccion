import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Sesion } from "@/components/Sesion";
import Sidebar from "@/components/Sidebar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Escudo Reconstrucción",
  description: "Control preventivo de recursos para emergencias y reconstrucción",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans lg:flex-row">
        <a href="#contenido" className="saltar-contenido">Saltar al contenido</a>
        <Sesion>
          <Sidebar />
          <main id="contenido" tabIndex={-1} className="min-w-0 flex-1 px-4 py-5 sm:px-8 sm:py-6">{children}</main>
        </Sesion>
      </body>
    </html>
  );
}
