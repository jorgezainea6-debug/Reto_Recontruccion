-- Fase C: control documental. El migrador ejecuta el archivo en una sola transacción.
-- Solo agrega objetos y columnas anulables o con valor por defecto: no altera filas existentes.

-- Soportes privados. No hay almacenamiento de objetos configurado y Vercel no permite disco
-- persistente, por lo que los bytes se guardan en PostgreSQL con límite de 2 MB.
CREATE TABLE escudo.documentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emergencia_id uuid NOT NULL REFERENCES escudo.emergencias(id),
  actor_id uuid REFERENCES escudo.actores(id),
  nombre_archivo text NOT NULL CHECK (length(nombre_archivo) BETWEEN 1 AND 200),
  tipo_mime text NOT NULL CHECK (tipo_mime IN ('application/pdf','image/png','image/jpeg','application/xml')),
  tamano_bytes integer NOT NULL CHECK (tamano_bytes BETWEEN 1 AND 2097152),
  hash_sha256 text NOT NULL UNIQUE CHECK (hash_sha256 ~ '^[0-9a-f]{64}$'),
  contenido bytea NOT NULL CHECK (octet_length(contenido) = tamano_bytes),
  tipo_documento text NOT NULL CHECK (tipo_documento IN ('FACTURA','RECIBIDO')),
  usuario_registro_id uuid NOT NULL REFERENCES escudo.usuarios(id),
  es_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (emergencia_id, id)
);

-- Las facturas del seed quedan con documento nulo: son datos demo heredados sin binario.
ALTER TABLE escudo.facturas
  ADD COLUMN documento_id uuid UNIQUE,
  ADD COLUMN nit_emisor text CHECK (nit_emisor ~ '^[0-9A-Z]{3,20}$'),
  ADD COLUMN producto_id uuid REFERENCES escudo.productos(id),
  ADD COLUMN usuario_registro_id uuid REFERENCES escudo.usuarios(id),
  ADD COLUMN usuario_validacion_id uuid REFERENCES escudo.usuarios(id),
  ADD COLUMN observaciones jsonb NOT NULL DEFAULT '[]',
  ADD FOREIGN KEY (emergencia_id, documento_id) REFERENCES escudo.documentos(emergencia_id, id),
  ADD CONSTRAINT facturas_control_dual
    CHECK (usuario_validacion_id IS NULL OR usuario_validacion_id <> usuario_registro_id);
-- Duplicidad global por emisor y número normalizado, además del CUFE y del hash existentes.
CREATE UNIQUE INDEX facturas_emisor_numero ON escudo.facturas
  (nit_emisor, upper(regexp_replace(numero, '[[:space:]-]+', '', 'g'))) WHERE nit_emisor IS NOT NULL;

ALTER TABLE escudo.recibidos
  ADD COLUMN documento_id uuid UNIQUE REFERENCES escudo.documentos(id),
  ADD COLUMN municipio_id varchar(5) REFERENCES escudo.municipios(codigo_divipola),
  ADD COLUMN responsable text CHECK (length(btrim(responsable)) BETWEEN 3 AND 200),
  ADD COLUMN usuario_validacion_id uuid REFERENCES escudo.usuarios(id),
  ADD COLUMN fecha_validacion timestamptz,
  ADD COLUMN observaciones jsonb NOT NULL DEFAULT '[]',
  ADD CONSTRAINT recibidos_control_dual
    CHECK (usuario_validacion_id IS NULL OR usuario_validacion_id <> usuario_receptor_id);
CREATE UNIQUE INDEX recibidos_constancia ON escudo.recibidos
  (upper(regexp_replace(numero_constancia, '[[:space:]-]+', '', 'g')));
CREATE INDEX recibidos_asignacion ON escudo.recibidos (asignacion_id, estado);

-- Todos los pagos son simulados. Las filas del seed ya cumplen la restricción.
ALTER TABLE escudo.pagos
  ADD COLUMN usuario_id uuid REFERENCES escudo.usuarios(id),
  ADD COLUMN evidencia jsonb NOT NULL DEFAULT '{}',
  ADD CONSTRAINT pagos_simulados CHECK (es_simulado);

-- Alertas que impiden pagar hasta su cierre por revisión.
ALTER TABLE escudo.alertas ADD COLUMN bloquea_pago boolean NOT NULL DEFAULT false;
CREATE INDEX facturas_asignacion ON escudo.facturas (asignacion_id, estado);
CREATE INDEX alertas_solicitud ON escudo.alertas (solicitud_id) WHERE estado <> 'CERRADA';
