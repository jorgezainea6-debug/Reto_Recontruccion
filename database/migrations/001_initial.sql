-- El migrador ya validó el destino y abrió una transacción con bloqueo exclusivo.
SET LOCAL search_path = escudo, pg_temp;

CREATE TABLE emergencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  nombre text NOT NULL,
  tipo text NOT NULL,
  descripcion text NOT NULL,
  fecha_inicio date NOT NULL,
  estado text NOT NULL CHECK (estado IN ('ACTIVA','CERRADA')),
  es_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE actores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nit text NOT NULL UNIQUE CHECK (btrim(nit) <> ''),
  nombre text NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('PUBLICO','PRIVADO','ONG','COOPERACION')),
  departamento text NOT NULL,
  municipio text NOT NULL,
  estado text NOT NULL CHECK (estado IN ('ACTIVO','INACTIVO')),
  es_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES actores,
  nombre text NOT NULL,
  correo text NOT NULL UNIQUE,
  rol text NOT NULL CHECK (rol IN ('COORDINADOR','ACTOR','REVISOR','AUDITOR')),
  activo boolean NOT NULL DEFAULT true,
  es_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE aportes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emergencia_id uuid NOT NULL REFERENCES emergencias,
  actor_id uuid NOT NULL REFERENCES actores,
  monto numeric(20,2) NOT NULL CHECK (monto > 0 AND monto <> 'NaN'),
  moneda text NOT NULL DEFAULT 'COP' CHECK (moneda = 'COP'),
  estado text NOT NULL CHECK (estado IN ('PROMETIDO','VERIFICADO','HABILITADO','RETIRADO','RECHAZADO')),
  fuente text NOT NULL,
  referencia_soporte text NOT NULL,
  restricciones_financiacion jsonb NOT NULL DEFAULT '{}',
  fecha date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (emergencia_id, actor_id, id)
);
CREATE INDEX aportes_habilitados ON aportes (emergencia_id, actor_id) WHERE estado = 'HABILITADO';

CREATE TABLE rubros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emergencia_id uuid NOT NULL REFERENCES emergencias,
  codigo text NOT NULL,
  nombre text NOT NULL,
  porcentaje_maximo numeric(7,4) NOT NULL CHECK (porcentaje_maximo BETWEEN 0 AND 100),
  piso_minimo numeric(20,2) NOT NULL DEFAULT 0 CHECK (piso_minimo >= 0 AND piso_minimo <> 'NaN'),
  es_reserva boolean NOT NULL DEFAULT false,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (emergencia_id, codigo),
  UNIQUE (emergencia_id, id)
);

CREATE TABLE movimientos_presupuestales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emergencia_id uuid NOT NULL REFERENCES emergencias,
  actor_id uuid REFERENCES actores,
  aporte_id uuid,
  rubro_id uuid,
  usuario_id uuid NOT NULL REFERENCES usuarios,
  tipo text NOT NULL,
  monto numeric(20,2) NOT NULL CHECK (monto > 0 AND monto <> 'NaN'),
  valor_anterior jsonb,
  valor_nuevo jsonb NOT NULL,
  justificacion text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (aporte_id IS NULL OR actor_id IS NOT NULL),
  FOREIGN KEY (emergencia_id, actor_id, aporte_id) REFERENCES aportes (emergencia_id, actor_id, id),
  FOREIGN KEY (emergencia_id, rubro_id) REFERENCES rubros (emergencia_id, id)
);
CREATE INDEX movimientos_fecha ON movimientos_presupuestales (emergencia_id, created_at);

CREATE TABLE proveedores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nit text NOT NULL UNIQUE CHECK (btrim(nit) <> ''),
  razon_social text NOT NULL,
  fecha_constitucion date NOT NULL,
  codigo_ciiu text,
  actividad_economica text NOT NULL,
  departamento text NOT NULL,
  municipio text NOT NULL,
  tamano text NOT NULL,
  es_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE proveedor_emergencia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proveedor_id uuid NOT NULL REFERENCES proveedores,
  emergencia_id uuid NOT NULL REFERENCES emergencias,
  fecha_inscripcion date NOT NULL,
  estado_validacion text NOT NULL CHECK (estado_validacion IN ('PENDIENTE','VALIDADO','INHABILITADO')),
  existencia_legal boolean NOT NULL,
  rut_validado boolean NOT NULL,
  inhabilidad_confirmada boolean NOT NULL,
  beneficiarios_finales_verificados boolean NOT NULL,
  cupo_autorizado numeric(20,2) NOT NULL CHECK (cupo_autorizado >= 0 AND cupo_autorizado <> 'NaN'),
  evidencia_validacion jsonb NOT NULL,
  origen_validacion text NOT NULL CHECK (origen_validacion IN ('SIMULADA','DOCUMENTAL')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (emergencia_id, proveedor_id),
  CHECK (estado_validacion <> 'VALIDADO' OR
    (existencia_legal AND rut_validado AND beneficiarios_finales_verificados AND NOT inhabilidad_confirmada)),
  CHECK (inhabilidad_confirmada = (estado_validacion = 'INHABILITADO'))
);

