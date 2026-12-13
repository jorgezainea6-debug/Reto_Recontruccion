import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { z } from "zod";
import { demoId } from "../database/demo-ids";

// Genera una credencial aleatoria por usuario demo en .env.local.
// Si ya existe un mapa, conserva cada valor y solo agrega los usuarios que falten.
// Nunca imprime credenciales.
const users = 8;
config({ path: ".env.local", override: false, quiet: true });
const file = ".env.local";
const original = readFileSync(file, "utf8");
if (process.env.DEMO_MODE !== "true") throw new Error("Configura DEMO_MODE=true antes de generar accesos demo.");

const lines = original.split(/\r?\n/).filter(line => /^DEMO_CREDENTIALS=.+$/.test(line));
if (lines.length > 1) throw new Error("Hay más de una línea DEMO_CREDENTIALS. Deja solo una.");
const raw = process.env.DEMO_CREDENTIALS ?? "";
const parsed = z.record(z.uuid(), z.string().min(32)).safeParse(raw ? JSON.parse(raw) : {});
if (!parsed.success) throw new Error("DEMO_CREDENTIALS no tiene el formato esperado. Revísalo sin compartirlo.");
if (raw && !lines.length) throw new Error("DEMO_CREDENTIALS viene del entorno del proceso. Edita ese origen.");

const credentials = { ...parsed.data };
let added = 0;
for (let index = 0; index < users; index++) {
  const id = demoId("usuario", index);
  if (!credentials[id]) {
    credentials[id] = randomBytes(32).toString("hex");
    added++;
  }
}
if (!added) {
  console.log("Accesos demo completos. No se modificó .env.local.");
} else {
  const line = "DEMO_CREDENTIALS='" + JSON.stringify(credentials) + "'";
  const updated = lines.length ? original.replace(/^DEMO_CREDENTIALS=.+$/m, () => line)
    : /^DEMO_CREDENTIALS=$/m.test(original) ? original.replace(/^DEMO_CREDENTIALS=$/m, () => line)
    : original.trimEnd() + "\n" + line + "\n";
  writeFileSync(file, updated);
  console.log(`Accesos demo guardados localmente. Usuarios agregados: ${added}.`);
}
