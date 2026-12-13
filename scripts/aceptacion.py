"""Criterios de aceptación del reto (adenda, sección 7) ejecutados contra la API real del backend.

Prueba de caja negra: usa solo HTTP, con la sesión del rol que haría cada paso (control dual incluido).
Pensada para una base de desarrollo LOCAL recién sembrada (escudo_dev); escribe datos de prueba.

    python -m scripts.aceptacion --base http://localhost:3100 --credenciales /ruta/.env.local

  --credenciales   archivo con DEMO_CREDENTIALS (mapa usuario → credencial) del backend. Nunca se imprime.
Salida: docs/aceptacion.md (tabla con evidencia por criterio) y data/processed/aceptacion.json.
Requisitos: backend con DEMO_MODE=true y, para los criterios 11–12, ML_API_URL apuntando a /api/py.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import re
import traceback
import uuid
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import requests

from escudo.config import DIR_DATOS_PROC, RAIZ

NS = "https://escudo.example.invalid/ESCUDO-DEMO-001"
CATALOGO_DIAN = "ESCUDO-CATALOGO-SINTETICO-NO-OFICIAL"
PDF = b"%PDF-1.4\n% prueba de aceptacion ESCUDO\n"


def demo_id(entidad: str, i: int = 0) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"{NS}/{entidad}/{i}"))


def cufe_sintetico(nit: str, numero: str, fecha: str, total: str) -> str:
    n = lambda v: re.sub(r"[^0-9A-Z]", "", v.upper())  # noqa: E731
    num = re.sub(r"[\s-]+", "", numero.upper())
    return hashlib.sha384("|".join([CATALOGO_DIAN, n(nit), num, fecha, total]).encode()).hexdigest().upper()


def soporte(nombre: str, extra: str) -> dict:
    datos = PDF + extra.encode()          # contenido distinto → hash distinto
    return {"nombre_archivo": nombre, "tipo_mime": "application/pdf", "contenido_base64": base64.b64encode(datos).decode()}


@dataclass
class Resultado:
    numero: int
    criterio: str
    estado: str = "PENDIENTE"            # CUMPLE | NO_CUMPLE | PARCIAL | ERROR
    evidencia: list[str] = field(default_factory=list)
    nota: str = ""


class Sesion:
    def __init__(self, base: str, credencial: str, rol: str):
        self.base, self.rol = base.rstrip("/"), rol
        self.s = requests.Session()
        self.s.headers.update({"Origin": self.base, "Content-Type": "application/json"})
        r = self.s.post(f"{self.base}/api/sesion", json={"credencial": credencial}, timeout=30)
        r.raise_for_status()

    def get(self, ruta: str, **params):
        r = self.s.get(f"{self.base}/api/{ruta}", params=params, timeout=60)
        return r.status_code, r.json()

    def post(self, ruta: str, cuerpo: dict, escritura: bool = True):
        if escritura:
            cuerpo = {**cuerpo, "clave_idempotencia": f"aceptacion-{uuid.uuid4().hex[:16]}",
                      "justificacion": f"Prueba de aceptación: {ruta}"}
        r = self.s.post(f"{self.base}/api/{ruta}", json=cuerpo, timeout=60)
        return r.status_code, r.json()


def id_asignacion(resp: dict) -> str | None:
    d = resp.get("data") or {}
    return (d.get("asignacion") or {}).get("id") or d.get("asignacion_id")


def codigo(resp: dict) -> str:
    if resp.get("ok"):
        d = resp.get("data")
        return str(d.get("estado") if isinstance(d, dict) else "OK")
    e = resp.get("error", {})
    det = e.get("details") or {}
    return f"{e.get('code')} {det.get('motivos') or ''}".strip()


class Aceptacion:
    def __init__(self, base: str, credenciales: dict[str, str], ml: str = "http://127.0.0.1:8001/api/py"):
        self.ml = ml.rstrip("/")
        self.E = demo_id("emergencia")
        rol = lambda i, n: Sesion(base, credenciales[demo_id("usuario", i)], n)  # noqa: E731
        self.actor = [rol(i, f"ACTOR{i + 1}") for i in range(2)]
        self.coord, self.revisor, self.auditor = rol(5, "COORDINADOR"), rol(6, "REVISOR"), rol(7, "AUDITOR")
        self.ctx: dict = {}
        self.resultados: list[Resultado] = []

    # ------------------------------------------------------------------ utilidades
    def compra(self, rubro: int, producto: int, municipio: int, proveedor: str, cantidad: int, precio: int,
               actor: int = 0, autorizar: bool = True) -> dict:
        return {"emergencia_id": self.E, "actor_id": demo_id("actor", actor), "proveedor_id": proveedor,
                "rubro_id": demo_id("rubro", rubro), "producto_id": demo_id("producto", producto),
                "municipio_id": f"D{municipio + 1:04d}", "necesidad_id": demo_id("necesidad", municipio * 5 + rubro),
                "cantidad": f"{cantidad}.0000", "precio_unitario": f"{precio}.0000", "autorizar_demo": autorizar}

    def rubros(self) -> dict[str, dict]:
        _, r = self.coord.get("rubros", emergencia_id=self.E)
        return {x["codigo"]: x for x in r["data"]}

    def correr(self, numero: int, nombre: str, fn) -> None:
        res = Resultado(numero, nombre)
        try:
            fn(res)
            if res.estado == "PENDIENTE":
                res.estado = "CUMPLE"
        except AssertionError as e:
            res.estado = res.estado if res.estado in ("PARCIAL",) else "NO_CUMPLE"
            res.nota = res.nota or str(e)
        except Exception as e:  # noqa: BLE001
            res.estado = "ERROR"
            res.nota = f"{type(e).__name__}: {e}"
            res.evidencia.append(traceback.format_exc(limit=1).strip().splitlines()[-1])
        self.resultados.append(res)
        print(f"[{res.estado:9}] {numero:2}. {nombre} {('— ' + res.nota) if res.nota else ''}")

    # ------------------------------------------------------------------ 1–4 proveedores
    def c01_02_03(self, r1: Resultado, r2: Resultado, r3: Resultado) -> None:
        nit = "DEMO-N-1"
        st, ins = self.coord.post("proveedores", {"emergencia_id": self.E, "nit": nit, "razon_social": "Proveedor local nuevo DEMO",
                                                   "fecha_constitucion": "2026-05-20", "actividad_economica": "Comercio de víveres",
                                                   "departamento": "Departamento DEMO", "municipio": "Municipio DEMO 3",
                                                   "tamano": "MICRO", "cupo_solicitado": "20000000.00"})
        r2.evidencia.append(f"POST /api/proveedores (COORDINADOR, emergencia activa) → {st} {codigo(ins)}")
        assert st == 200, f"inscripción rechazada: {codigo(ins)}"
        pid = ins["data"]["proveedor_id"]
        self.ctx["proveedor_nuevo"] = pid
        st, val = self.revisor.post("proveedores/validar", {"emergencia_id": self.E, "proveedor_id": pid, "rut_validado": True,
                                                             "beneficiarios_finales_verificados": True,
                                                             "cupo_autorizado": "20000000.00"})
        d = val.get("data", {})
        r1.evidencia += [f"POST /api/proveedores → 200 (inscripción PENDIENTE)",
                         f"POST /api/proveedores/validar (REVISOR) → {st} {d.get('inscripcion', {}).get('estado_validacion')}",
                         f"RUES: {d.get('rues', {}).get('resultado') or d.get('rues')} (oficial: {d.get('rues', {}).get('oficial')})",
                         f"Modelo 2: {d.get('modelo', {}).get('estado')} origen {d.get('modelo', {}).get('origen')} efecto {d.get('modelo', {}).get('efecto')}"]
        assert st == 200 and d.get("inscripcion", {}).get("estado_validacion") == "VALIDADO", codigo(val)
        cupo = d["inscripcion"]["cupo_autorizado"]
        self.ctx["cupo_inicial"] = cupo
        r3.evidencia.append(f"cupo solicitado 20.000.000 → cupo autorizado {cupo} · cupo_reducido={d.get('cupo_reducido')} "
                            f"· motivos {d.get('motivos_cupo_reducido')} · objetivo {d.get('cupo_objetivo')}")
        assert d.get("cupo_reducido") is True and float(cupo) < 20_000_000, "no se redujo el cupo inicial"
        r2.evidencia.append(f"proveedor sin historial en SECOP: modelo {d.get('modelo', {}).get('estado')} → "
                            f"efecto {d.get('modelo', {}).get('efecto')} (no excluido)")
        if "HISTORIAL_INSUFICIENTE" not in (d.get("motivos_cupo_reducido") or []):
            r3.nota = ("El cupo se reduce solo por inscripción tardía; la adenda pide reducirlo «para proveedores sin "
                       "historial suficiente».")
            r3.estado = "PARCIAL"

    def c04(self, r: Resultado) -> None:
        pid = self.ctx["proveedor_nuevo"]
        st, a = self.coord.post("asignaciones", self.compra(1, 3, 6, pid, 20, 230000, actor=0))
        det = a.get("data") or (a.get("error", {}).get("details") or {})
        r.evidencia.append(f"asignación 20 colchonetas × $230.000 con el proveedor nuevo → {st} {det.get('estado') or codigo(a)}")
        hallazgos = [(h.get("tipo"), "revisión" if h.get("requiere_revision") else "aviso") for h in det.get("hallazgos") or []]
        if hallazgos or det.get("version_politica"):
            r.evidencia.append(f"hallazgos {hallazgos} · política {det.get('version_politica')} (P2-04: historial insuficiente "
                               "dentro del cupo progresivo → aviso, sin revisión)")
        if det.get("estado") == "REVISION":
            # Política de la Fase D: historial insuficiente → revisión humana (no exclusión). El REVISOR decide cada alerta.
            sid = det.get("solicitud_id")
            _, al = self.revisor.get("alertas", emergencia_id=self.E, solicitud_id=sid, estado="ABIERTA", limite=50)
            tipos = [x.get("tipo") for x in al.get("data", [])]
            for alerta in al.get("data", []):
                st, a = self.revisor.post("revisiones", {"emergencia_id": self.E, "alerta_id": alerta["id"], "decision": "APROBAR"})
            r.evidencia.append(f"revisión humana (REVISOR) de {tipos} → {st} {codigo(a)}")
        assert st == 200 and (a.get("data") or {}).get("estado") == "ASIGNADA", codigo(a)
        st, f = self.factura(self.actor[0], id_asignacion(a), "FE-3101", "2026-06-20", 20, 230000, "4600000.00",
                             "FE-3101.pdf", nit="DEMO-N-1", producto=3)
        r.evidencia.append(f"factura FE-3101 (ACTOR 1) → {st} {codigo(f)}")
        assert st == 200, codigo(f)
        fid = f["data"]["factura"]["id"]
        st, v = self.revisor.post("facturas/validar", {"emergencia_id": self.E, "factura_id": fid, "decision": "APROBAR"})
        st, rec = self.actor[0].post("recibidos", {"emergencia_id": self.E, "factura_id": fid, "numero_constancia": "CR-CUPO-1",
                                                   "cantidad_recibida": "20.0000", "fecha_recibido": "2026-06-21",
                                                   "municipio_id": "D0007", "producto_id": demo_id("producto", 3),
                                                   "responsable": "Coordinación municipal", "soporte": soporte("CR-CUPO.pdf", "CR-CUPO")})
        assert st == 200, codigo(rec)
        st, val = self.revisor.post("recibidos/validar", {"emergencia_id": self.E, "recibido_id": rec["data"]["recibido"]["id"],
                                                          "decision": "APROBAR"})
        inc = (val.get("data") or {}).get("cupo") or {}
        r.evidencia.append(f"recibido de 20 validado (REVISOR) → {st}; cupo {inc.get('cupo_anterior')} → {inc.get('cupo_nuevo')} "
                           f"(+{inc.get('valor_entregado')}, objetivo {inc.get('cupo_objetivo')})")
        _, prov = self.coord.get("proveedores", emergencia_id=self.E)
        fila = next((p for p in prov.get("data", []) if p.get("proveedor_id") == pid), {})
        r.evidencia.append(f"GET /api/proveedores → cupo autorizado {fila.get('cupo_autorizado')}")
        _, au = self.auditor.get("auditoria", emergencia_id=self.E, limite=500)
        r.evidencia.append(f"auditoría CUPO_INCREMENTADO: {sum(x.get('accion') == 'CUPO_INCREMENTADO' for x in au.get('data', []))} registro(s)")
        assert float(fila.get("cupo_autorizado") or 0) > float(self.ctx["cupo_inicial"]), "el cupo no aumentó"

    # ------------------------------------------------------------------ 9–12 asignaciones y modelos
    def c09(self, r: Resultado) -> None:
        st, a = self.coord.post("asignaciones", self.compra(0, 0, 5, demo_id("proveedor", 0), 10000, 1500, actor=0))
        d = a.get("data", {})
        r.evidencia += [f"POST /api/asignaciones (agua, 10.000 × $1.500, DEMO-P-1) → {st} {d.get('estado')}",
                        f"modelos: precio {d.get('modelos', {}).get('precio', {}).get('estado')} "
                        f"({d.get('modelos', {}).get('precio', {}).get('origen')}), proveedor "
                        f"{d.get('modelos', {}).get('proveedor', {}).get('estado')}; controles_estadisticos={d.get('controles_estadisticos')}"]
        assert st == 200 and d.get("estado") == "ASIGNADA", codigo(a)
        self.ctx["asig_agua"] = id_asignacion(a)
        st, b = self.coord.post("asignaciones", self.compra(0, 0, 5, demo_id("proveedor", 0), 1000, 1500, actor=1))
        self.ctx["asig_agua_actor2"] = id_asignacion(b)
        r.evidencia.append(f"segunda asignación (actor 2, mismo proveedor) → {st} {codigo(b)}")

    def c10(self, r: Resultado) -> None:
        st, a = self.coord.post("asignaciones", self.compra(1, 3, 6, self.ctx["proveedor_nuevo"], 100, 230000, actor=0))
        r.evidencia.append(f"POST /api/asignaciones (100 colchonetas × $230.000 = $23 M) con el proveedor nuevo "
                           f"(cupo {self.ctx.get('cupo_inicial')}) → {st} {codigo(a)}")
        motivos = (a.get("error", {}).get("details") or {}).get("motivos") or (a.get("data") or {}).get("motivos") or []
        assert "CUPO_PROVEEDOR_INSUFICIENTE" in motivos, f"no se bloqueó por cupo: {codigo(a)}"

    def c11(self, r: Resultado) -> None:
        st, a = self.coord.post("asignaciones/evaluar", self.compra(1, 3, 6, demo_id("proveedor", 2), 100, 520000), escritura=False)
        d = a.get("data", {})
        p = d.get("modelos", {}).get("precio", {})
        r.evidencia += [f"POST /api/asignaciones/evaluar (colchoneta a $520.000) → {st} {d.get('estado')} hallazgos {d.get('hallazgos')}",
                        f"modelo de precios: {p.get('estado')} origen {p.get('origen')} {p.get('version')} · referencia "
                        f"{p.get('precio_referencia')} · límite {p.get('limite_superior')} · desviación {p.get('desviacion_pct')} %",
                        f"explicación: {p.get('explicacion', '')[:160]}"]
        assert "SOBRECOSTO_DETECTADO" in json.dumps(d.get("hallazgos")), "sin hallazgo de sobrecosto"
        if p.get("origen") != "REAL":
            r.estado, r.nota = "PARCIAL", "Detectado con fixtures SIMULADO, no con el modelo entrenado (falta ML_API_URL)."

    def c12(self, r: Resultado) -> None:
        st, a = self.coord.post("asignaciones", self.compra(2, 6, 7, demo_id("proveedor", 15), 50, 120000, actor=0))
        det = a.get("data") or (a.get("error", {}).get("details") or {})
        prov = det.get("modelos", {}).get("proveedor", {})
        r.evidencia += [f"POST /api/asignaciones (botiquines, proveedor DEMO-P-16 perfil ATIPICO_SINTETICO) → {st} {codigo(a)}",
                        f"modelo de proveedores: {prov.get('estado')} origen {prov.get('origen')} percentil {prov.get('percentil_anomalia')}",
                        f"hallazgos: {det.get('hallazgos')}"]
        assert det.get("estado") == "REVISION" and "PROVEEDOR_ATIPICO" in json.dumps(det.get("hallazgos")), codigo(a)
        st, al = self.revisor.get("alertas", emergencia_id=self.E, estado="ABIERTA", tipo="PROVEEDOR_ATIPICO")
        r.evidencia.append(f"GET /api/alertas?tipo=PROVEEDOR_ATIPICO (REVISOR) → {st}, {len(al.get('data', []))} abierta(s)")
        if prov.get("origen") != "REAL":
            r.estado, r.nota = "PARCIAL", "Detectado con fixtures SIMULADO, no con el modelo entrenado."

    # ------------------------------------------------------------------ 13–18 documental y pagos
    def factura(self, ses: Sesion, asignacion: str, numero: str, fecha: str, cantidad: int, precio: int, total: str,
                nombre_soporte: str, cufe: str | None = None, nit: str = "DEMO-P-1", producto: int = 0):
        return ses.post("facturas", {"emergencia_id": self.E, "asignacion_id": asignacion, "nit_emisor": nit,
                                     "numero": numero, "cufe": cufe or cufe_sintetico(nit, numero, fecha, total),
                                     "producto_id": demo_id("producto", producto), "cantidad": f"{cantidad}.0000",
                                     "precio_unitario": f"{precio}.0000", "fecha_factura": fecha,
                                     "soporte": soporte(nombre_soporte, numero)})

    def c13(self, r: Resultado) -> None:
        # Facturación inteligente: el archivo se extrae (servicio de Persona 2) y el backend registra con esos campos.
        xml = (RAIZ / "data" / "ejemplos" / "facturas" / "FE-1001_demo_ubl.xml").read_bytes()
        sop = {"nombre_archivo": "FE-1001.xml", "tipo_mime": "application/xml", "contenido_base64": base64.b64encode(xml).decode()}
        ext = requests.post(f"{self.ml}/facturas/extraer", json={**sop, "esperado": {
            "nit_proveedor": "DEMO-P-1", "cantidad": "10000", "precio_unitario": "1500", "monto_autorizado": "15000000",
            "codigo_producto": "DEMO-PROD-1"}}, timeout=30).json()
        c = ext["campos"]
        r.evidencia += [f"POST /api/py/facturas/extraer (XML UBL) → formato {ext['formato']} · campos con confianza: "
                        + ", ".join(f"{k} {v['confianza']}" for k, v in c.items()),
                        f"validaciones contra la asignación: {[(v['regla'], v['ok']) for v in ext['validaciones']]}",
                        f"precio frente a SECOP/TVEC: {[x.get('estado') for x in ext['comparacion_precios']]} · "
                        f"por corregir: {ext['requiere_correccion_manual']} · DIAN: {ext['validacion_dian']['origen']}"]
        linea = ext["lineas"][0]
        st, f = self.actor[0].post("facturas", {"emergencia_id": self.E, "asignacion_id": self.ctx["asig_agua"],
                                                "nit_emisor": c["nit_emisor"]["valor"], "numero": c["numero"]["valor"],
                                                "cufe": c["cufe"]["valor"], "producto_id": demo_id("producto", 0),
                                                "cantidad": f"{float(linea['cantidad']):.4f}",
                                                "precio_unitario": f"{float(linea['precio_unitario']):.4f}",
                                                "fecha_factura": c["fecha"]["valor"], "soporte": sop})
        d = f.get("data", {})
        r.evidencia += [f"POST /api/facturas (ACTOR 1, campos extraídos, soporte XML) → {st} {d.get('estado')}",
                        f"hash SHA-256 {str(d.get('factura', {}).get('hash_sha256'))[:16]}… (= extractor "
                        f"{ext['archivo']['sha256'][:16]}…) · DIAN {d.get('validacion_dian', {}).get('resultado')} "
                        f"(oficial: {d.get('validacion_dian', {}).get('oficial')})"]
        assert st == 200, codigo(f)
        assert d["factura"]["hash_sha256"] == ext["archivo"]["sha256"], "la huella del backend y la del extractor difieren"
        self.ctx["factura"] = d["factura"]["id"]
        st, v = self.revisor.post("facturas/validar", {"emergencia_id": self.E, "factura_id": self.ctx["factura"], "decision": "APROBAR"})
        r.evidencia.append(f"POST /api/facturas/validar (REVISOR, control dual) → {st} {codigo(v)}")
        assert st == 200, codigo(v)
        st, x = self.actor[0].post("facturas/validar", {"emergencia_id": self.E, "factura_id": self.ctx["factura"], "decision": "APROBAR"})
        r.evidencia.append(f"el mismo ACTOR intentando validar su factura → {st} {codigo(x)}")
        r.nota = ("Extracción con confianza por campo vía /api/py/facturas/extraer; falta que la UI muestre los campos "
                  "extraídos para corrección y que el backend guarde extracción y correcciones como evidencia.")

    def c14(self, r: Resultado) -> None:
        aid = self.ctx.get("asig_agua_actor2")
        assert aid, "no se creó la asignación del segundo actor"
        st, f = self.factura(self.actor[1], aid, "FE-1001-B", "2026-06-10", 1000, 1500, "1500000.00", "otra.pdf",
                             cufe=cufe_sintetico("DEMO-P-1", "FE-1001", "2026-06-10", "15000000.00"))
        r.evidencia.append(f"POST /api/facturas (ACTOR 2, mismo CUFE de FE-1001 sobre su propia asignación) → {st} {codigo(f)}")
        assert st == 409 and "FACTURA_DUPLICADA" in codigo(f), codigo(f)
        assert "factura_id" not in json.dumps(f.get("error", {})), "la respuesta revela la factura original"
        r.evidencia.append("la respuesta no revela el identificador ni los datos de la factura original")

    def c15(self, r: Resultado) -> None:
        st, f = self.coord.post("facturas/evaluar", {"emergencia_id": self.E, "asignacion_id": self.ctx["asig_agua"],
                                                     "nit_emisor": "DEMO-P-1", "numero": "FE-1004",
                                                     "cufe": cufe_sintetico("DEMO-P-1", "FE-1004", "2026-06-12", "16000000.00"),
                                                     "producto_id": demo_id("producto", 0), "cantidad": "10667.0000",
                                                     "precio_unitario": "1500.0000", "fecha_factura": "2026-06-12",
                                                     "soporte": soporte("FE-1004.pdf", "FE-1004")}, escritura=False)
        r.evidencia.append(f"POST /api/facturas/evaluar (FE-1004 supera lo asignado) → {st} {codigo(f)}")
        st, c = self.coord.get("conciliacion", emergencia_id=self.E, asignacion_id=self.ctx["asig_agua"])
        fila = (c.get("data") or [{}])[0]
        r.evidencia.append(f"GET /api/conciliacion → asignado {fila.get('monto_asignado_vigente')} · facturado "
                           f"{fila.get('monto_facturado')} · validado {fila.get('monto_facturado_validado')} · por facturar {fila.get('saldo_por_facturar')}")
        txt = codigo(f) + json.dumps(f.get("data", {}))
        assert "EXCEDID" in txt, "no se detectó que lo facturado supera lo asignado"

    def c16_17_18(self, r16: Resultado, r17: Resultado, r18: Resultado) -> None:
        st, rec = self.actor[0].post("recibidos", {"emergencia_id": self.E, "factura_id": self.ctx["factura"],
                                                   "numero_constancia": "CR-ACEPTACION-1", "cantidad_recibida": "8000.0000",
                                                   "fecha_recibido": "2026-06-15", "municipio_id": "D0006",
                                                   "producto_id": demo_id("producto", 0), "responsable": "Coordinación municipal",
                                                   "soporte": soporte("CR-1.pdf", "CR-1")})
        d = rec.get("data", {})
        r16.evidencia.append(f"POST /api/recibidos (ACTOR 1, entrega parcial 8.000 de 10.000) → {st} {d.get('estado')} · alcance {d.get('alcance')}")
        assert st == 200, codigo(rec)
        st, v = self.revisor.post("recibidos/validar", {"emergencia_id": self.E, "recibido_id": d["recibido"]["id"], "decision": "APROBAR"})
        r16.evidencia.append(f"POST /api/recibidos/validar (REVISOR) → {st} {codigo(v)}")
        assert st == 200, codigo(v)
        cuerpo = {"emergencia_id": self.E, "factura_id": self.ctx["factura"], "monto": "15000000.00"}
        st, e = self.coord.post("pagos/evaluar", cuerpo, escritura=False)
        r17.evidencia.append(f"POST /api/pagos/evaluar $15 M (recibido 8.000 × $1.500 = $12 M) → {st} {codigo(e)} {e.get('data', {}).get('motivos')}")
        st, p = self.coord.post("pagos", cuerpo)
        r17.evidencia.append(f"POST /api/pagos $15 M → {st} {codigo(p)}")
        assert st == 409 and "MONTO_EXCEDE_DISPONIBLE" in codigo(p), codigo(p)
        st, p = self.coord.post("pagos", {**cuerpo, "monto": "10000000.00"})
        pago = p.get("data", {}).get("pago", {})
        r18.evidencia.append(f"POST /api/pagos $10 M (factura VALIDADA, recibido VALIDADO, sin alertas) → {st} "
                             f"{pago.get('estado')} es_simulado={pago.get('es_simulado')}")
        assert st == 200 and pago.get("es_simulado") is True, codigo(p)
        st, c = self.coord.get("conciliacion", emergencia_id=self.E, asignacion_id=self.ctx["asig_agua"])
        fila = (c.get("data") or [{}])[0]
        r18.evidencia.append(f"conciliación: recibido validado {fila.get('monto_recibido_validado')} · pagado "
                             f"{fila.get('monto_pagado')} · habilitado {fila.get('monto_habilitado_pago')}")

    # ------------------------------------------------------------------ 5–8 presupuesto
    def c08(self, r: Resultado) -> None:
        rb = self.rubros()
        props = [{"rubro_id": x["rubro_id"] if "rubro_id" in x else x["id"], "porcentaje_maximo": x["porcentaje_maximo"]}
                 for x in rb.values()]
        malo = [dict(p) for p in props]
        malo[0]["porcentaje_maximo"] = f"{float(malo[0]['porcentaje_maximo']) + 10:.4f}"
        st, s = self.coord.post("rubros/simular", {"emergencia_id": self.E, "porcentajes": malo}, escritura=False)
        r.evidencia.append(f"simular suma 110 % → {st} valida={s.get('data', {}).get('valida')} {s.get('data', {}).get('restricciones')}")
        assert s.get("data", {}).get("valida") is False
        bajo = [dict(p) for p in props]
        idx = next(i for i, x in enumerate(rb.values()) if x["codigo"] == "LOGISTICA")
        bajo[idx]["porcentaje_maximo"] = f"{float(bajo[idx]['porcentaje_maximo']) - 1:.4f}"
        st, s99 = self.coord.post("rubros/simular", {"emergencia_id": self.E, "porcentajes": bajo}, escritura=False)
        r.evidencia.append(f"simular suma 99 % → valida={s99.get('data', {}).get('valida')}")
        nuevo = [dict(p) for p in props]
        i_agua = next(i for i, x in enumerate(rb.values()) if x["codigo"] == "AGUA")
        i_alim = next(i for i, x in enumerate(rb.values()) if x["codigo"] == "ALIMENTACION")
        nuevo[i_agua]["porcentaje_maximo"] = f"{float(nuevo[i_agua]['porcentaje_maximo']) + 2:.4f}"
        nuevo[i_alim]["porcentaje_maximo"] = f"{float(nuevo[i_alim]['porcentaje_maximo']) - 2:.4f}"
        st, s = self.coord.post("rubros/simular", {"emergencia_id": self.E, "porcentajes": nuevo}, escritura=False)
        version = s.get("data", {}).get("version")
        st, re_ = self.coord.post("rubros/reasignar", {"emergencia_id": self.E, "porcentajes": nuevo, "version": version})
        r.evidencia.append(f"reasignar AGUA +2 %, ALIMENTACIÓN −2 % (versión simulada, autorización COORDINADOR, justificación) → {st} {codigo(re_)}")
        assert st == 200, codigo(re_)
        despues = self.rubros()
        r.evidencia.append(f"tope AGUA {rb['AGUA']['tope']} → {despues['AGUA']['tope']} (recalculo inmediato)")
        st, au = self.auditor.get("auditoria", emergencia_id=self.E, limite=500)
        reg = next((x for x in au.get("data", []) if x.get("accion") == "TOPES_MODIFICADOS"), {})
        r.evidencia.append(f"auditoría TOPES_MODIFICADOS: valor_anterior={'sí' if reg.get('valor_anterior') else 'no'}, "
                           f"valor_nuevo={'sí' if reg.get('valor_nuevo') else 'no'}, justificación={'sí' if reg.get('justificacion') else 'no'}")
        assert reg, "sin registro de auditoría"
        if s99.get("data", {}).get("valida"):
            r.estado = "PARCIAL"
            r.nota = "Acepta redistribuciones que suman menos de 100 %; la adenda pide validar suma IGUAL a 100 %."
        else:
            r.evidencia.append(f"suma 99 % rechazada: {s99.get('data', {}).get('restricciones')}")

    def c05(self, r: Resultado) -> None:
        # Con la suma obligatoria del 100 %, un rubro nuevo se crea en 0 % y luego se redistribuye.
        st, c = self.coord.post("rubros", {"emergencia_id": self.E, "codigo": "PROTECCION", "nombre": "Protección e higiene menstrual",
                                           "porcentaje_maximo": "0.0000"})
        r.evidencia.append(f"POST /api/rubros (PROTECCION, 0 %) → {st} {codigo(c)}")
        assert st == 200, codigo(c)
        rb = self.rubros()
        props = [{"rubro_id": x.get("rubro_id") or x["id"], "porcentaje_maximo": x["porcentaje_maximo"]} for x in rb.values()]
        i = {x["codigo"]: n for n, x in enumerate(rb.values())}
        props[i["ALIMENTACION"]]["porcentaje_maximo"] = f"{float(props[i['ALIMENTACION']]['porcentaje_maximo']) - 1:.4f}"
        props[i["PROTECCION"]]["porcentaje_maximo"] = "1.0000"
        st, s_ = self.coord.post("rubros/simular", {"emergencia_id": self.E, "porcentajes": props}, escritura=False)
        st, re_ = self.coord.post("rubros/reasignar", {"emergencia_id": self.E, "porcentajes": props, "version": s_["data"]["version"]})
        r.evidencia.append(f"redistribuir ALIMENTACIÓN −1 % → PROTECCION 1 % (suma {s_['data'].get('porcentaje_total')}) → {st} {codigo(re_)}")
        assert st == 200, codigo(re_)
        nuevo = self.rubros().get("PROTECCION", {})
        r.evidencia.append(f"GET /api/rubros → PROTECCION porcentaje {nuevo.get('porcentaje_maximo')} · tope {nuevo.get('tope')} · estado {nuevo.get('estado')}")
        assert float(nuevo.get("tope") or 0) > 0

    def c06(self, r: Resultado) -> None:
        antes = self.rubros()
        _, pres0 = self.coord.get("presupuesto", emergencia_id=self.E)
        st, a = self.coord.post("aportes", {"emergencia_id": self.E, "actor_id": demo_id("actor", 1), "monto": "100000000.00",
                                            "fuente": "Aporte adicional de prueba", "referencia_soporte": f"SOP-{uuid.uuid4().hex[:8]}",
                                            "fecha": date.today().isoformat()})
        aid = a["data"]["id"]
        self.ctx["aporte_nuevo"] = aid
        self.coord.post("aportes/verificar", {"emergencia_id": self.E, "aporte_id": aid})
        st, h = self.coord.post("aportes/habilitar", {"emergencia_id": self.E, "aporte_id": aid})
        _, pres1 = self.coord.get("presupuesto", emergencia_id=self.E)
        despues = self.rubros()
        r.evidencia += [f"aporte $100 M: registrar → verificar → habilitar → {st} {codigo(h)}",
                        f"presupuesto total {pres0['data'].get('presupuesto_total')} → {pres1['data'].get('presupuesto_total')}",
                        f"tope AGUA {antes['AGUA']['tope']} → {despues['AGUA']['tope']}"]
        assert float(despues["AGUA"]["tope"]) > float(antes["AGUA"]["tope"])

    def c07(self, r: Resultado) -> None:
        st, w = self.coord.post("aportes/retirar", {"emergencia_id": self.E, "aporte_id": self.ctx["aporte_nuevo"],
                                                    "tipo": "VOLUNTARIO", "monto": "100000000.00", "soporte_retiro": "SOP-RETIRO-1"})
        r.evidencia.append(f"retiro voluntario del aporte de $100 M → {st} {codigo(w)}")
        st, w2 = self.coord.post("aportes/retirar", {"emergencia_id": self.E, "aporte_id": demo_id("aporte", 0),
                                                     "tipo": "INEVITABLE", "monto": "120000000.00", "soporte_retiro": "SOP-RETIRO-2"})
        r.evidencia.append(f"retiro INEVITABLE de $120 M del aporte 1 → {st} {codigo(w2)}")
        rb = self.rubros()
        excedidos = {k: (v.get("estado"), v.get("saldo")) for k, v in rb.items() if str(v.get("estado")) == "EXCEDIDO" or float(v.get("saldo", 0)) < 0}
        r.evidencia.append(f"rubros excedidos tras reducir: {excedidos}")
        assert excedidos, "ningún rubro quedó EXCEDIDO"
        k = next(iter(excedidos))
        rubro_i = {"AGUA": 0, "ALBERGUE": 1, "SALUD": 2, "ALIMENTACION": 3, "LOGISTICA": 4}.get(k, 0)
        prod = {0: 0, 1: 3, 2: 6, 3: 7, 4: 9}[rubro_i]
        st, e = self.coord.post("asignaciones/evaluar", self.compra(rubro_i, prod, 4, demo_id("proveedor", 1), 1, 1000), escritura=False)
        r.evidencia.append(f"nueva asignación en {k} → {st} {codigo(e)} {e.get('data', {}).get('motivos')}")
        assert "RUBRO_EXCEDIDO" in json.dumps(e), "no se bloquea la nueva asignación en el rubro excedido"
        _, asig = self.coord.get("asignaciones", emergencia_id=self.E)
        vig = [x for x in asig.get("data", []) if x.get("estado") in ("VIGENTE", "PARCIALMENTE_CANCELADA")]
        r.evidencia.append(f"compromisos anteriores conservados: {len(vig)} asignaciones vigentes")

    # ------------------------------------------------------------------ 19–20 consultas
    def c19(self, r: Resultado) -> None:
        _, p = self.coord.get("presupuesto", emergencia_id=self.E)
        rb = self.rubros()
        suma = sum(float(x["asignado_acumulado"]) for x in rb.values())
        r.evidencia += [f"GET /api/presupuesto → total {p['data'].get('presupuesto_total')} · asignado {p['data'].get('asignado_acumulado')} "
                        f"· pagado {p['data'].get('pagado')} · disponible operativo {p['data'].get('disponible_operativo')}",
                        f"GET /api/rubros → Σ asignado por rubro {suma:,.2f}"]
        assert abs(suma - float(p["data"]["asignado_acumulado"])) < 0.01, "el cuadre por rubro no coincide con el total"
        st, d = self.coord.get("dashboard", emergencia_id=self.E)
        r.evidencia.append(f"GET /api/dashboard → {st} · ejecución documental {json.dumps(d.get('data', {}).get('ejecucion_documental', {}))[:180]}")

    def c20(self, r: Resultado) -> None:
        st, a = self.auditor.get("auditoria", emergencia_id=self.E, limite=500)
        acciones: dict[str, int] = {}
        for x in a.get("data", []):
            acciones[x.get("accion")] = acciones.get(x.get("accion"), 0) + 1
        r.evidencia.append(f"GET /api/auditoria (AUDITOR, solo lectura) → {st}, {len(a.get('data', []))} registros en la página")
        r.evidencia.append("acciones: " + ", ".join(f"{k}×{v}" for k, v in sorted(acciones.items())))
        st, x = self.auditor.post("asignaciones", self.compra(0, 0, 5, demo_id("proveedor", 0), 1, 1500), escritura=True)
        r.evidencia.append(f"AUDITOR intentando escribir → {st} {codigo(x)}")
        assert st == 403, "el AUDITOR pudo escribir"
        esperadas = {"ASIGNACION_CREADA", "TOPES_MODIFICADOS", "APORTE_HABILITADO", "SOLICITUD_BLOQUEADA",
                     "SOLICITUD_EN_REVISION", "MODELO_EVALUADO"}
        faltan = esperadas - set(acciones)
        assert not faltan, f"acciones sin auditar: {faltan}"

    # ------------------------------------------------------------------ ejecución
    def ejecutar(self) -> list[Resultado]:
        r1, r2, r3 = Resultado(1, "Registrar y validar un proveedor"), Resultado(2, "Inscribir un proveedor nuevo durante la emergencia"), \
            Resultado(3, "Calcular su cupo inicial reducido")
        try:
            self.c01_02_03(r1, r2, r3)
            for r in (r1, r2, r3):
                r.estado = "CUMPLE" if r.estado == "PENDIENTE" else r.estado
        except AssertionError as e:
            for r in (r1, r2, r3):
                r.estado, r.nota = ("NO_CUMPLE", str(e)) if r.estado == "PENDIENTE" else (r.estado, r.nota)
        self.resultados += [r1, r2, r3]
        for r in (r1, r2, r3):
            print(f"[{r.estado:9}] {r.numero:2}. {r.criterio} {('— ' + r.nota) if r.nota else ''}")
        self.correr(9, "Crear una asignación válida", self.c09)
        self.correr(10, "Bloquear una asignación por falta de cupo", self.c10)
        self.correr(4, "Incrementar su cupo después de una entrega validada", self.c04)
        self.correr(11, "Detectar un sobrecosto antes de la asignación", self.c11)
        self.correr(12, "Detectar un proveedor atípico y enviarlo a revisión", self.c12)
        self.correr(13, "Registrar una factura", self.c13)
        self.correr(14, "Detectar una factura duplicada entre diferentes actores", self.c14)
        self.correr(15, "Comparar lo facturado con lo asignado", self.c15)
        r16, r17, r18 = Resultado(16, "Registrar una constancia de recibido"), Resultado(17, "Impedir el pago de cantidades no recibidas"), \
            Resultado(18, "Autorizar un pago simulado solamente cuando cumpla todas las reglas")
        try:
            self.c16_17_18(r16, r17, r18)
        except AssertionError as e:
            for r in (r16, r17, r18):
                if not r.evidencia or r.estado == "PENDIENTE":
                    r.nota = r.nota or str(e)
            r_fallo = next(r for r in (r18, r17, r16) if r.evidencia)
            r_fallo.estado = "NO_CUMPLE"
        for r in (r16, r17, r18):
            r.estado = "CUMPLE" if r.estado == "PENDIENTE" and r.evidencia else ("NO_CUMPLE" if r.estado == "PENDIENTE" else r.estado)
            print(f"[{r.estado:9}] {r.numero:2}. {r.criterio} {('— ' + r.nota) if r.nota else ''}")
        self.resultados += [r16, r17, r18]
        self.correr(8, "Redistribuir porcentajes y registrar auditoría", self.c08)
        self.correr(5, "Crear rubros con porcentajes y topes", self.c05)
        self.correr(6, "Aumentar el presupuesto y comprobar el recalculo", self.c06)
        self.correr(7, "Reducir el presupuesto y comprobar los rubros excedidos", self.c07)
        self.correr(19, "Consultar el cuadre actualizado por rubro", self.c19)
        self.correr(20, "Consultar la auditoría completa", self.c20)
        return sorted(self.resultados, key=lambda r: r.numero)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--base", default="http://localhost:3100")
    p.add_argument("--credenciales", required=True)
    p.add_argument("--ml", default="http://127.0.0.1:8001/api/py", help="Base del servicio de modelos (ML_API_URL)")
    a = p.parse_args()
    env = Path(a.credenciales).read_text(encoding="utf-8")
    m = re.search(r"^DEMO_CREDENTIALS='?(\{.*\})'?\s*$", env, re.M)
    if not m:
        raise SystemExit("No se encontró DEMO_CREDENTIALS en el archivo indicado")
    resultados = Aceptacion(a.base, json.loads(m.group(1)), a.ml).ejecutar()
    conteo = {k: sum(r.estado == k for r in resultados) for k in ("CUMPLE", "PARCIAL", "NO_CUMPLE", "ERROR")}
    (DIR_DATOS_PROC / "aceptacion.json").write_text(json.dumps([vars(r) for r in resultados], ensure_ascii=False, indent=1), encoding="utf-8")
    icono = {"CUMPLE": "✅", "PARCIAL": "🟡", "NO_CUMPLE": "❌", "ERROR": "⚠️"}
    filas = "\n".join(f"| {r.numero} | {r.criterio} | {icono[r.estado]} {r.estado} | {'<br>'.join(e.replace('|', '/') for e in r.evidencia)} | {r.nota.replace('|', '/')} |"
                      for r in resultados)
    (RAIZ / "docs" / "aceptacion.md").write_text(f"""# Criterios de aceptación — ejecución contra la API real

_Generado por `python -m scripts.aceptacion` el {date.today()} contra `{a.base}`. Prueba de caja negra: solo HTTP,
con la sesión del rol que haría cada paso (control dual incluido)._

**Resultado:** {conteo['CUMPLE']} cumplen · {conteo['PARCIAL']} parciales · {conteo['NO_CUMPLE']} no cumplen · {conteo['ERROR']} con error.

| # | Criterio | Estado | Evidencia | Observación |
|---|---|---|---|---|
{filas}
""", encoding="utf-8")
    print(conteo, "→ docs/aceptacion.md")


if __name__ == "__main__":
    main()
