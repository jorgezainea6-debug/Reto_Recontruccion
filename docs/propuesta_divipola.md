# Propuesta P3-09 — Equivalencia DIVIPOLA para los municipios demo D0001–D0008

**Estado:** propuesta de Persona 3. La implementación le corresponde a Persona 1 (seed, `database/`, `src/server/`) y,
si se acepta la opción B, también a Persona 2 (`escudo/modelos/evaluacion.py`).

## Problema

El seed crea ocho municipios con códigos `D0001…D0008`, «Municipio DEMO n» y «Departamento DEMO», con la fuente
`DEMO sin homologación DIVIPOLA`. Por eso:

- `/territorial` no puede ubicarlos en el mapa. `components/MapaTerritorial.tsx` los lista aparte, en una nota ámbar,
  y no los dibuja como si fueran del DANE.
- El Modelo 1 recibe `region = "DEMO"` (`escudo/modelos/evaluacion.py:80`) y usa la referencia nacional, no la
  regional.
- El cruce con la capa de contexto (IPM, población) no aplica a la emergencia demo.

## Propuesta: escenario en el Valle del Cauca

La demo del video ya se centra en Santiago de Cali. Todos los códigos están en `data/referencia/municipios_dane.csv`.

| Código demo | DIVIPOLA | Municipio | Población (ref.) | IPM (%) |
|---|---|---|---:|---:|
| D0001 | 76001 | Cali | 1.822.869 | 11,9 |
| D0002 | 76109 | Buenaventura | 258.445 | 41,0 |
| D0003 | 76364 | Jamundí | 131.806 | 14,9 |
| D0004 | 76130 | Candelaria | 84.661 | 15,5 |
| D0005 | 76892 | Yumbo | 95.040 | 15,6 |
| D0006 | 76520 | Palmira | 302.642 | 11,5 |
| D0007 | 76147 | Cartago | 118.803 | 16,6 |
| D0008 | 76834 | Tuluá | 187.159 | 13,7 |

## Dos formas de implementarlo

**A. Columna de referencia (recomendada).** Agregar `divipola_referencia char(5) NULL` a `escudo.municipios`, con la
tabla de arriba. Los códigos `D000n` siguen siendo la llave, así que:

- no cambian las pruebas (`tests/fase-d-postgres.test.ts` espera los `D000n`);
- no cambian las llaves foráneas;
- no cambian los eventos ya enviados a ClickHouse.

`GET /api/catalogos/municipios` devolvería el campo, y el mapa usaría ese campo para ubicar el municipio. El rótulo
«dato de demostración» se mantiene.

**B. Reemplazar los códigos.** Sembrar directamente `76001…` como `codigo_divipola`. Es más simple de leer, pero:

- obliga a migrar o re-sembrar Neon;
- obliga a actualizar unas 15 pruebas y fixtures;
- quita la marca visual que hoy separa lo sintético de lo real.

## Reglas que se mantienen

- Los datos siguen siendo **sintéticos** (`es_demo = true`). El nombre real del municipio no convierte las
  necesidades, solicitudes ni montos en datos reales. En el mapa y en el video se rotulan «Escenario de demostración».
- El fondo de contexto (IPM, población) sí es real: viene del DANE y su fuente se cita.
- No se debe insinuar que en esos municipios ocurrió la emergencia ni que hubo irregularidades.

## Cambios en el frontend si se acepta A (Persona 3)

`MapaTerritorial` hoy considera sintético todo código que no tenga 5 dígitos. Con la opción A, usaría
`divipola_referencia` cuando exista para ubicar el municipio, y la leyenda diría «ubicación de referencia; datos de
demostración». Es un cambio de pocas líneas y se hará cuando el backend exponga el campo.
