# Guía para el jurado · ESCUDO Reconstrucción

Todo lo que se ve en la plataforma son **datos de demostración**. No hay proveedores, NIT, facturas ni pagos reales;
los pagos son **simulados** y no mueven dinero.

## 1. Acceso

1. Abra el enlace compartido del despliegue. Lo envía el equipo por mensaje privado: es un Shareable Link de Vercel
   y la protección del despliegue sigue activa.
2. En **Ingresar**, pegue la credencial **AUDITOR** que recibió por el mismo canal. Ese rol puede ver todo y no
   puede modificar nada.
3. La sesión dura 1 hora. Si expira, vuelva a ingresar con la misma credencial.

> Las credenciales no están en el repositorio ni en este documento.

## 2. Recorrido sugerido (5 minutos)

| Paso | Pantalla | Qué mirar |
|---|---|---|
| 1 | **Centro de Control** | Presupuesto, asignado, pagado y saldo. La tarjeta *Impacto monetario de los controles* muestra el recorrido del gasto, que no se suma entre etapas, y lo observado, retenido y bloqueado. Lo bloqueado **no** se presenta como ahorro: solo cuenta como ahorro lo que tiene evidencia, y cada partida trae su identificador. |
| 2 | **Rubros y Presupuesto** | Conciliación del presupuesto y uso de cada tope. Una redistribución se simula antes de confirmarla y debe sumar 100 %. |
| 3 | **Proveedores** | Perfil de cada proveedor: validado, nuevo, sin historial, atípico o inhabilitado. Un proveedor nuevo no queda excluido: empieza con cupo reducido. |
| 4 | **Solicitudes y Asignaciones** | Decisión del motor por solicitud: elegible, revisión o bloqueo, con sus motivos. |
| 5 | **Facturas, Recibidos y Pagos → Pagos** | *Puerta de pago*. El servidor revisa siete condiciones y la pantalla muestra cuál falla y por qué (captura: `capturas/puerta_pago_bloqueada.png`). |
| 6 | **Alertas y Revisión** | Las alertas estadísticas piden revisión humana. **No son prueba de fraude.** |
| 7 | **Impacto Territorial** | Mapa con la capa DANE (IPM) y gráfica de equidad. Los grupos con muestra pequeña llevan una trama y la marca ⚠. Es una lectura descriptiva, no una prueba de discriminación. |
| 8 | **Auditoría y Gobernanza** | Bitácora de cada operación: quién, cuándo y con qué justificación. |
| 9 | **Demo para el video** | Los modelos con datos públicos: precio de referencia, proveedor atípico y evidencia insuficiente. |

Capturas reales de esta versión: [capturas/](capturas/).

## 3. Pitch (≈ 2 minutos)

**Problema.** Cuando llega una emergencia, el dinero tiene que moverse en días. Justo entonces se relajan los
controles y aparecen sobreprecios, facturas duplicadas y pagos por entregas que nunca llegaron. Casi siempre se
descubre meses después, en la auditoría, cuando el dinero ya salió.

**Propuesta.** ESCUDO pone los controles **antes** del pago, no después:

- **Presupuesto.** Rubros con topes que suman 100 % y cambios con justificación.
- **Precios.** Cada solicitud se compara con más de mil compras públicas comparables.
- **Proveedores.** Validados, con cupo que crece con la ejecución verificada; los nuevos no quedan excluidos.
- **Pagos.** Solo se habilitan si hay factura validada, recibido validado, financiación y saldo, y la pantalla dice
  qué condición falta.

**Diferencial.**

- Todo lo decide el servidor con aritmética decimal y queda auditado.
- La analítica (ClickHouse) mide impacto y equidad territorial sin presentar alertas como fraude ni bloqueos como
  ahorro: solo cuenta como ahorro lo que tiene evidencia.

**Cierre.** «Controles primero, evidencia siempre.»

## 4. Historia para contar (storytelling)

Una gobernación pide 450 colchonetas para un albergue después de una inundación:

1. El precio ofertado está muy por encima de las compras comparables, así que la solicitud **va a revisión humana**
   en lugar de pagarse a ciegas.
2. El proveedor alterno es nuevo en la zona: no se excluye; recibe un cupo inicial menor.
3. Llega la factura. ESCUDO lee el XML, compara cantidades y precios con lo asignado y detecta que el mismo documento
   ya se había presentado por otro actor.
4. En la puerta de pago, el monto pedido supera lo recibido y validado. El pago se detiene y la pantalla muestra el
   motivo exacto.
5. En el Centro de Control, el auditor ve cuánto se detuvo, cuánto sigue en revisión y cuánto ahorro tiene
   evidencia, sin mezclar una cifra con otra.

## 5. Video y redes

El guion de 60–90 s y las publicaciones para LinkedIn y X están en [difusion.md](difusion.md). Las imágenes para el
video están en [video/](video/).

Antes de grabar:

- usar solo el rol AUDITOR o COORDINADOR del escenario demo;
- ocultar la barra de direcciones;
- mostrar el rótulo «datos de demostración» en cada cifra.
