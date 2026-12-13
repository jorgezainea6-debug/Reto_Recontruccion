import { afterEach, describe, expect, it, vi } from "vitest";
import type { Pool, PoolClient } from "pg";
import { demoId } from "../database/demo-ids";
import { assertDevelopment, developmentBranch, developmentTarget, matchingPool } from "../scripts/db";
import { createPool, withTransaction } from "../src/server/db/postgres";
import { GET } from "../app/api/health/route";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

it("genera UUID v5 reproducibles con claves diferentes por entidad", () => {
  const ids = Array.from({ length: 40 }, (_, i) => demoId("necesidad", i));
  expect(new Set(ids).size).toBe(40);
  expect(ids[0]).toBe(demoId("necesidad", 0));
  expect(ids).not.toContain(demoId("actor", 0));
  for (const id of ids) expect(id).toMatch(/^[a-f\d]{8}-[a-f\d]{4}-5[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/);
});

describe("protección del destino", () => {
  it("detecta hosts, bases o modos de pooling incompatibles", () => {
    const direct = "postgres://ep-ejemplo.us-east-1.aws.neon.tech/escudo";
    const pooled = direct.replace("ejemplo.", "ejemplo-pooler.");
    expect(matchingPool(direct, pooled)).toBe(true);
    expect(matchingPool(direct, direct)).toBe(false);
    expect(matchingPool(direct, pooled.replace("ejemplo", "otro"))).toBe(false);
    expect(matchingPool(direct, pooled.replace("escudo", "otra"))).toBe(false);
  });
  it.each(["", "postgres://localhost/escudo", "postgres://example.invalid/escudo",
    "postgres://ep-ejemplo-pooler.us-east-1.aws.neon.tech/escudo"])("rechaza destinos sin autorización %#", url => {
    expect(() => developmentTarget(url)).toThrow();
  });
  it("no permite omitir la validación TLS de Neon", () => {
    expect(() => createPool("postgres://ep-ejemplo.aws.neon.tech/escudo?sslmode=no-verify")).toThrow();
  });
  it("comprueba la rama y la versión reportadas por el servidor", async () => {
    const client = (branch: string | null, version: number) => ({
      query: async () => ({ rows: [{ name: "escudo", branch, version }] }),
    }) as unknown as PoolClient;
    await expect(assertDevelopment(client(null, 170000), "neon")).rejects.toThrow();
    await expect(assertDevelopment(client("br-empty-wave-bdgty9q1", 180000), "neon")).rejects.toThrow();
    await expect(assertDevelopment(client("otra", 170000), "neon")).rejects.toThrow();
    await expect(assertDevelopment(client(developmentBranch, 150000), "neon")).rejects.toThrow();
    await expect(assertDevelopment(client(developmentBranch, 160000), "neon")).resolves.toBeUndefined();
  });
});

describe("transacciones", () => {
  it.each([true, false])("usa y libera un único cliente, éxito = %s", async success => {
    const query = vi.fn(async (command: string) => ({ command }));
    const release = vi.fn();
    const connect = vi.fn(async () => ({ query, release }));
    const result = withTransaction(async client => {
      await client.query("SELECT 1");
      if (!success) throw new Error("operación fallida");
      return 42;
    }, { connect } as unknown as Pool);
    if (success) await expect(result).resolves.toBe(42);
    else await expect(result).rejects.toThrow("operación fallida");
    expect(connect).toHaveBeenCalledOnce();
    expect(query.mock.calls.flat()).toEqual(["BEGIN", "SELECT 1", success ? "COMMIT" : "ROLLBACK"]);
    expect(release).toHaveBeenCalledExactlyOnceWith(false);
  });
  it("descarta el cliente si la reversión falla", async () => {
    const release = vi.fn();
    const query = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("desconexión"));
    const pool = { connect: async () => ({ query, release }) } as unknown as Pool;
    await expect(withTransaction(async () => { throw new Error("original"); }, pool)).rejects.toThrow("original");
    expect(release).toHaveBeenCalledExactlyOnceWith(true);
  });
});

it.each([["", "NOT_CONFIGURED"], ["valor-inválido", "UNAVAILABLE"]])(
  "health responde 503 sin divulgar detalles si PostgreSQL está %s", async (url, status) => {
    vi.stubEnv("DATABASE_URL", url);
    vi.stubEnv("CLICKHOUSE_URL", "");
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: false, postgres: status, clickhouse: "NOT_CONFIGURED" });
  });
