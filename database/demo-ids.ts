import { createHash } from "node:crypto";

export const demoCode = "ESCUDO-DEMO-001";

// UUID v5 con namespace URL. Cada entidad conserva su ID aunque cambie el orden de carga.
export function demoId(entity: string, index = 0) {
  const digest = createHash("sha1")
    .update(Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex"))
    .update(`https://escudo.example.invalid/${demoCode}/${entity}/${index}`)
    .digest().subarray(0, 16);
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export const emergencyId = demoId("emergencia");
export const municipality = (i: number) => `D${String(i + 1).padStart(4, "0")}`;