CREATE TABLE productos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  nombre text NOT NULL,
  descripcion text NOT NULL,
  unspsc text,
  unidad_medida text NOT NULL,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE municipios (
  codigo_divipola varchar(5) PRIMARY KEY,
  nombre text NOT NULL,
  departamento text NOT NULL,
  poblacion integer CHECK (poblacion >= 0),
  ipm numeric(7,4) CHECK (ipm BETWEEN 0 AND 100),
  fuente text NOT NULL,
  anio_referencia smallint,
  es_demo boolean NOT NULL DEFAULT false,
  CHECK (codigo_divipola ~ '^[0-9]{5}$' OR (es_demo AND codigo_divipola ~ '^D[0-9]{4}$'))
);

CREATE TABLE necesidades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emergencia_id uuid NOT NULL REFERENCES emergencias,
  municipio_id varchar(5) NOT NULL REFERENCES municipios,
  rubro_id uuid NOT NULL,
  producto_id uuid NOT NULL REFERENCES productos,
  periodo_inicio date NOT NULL,
  periodo_fin date NOT NULL CHECK (periodo_fin >= periodo_inicio),
  cantidad_necesaria numeric(18,4) NOT NULL CHECK (cantidad_necesaria > 0 AND cantidad_necesaria <> 'NaN'),
  nivel_afectacion numeric(7,4) NOT NULL CHECK (nivel_afectacion BETWEEN 0 AND 100),
  urgencia smallint NOT NULL CHECK (urgencia BETWEEN 1 AND 5),
  fuente text NOT NULL,
  es_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (emergencia_id, rubro_id) REFERENCES rubros (emergencia_id, id),
  UNIQUE (emergencia_id, municipio_id, rubro_id, producto_id, periodo_inicio, periodo_fin),
  UNIQUE (emergencia_id, municipio_id, rubro_id, producto_id, id)
);

CREATE TABLE solicitudes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  emergencia_id uuid NOT NULL REFERENCES emergencias,
  actor_id uuid NOT NULL REFERENCES actores,
  proveedor_id uuid NOT NULL,
  rubro_id uuid NOT NULL,
  producto_id uuid NOT NULL REFERENCES productos,
  municipio_id varchar(5) NOT NULL REFERENCES municipios,
  necesidad_id uuid,
  usuario_id uuid NOT NULL REFERENCES usuarios,
  cantidad numeric(18,4) NOT NULL CHECK (cantidad > 0 AND cantidad <> 'NaN'),
  precio_unitario numeric(20,4) NOT NULL CHECK (precio_unitario > 0 AND precio_unitario <> 'NaN'),
  monto_total numeric(20,2) NOT NULL CHECK (monto_total > 0 AND monto_total = round(cantidad * precio_unitario, 2)),
  estado text NOT NULL CHECK (estado IN ('PENDIENTE','REVISION','BLOQUEADA','ELEGIBLE','ASIGNADA','RECHAZADA','CANCELADA')),
  justificacion text NOT NULL,
  resultado_evaluacion jsonb NOT NULL DEFAULT '{}',
  clave_idempotencia text NOT NULL CHECK (btrim(clave_idempotencia) <> ''),
  es_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (emergencia_id, clave_idempotencia),
  UNIQUE (emergencia_id, id),
  UNIQUE (emergencia_id, id, proveedor_id),
  FOREIGN KEY (emergencia_id, proveedor_id) REFERENCES proveedor_emergencia (emergencia_id, proveedor_id),
  FOREIGN KEY (emergencia_id, rubro_id) REFERENCES rubros (emergencia_id, id),
  FOREIGN KEY (emergencia_id, municipio_id, rubro_id, producto_id, necesidad_id)
    REFERENCES necesidades (emergencia_id, municipio_id, rubro_id, producto_id, id)
);
CREATE INDEX solicitudes_bandeja ON solicitudes (emergencia_id, estado, created_at);
CREATE INDEX solicitudes_proveedor ON solicitudes (emergencia_id, proveedor_id);
CREATE INDEX solicitudes_necesidad ON solicitudes (necesidad_id);
CREATE INDEX solicitudes_actor ON solicitudes (emergencia_id, actor_id);
CREATE INDEX solicitudes_rubro ON solicitudes (emergencia_id, rubro_id);

