# Fuentes de información — ESCUDO RECONSTRUCCIÓN

Documento de referencia de la ingeniería de datos (Persona 2). Las métricas de calidad detalladas están en
[calidad_datos.md](calidad_datos.md), que se regenera con `python -m scripts.ingenieria_datos`.

## Viabilidad de las fuentes planeadas

| Fuente planeada | Información requerida | Estado | Cómo se obtuvo |
|---|---|---|---|
| Croma | Investigación de contratación pública | ✅ Viable | API `api.croma.run` (clave de organización, 20.000 créditos/mes) |
| SECOP I/II | Contratos y trayectoria de proveedores | ✅ Viable (muestra) | Croma `/co/secop/contracts-search` + `sanctions-search`; datos.gov.co `qmzu-gj57` (registro de proveedores) |
| TVEC | Precios unitarios y cantidades | ✅ Viable con reservas | datos.gov.co `3hdv-smhz` (ítems) + `rgxm-mmea` (órdenes) |
| DANE | IPC histórico | ✅ Viable | Serie IPC del DANE publicada por BanRep (Croma `/co/banrep/series`, códigos 15000 y 17252) |
| RUES simulado | Antigüedad legal y actividad económica | ✅ **Real** para una muestra | Croma `/co/rues/entity-by-nit` (10 créditos/NIT): 40 consultados, 34 encontrados. Resto: `NO CONSULTADO` + antigüedad en SECOP II como sustituto |
| Firecrawl (opcional) | Precios comerciales complementarios | ⏸ No usado | Sin clave. Equivalente disponible: Croma `/global/extract/json` (10 créditos/página) |
| DANE (adicional) | Población y vulnerabilidad territorial | ✅ Viable | Croma `/co/dane/census-municipalities` y `/co/dane/municipal-ipm` (1.122 municipios) |

## Contratos de Cali (alcance del estudio)
- **SECOP II** (datos.gov.co `jbjy-vk9h`) y **SECOP I** (`f789-7hwg`), filtrados a entidades de Cali, años de estudio y
  palabras de emergencia: 5.168 y 1.814 contratos (gratis). El SECOP I de datos.gov.co solo trae cargas desde 2018.
- **2010–2011:** Croma `contracts-search` (Valle del Cauca, filtro Cali): 56 contratos, 16 créditos.
- **Minimización:** se eliminan números de cuenta bancaria, banco, direcciones, datos de supervisores, ordenadores
  y contactos del representante legal antes de guardar en `data/raw/cali/`.

## Registro de transformaciones (raw → processed)
`python -m scripts.preprocess` regenera `data/processed/limpio/` solo desde `data/raw/`, sin pasos manuales:
1. Unión de contratos (Croma nacional + Cali) en un esquema común; deduplicación por `contract_id` de SECOP II.
2. NIT sin puntos ni dígito de verificación (DV validado con módulo 11); fechas fuera de 2000–hoy → nulas; montos a COP.
3. Centinelas («No definido», «No Aplica», …) → nulos; tildes rotas reparadas.
4. Modalidades homologadas (23 → 8); UNSPSC en segmento, familia, clase y producto.
5. Departamentos y municipios homologados a DIVIPOLA.
6. TVEC: duplicados exactos eliminados; producto por reglas de texto; presentación → factor a unidad base; ítems de
   acuerdo marco con precio por N unidades; precio ≤ 0, sin presentación o con posible error de unidad (> 20× o
   < 1/20 de la mediana) → no comparables.
7. Ajuste por IPC a pesos constantes del último mes disponible (alimentos con IPC de alimentos).
8. Dimensión de proveedores: registro SECOP II, RUES (desde `data/raw/croma/rues/*.json`) y sanciones.

## Detalle por fuente

### 1. SECOP I/II — contratos de emergencia
- **Acceso:** Croma `POST /co/secop/contracts-search/v1` (dataset, 1 crédito/página de 100).
- **Selección:** 10 búsquedas de texto (ayuda humanitaria, kit alimentario, kit de aseo, agua potable carrotanque,
  atención de emergencia, calamidad pública, urgencia manifiesta, albergue temporal, frazadas colchonetas,
  mercados damnificados) × años 2019–2026, máx. 500 por búsqueda/año. **15.080 contratos únicos**, 198 créditos.
- **Script:** `python -m scripts.descargar_croma secop` → limpio: `contratos_secop.parquet` → ClickHouse `escudo.contratos_proveedor`.
- **Limitaciones:** es una **muestra por palabras clave**, no el universo de contratos de cada proveedor; no trae
  cantidades ni precios unitarios; el municipio de ejecución suele faltar (se usa el de la entidad).

