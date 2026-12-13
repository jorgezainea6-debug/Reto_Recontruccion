# Difusión — video de 60–90 s y publicación en LinkedIn y X

Reglas para todo material público:

- Sin NIT ni nombres de proveedores reales: en pantalla se usan los ejemplos anonimizados de
  `/evaluar/proveedor-ejemplo/{nivel}` y los proveedores `DEMO-*`.
- Montos redondeados.
- Las cifras del flujo se rotulan «datos de demostración».
- Ninguna llave, URL privada ni credencial visible en la grabación. Revisar la barra del navegador y la terminal antes
  de grabar.

## Guion del video (≈ 80 s)

| Tiempo | Pantalla | Voz en off |
|---|---|---|
| 0–8 s | Portada · `docs/video/00_impacto.png` | «En una emergencia el dinero tiene que llegar rápido. Y justo ahí es donde más se pierde.» |
| 8–20 s | Rubros y topes: redistribuir y ver que suma 100 % | «ESCUDO reparte el presupuesto por rubros que suman exactamente el cien por ciento. Cada cambio pide autorización, justificación y queda auditado.» |
| 20–32 s | Asignación de colchonetas a $520.000 → REVISION · `01_precio.png` | «Antes de asignar, comparamos el precio con más de mil compras públicas comparables. Esta colchoneta está 126 % por encima: va a revisión humana, no se paga a ciegas.» |
| 32–42 s | Proveedor atípico → REVISION · `02_proveedor.png` | «También detectamos proveedores con patrones atípicos en su historial de contratación.» |
| 42–52 s | Proveedor nuevo: cupo reducido que sube con cada entrega | «Pero no excluimos a nadie por ser nuevo. Un proveedor local sin historial empieza con un cupo menor, que crece con cada entrega validada.» |
| 52–66 s | Factura XML → campos con confianza → duplicado bloqueado → pago bloqueado por falta de recibido | «Leemos la factura, verificamos el CUFE y bloqueamos duplicados entre actores. Y no se paga lo que no se ha recibido.» |
| 66–78 s | Tablero de impacto: embudo, retenido, bloqueado y ahorro con evidencia | «Cada peso bloqueado o ahorrado tiene su evidencia. Si no podemos demostrarlo, no lo contamos como ahorro.» |
| 78–85 s | Logo y repositorio | «ESCUDO Reconstrucción: controles primero, evidencia siempre.» |

**Cifras que se pueden decir en voz alta**, todas de [impacto.md](impacto.md) y de datos públicos:

- más de 21.000 contratos de emergencia analizados;
- más de 41.000 compras de la Tienda Virtual del Estado;
- 1.247 referencias de precio;
- en Cali, 503 compras evaluadas, de las cuales 27 irían a revisión.

## Publicación para LinkedIn

> **¿Y si los controles llegaran antes que el pago y no después?** 🛡️
>
> En el reto GovTech construimos **ESCUDO Reconstrucción**, una plataforma de control preventivo para los recursos de
> emergencias y reconstrucción en Colombia.
>
> ✅ Presupuesto por rubros que suman exactamente 100 %, con cada cambio autorizado, justificado y auditado.
> ✅ Precios comparados contra más de 41.000 compras públicas (SECOP y Tienda Virtual del Estado) antes de asignar.
> ✅ Proveedores con patrones atípicos van a revisión humana. Los modelos **avisan, no castigan**.
> ✅ Los proveedores locales nuevos no quedan por fuera: empiezan con un cupo menor que crece con cada entrega validada.
> ✅ Facturas leídas y verificadas (CUFE, NIT, totales y duplicados entre actores), y **no se paga lo que no se ha
> recibido**.
> ✅ Ahorro reportado **solo con evidencia**: cada peso tiene su registro y su trazabilidad.
>
> Stack: Next.js + PostgreSQL para lo transaccional, FastAPI + scikit-learn para los modelos y ClickHouse para la
> analítica, todo desplegado en Vercel. Datos abiertos de datos.gov.co y del DANE. Protección de datos según la Ley
> 1581: minimización y seudonimización desde el diseño.
>
> Gracias a mi equipo 🙌 [mencionar a los integrantes]
>
> #GovTech #DatosAbiertos #Colombia #Transparencia #CienciaDeDatos #ComprasPúblicas

## Publicación para X (máx. 280 caracteres)

> Construimos ESCUDO Reconstrucción 🛡️: control preventivo para recursos de emergencias en Colombia. Precios contra
> 41.000+ compras públicas, proveedores atípicos a revisión, facturas verificadas y cero pagos sin recibido. Ahorro
> solo con evidencia. #GovTech #DatosAbiertos

(≈ 270 caracteres. Verificar el conteo en la app antes de publicar, porque los emojis cuentan doble.)
