# Protección de datos personales — ESCUDO RECONSTRUCCIÓN

Marco: **Ley 1581 de 2012** (protección de datos personales) y Decreto 1377 de 2013, compilado en el Decreto 1074
de 2015. Para la información contractual pública aplica la **Ley 1712 de 2014** (transparencia).

Este documento describe lo que la plataforma **hace hoy** y lo que falta para producción. Cada medida indica dónde
está en el código. La demo usa datos sintéticos (`es_demo`) y no trata datos personales reales de beneficiarios.

## 1. Qué datos personales existen y para qué

| Dato | Dónde | Titular | Finalidad | Base |
|---|---|---|---|---|
| Nombre, correo y rol de usuarios de la plataforma | PostgreSQL `escudo.usuarios` (backend) | Funcionarios y actores | Autenticación, control de acceso y control dual | Relación con la entidad; autorización al crear la cuenta |
| NIT y razón social del proveedor | `escudo.proveedores`; históricos SECOP/TVEC | Proveedor (persona jurídica o, si es persona natural, su cédula) | Validar existencia, cupo y riesgo del proveedor | Información pública de contratación (Ley 1712) y finalidad de control fiscal |
| Facturas y constancias de recibido (archivos) | `escudo.documentos` (bytea) | Proveedor y receptor | Soporte de pago y verificación de duplicados | Ejecución del contrato |
| Huella de usuario en eventos | ClickHouse `processed_eventos_outbox.usuario_huella` | Usuarios | Analítica de tiempos y cargas sin identificar a la persona | Seudonimización |

**No se recolectan** datos de beneficiarios o damnificados: las necesidades se registran por municipio, producto y
cantidad, sin personas.

## 2. Principios aplicados

### Necesidad y minimización

- **Datos públicos con personas naturales.** El SECOP publica nombre, documento, género, nacionalidad y domicilio de
  representantes legales, supervisores y ordenadores del gasto. Ningún modelo los necesita y **no se replican**:
  - `escudo/datos/privacidad.py` los quita en cualquier nivel del registro antes de cargar la capa `raw_*` de
    ClickHouse;
  - `scripts/ingenieria_datos.py` ya no genera `doc_representante`;
  - las descargas de Cali (`scripts/descargar_cali.py`) y de datos abiertos excluyen contacto, banca y representantes
    desde el origen;
  - prueba: `tests/test_privacidad.py`.
- **Eventos del backend.** `scripts/consumir_outbox` copia `raw_eventos_outbox` a `processed_eventos_outbox`:
  - quita justificaciones, soportes, credenciales y contacto;
  - reemplaza `usuario_id` por una huella SHA-256 (`escudo/integracion/outbox.py::minimizar`);
  - prueba: `tests/test_outbox.py`.
- **Foto de PostgreSQL para indicadores.** `escudo/integracion/indicadores.py` solo selecciona columnas numéricas y de
  estado, nunca `justificacion`, soportes ni `usuario_id`. De `intentos_bloqueados` extrae únicamente montos, motivos y
  huellas de documento.
- **Proveedores en tablas publicadas.** `data/referencia/proveedores_evaluados.csv` usa `huella_nit` en vez del NIT.
  Los ejemplos de la demo (`/evaluar/proveedor-ejemplo/{nivel}`) son anonimizados, con montos redondeados.

### Finalidad

Los modelos producen **señales de control** (AVISO o REVISION) y nunca bloquean. Un bloqueo solo lo producen reglas
explícitas del motor: cupo, saldo, duplicado o pago sin recibido. La falta de historial **no** se trata como fraude:
el proveedor nuevo recibe un cupo inicial reducido que crece con entregas validadas (adenda §2).

### Seguridad

