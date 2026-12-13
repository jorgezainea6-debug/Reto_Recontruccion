-- Fase C (C6 y C8). Solo agrega columnas anulables e índices; no altera filas existentes.
-- Arrendamiento (lease) del consumidor: un evento reclamado no lo toma otro consumidor hasta que vence.
-- lease_hasta también sirve de "no antes de" para la espera entre reintentos.
ALTER TABLE escudo.outbox
  ADD COLUMN lease_token uuid,
  ADD COLUMN lease_hasta timestamptz,
  ADD COLUMN consumidor text;
CREATE INDEX outbox_reclamables ON escudo.outbox (created_at)
  WHERE estado <> 'PROCESADO';

-- Reactivación de aportes (C8): quién y cuándo, sin borrar el historial de retiros.
ALTER TABLE escudo.aportes
  ADD COLUMN reactivado_por uuid REFERENCES escudo.usuarios(id),
  ADD COLUMN reactivaciones integer NOT NULL DEFAULT 0 CHECK (reactivaciones >= 0);
