-- =====================================================================
-- Datos semilla de DEMO. Todo lo que no proviene de fuente oficial
-- se marca como sintético / simulado.
-- =====================================================================

INSERT INTO rubros (codigo, nombre, porcentaje) VALUES
    ('AGUA',  'Agua y saneamiento', 0.20),
    ('ALIM',  'Alimentación',       0.30),
    ('ALBER', 'Albergue',           0.20),
    ('SALUD', 'Salud',              0.20),
    ('LOGIS', 'Logística',          0.10)
ON CONFLICT (codigo) DO NOTHING;

-- Municipios de ejemplo (SINTÉTICOS hasta cargar la base DANE real - Persona 3)
INSERT INTO municipios (cod_dane, nombre, departamento, cod_departamento, poblacion,
                        personas_afectadas, indice_vulnerabilidad, fuente, es_sintetico) VALUES
    ('27001', 'Quibdó',      'Chocó',     '27', 130000, 12000, 0.82, 'SINTETICO', TRUE),
    ('44001', 'Riohacha',    'La Guajira','44', 190000,  8000, 0.74, 'SINTETICO', TRUE),
    ('52835', 'Tumaco',      'Nariño',    '52', 260000, 15000, 0.79, 'SINTETICO', TRUE),
    ('19001', 'Popayán',     'Cauca',     '19', 330000,  4000, 0.55, 'SINTETICO', TRUE),
    ('05001', 'Medellín',    'Antioquia', '05', 2600000, 2500, 0.30, 'SINTETICO', TRUE)
ON CONFLICT (cod_dane) DO NOTHING;

INSERT INTO actores (nombre, tipo, nit) VALUES
    ('Gobierno Nacional (demo)',        'GOBIERNO',    '900000001'),
    ('ONG Manos Unidas (demo)',         'ONG',         '900000002'),
    ('Empresa Solidaria S.A.S. (demo)', 'PRIVADO',     '900000003'),
    ('Agencia de Cooperación (demo)',   'COOPERACION', '900000004')
ON CONFLICT (nit) DO NOTHING;

INSERT INTO movimientos_actor (actor_id, tipo, valor, autorizado_por, descripcion)
SELECT id, 'APORTE', v, 'seed', 'Aporte inicial demo'
FROM (VALUES ('900000001', 5000000000::numeric),
             ('900000002',  800000000::numeric),
             ('900000003', 1200000000::numeric),
             ('900000004', 2000000000::numeric)) AS x(nit, v)
JOIN actores a ON a.nit = x.nit
WHERE NOT EXISTS (SELECT 1 FROM movimientos_actor);

INSERT INTO proveedores (nit, razon_social, tipo_persona, tamano, cod_municipio, cupo_maximo,
                         verificacion_estado, verificacion_fuente) VALUES
    ('800100100', 'Distribuidora del Pacífico (demo)', 'JURIDICA', 'MEDIANA', '27001', 900000000, 'SIMULADA', 'RUES (simulado)'),
    ('800200200', 'Agua Pura Ltda. (demo)',            'JURIDICA', 'PEQUENA', '52835', 400000000, 'SIMULADA', 'RUES (simulado)'),
    ('1020304050','Juan Pérez - Tienda (demo)',        'NATURAL',  'MICRO',   '44001',  50000000, 'PENDIENTE', NULL)
ON CONFLICT (nit) DO NOTHING;
