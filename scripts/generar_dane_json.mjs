// Genera lib/dane-municipios.json a partir de data/referencia/municipios_dane.csv.
// Solo conserva lo que usa la vista territorial: código DIVIPOLA, nombre, departamento,
// coordenadas, población 2018 e IPM. Uso: node scripts/generar_dane_json.mjs
import { readFileSync, writeFileSync } from "node:fs";

const ORIGEN = "data/referencia/municipios_dane.csv";
const DESTINO = "lib/dane-municipios.json";

/** Separa una línea CSV respetando campos entre comillas ("BOGOTÁ, D.C."). */
function campos(linea) {
  const out = [];
  let actual = "", comillas = false;
  for (const c of linea) {
    if (c === '"') comillas = !comillas;
    else if (c === "," && !comillas) { out.push(actual); actual = ""; }
    else actual += c;
  }
  out.push(actual);
  return out;
}

const [cabecera, ...filas] = readFileSync(ORIGEN, "utf8").trim().split(/\r?\n/);
const col = Object.fromEntries(campos(cabecera).map((n, i) => [n, i]));
const num = (v) => (v === "" ? null : Number(v));

const municipios = filas.map(campos).map((f) => ({
  c: f[col.cod_dane],
  n: f[col.nombre],
  d: f[col.departamento],
  la: num(f[col.latitud]),
  lo: num(f[col.longitud]),
  p: num(f[col.poblacion_2018]),
  i: num(f[col.ipm]),
}));

const fuente = filas.length ? campos(filas[0])[col.fuente] : "";
writeFileSync(DESTINO, JSON.stringify({ fuente, municipios }) + "\n");
console.log(`${municipios.length} municipios → ${DESTINO}`);