-- El estado se comprueba al vincular la solicitud. Revocar una inscripción conserva su historial.
CREATE FUNCTION comprobar_inscripcion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM escudo.proveedor_emergencia
    WHERE emergencia_id = NEW.emergencia_id AND proveedor_id = NEW.proveedor_id
      AND estado_validacion = 'VALIDADO' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inscripción no válida' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER inscripcion_valida BEFORE INSERT OR UPDATE OF emergencia_id, proveedor_id ON solicitudes
  FOR EACH ROW EXECUTE FUNCTION comprobar_inscripcion();

-- Se propagan claves de contexto para que las relaciones sean verificables por FK.
CREATE TABLE asignaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitud_id uuid NOT NULL UNIQUE,
  emergencia_id uuid NOT NULL,
  proveedor_id uuid NOT NULL,
  monto_aprobado numeric(20,2) NOT NULL CHECK (monto_aprobado > 0 AND monto_aprobado <> 'NaN'),
  monto_cancelado numeric(20,2) NOT NULL DEFAULT 0 CHECK (monto_cancelado BETWEEN 0 AND monto_aprobado),
  estado text NOT NULL CHECK (estado IN ('VIGENTE','PARCIALMENTE_CANCELADA','CANCELADA','CERRADA')),
  usuario_aprobador_id uuid NOT NULL REFERENCES usuarios,
  fecha_aprobacion date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (emergencia_id, solicitud_id, proveedor_id) REFERENCES solicitudes (emergencia_id, id, proveedor_id),
  UNIQUE (emergencia_id, solicitud_id, proveedor_id, id),
  CHECK ((estado = 'CANCELADA') = (monto_cancelado = monto_aprobado)),
  CHECK (estado <> 'VIGENTE' OR monto_cancelado = 0),
  CHECK (estado <> 'PARCIALMENTE_CANCELADA' OR monto_cancelado > 0)
);

CREATE TABLE facturas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asignacion_id uuid NOT NULL,
  emergencia_id uuid NOT NULL,
  solicitud_id uuid NOT NULL,
  proveedor_id uuid NOT NULL,
  numero text NOT NULL CHECK (regexp_replace(numero, '[[:space:]-]+', '', 'g') <> ''),
  cufe text UNIQUE CHECK (cufe = upper(btrim(cufe)) AND cufe <> ''),
  hash_sha256 text NOT NULL UNIQUE CHECK (hash_sha256 ~ '^[0-9a-f]{64}$'),
  fecha_factura date NOT NULL,
  cantidad numeric(18,4) NOT NULL CHECK (cantidad > 0 AND cantidad <> 'NaN'),
  precio_unitario numeric(20,4) NOT NULL CHECK (precio_unitario > 0 AND precio_unitario <> 'NaN'),
  monto_total numeric(20,2) NOT NULL CHECK (monto_total > 0 AND monto_total = round(cantidad * precio_unitario, 2)),
  estado text NOT NULL CHECK (estado IN ('PENDIENTE','VALIDADA','RECHAZADA','ANULADA')),
  validacion_dian jsonb NOT NULL,
  referencia_soporte text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (emergencia_id, solicitud_id, proveedor_id, asignacion_id)
    REFERENCES asignaciones (emergencia_id, solicitud_id, proveedor_id, id),
  UNIQUE (asignacion_id, id),
  UNIQUE (emergencia_id, id),
  UNIQUE (solicitud_id, id)
);
CREATE UNIQUE INDEX facturas_numero ON facturas (proveedor_id, upper(regexp_replace(numero, '[[:space:]-]+', '', 'g')));

CREATE TABLE recibidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asignacion_id uuid NOT NULL,
  factura_id uuid NOT NULL,
  numero_constancia text NOT NULL UNIQUE,
  cantidad_recibida numeric(18,4) NOT NULL CHECK (cantidad_recibida > 0 AND cantidad_recibida <> 'NaN'),
  fecha_recibido date NOT NULL,
  usuario_receptor_id uuid NOT NULL REFERENCES usuarios,
  referencia_soporte text NOT NULL,
  estado text NOT NULL CHECK (estado IN ('PENDIENTE','VALIDADO','RECHAZADO')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (asignacion_id, factura_id) REFERENCES facturas (asignacion_id, id)
);
CREATE INDEX recibidos_factura ON recibidos (factura_id, estado);

