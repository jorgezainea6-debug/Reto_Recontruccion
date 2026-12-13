-- El migrador ejecuta el archivo en una sola transacción.
ALTER TABLE escudo.aportes
  ADD COLUMN monto_retirado numeric(20,2) NOT NULL DEFAULT 0
    CHECK (monto_retirado BETWEEN 0 AND monto),
  ADD COLUMN registrado_por uuid REFERENCES escudo.usuarios(id),
  ADD COLUMN verificado_por uuid REFERENCES escudo.usuarios(id),
  ADD COLUMN habilitado_por uuid REFERENCES escudo.usuarios(id);

-- El ámbito nulo se utiliza únicamente para altas de actores y emergencias.
CREATE TABLE escudo.operaciones (
  id uuid PRIMARY KEY,
  emergencia_id uuid REFERENCES escudo.emergencias(id),
  usuario_id uuid NOT NULL REFERENCES escudo.usuarios(id),
  clave text NOT NULL,
  tipo text NOT NULL,
  huella text NOT NULL,
  respuesta jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (emergencia_id, clave)
);

-- Evidencia incluso cuando una FK o el trigger de 001 impiden crear la solicitud.
CREATE TABLE escudo.intentos_bloqueados (
  id uuid PRIMARY KEY REFERENCES escudo.operaciones(id),
  emergencia_id uuid NOT NULL REFERENCES escudo.emergencias(id),
  usuario_id uuid NOT NULL REFERENCES escudo.usuarios(id),
  entrada jsonb NOT NULL,
  resultado jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE escudo.asignaciones ADD UNIQUE (emergencia_id, id);
CREATE TABLE escudo.asignacion_aportes (
  emergencia_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  asignacion_id uuid NOT NULL,
  aporte_id uuid NOT NULL,
  monto numeric(20,2) NOT NULL CHECK (monto > 0 AND monto <> 'NaN'),
  liberado numeric(20,2) NOT NULL DEFAULT 0 CHECK (liberado BETWEEN 0 AND monto),
  PRIMARY KEY (asignacion_id, aporte_id),
  FOREIGN KEY (emergencia_id, asignacion_id) REFERENCES escudo.asignaciones(emergencia_id, id),
  FOREIGN KEY (emergencia_id, actor_id, aporte_id) REFERENCES escudo.aportes(emergencia_id, actor_id, id)
);
CREATE INDEX respaldo_aporte ON escudo.asignacion_aportes(aporte_id);

-- Para la demo existente solo se puede inferir el origen si hay un único aporte
-- habilitado por actor sin restricciones. Otros históricos requieren conciliación.
WITH origen AS (
  SELECT a.*, count(*) OVER (PARTITION BY emergencia_id,actor_id) AS fuentes
  FROM escudo.aportes a WHERE a.estado='HABILITADO'
)
INSERT INTO escudo.asignacion_aportes (emergencia_id,actor_id,asignacion_id,aporte_id,monto,liberado)
SELECT e.id,s.actor_id,x.id,a.id,x.monto_aprobado,x.monto_cancelado
FROM escudo.emergencias e
JOIN escudo.solicitudes s ON s.emergencia_id=e.id
JOIN escudo.asignaciones x ON x.solicitud_id=s.id
JOIN origen a ON a.emergencia_id=e.id AND a.actor_id=s.actor_id
WHERE e.es_demo AND e.codigo='ESCUDO-DEMO-001' AND s.es_demo AND a.fuentes=1
  AND a.restricciones_financiacion IN ('{}'::jsonb, '{"es_demo":true}'::jsonb);

CREATE VIEW escudo.v_financiacion AS
WITH usados AS (
  SELECT aporte_id,sum(monto-liberado) AS comprometido FROM escudo.asignacion_aportes GROUP BY aporte_id
)
SELECT a.id,a.emergencia_id,a.actor_id,a.estado,a.fecha,a.restricciones_financiacion,
       CASE WHEN a.estado='HABILITADO' THEN a.monto-a.monto_retirado ELSE 0 END AS neto,
       coalesce(u.comprometido,0) AS comprometido
FROM escudo.aportes a LEFT JOIN usados u ON u.aporte_id=a.id;

CREATE OR REPLACE VIEW escudo.v_presupuesto_rubros AS
WITH fondos AS (
  SELECT emergencia_id,sum(neto) AS total FROM escudo.v_financiacion GROUP BY emergencia_id
), uso AS (
  SELECT rubro_id,sum(asignado) AS asignado,sum(pagado) AS pagado
  FROM escudo.v_ejecucion_asignaciones GROUP BY rubro_id
), limites AS (
  SELECT r.emergencia_id,r.id AS rubro_id,r.codigo,r.nombre,r.es_reserva,r.activo,r.porcentaje_maximo,
    CASE WHEN activo THEN trunc(coalesce(f.total,0)*r.porcentaje_maximo*0.01,2) ELSE 0 END AS tope,
    coalesce(u.asignado,0) AS asignado_acumulado,coalesce(u.pagado,0) AS pagado
  FROM escudo.rubros r LEFT JOIN fondos f USING (emergencia_id)
  LEFT JOIN uso u ON u.rubro_id=r.id
)
SELECT *,tope-asignado_acumulado AS saldo,asignado_acumulado-pagado AS comprometido_pendiente,
  greatest(0,asignado_acumulado-tope) AS deficit,
  CASE WHEN NOT activo THEN 'INACTIVO' WHEN es_reserva THEN 'RESERVADO'
    WHEN tope<asignado_acumulado THEN 'EXCEDIDO' WHEN tope=asignado_acumulado THEN 'LLENO'
    ELSE 'ABIERTO' END AS estado
FROM limites;

CREATE OR REPLACE VIEW escudo.v_presupuesto_emergencia AS
WITH fondos AS (
  SELECT emergencia_id,sum(neto) AS total FROM escudo.v_financiacion GROUP BY emergencia_id
), uso AS (
  SELECT emergencia_id,sum(asignado_acumulado) AS asignado,sum(pagado) AS pagado,
    sum(saldo) FILTER (WHERE es_reserva) AS reserva,sum(tope) AS distribuido,
    sum(deficit) AS deficit, sum(greatest(saldo,0)) FILTER (WHERE activo AND NOT es_reserva) AS positivo
  FROM escudo.v_presupuesto_rubros GROUP BY emergencia_id
), resumen AS (
  SELECT e.id AS emergencia_id,e.codigo,coalesce(f.total,0) AS presupuesto_total,
    coalesce(u.asignado,0) AS asignado_acumulado,coalesce(u.pagado,0) AS pagado,
    greatest(0,u.reserva) AS reserva,coalesce(f.total,0)-coalesce(u.asignado,0) AS saldo_global,
    greatest(0,coalesce(f.total,0)-coalesce(u.distribuido,0)) AS residual,
    coalesce(u.deficit,0) AS deficit,coalesce(u.positivo,0) AS positivo
  FROM escudo.emergencias e LEFT JOIN fondos f ON f.emergencia_id=e.id LEFT JOIN uso u ON u.emergencia_id=e.id
)
SELECT emergencia_id,codigo,presupuesto_total,asignado_acumulado,pagado,reserva,saldo_global,
  greatest(0,least(positivo,saldo_global-reserva-residual)) AS disponible_operativo,
  asignado_acumulado-pagado AS comprometido_pendiente,
  saldo_global-reserva-residual AS saldo_operativo_neto,reserva AS reserva_contingencia,
  greatest(0,-saldo_global) AS deficit_global,deficit AS deficit_por_rubro,residual AS saldo_no_distribuido
FROM resumen;

CREATE OR REPLACE VIEW escudo.v_saldo_actores AS
WITH fondos AS (
  SELECT emergencia_id,actor_id,sum(neto) AS habilitado FROM escudo.v_financiacion GROUP BY emergencia_id,actor_id
), uso AS (
  SELECT emergencia_id,actor_id,sum(asignado) AS asignado,sum(pagado) AS pagado
  FROM escudo.v_ejecucion_asignaciones GROUP BY emergencia_id,actor_id
)
SELECT emergencia_id,actor_id,coalesce(habilitado,0) AS habilitado,coalesce(asignado,0) AS asignado_acumulado,
  coalesce(pagado,0) AS pagado,coalesce(habilitado,0)-coalesce(asignado,0) AS saldo,
  coalesce(asignado,0)-coalesce(pagado,0) AS comprometido_pendiente
FROM fondos FULL JOIN uso USING(emergencia_id,actor_id);

CREATE INDEX movimientos_aporte ON escudo.movimientos_presupuestales(aporte_id,created_at);
CREATE INDEX auditoria_emergencia ON escudo.auditoria(emergencia_id,created_at DESC);
CREATE INDEX alertas_presupuesto ON escudo.alertas(emergencia_id,tipo) WHERE estado <> 'CERRADA';
