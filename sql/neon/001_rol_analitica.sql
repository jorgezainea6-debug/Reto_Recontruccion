-- Rol de SOLO LECTURA para la analítica de Persona 2 (scripts.consumir_outbox → indicadores de cobertura, equidad
-- e impacto monetario). Lo aplica Persona 1 en Neon (SQL Editor, como el dueño del esquema escudo).
-- PLANTILLA: reemplaza <CONTRASEÑA> (Neon exige contraseñas fuertes; usar 32+ caracteres aleatorios) y, si tu base
-- no se llama neondb, el nombre en GRANT CONNECT. La contraseña se entrega por privado, nunca en el repositorio.
--
-- Mínimo privilegio (Ley 1581): solo las 14 tablas/vistas que lee escudo/integracion/indicadores.py.
-- SIN acceso a usuarios (nombres, correos), documentos (archivos), auditoria (justificaciones), outbox (usuario_id),
-- operaciones ni movimientos. Si una migración futura agrega algo que la analítica necesite, se otorga a mano.
-- Probado en local (2026-12-13) sobre las migraciones 001–006: lectura OK, escritura y tablas no listadas → denegado.

CREATE ROLE escudo_analitica LOGIN PASSWORD '<CONTRASEÑA>';
ALTER ROLE escudo_analitica SET default_transaction_read_only = on;   -- defensa adicional: sesiones de solo lectura
ALTER ROLE escudo_analitica SET statement_timeout = '60s';

GRANT CONNECT ON DATABASE neondb TO escudo_analitica;
GRANT USAGE ON SCHEMA escudo TO escudo_analitica;
GRANT SELECT ON
    escudo.necesidades, escudo.asignaciones, escudo.solicitudes, escudo.recibidos, escudo.facturas, escudo.pagos,
    escudo.alertas, escudo.intentos_bloqueados, escudo.proveedores, escudo.proveedor_emergencia,
    escudo.municipios, escudo.productos, escudo.rubros, escudo.v_presupuesto_rubros
TO escudo_analitica;

-- Comprobación (debe listar exactamente las 14 relaciones con privilegio SELECT):
SELECT table_name, privilege_type FROM information_schema.role_table_grants
WHERE grantee = 'escudo_analitica' ORDER BY table_name;

-- Para revertir:
--   REVOKE ALL ON ALL TABLES IN SCHEMA escudo FROM escudo_analitica;
--   REVOKE USAGE ON SCHEMA escudo FROM escudo_analitica;
--   REVOKE CONNECT ON DATABASE neondb FROM escudo_analitica;
--   DROP ROLE escudo_analitica;
