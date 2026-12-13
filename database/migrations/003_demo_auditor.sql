-- Usuario sintético con rol AUDITOR (solo lectura) para la demostración.
-- En una base vacía no hace nada: el seed lo crea junto al resto de usuarios demo.
-- En una base ya poblada lo agrega con el mismo UUID determinista que usa el seed
-- (demoId("usuario", 7)). No modifica ningún registro existente.
INSERT INTO escudo.usuarios (id, actor_id, nombre, correo, rol, activo, es_demo)
SELECT '9b05a923-daeb-51d7-9022-caae91162f78', NULL, 'Usuario DEMO 8',
       'usuario8@escudo.invalid', 'AUDITOR', true, true
WHERE EXISTS (SELECT 1 FROM escudo.emergencias WHERE codigo = 'ESCUDO-DEMO-001' AND es_demo)
ON CONFLICT (id) DO NOTHING;