| Medida | Implementación |
|---|---|
| Control de acceso por rol | COORDINADOR, ACTOR, REVISOR y AUDITOR (backend `services/base.ts`). AUDITOR es de solo lectura: escribir devuelve 403 (criterio 20). |
| Control dual | Quien registra una factura o recibido no puede validarlo (criterio 13). |
| Sesión | Cookie firmada con HMAC y comparación en tiempo constante (`session.ts`), secreto en `SESSION_SECRET`. |
| Integridad de documentos | SHA-256 del archivo con `UNIQUE (hash_sha256)`: el mismo archivo no se registra dos veces. El duplicado responde 409 **sin revelar** la factura original. |
| Archivos | Solo PDF, XML o imagen hasta 2 MB, con verificación de firma de archivo. El extractor rechaza XML con `DOCTYPE`/`ENTITY` (XXE). La auditoría y los eventos guardan metadatos (nombre, tipo, tamaño y hash), nunca bytes. |
| Cifrado en tránsito | TLS en Vercel, Neon y ClickHouse Cloud (`CLICKHOUSE_SECURE=true`). |
| Cifrado en reposo | Lo proveen Neon y ClickHouse Cloud a nivel de disco. |
| Secretos | Solo en `.env`, `.env.local` o variables de Vercel. Se revisan antes de cada commit (`git grep` de patrones de llaves). |
| Separación público/privado | `/api/py/*` solo expone resultados agregados o seudonimizados. Los datos transaccionales solo pasan por el backend con sesión. |

### Auditoría y trazabilidad

- Cada escritura del backend deja un registro en `escudo.auditoria` con usuario, acción, valor anterior, valor nuevo y
  justificación.
- Cada alerta y cada bloqueo guarda su evidencia (`alertas.evidencia`, `intentos_bloqueados.resultado`).
- Cada ahorro reportado tiene una fila en `results_ahorro_evidencia` con los IDs que lo sustentan.

### Calidad y veracidad

- El extractor de facturas entrega una **confianza por campo**; los campos con menos de 0,8 requieren corrección
  manual.
- La validación DIAN es **simulada** y se declara así (`validacion_dian.oficial = false`).

## 3. Retención

| Dato | Retención propuesta | Motivo |
|---|---|---|
| Transacciones, auditoría, facturas y recibidos | Igual que el archivo contable y contractual de la entidad (mínimo 10 años, Código de Comercio art. 60 por analogía) | Control fiscal posterior |
| Usuarios inactivos | Desactivar al terminar la emergencia; borrar o anonimizar tras el plazo de auditoría | Necesidad |
| `raw_eventos_outbox` (payload con huellas, sin `usuario_id`) | 90 días (TTL opcional), luego basta `processed_eventos_outbox` | Minimización |
| Datos de demostración | Se borran al cerrar la demo (`es_demo`) | No son reales |

## 4. Derechos de los titulares

Para consultar, actualizar, rectificar o suprimir datos, la entidad que opere la plataforma debe publicar su política
de tratamiento con el canal de atención y los tiempos de la ley: 10 días hábiles para consultas y 15 para reclamos.
La supresión de datos personales **no** borra registros contables ni de auditoría: se seudonimiza al titular.

## 5. Pendiente para producción

1. ~~Minimizar en origen el sink del backend~~ **Hecho** (P2-08, 2026-12-13). `src/server/sync/sinks.ts` reemplaza
   cada identificador de usuario por una huella HMAC-SHA256 con la sal secreta `EVENTOS_SAL_USUARIOS`; sin sal, no
   envía eventos. Verificado: ningún `usuario_id` en claro en `raw_eventos_outbox` ni en `processed_eventos_outbox`.
   La sal es un secreto: en Vercel y en `.env.local`, nunca en el repositorio.
2. **Guardar los soportes fuera de la base.**
   - Hoy los archivos están en `documentos.bytea`, lo cual sirve para la demo.
   - Para producción conviene almacenamiento privado de objetos con URL firmada de corta duración y cifrado del lado
     del servidor.
3. **Formalizar el tratamiento.** Política de tratamiento, aviso de privacidad y autorización de los usuarios al crear
   la cuenta.
4. **Registrar la base.** Inscribir la base en el Registro Nacional de Bases de Datos de la SIC si el operador está
   obligado.
5. ~~Separar roles en ClickHouse~~ **Hecho** (2026-12-13). Hay tres usuarios con permisos mínimos y
   `escudo_lectura` recibe `ACCESS_DENIED` sobre `raw_eventos_outbox`. Detalle en [clickhouse.md](clickhouse.md) y
   [003_usuarios.sql](../sql/clickhouse/003_usuarios.sql).
