import type { Metadata } from "next";
import Sidebar from "@/components/Sidebar";
import "./globals.css";

export const metadata: Metadata = {
  title: "Escudo Reconstrucción",
  description: "Control previo. Impacto real.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans lg:flex-row">
        <Sidebar />
        <main className="min-w-0 flex-1 px-4 py-5 sm:px-8 sm:py-6">{children}</main>
      </body>
    </html>
  );
}
