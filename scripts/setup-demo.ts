import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { demoId } from "../database/demo-ids";

config({ path: ".env.local", override: false, quiet: true });
const file = ".env.local";
const original = readFileSync(file, "utf8");
if (process.env.DEMO_MODE !== "true" || process.env.DEMO_CREDENTIALS ||
    /^DEMO_CREDENTIALS=.+$/m.test(original)) {
  throw new Error("Verifica DEMO_MODE y conserva las credenciales ya configuradas.");
}
const credentials = Object.fromEntries(Array.from({ length: 7 }, (_, index) =>
  [demoId("usuario", index), randomBytes(32).toString("hex")]));
const line = "DEMO_CREDENTIALS='" + JSON.stringify(credentials) + "'";
writeFileSync(file, /^DEMO_CREDENTIALS=$/m.test(original) ?
  original.replace(/^DEMO_CREDENTIALS=$/m, line) : original.trimEnd() + "\n" + line + "\n");
console.log("Accesos demo individuales guardados localmente.");
