# Impacto y escala — ESCUDO RECONSTRUCCIÓN

_Generado por `python -m scripts.agregados_persona3` el 2026-12-12._ Cifras de la muestra analizada (contratos de emergencia por palabras clave + contratos de Cali, compras TVEC de 27 productos). 'Exceso estimado' = pesos por encima del límite IQR en compras que van a revisión; es una señal para revisar, no un sobrecosto comprobado.

## Escala del análisis
| Indicador | Valor |
|---|---|
| Contratos de emergencia analizados (SECOP I/II) | 21.989 |
| … de Cali en los periodos de estudio | 7.139 |
| Valor de los contratos (pesos constantes) | $8.692.461.625.273 |
| Proveedores evaluados (con historial suficiente) | 12.447 (1.875) |
| Compras por ítem TVEC analizadas (comparables) | 41.740 (34.447) |
| Productos de emergencia · referencias de precio | 27 · 1.247 |
| Municipios en la base territorial | 1.122 |

## Santiago de Cali (1.822.869 habitantes, censo 2018)
- Compras evaluadas con precio unitario: **503** · a revisión: **27** · estados: {"NORMAL": 408, "ATENCION": 52, "CRITICO": 20, "EVIDENCIA_INSUFICIENTE": 16, "RIESGO_ALTO": 7}
- Valor de esas compras: $8.446.966.205 · **exceso estimado sobre el límite: $36.646.634**

## Precios a nivel nacional, fuera de muestra (modelo < 2025 evaluando 2025–2026)
- 11.411 compras · 13,3 % marcadas · 8,7 % a revisión · exceso estimado $1.108.322.357

## Proveedores
- Niveles: {"HISTORIAL_INSUFICIENTE": 10572, "BAJO": 1500, "MEDIO": 281, "ALTO": 94}
- Contratos con proveedores de nivel ALTO: 1.058 por $1.307.602.936.507
- Equidad (razón de nivel ALTO PYME / no PYME): 0,98

## Indicadores por departamento (top 10 por contratos)
| cod_departamento   | departamento       | poblacion_2018   | ipm_ponderado   | contratos_emergencia   | valor_real_cop    | proveedores   | pct_contratos_proveedor_alto   | valor_real_proveedor_alto_cop   | compras_tvec_2025_2026   | pct_precio_marcado   | pct_precio_revision   | exceso_estimado_cop   |
|:-------------------|:-------------------|:-----------------|:----------------|:-----------------------|:------------------|:--------------|:-------------------------------|:--------------------------------|:-------------------------|:---------------------|:----------------------|:----------------------|
| 76                 | Valle del Cauca    | 3.789.874        | 16,4            | 7.805                  | 1.356.407.000.512 | 3.263         | 5,6                            | 275.605.749.409                 | 511                      | 14,3                 | 10,0                  | 101.370.865           |
| 05                 | Antioquia          | 5.974.788        | 21,6            | 1.801                  | 2.513.271.654.154 | 1.189         | 7,4                            | 403.497.416.309                 | 454                      | 14,4                 | 12,8                  | 81.604.557            |
| 11                 | Bogotá D.C.        | 7.181.469        | 9,0             | 1.594                  | 1.778.126.128.695 | 1.090         | 7,9                            | 404.222.586.519                 | 6.494                    | 11,6                 | 5,4                   | 256.947.670           |
| 68                 | Santander          | 2.008.841        | 22,4            | 877                    | 720.909.012.233   | 622           | 2,6                            | 97.051.723.139                  | 282                      | 9,4                  | 7,4                   | 15.158.225            |
| 54                 | Norte de Santander | 1.346.806        | 34,0            | 849                    | 175.847.514.130   | 519           | 0,9                            | 1.270.064.992                   | 63                       | 8,3                  | 8,3                   | 2.248.273             |
| 41                 | Huila              | 1.009.548        | 32,5            | 740                    | 267.123.358.786   | 512           | 4,2                            | 60.677.307.173                  | 97                       | 14,3                 | 13,1                  | 11.080.176            |
| 52                 | Nariño             | 1.335.521        | 38,0            | 709                    | 72.048.678.614    | 470           | 2,3                            | 208.268.927                     | 156                      | 11,9                 | 11,9                  | 16.501.785            |
| 25                 | Cundinamarca       | 2.792.877        | 16,2            | 692                    | 54.615.755.031    | 497           | 4,6                            | 5.594.903.423                   | 609                      | 12,9                 | 12,0                  | 156.442.111           |
| 13                 | Bolívar            | 1.909.460        | 38,0            | 657                    | 151.225.357.765   | 418           | 3,8                            | 1.344.917.139                   | 250                      | 11,4                 | 9,9                   | 33.969.789            |
| 66                 | Risaralda          | 839.597          | 20,1            | 589                    | 317.723.954.861   | 441           | 1,4                            | 1.947.638.575                   | 150                      | 12,7                 | 11,9                  | 6.885.064             |