### 2. SECOP — sanciones a contratistas
- **Acceso:** Croma `POST /co/secop/sanctions-search/v1`, por año 2010–2026. **1.574 sanciones**, 1.038 proveedores, 27 créditos.
- **Uso:** validación por *proxy* del Modelo 2 y señal de riesgo. **No** se usa como variable de entrenamiento.

### 3. SECOP II — proveedores registrados
- **Acceso:** datos.gov.co `qmzu-gj57` (gratis), filtrado a los NIT de los contratos descargados.
- **Datos:** fecha de registro en SECOP II (antigüedad), PYME, tipo de empresa, categoría UNSPSC principal, ubicación.
- **Minimización:** no se descargan teléfonos, correos, direcciones ni contactos del representante legal.
- **Limitación:** solo cubre SECOP II (proveedores de SECOP I no aparecen): 73 % de cobertura.

### 4. TVEC — compras por ítem
- **Acceso:** datos.gov.co `3hdv-smhz` (1,5 M ítems, 2013–2026) filtrado por 40 palabras del catálogo de productos
  de emergencia → **110.910 ítems**; se completa con `rgxm-mmea` (órdenes: entidad, proveedor, ciudad, departamento).
- **Script:** `python -m scripts.descargar_datos_abiertos tvec` → limpio: `precios_tvec.parquet`,
  `referencia_precios.parquet` → ClickHouse `escudo.precios_historicos`, `escudo.referencia_precios`.
- **Normalización:** clasificación por reglas en [escudo/datos/productos.py](../escudo/datos/productos.py)
  (27 productos en 4 rubros), extracción de presentación (ml/L/g/kg/libra/paquete), precio por unidad base y
  ajuste por IPC (alimentos con IPC de alimentos).
- **Hallazgo clave:** en los acuerdos marco de aseo y cafetería (`ays04/ays05`), el precio cubre **N unidades**
  indicadas al final del texto («… Agua potable 4 (Compra) - 479»). Verificado empíricamente: correlación
  log(precio)–log(N) de 0,92–0,95. Estos ítems solo se comparan dentro del mismo ítem de catálogo.

### 5. IPC
- **Acceso:** Croma `POST /co/banrep/series/v1` — serie 15000 (IPC total) y 17252 (IPC alimentos), base dic/2018 = 100,
  mensual desde 2010. Es la serie oficial del DANE publicada por el Banco de la República.
- **Uso:** precios y valores en **pesos constantes del último mes disponible**.

### 6. DANE — censo 2018 e IPM municipal
- **Acceso:** Croma `/co/dane/census-municipalities/v1` y `/co/dane/municipal-ipm/v1`, consultado por departamento
  (las búsquedas de Croma se cortan en 1.000 filas). **1.122 municipios**, 66 créditos.
- **Uso:** homologación DIVIPOLA, base territorial de PostgreSQL y del Modelo 3.

### 7. RUES (real, muestra)
- **Acceso:** Croma `/co/rues/entity-by-nit/v1` (live, 10 créditos). Se consultaron los 40 proveedores jurídicos con
  mayor score de anomalía (v0.1.0); 34 encontrados (85 %). Respuestas guardadas en `data/raw/croma/rues/` para no
  volver a pagar.
- **Datos:** fecha de matrícula (antigüedad legal), CIIU, estado y renovación, organización jurídica, estados financieros.
- **Para el resto:** `rues_fuente = 'NO CONSULTADO'`. No se generan datos simulados para el análisis; la verificación
  simulada solo existe en la demo de la app y siempre se marca como tal.

## Consumo de créditos Croma (a 2026-12-12)

| Descarga | Créditos |
|---|---|
| Pruebas iniciales | ~15 |
| DANE territorial | 66 |
| IPC | 2 |
| SECOP contratos | 198 |
| SECOP sanciones | 27 |
| RUES (42 consultas) | 420 |
| **Total** | **~730 de 20.000** |

## Reproducir todo

```bash
python -m scripts.descargar_croma todo --max-creditos 1500          # DANE, IPC, SECOP y sanciones
python -m scripts.descargar_datos_abiertos todo                      # TVEC + registro de proveedores (gratis)
python -m scripts.enriquecer_rues --n 40                             # RUES real (≤ 400 créditos)
python -m scripts.ingenieria_datos                                   # limpieza + calidad + docs/calidad_datos.md
python -m scripts.init_clickhouse && python -m scripts.cargar_clickhouse
```
