-- Fase C (C4–C5): revisión humana trazable. Solo agrega columnas e índices; no altera filas existentes.
ALTER TABLE escudo.revisiones
  ADD COLUMN solicitud_id uuid REFERENCES escudo.solicitudes(id),
  ADD COLUMN evidencia_evaluada jsonb,
  ADD COLUMN huella_datos text CHECK (huella_datos ~ '^[0-9a-f]{64}$'),
  ADD COLUMN version_politica text,
  ADD COLUMN version_modelo text,
  ADD CONSTRAINT revisiones_decision CHECK (decision IN ('APROBAR','RECHAZAR','SOLICITAR_ACLARACION'));
-- Una sola decisión final por alerta, aun con revisores concurrentes.
CREATE UNIQUE INDEX revisiones_decision_final ON escudo.revisiones (alerta_id)
  WHERE decision IN ('APROBAR','RECHAZAR');
CREATE INDEX revisiones_solicitud ON escudo.revisiones (solicitud_id);
CREATE INDEX alertas_tipo ON escudo.alertas (emergencia_id, tipo, estado);