CREATE TABLE pagos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  factura_id uuid NOT NULL REFERENCES facturas,
  monto numeric(20,2) NOT NULL CHECK (monto > 0 AND monto <> 'NaN'),
  moneda text NOT NULL DEFAULT 'COP' CHECK (moneda = 'COP'),
  fecha_pago date NOT NULL,
  estado text NOT NULL CHECK (estado IN ('PENDIENTE','CONFIRMADO','RECHAZADO')),
  referencia text NOT NULL UNIQUE,
  es_simulado boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pagos_factura ON pagos (factura_id, estado);

CREATE TABLE alertas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emergencia_id uuid NOT NULL REFERENCES emergencias,
  solicitud_id uuid,
  factura_id uuid,
  tipo text NOT NULL,
  severidad text NOT NULL CHECK (severidad IN ('BAJA','MEDIA','ALTA')),
  estado text NOT NULL CHECK (estado IN ('ABIERTA','EN_REVISION','CERRADA')),
  descripcion text NOT NULL,
  evidencia jsonb NOT NULL,
  version_modelo text,
  version_politica text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (emergencia_id, solicitud_id) REFERENCES solicitudes (emergencia_id, id),
  FOREIGN KEY (emergencia_id, factura_id) REFERENCES facturas (emergencia_id, id),
  FOREIGN KEY (solicitud_id, factura_id) REFERENCES facturas (solicitud_id, id)
);
CREATE INDEX alertas_bandeja ON alertas (emergencia_id, estado, severidad);

CREATE TABLE revisiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alerta_id uuid NOT NULL REFERENCES alertas,
  usuario_revisor_id uuid NOT NULL REFERENCES usuarios,
  decision text NOT NULL,
  justificacion text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX revisiones_alerta ON revisiones (alerta_id);

CREATE TABLE politicas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL,
  version text NOT NULL,
  nombre text NOT NULL,
  descripcion text NOT NULL,
  parametros jsonb NOT NULL,
  fundamento text NOT NULL,
  vigente_desde date NOT NULL,
  vigente_hasta date CHECK (vigente_hasta >= vigente_desde),
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (codigo, version)
);

CREATE TABLE auditoria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emergencia_id uuid REFERENCES emergencias,
  usuario_id uuid REFERENCES usuarios,
  accion text NOT NULL,
  entidad text NOT NULL,
  entidad_id uuid NOT NULL,
  valor_anterior jsonb,
  valor_nuevo jsonb NOT NULL,
  justificacion text NOT NULL,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_entidad ON auditoria (entidad, entidad_id, created_at);
CREATE INDEX auditoria_correlacion ON auditoria (correlation_id);
CREATE FUNCTION impedir_cambio_auditoria() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La auditoría solo permite anexar registros' USING ERRCODE = '55000';
END $$;
CREATE TRIGGER auditoria_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_cambio_auditoria();

CREATE TABLE outbox (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo_evento text NOT NULL,
  entidad text NOT NULL,
  entidad_id uuid NOT NULL,
  payload jsonb NOT NULL,
  estado text NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','PROCESADO','ERROR')),
  intentos integer NOT NULL DEFAULT 0 CHECK (intentos >= 0),
  ultimo_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CHECK ((estado = 'PROCESADO') = (processed_at IS NOT NULL))
);
CREATE INDEX outbox_pendientes ON outbox (estado, created_at) WHERE estado <> 'PROCESADO';

