import { describe, expect, it, vi, afterEach } from "vitest";
import { cap, money, amount, percent, page, scopedPage } from "../src/server/services/base";
import { reservation } from "../src/server/services/asignaciones";
import { distribute, restrictions } from "../src/server/services/financiacion";
import { identify, issue, sessionId } from "../src/server/session";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { POST } from "../app/api/asignaciones/route";
import { DELETE as cerrarSesion } from "../app/api/sesion/route";

vi.mock("server-only",()=>({}));
afterEach(()=>vi.unstubAllEnvs());

describe("cálculos y contratos",()=>{
  it("trunca los topes y redondea la factura a centavos",()=>{
    expect(money(cap("1.01","50.0000"))).toBe("0.50");
    expect(money("1.005")).toBe("1.01");
    expect(money(cap("999999999999999999.99","99.9999"))).toBe("999998999999999999.99");
  });
  it("rechaza porcentajes negativos, demasiado grandes y números inexactos",()=>{
    for (const p of ["-1","100.0001","3.00005",1]) expect(percent.safeParse(p).success).toBe(false);
    expect(amount.safeParse(12.34).success).toBe(false);
    expect(amount.parse("12")).toBe("12.00");
  });
  it("no acepta un total, rol o usuario del navegador",()=>{
    const p = { emergencia_id:randomUUID(),proveedor_id:randomUUID(),rubro_id:randomUUID(),
      producto_id:randomUUID(),actor_id:randomUUID(),municipio_id:"D0001",cantidad:"1",precio_unitario:"2",
      clave_idempotencia:"prueba-123",justificacion:"Ensayo" };
    expect(reservation.parse(p).cantidad).toBe("1.0000");
    for (const extra of ["usuario_id","rol","monto_total"]) {
      expect(reservation.safeParse({...p,[extra]:"1"}).success).toBe(false);
    }
  });
  it("no confunde restricciones desconocidas con libre destinación",()=>{
    expect(restrictions.safeParse({es_demo:true}).success).toBe(true);
    expect(restrictions.safeParse({destino:"OTRO"}).success).toBe(false);
    expect(distribute([{aporte_id:"a",disponible:"0.10"},{aporte_id:"b",disponible:"0.30"}],"0.30"))
      .toEqual([{aporte_id:"a",monto:"0.10"},{aporte_id:"b",monto:"0.20"}]);
  });
  it("pagina los listados con límites acotados y valores por defecto",()=>{
    expect(page.parse({})).toEqual({limite:100,desplazamiento:0});
    expect(page.parse({limite:"25",desplazamiento:"50"})).toEqual({limite:25,desplazamiento:50});
    for (const bad of [{limite:"0"},{limite:"501"},{limite:"1.5"},{desplazamiento:"-1"},{limite:"x"},{otro:"1"}])
      expect(page.safeParse(bad).success).toBe(false);
    expect(scopedPage.safeParse({limite:"10"}).success).toBe(false);
  });
});

describe("sesiones de demostración",()=>{
  it("rechaza una escritura sin cookie",async()=>{
    const response = await POST(new NextRequest("http://localhost/api/asignaciones",{method:"POST"}));
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("SESION_INVALIDA");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });
  it("comprueba la credencial, firma, vigencia y modo",()=>{
    const id=randomUUID(), credential=randomUUID();
    vi.stubEnv("DEMO_MODE","true");
    vi.stubEnv("SESSION_SECRET",randomUUID());
    vi.stubEnv("DEMO_CREDENTIALS",JSON.stringify({[id]:credential}));
    expect(identify(credential)).toBe(id);
    expect(()=>identify(randomUUID())).toThrow();
    const token=issue(id);
    expect(sessionId(token)).toBe(id);
    expect(()=>sessionId(token.replace(id,randomUUID()))).toThrow();
    vi.useFakeTimers();
    try {
      vi.advanceTimersByTime(3601000);
      expect(()=>sessionId(token)).toThrow();
    } finally { vi.useRealTimers(); }
    vi.stubEnv("DEMO_MODE","false");
    expect(()=>identify(credential)).toThrow();
  });
  it("cierra la sesión borrando la cookie, incluso sin sesión vigente",async()=>{
    const response=await cerrarSesion(new NextRequest("http://localhost/api/sesion",{method:"DELETE"}));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ok:true,data:{sesion:"CERRADA"}});
    const cookie=response.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^escudo_demo=;/);
    expect(cookie).toMatch(/Max-Age=0/i);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/api/);
    const foreign=new NextRequest("http://localhost/api/sesion",{method:"DELETE",headers:{origin:"https://otro.invalid"}});
    expect((await cerrarSesion(foreign)).status).toBe(403);
  });
  it("rechaza peticiones de otro origen antes de consultar datos",async()=>{
    vi.stubEnv("SESSION_SECRET",randomUUID());
    const request=new NextRequest("http://localhost/api/asignaciones",{method:"POST",
      headers:{origin:"https://otro.invalid",cookie:"escudo_demo="+issue(randomUUID())}});
    expect((await POST(request)).status).toBe(403);
  });
});
