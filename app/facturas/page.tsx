import { EnConstruccion, Encabezado } from "@/components/ui";

export default function Facturas() {
  return (
    <>
      <Encabezado titulo="Facturas y Recibidos" subtitulo="Conciliación factura ↔ asignación ↔ recibido antes del pago" />
      <EnConstruccion responsable="Persona 1" pendientes={[
        "Carga de PDF/XML/imagen + hash SHA-256 (duplicados por contenido)",
        "Registro de CUFE (UNIQUE en BD ⇒ duplicados por CUFE)",
        "Constancia de recibido y comparación cantidad facturada vs. recibida",
        "Habilitar / bloquear pago simulado",
        "Nota Vercel: el cuerpo de una petición a la función tiene límite (~4,5 MB); guardar archivos en Vercel Blob o calcular el hash en el navegador",
      ]} />
    </>
  );
}
