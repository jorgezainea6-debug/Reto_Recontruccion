-- =====================================================================
-- ESCUDO RECONSTRUCCIÓN · Esquema transaccional (PostgreSQL)
-- Fuente OFICIAL de saldos, reservas y operaciones monetarias.
-- Responsable: Persona 1
-- =====================================================================

-- ---------------------------------------------------------------------
-- Actores y financiación (Módulo 2)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS actores (
    id            SERIAL PRIMARY KEY,
    nombre        TEXT NOT NULL,
    tipo          TEXT NOT NULL CHECK (tipo IN ('GOBIERNO', 'ONG', 'PRIVADO', 'COOPERACION')),
    nit           TEXT UNIQUE,
    contacto      TEXT,
    activo        BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Aportes y retiros autorizados. El saldo de un actor se deriva de aquí.
CREATE TABLE IF NOT EXISTS movimientos_actor (
    id            SERIAL PRIMARY KEY,
    actor_id      INT NOT NULL REFERENCES actores(id),
    tipo          TEXT NOT NULL CHECK (tipo IN ('APORTE', 'RETIRO')),
    valor         NUMERIC(18,2) NOT NULL CHECK (valor > 0),
    soporte_nombre TEXT,
    soporte_sha256 CHAR(64),
    autorizado_por TEXT NOT NULL,
    descripcion   TEXT,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_mov_actor ON movimientos_actor(actor_id);

-- ---------------------------------------------------------------------
-- Rubros y presupuesto (Módulo 3)
-- Tope = Presupuesto total × porcentaje   |   Saldo = Tope − asignaciones vigentes
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rubros (
    id            SERIAL PRIMARY KEY,
    codigo        TEXT NOT NULL UNIQUE,
    nombre        TEXT NOT NULL,
    porcentaje    NUMERIC(6,5) NOT NULL CHECK (porcentaje >= 0 AND porcentaje <= 1),
    activo        BOOLEAN NOT NULL DEFAULT TRUE,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Territorio (Módulo 8) · base DANE (Persona 3)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS municipios (
    cod_dane              CHAR(5) PRIMARY KEY,
    nombre                TEXT NOT NULL,
    departamento          TEXT NOT NULL,
    cod_departamento      CHAR(2) NOT NULL,
    poblacion             INT,
    personas_afectadas    INT DEFAULT 0,
    indice_vulnerabilidad NUMERIC(6,4),           -- 0..1
    indice_prioridad      NUMERIC(6,4),           -- 0..1, calculado
    latitud               NUMERIC(9,6),
    longitud              NUMERIC(9,6),
    fuente                TEXT NOT NULL DEFAULT 'DANE',
    es_sintetico          BOOLEAN NOT NULL DEFAULT FALSE  -- obligatorio marcar datos sintéticos
);

-- ---------------------------------------------------------------------
-- Proveedores (Módulo 4)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS proveedores (
    id                  SERIAL PRIMARY KEY,
    nit                 TEXT NOT NULL UNIQUE,
    razon_social        TEXT NOT NULL,
    tipo_persona        TEXT CHECK (tipo_persona IN ('NATURAL', 'JURIDICA')),
    tamano              TEXT CHECK (tamano IN ('MICRO', 'PEQUENA', 'MEDIANA', 'GRANDE')),
    cod_municipio       CHAR(5) REFERENCES municipios(cod_dane),
    cupo_maximo         NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (cupo_maximo >= 0),
    score_anomalia      NUMERIC(6,4),             -- resultado del Modelo 2
    version_modelo      TEXT,
    -- Nunca presentar verificaciones simuladas como oficiales:
    verificacion_estado TEXT NOT NULL DEFAULT 'PENDIENTE'
                        CHECK (verificacion_estado IN ('PENDIENTE', 'SIMULADA', 'OFICIAL', 'RECHAZADA')),
    verificacion_fuente TEXT,                     -- p.ej. 'RUES (simulado)'
    activo              BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS documentos_proveedor (
    id            SERIAL PRIMARY KEY,
    proveedor_id  INT NOT NULL REFERENCES proveedores(id),
    tipo          TEXT NOT NULL,                  -- RUT, CAMARA_COMERCIO, CERT_BANCARIA...
    nombre_archivo TEXT,
    sha256        CHAR(64),
    vigente_hasta DATE,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Asignaciones (Módulo 5)
-- decision: resultado del motor (ELEGIBLE / REVISION / BLOQUEADA)
-- estado:   ciclo de vida de la operación
-- Se consideran VIGENTES (consumen saldo): APROBADA, RETENIDA, PAGADA
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS asignaciones (
    id              SERIAL PRIMARY KEY,
    actor_id        INT  NOT NULL REFERENCES actores(id),
    rubro_id        INT  NOT NULL REFERENCES rubros(id),
    cod_municipio   CHAR(5) NOT NULL REFERENCES municipios(cod_dane),
    proveedor_id    INT  NOT NULL REFERENCES proveedores(id),
    producto        TEXT NOT NULL,
    codigo_unspsc   TEXT,
    unidad          TEXT NOT NULL,
    cantidad        NUMERIC(18,4) NOT NULL CHECK (cantidad > 0),
    precio_unitario NUMERIC(18,2) NOT NULL CHECK (precio_unitario > 0),
    valor_total     NUMERIC(18,2) GENERATED ALWAYS AS (round(cantidad * precio_unitario, 2)) STORED,
    justificacion   TEXT NOT NULL,
    decision        TEXT NOT NULL CHECK (decision IN ('ELEGIBLE', 'REVISION', 'BLOQUEADA')),
    estado          TEXT NOT NULL DEFAULT 'PROPUESTA'
                    CHECK (estado IN ('PROPUESTA', 'APROBADA', 'RETENIDA', 'RECHAZADA', 'ANULADA', 'PAGADA')),
    motivos         JSONB NOT NULL DEFAULT '[]'::jsonb,   -- reglas/modelos que dispararon
    creado_por      TEXT NOT NULL,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    revisado_por    TEXT,
    revisado_en     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_asig_rubro     ON asignaciones(rubro_id, estado);
CREATE INDEX IF NOT EXISTS ix_asig_actor     ON asignaciones(actor_id, estado);
CREATE INDEX IF NOT EXISTS ix_asig_proveedor ON asignaciones(proveedor_id, estado);

-- ---------------------------------------------------------------------
-- Facturas, recibidos y pagos (Módulo 6)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS facturas (
    id             SERIAL PRIMARY KEY,
    asignacion_id  INT NOT NULL REFERENCES asignaciones(id),
    cufe           TEXT NOT NULL UNIQUE,          -- duplicado por CUFE => rechazo
    numero         TEXT NOT NULL,
    nit_emisor     TEXT NOT NULL,
    fecha_emision  DATE NOT NULL,
    cantidad       NUMERIC(18,4) NOT NULL,
    valor          NUMERIC(18,2) NOT NULL,
    nombre_archivo TEXT,
    sha256         CHAR(64) UNIQUE,               -- duplicado por contenido => rechazo
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (nit_emisor, numero)
);

CREATE TABLE IF NOT EXISTS recibidos (
    id                SERIAL PRIMARY KEY,
    asignacion_id     INT NOT NULL REFERENCES asignaciones(id),
    cantidad_recibida NUMERIC(18,4) NOT NULL CHECK (cantidad_recibida >= 0),
    recibido_por      TEXT NOT NULL,
    fecha_recibido    DATE NOT NULL,
    soporte_sha256    CHAR(64),
    observaciones     TEXT,
    creado_en         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pagos (
    id             SERIAL PRIMARY KEY,
    asignacion_id  INT NOT NULL REFERENCES asignaciones(id),
    factura_id     INT REFERENCES facturas(id),
    valor          NUMERIC(18,2) NOT NULL CHECK (valor > 0),
    estado         TEXT NOT NULL DEFAULT 'HABILITADO'
                   CHECK (estado IN ('HABILITADO', 'BLOQUEADO', 'PAGADO')),
    simulado       BOOLEAN NOT NULL DEFAULT TRUE,   -- MVP: pagos simulados
    motivo         TEXT,
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Auditoría y gobernanza (Módulo 9) · solo inserción
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS auditoria (
    id                 BIGSERIAL PRIMARY KEY,
    usuario            TEXT NOT NULL,
    fecha              TIMESTAMPTZ NOT NULL DEFAULT now(),
    operacion          TEXT NOT NULL,               -- p.ej. 'CREAR_ASIGNACION'
    entidad            TEXT NOT NULL,               -- tabla afectada
    entidad_id         TEXT,
    estado_anterior    JSONB,
    estado_nuevo       JSONB,
    justificacion      TEXT,
    modelo             TEXT,
    version_modelo     TEXT,
    politica           TEXT,
    resultado_revision TEXT
);
CREATE INDEX IF NOT EXISTS ix_auditoria_entidad ON auditoria(entidad, entidad_id);

CREATE OR REPLACE FUNCTION auditoria_inmutable() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'La tabla auditoria es de solo inserción';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_auditoria_inmutable ON auditoria;
CREATE TRIGGER trg_auditoria_inmutable
    BEFORE UPDATE OR DELETE ON auditoria
    FOR EACH ROW EXECUTE FUNCTION auditoria_inmutable();

-- =====================================================================
-- VISTAS DE SALDOS (derivadas, nunca almacenadas a mano)
-- =====================================================================

-- Presupuesto total consolidado = aportes − retiros
CREATE OR REPLACE VIEW v_presupuesto_total AS
SELECT
    COALESCE(SUM(CASE WHEN tipo = 'APORTE' THEN valor ELSE -valor END), 0)::NUMERIC(18,2) AS presupuesto_total
FROM movimientos_actor;

-- Estado de rubros: tope, asignado, saldo y estado
CREATE OR REPLACE VIEW v_rubros_estado AS
WITH total AS (SELECT presupuesto_total FROM v_presupuesto_total),
asignado AS (
    SELECT rubro_id, SUM(valor_total) AS asignado
    FROM asignaciones
    WHERE estado IN ('APROBADA', 'RETENIDA', 'PAGADA')
    GROUP BY rubro_id
)
SELECT
    r.id, r.codigo, r.nombre, r.porcentaje,
    round(t.presupuesto_total * r.porcentaje, 2)                         AS tope,
    COALESCE(a.asignado, 0)                                              AS asignado,
    round(t.presupuesto_total * r.porcentaje, 2) - COALESCE(a.asignado, 0) AS saldo,
    CASE
        WHEN COALESCE(a.asignado, 0) >  round(t.presupuesto_total * r.porcentaje, 2) THEN 'EXCEDIDO'
        WHEN COALESCE(a.asignado, 0) =  round(t.presupuesto_total * r.porcentaje, 2) THEN 'LLENO'
        ELSE 'ABIERTO'
    END AS estado
FROM rubros r
CROSS JOIN total t
LEFT JOIN asignado a ON a.rubro_id = r.id
WHERE r.activo;

-- Saldo por actor = aportes − retiros − asignaciones vigentes
CREATE OR REPLACE VIEW v_saldo_actor AS
WITH mov AS (
    SELECT actor_id,
           SUM(CASE WHEN tipo = 'APORTE' THEN valor ELSE 0 END) AS aportes,
           SUM(CASE WHEN tipo = 'RETIRO' THEN valor ELSE 0 END) AS retiros
    FROM movimientos_actor GROUP BY actor_id
),
asig AS (
    SELECT actor_id, SUM(valor_total) AS comprometido
    FROM asignaciones WHERE estado IN ('APROBADA', 'RETENIDA', 'PAGADA')
    GROUP BY actor_id
)
SELECT
    ac.id AS actor_id, ac.nombre, ac.tipo,
    COALESCE(m.aportes, 0)      AS aportes,
    COALESCE(m.retiros, 0)      AS retiros,
    COALESCE(s.comprometido, 0) AS comprometido,
    COALESCE(m.aportes, 0) - COALESCE(m.retiros, 0) - COALESCE(s.comprometido, 0) AS saldo_disponible
FROM actores ac
LEFT JOIN mov  m ON m.actor_id = ac.id
LEFT JOIN asig s ON s.actor_id = ac.id;

-- Cupo usado por proveedor
CREATE OR REPLACE VIEW v_cupo_proveedor AS
SELECT
    p.id AS proveedor_id, p.nit, p.razon_social, p.cupo_maximo,
    COALESCE(SUM(a.valor_total) FILTER (WHERE a.estado IN ('APROBADA', 'RETENIDA', 'PAGADA')), 0) AS cupo_usado,
    p.cupo_maximo - COALESCE(SUM(a.valor_total) FILTER (WHERE a.estado IN ('APROBADA', 'RETENIDA', 'PAGADA')), 0) AS cupo_disponible
FROM proveedores p
LEFT JOIN asignaciones a ON a.proveedor_id = p.id
GROUP BY p.id;
