-- Adenda 3: evidencia de la extracción asistida de facturas (extractor de Persona 2, sin segundo OCR).
-- Solo agrega una tabla nueva; no altera filas existentes ni migraciones anteriores.
-- Conserva por separado lo que el extractor leyó del archivo (con su confianza, fuente y versión) y lo que el
-- usuario registró, con las correcciones, el responsable y la fecha. La extracción NO valida la factura: la
-- validación sigue siendo el control dual de /api/facturas/validar.
CREATE TABLE escudo.extracciones_factura (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emergencia_id uuid NOT NULL REFERENCES escudo.emergencias(id),
  factura_id uuid NOT NULL UNIQUE REFERENCES escudo.facturas(id),
  documento_id uuid NOT NULL REFERENCES escudo.documentos(id),
  hash_sha256 text NOT NULL CHECK (hash_sha256 ~ '^[0-9a-f]{64}$'),
  estado text NOT NULL CHECK (estado IN ('EXTRAIDA','NO_DISPONIBLE','NO_CORRESPONDE')),
  origen text NOT NULL DEFAULT 'EXTRACTOR_PERSONA_2' CHECK (origen = 'EXTRACTOR_PERSONA_2'),
  version_extractor text,
  formato text,
  campos_extraidos jsonb NOT NULL DEFAULT '{}',
  lineas_extraidas jsonb NOT NULL DEFAULT '[]',
  comparacion_precios jsonb NOT NULL DEFAULT '[]',
  valores_registrados jsonb NOT NULL,
  correcciones jsonb NOT NULL DEFAULT '[]',
  controles jsonb NOT NULL DEFAULT '{}',
  usuario_id uuid NOT NULL REFERENCES escudo.usuarios(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX extracciones_factura_emergencia ON escudo.extracciones_factura (emergencia_id, created_at);

-- Evidencia inmutable: solo se anexan filas.
CREATE FUNCTION escudo.impedir_cambio_extraccion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La evidencia de extracción solo permite anexar registros' USING ERRCODE = '55000';
END $$;
CREATE TRIGGER extraccion_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON escudo.extracciones_factura
  FOR EACH STATEMENT EXECUTE FUNCTION escudo.impedir_cambio_extraccion();
