import { randomUUID } from "node:crypto";
import { describe,it,expect,vi,beforeAll,beforeEach,afterEach,afterAll } from "vitest";
import type { Pool, PoolClient } from "pg";
import { demoId as id, emergencyId as e } from "../database/demo-ids";
import { getPresupuesto,snapshot } from "../src/server/services/presupuesto";
import { history } from "../src/server/services/auditoria";
import { listContributions } from "../src/server/services/aportes";
import { listAssignments } from "../src/server/services/asignaciones";
import { listActors } from "../src/server/services/actores";
import { listEmergencies } from "../src/server/services/emergencias";
import { getRubros } from "../src/server/services/rubros";
import { createItem,simulate,redistribute } from "../src/server/services/rubros";
import { register,newContribution,changeState,withdraw } from "../src/server/services/aportes";
import { assess } from "../src/server/services/evaluacion";
import { reserve,cancel,evaluate } from "../src/server/services/asignaciones";
import { createActor } from "../src/server/services/actores";
import { createEmergency } from "../src/server/services/emergencias";
import { type Context } from "../src/server/services/base";
import { testPool,context,next,cmd,order,enable,allocationPlan,url } from "./budget-fixtures";

vi.mock("server-only",()=>({}));

describe.skipIf(!url)("Motor B con PostgreSQL y rollback por caso",()=>{
  let pool:Pool,db:PoolClient,c:Context;
  beforeAll(()=>{pool=testPool();});
  beforeEach(async()=>{
    vi.stubEnv("DEMO_MODE","true");
    db=await pool.connect();
    await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await db.query("SET LOCAL lock_timeout='5s'");
    c=await context(db);
  });
  afterEach(async()=>{
    try { await db.query("ROLLBACK"); } finally {db.release();vi.unstubAllEnvs();}
  });
  afterAll(async()=>{await pool?.end();});
  const cut=(tipo:"VOLUNTARIO"|"INEVITABLE"="INEVITABLE")=>withdraw(next(c),{
    ...cmd(),tipo,monto:"200000000.00",aporte_id:id("aporte"),soporte_retiro:"Resolución demo",
  });
  async function buy() {
    const x=await reserve(next(c),order());
    if (!("asignacion_id" in x)) throw Error("Falta aprobación");
    return x.asignacion_id as string;
  }
  async function reviewed(changes:Record<string,string>) {
    const p=await allocationPlan(c,changes);
    const review=await simulate(c,p);
    return { ...cmd(),porcentajes:p.porcentajes,version:review.version };
  }

  it("1–7: cuadra las vistas y el servicio sin doble descuento de pagos",async()=>{
    const summary=await getPresupuesto(c,{emergencia_id:e});
    expect(summary).toMatchObject({presupuesto_total:"1000000000.00",asignado_acumulado:"720000000.00",
      pagado:"600000000.00",comprometido_pendiente:"120000000.00",saldo_global:"280000000.00",
      reserva_contingencia:"50000000.00",disponible_operativo:"230000000.00",deficit_global:"0.00"});
    expect((await db.query("SELECT * FROM escudo.v_presupuesto_emergencia WHERE emergencia_id=$1",[e]))
      .rows[0].disponible_operativo).toBe(summary.disponible_operativo);
  });

  it("registra emergencia con reserva, actor y fondos no distribuidos",async()=>{
    const event=await createEmergency(next(c),{clave_idempotencia:randomUUID(),justificacion:"Prueba",codigo:"TEST-"+randomUUID(),nombre:"Evento",tipo:"SISMO",
      descripcion:"Escenario aislado",fecha_inicio:"2026-01-01"});
    const actor=await createActor(next(c),{clave_idempotencia:randomUUID(),justificacion:"Prueba",nit:randomUUID(),nombre:"Demo",tipo:"ONG",
      departamento:"Demo",municipio:"Demo"});
    await enable(c,actor.id,"1.01",event.id);
    await createItem(next(c),{...cmd(event.id),codigo:"TEST",nombre:"Test",porcentaje_maximo:"50.0000",piso_minimo:"0.00"});
    expect((await snapshot(db,event.id)).presupuesto).toMatchObject({
      reserva_contingencia:"0.05",saldo_no_distribuido:"0.46",disponible_operativo:"0.50"});
    const sql=await db.query("SELECT * FROM escudo.v_presupuesto_emergencia WHERE emergencia_id=$1",[event.id]);
    expect(sql.rows[0].disponible_operativo).toBe("0.50");
  });

  it("8–9: promesa, verificación y habilitación por 200 millones, con reintento",async()=>{
    const payload=newContribution.parse({...cmd(),actor_id:id("actor"),monto:"200000000",
      fecha:"2026-06-08",fuente:"Demo",referencia_soporte:"A-1"});
    const a=await register(next(c),payload);
    expect((await register(next(c),payload)).id).toBe(a.id);
    await expect(register(next(c),{...payload,monto:"1.00"})).rejects.toMatchObject({code:"CLAVE_REUTILIZADA"});
    expect((await snapshot(db,e)).presupuesto.presupuesto_total).toBe("1000000000.00");
    await expect(changeState("HABILITADO")(next(c),{...cmd(),aporte_id:a.id})).rejects.toMatchObject({code:"TRANSICION_INVALIDA"});
    await changeState("VERIFICADO")(next(c),{...cmd(),aporte_id:a.id});
    await changeState("HABILITADO")(next(c),{...cmd(),aporte_id:a.id});
    const {presupuesto,rubros}=await snapshot(db,e);
    expect(presupuesto.presupuesto_total).toBe("1200000000.00");
    expect(rubros.find(r=>r.codigo==="AGUA")?.tope).toBe("360000000.00");
    const events=await db.query("SELECT tipo_evento FROM escudo.outbox WHERE entidad_id=$1",[a.id]);
    expect(events.rows.map(x=>x.tipo_evento).sort()).toEqual(["APORTE_HABILITADO","APORTE_REGISTRADO","APORTE_VERIFICADO"]);
  });
  it("impide habilitar aportes rechazados o retirados",async()=>{
    const payload=newContribution.parse({...cmd(),actor_id:id("actor"),monto:"200",fecha:"2026-06-08",
      fuente:"Demo",referencia_soporte:"A-1"});
    const a=await register(next(c),payload);
    await changeState("RECHAZADO")(next(c),{...cmd(),aporte_id:a.id});
    await expect(changeState("VERIFICADO")(next(c),{...cmd(),aporte_id:a.id})).rejects.toThrow();
    const enabled=await enable(c,id("actor"),"50");
    const payload2={...cmd(),tipo:"VOLUNTARIO" as const,monto:"50.00",aporte_id:enabled.id,soporte_retiro:"TEST"};
    const result=await withdraw(next(c),payload2);
    expect(result.aporte.estado).toBe("RETIRADO");
    expect((await withdraw(next(c),payload2)).aporte.monto_retirado).toBe("50.00");
    await expect(changeState("HABILITADO")(next(c),{...cmd(),aporte_id:enabled.id})).rejects.toThrow();
  });
  it("10–12,14: reducción inevitable, déficits, alertas y congelación",async()=>{
    const {aporte,presupuesto}=await cut();
    expect(aporte).toMatchObject({monto:"450000000.00",monto_retirado:"200000000.00"});
    expect(presupuesto).toMatchObject({presupuesto_total:"800000000.00",disponible_operativo:"40000000.00",
      deficit_por_rubro:"40000000.00"});
    const {rubros}=await snapshot(db,e);
    expect(rubros.find(r=>r.codigo==="AGUA")).toMatchObject({tope:"240000000.00",saldo:"-40000000.00",
      deficit:"40000000.00",disponible:"0.00",estado:"EXCEDIDO"});
    expect(rubros.find(r=>r.codigo==="LOGISTICA")).toMatchObject({estado:"LLENO",tope:"40000000.00"});
    expect((await assess(c,order())).result.motivos).toEqual(expect.arrayContaining(["RUBRO_EXCEDIDO","SALDO_ACTOR_INSUFICIENTE"]));
    const audit=await db.query(`SELECT valor_nuevo->>'soporte_retiro' AS soporte FROM escudo.auditoria
      WHERE entidad_id=$1 AND accion='APORTE_RETIRADO'`,[id("aporte")]);
    expect(audit.rows[0].soporte).toBe("Resolución demo");
    expect((await db.query("SELECT 1 FROM escudo.outbox WHERE tipo_evento='RUBRO_EXCEDIDO' AND payload->>'emergencia_id'=$1",[e])).rowCount).toBe(1);
  });
  it("13: rechaza el retiro voluntario comprometido y revierte la transacción",async()=>{
    await db.query("SAVEPOINT previo");
    await expect(cut("VOLUNTARIO")).rejects.toMatchObject({code:"RETIRO_COMPROMETE_OBLIGACIONES"});
    await db.query("ROLLBACK TO SAVEPOINT previo");
    expect((await snapshot(db,e)).presupuesto.presupuesto_total).toBe("1000000000.00");
  });
  it("nunca suma saldos positivos para ocultar un déficit global",async()=>{
    await withdraw(next(c),{...cmd(),tipo:"INEVITABLE",monto:"400000000.00",aporte_id:id("aporte"),soporte_retiro:"TEST"});
    expect((await snapshot(db,e)).presupuesto).toMatchObject({
      saldo_global:"-120000000.00",deficit_global:"120000000.00",disponible_operativo:"0.00"});
  });
  it("15–18: protege suma, piso en COP y la simulación sin escrituras",async()=>{
    await db.query("UPDATE escudo.rubros SET piso_minimo=49000000 WHERE id=$1",[id("rubro",5)]);
    const original=await snapshot(db,e);
    const simulation=await simulate(c,await allocationPlan(c,{RESERVA:"1.0000",AGUA:"35.0000"}));
    expect(simulation.restricciones).toEqual(expect.arrayContaining(["PISO_MINIMO","PORCENTAJE_EXCESIVO"]));
    expect(await snapshot(db,e)).toEqual(original);
    await expect(redistribute(next(c),await reviewed({AGUA:"31.0000"}))).rejects.toMatchObject({code:"REASIGNACION_INVALIDA"});
    const p=await allocationPlan(c,{});
    p.porcentajes[1]=p.porcentajes[0];
    await expect(simulate(c,p)).rejects.toMatchObject({code:"CONJUNTO_INVALIDO"});
  });
  it("19: regulariza parcialmente y cierra la alerta de agua al cubrirla",async()=>{
    await cut();
    const pending=()=>db.query("SELECT estado FROM escudo.alertas WHERE emergencia_id=$1 AND tipo='RUBRO_EXCEDIDO'",[e]);
    const part=await redistribute(next(c),await reviewed({AGUA:"32.5000",RESERVA:"2.5000"}));
    expect(part.presupuesto.deficit_por_rubro).toBe("20000000.00");
    expect((await pending()).rows[0].estado).toBe("ABIERTA");
    const final=await redistribute(next(c),await reviewed({AGUA:"35.0000",RESERVA:"0.0000"}));
    expect(final.presupuesto.deficit_por_rubro).toBe("0.00");
    expect((await pending()).rows[0].estado).toBe("CERRADA");
  });
  it("no acepta una simulación anterior a una reserva",async()=>{
    const plan=await reviewed({AGUA:"29.0000",RESERVA:"6.0000"});
    await buy();
    await expect(redistribute(next(c),plan)).rejects.toMatchObject({code:"SIMULACION_DESACTUALIZADA"});
  });
  it("20–21: reserva 15 millones, conserva la evaluación y compromete una única fuente",async()=>{
    const p=order();
    expect((await evaluate(next(c),p)).estado).toBe("ELEGIBLE");
    expect((await snapshot(db,e)).rubros[0].saldo).toBe("20000000.00");
    const x=await reserve(next(c),p);
    expect(x).toMatchObject({estado:"ASIGNADA",respaldos:[{aporte_id:id("aporte"),monto:"15000000.00"}]});
    expect((await snapshot(db,e)).rubros[0].saldo).toBe("5000000.00");
    expect(await reserve(next(c),p)).toEqual(x);
    await expect(reserve(next(c),{...p,cantidad:"1.0000"})).rejects.toMatchObject({code:"CLAVE_REUTILIZADA"});
    await expect(reserve(await context(db,0),p)).rejects.toMatchObject({code:"CLAVE_REUTILIZADA"});
  });
  it("22,30: persiste decisión bloqueada y alerta sin convertir el reintento en reserva",async()=>{
    const p=order({precio_unitario:"2500",proveedor_id:id("proveedor",1)});
    const result=await reserve(next(c),p);
    expect(result).toMatchObject({estado:"BLOQUEADA",motivos:["RUBRO_INSUFICIENTE"]});
    const {rows}=await db.query(`SELECT s.estado,a.id AS reserva,l.tipo FROM escudo.solicitudes s
      LEFT JOIN escudo.asignaciones a ON a.solicitud_id=s.id JOIN escudo.alertas l ON l.solicitud_id=s.id
      WHERE s.clave_idempotencia=$1`,[p.clave_idempotencia]);
    expect(rows).toEqual([{estado:"BLOQUEADA",reserva:null,tipo:"PRESUPUESTO"}]);
    await enable(c,id("actor"),"200000000");
    expect(await reserve(next(c),p)).toEqual(result);
  });
  it.each([
    ["SALDO_ACTOR_INSUFICIENTE",{actor_id:id("actor",4)}],
    ["CUPO_PROVEEDOR_INSUFICIENTE",{proveedor_id:id("proveedor",17)}],
    ["PROVEEDOR_NO_VALIDADO",{proveedor_id:id("proveedor",18)}],
    ["PROVEEDOR_INHABILITADO",{proveedor_id:id("proveedor",19)}],
    ["RUBRO_CONTINGENCIA",{rubro_id:id("rubro",5)}],
    ["RELACION_INVALIDA",{necesidad_id:id("necesidad",1)}],
    ["RELACION_INVALIDA",{rubro_id:randomUUID()}],
    ["MONTO_INVALIDO",{precio_unitario:"0"}],
  ] as const)("23–28: bloquea %s",async(code,fields)=>{
    const r=await reserve(next(c),order(fields));
    expect(r.motivos).toContain(code);
    expect(r.estado).toBe("BLOQUEADA");
    if (!r.solicitud_id) expect((await db.query("SELECT 1 FROM escudo.intentos_bloqueados WHERE emergencia_id=$1",[e])).rowCount).toBe(1);
    expect((await snapshot(db,e)).presupuesto.asignado_acumulado).toBe("720000000.00");
  });
  it("29: separa fondos por destino y evita reutilizarlos",async()=>{
    const actor=id("actor",4);
    const a=await enable(c,actor,"20000000",e,{municipio_id:"D0002",rubro_id:id("rubro")});
    const incompatible=await assess(c,order({actor_id:actor}));
    expect(incompatible.result.motivos).toContain("RESTRICCION_FINANCIACION");
    const p=order({actor_id:actor,municipio_id:"D0002"});
    expect(await reserve(next(c),p)).toMatchObject({respaldos:[{aporte_id:a.id,monto:"15000000.00"}]});
    const remaining=await assess(c,p);
    expect(remaining.result.saldo_financiable).toBe("15000000.00");
    expect((await assess(c,order({actor_id:actor}))).result.saldo_financiable).toBe("10000000.00");
  });
  it("36–38: cancelación parcial y total libera solo una vez",async()=>{
    const assignment=await buy();
    const p={...cmd(),asignacion_id:assignment,monto:"5000000.00"};
    const part=await cancel(next(c),p);
    expect(part.asignacion.estado).toBe("PARCIALMENTE_CANCELADA");
    expect(part.presupuesto.asignado_acumulado).toBe("730000000.00");
    expect((await cancel(next(c),p)).liberado).toBe("5000000.00");
    const done=await cancel(next(c),{...cmd(),asignacion_id:assignment});
    expect(done.asignacion.estado).toBe("CANCELADA");
    expect(done.liberado).toBe("10000000.00");
    expect(done.presupuesto.asignado_acumulado).toBe("720000000.00");
    expect((await db.query("SELECT liberado FROM escudo.asignacion_aportes WHERE asignacion_id=$1",[assignment]))
      .rows[0].liberado).toBe("15000000.00");
    await expect(cancel(next(c),{...p,clave_idempotencia:randomUUID()})).rejects.toMatchObject({code:"CANCELACION_INVALIDA"});
  });
  it.each([0,3,4])("39: impide liberar la asignación documentada %i",async i=>{
    await expect(cancel(next(c),{...cmd(),asignacion_id:id("asignacion",i)}))
      .rejects.toMatchObject({code:"OBLIGACION_DOCUMENTAL"});
  });
  it("41–42: limita al actor y al revisor",async()=>{
    const actor=await context(db,0);
    await expect(reserve(actor,order({actor_id:id("actor",1)}))).rejects.toMatchObject({status:403});
    await expect(redistribute(actor,await reviewed({AGUA:"31.0000",SALUD:"19.0000"}))).rejects.toMatchObject({status:403});
    await expect(reserve(await context(db,6),order())).rejects.toMatchObject({status:403});
  });
  it("AUDITOR: consulta todo el alcance de solo lectura y no puede escribir",async()=>{
    const auditor=await context(db,7);
    expect(auditor.user.rol).toBe("AUDITOR");
    const q={emergencia_id:e,limite:100,desplazamiento:0};
    expect((await getPresupuesto(auditor,{emergencia_id:e})).disponible_operativo).toBe("230000000.00");
    expect((await getRubros(auditor,{emergencia_id:e})).length).toBe(6);
    expect((await listContributions(auditor,q)).length).toBe(5);
    expect((await listAssignments(auditor,q)).length).toBe(5);
    for (const tipo of ["auditoria","movimientos","observadas"] as const)
      expect((await history(auditor,{...q,tipo})).length).toBeGreaterThan(0);
    const before=(await db.query("SELECT count(*)::int n FROM escudo.operaciones")).rows[0].n;
    const writes=[
      ()=>register(next(auditor),newContribution.parse({...cmd(),actor_id:id("actor"),monto:"1000.00",fuente:"X",
        referencia_soporte:"S",fecha:"2026-06-01"})),
      ()=>changeState("HABILITADO")(next(auditor),{...cmd(),aporte_id:id("aporte")}),
      ()=>withdraw(next(auditor),{...cmd(),tipo:"VOLUNTARIO",monto:"1.00",aporte_id:id("aporte"),soporte_retiro:"S"}),
      ()=>reserve(next(auditor),order()),
      ()=>evaluate(next(auditor),order()),
      ()=>simulate(auditor,{emergencia_id:e,porcentajes:[]}),
      ()=>cancel(next(auditor),{...cmd(),asignacion_id:id("asignacion",1)}),
      ()=>createActor(next(auditor),{nit:"DEMO-X",nombre:"X",tipo:"ONG",departamento:"D",municipio:"M",
        clave_idempotencia:randomUUID(),justificacion:"Prueba auditor"}),
      ()=>createEmergency(next(auditor),{codigo:"X-"+randomUUID(),nombre:"X",tipo:"X",descripcion:"Prueba auditor",
        fecha_inicio:"2026-06-01",clave_idempotencia:randomUUID(),justificacion:"Prueba auditor"}),
    ];
    for (const w of writes) await expect(w()).rejects.toMatchObject({status:403,code:"ACCESO_DENEGADO"});
    expect((await db.query("SELECT count(*)::int n FROM escudo.operaciones")).rows[0].n).toBe(before);
  });
  it("pagina listados en orden estable sin repetir filas",async()=>{
    const all=await history(c,{emergencia_id:e,tipo:"auditoria",limite:500,desplazamiento:0});
    const first=await history(c,{emergencia_id:e,tipo:"auditoria",limite:5,desplazamiento:0});
    const second=await history(c,{emergencia_id:e,tipo:"auditoria",limite:5,desplazamiento:5});
    expect(first.length).toBe(5);
    expect(second.length).toBe(5);
    expect([...first,...second].map(r=>r.id)).toEqual(all.slice(0,10).map(r=>r.id));
    expect((await listAssignments(c,{emergencia_id:e,limite:2,desplazamiento:4})).length).toBe(1);
    expect((await listActors(c,{limite:2,desplazamiento:0})).length).toBe(2);
    expect((await listEmergencies(c,{limite:100,desplazamiento:0})).some(x=>x.id===e)).toBe(true);
  });
  it("43–44: audita y encola los hechos con correlación",async()=>{
    await enable(c,id("actor"),"200000000");
    await buy();
    const {rows}=await db.query(`SELECT a.accion,o.estado,o.payload FROM escudo.auditoria a
      JOIN escudo.outbox o ON o.entidad_id=a.entidad_id AND o.tipo_evento=a.accion
      AND o.payload->>'correlation_id'=a.correlation_id::text WHERE a.emergencia_id=$1`,[e]);
    expect(rows.map(r=>r.accion)).toEqual(expect.arrayContaining(["APORTE_REGISTRADO","APORTE_HABILITADO",
      "TOPES_MODIFICADOS","SOLICITUD_EVALUADA","ASIGNACION_CREADA"]));
    expect(rows.every(r=>r.estado==="PENDIENTE")).toBe(true);
    expect(rows.find(r=>r.accion==="ASIGNACION_CREADA").payload.controles_estadisticos).toBe("NO_EVALUADOS");
  });
  it("46: sin excepción explícita retiene y no reserva",async()=>{
    const r=await reserve(next(c),order({autorizar_demo:false}));
    expect(r).toMatchObject({estado:"REVISION",riesgo_integral:"NO_EVALUADO",controles_estadisticos:"NO_EVALUADOS"});
    expect((await snapshot(db,e)).presupuesto.asignado_acumulado).toBe("720000000.00");
  });
  it("47: el modo demo no opera con una emergencia real",async()=>{
    await db.query("UPDATE escudo.emergencias SET es_demo=false WHERE id=$1",[e]);
    await expect(reserve(next(c),order())).rejects.toMatchObject({status:404});
    await expect(cut()).rejects.toMatchObject({status:404});
  });
});