CREATE FUNCTION marcar_actualizacion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;
DO $$
DECLARE tabla text;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['emergencias','aportes','rubros','proveedores','proveedor_emergencia',
    'necesidades','solicitudes','asignaciones','facturas','alertas'] LOOP
    EXECUTE format('CREATE TRIGGER actualizar BEFORE UPDATE ON escudo.%I
      FOR EACH ROW EXECUTE FUNCTION escudo.marcar_actualizacion()', tabla);
  END LOOP;
END $$;

-- Una fila por asignación. Cada pago participa una vez, aunque haya varios recibidos.
CREATE VIEW v_ejecucion_asignaciones AS
WITH pagos_asignacion AS (
  SELECT f.asignacion_id, sum(p.monto) AS pagado
  FROM pagos p JOIN facturas f ON f.id = p.factura_id
  WHERE p.estado = 'CONFIRMADO'
  GROUP BY f.asignacion_id
)
SELECT a.id AS asignacion_id, a.emergencia_id, s.rubro_id, s.actor_id, a.proveedor_id,
       a.monto_aprobado - a.monto_cancelado AS asignado, coalesce(p.pagado, 0) AS pagado
FROM asignaciones a JOIN solicitudes s ON s.id = a.solicitud_id
LEFT JOIN pagos_asignacion p ON p.asignacion_id = a.id;

CREATE VIEW v_presupuesto_rubros AS
WITH fondos AS (
  SELECT emergencia_id, sum(monto) AS total FROM aportes
  WHERE estado = 'HABILITADO' GROUP BY emergencia_id
), uso AS (
  SELECT rubro_id, sum(asignado) AS asignado, sum(pagado) AS pagado
  FROM v_ejecucion_asignaciones GROUP BY rubro_id
), limites AS (
  SELECT r.emergencia_id, r.id AS rubro_id, r.codigo, r.nombre, r.es_reserva, r.activo,
         r.porcentaje_maximo, round(coalesce(f.total, 0) * r.porcentaje_maximo / 100, 2) AS tope,
         coalesce(u.asignado, 0) AS asignado_acumulado, coalesce(u.pagado, 0) AS pagado
  FROM rubros r LEFT JOIN fondos f USING (emergencia_id)
  LEFT JOIN uso u ON u.rubro_id = r.id
)
SELECT *, tope - asignado_acumulado AS saldo,
       asignado_acumulado - pagado AS comprometido_pendiente FROM limites;

CREATE VIEW v_presupuesto_emergencia AS
WITH fondos AS (
  SELECT emergencia_id, sum(monto) AS total FROM aportes
  WHERE estado = 'HABILITADO' GROUP BY emergencia_id
), resumen AS (
  SELECT emergencia_id, sum(asignado_acumulado) AS asignado, sum(pagado) AS pagado,
         sum(saldo) FILTER (WHERE es_reserva AND activo) AS reserva
  FROM v_presupuesto_rubros GROUP BY emergencia_id
), totales AS (
  SELECT e.id AS emergencia_id, e.codigo, coalesce(f.total, 0) AS presupuesto_total,
         coalesce(r.asignado, 0) AS asignado_acumulado, coalesce(r.pagado, 0) AS pagado,
         coalesce(r.reserva, 0) AS reserva
  FROM emergencias e LEFT JOIN fondos f ON f.emergencia_id = e.id
  LEFT JOIN resumen r ON r.emergencia_id = e.id
)
SELECT *, presupuesto_total - asignado_acumulado AS saldo_global,
       presupuesto_total - asignado_acumulado - reserva AS disponible_operativo,
       asignado_acumulado - pagado AS comprometido_pendiente FROM totales;

CREATE VIEW v_saldo_actores AS
WITH fondos AS (
  SELECT emergencia_id, actor_id, sum(monto) FILTER (WHERE estado = 'HABILITADO') AS habilitado
  FROM aportes GROUP BY emergencia_id, actor_id
), uso AS (
  SELECT emergencia_id, actor_id, sum(asignado) AS asignado, sum(pagado) AS pagado
  FROM v_ejecucion_asignaciones GROUP BY emergencia_id, actor_id
)
SELECT emergencia_id, actor_id, coalesce(habilitado, 0) AS habilitado,
       coalesce(asignado, 0) AS asignado_acumulado, coalesce(pagado, 0) AS pagado,
       coalesce(habilitado, 0) - coalesce(asignado, 0) AS saldo,
       coalesce(asignado, 0) - coalesce(pagado, 0) AS comprometido_pendiente
FROM fondos FULL JOIN uso USING (emergencia_id, actor_id);

CREATE VIEW v_cupo_proveedores AS
WITH uso AS (
  SELECT emergencia_id, proveedor_id, sum(asignado) AS asignado, sum(pagado) AS pagado
  FROM v_ejecucion_asignaciones GROUP BY emergencia_id, proveedor_id
)
SELECT emergencia_id, proveedor_id, p.estado_validacion, p.cupo_autorizado,
       coalesce(u.asignado, 0) AS asignado_acumulado, coalesce(u.pagado, 0) AS pagado,
       p.cupo_autorizado - coalesce(u.asignado, 0) AS cupo_disponible,
       coalesce(u.asignado, 0) - coalesce(u.pagado, 0) AS comprometido_pendiente
FROM proveedor_emergencia p LEFT JOIN uso u USING (emergencia_id, proveedor_id);
