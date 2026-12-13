"""Valida la API de modelos (FastAPI, /api/py/*) en un despliegue de Vercel: P2-03.

    python -m scripts.probar_preview --base https://<preview>.vercel.app
    python -m scripts.probar_preview --base https://<preview>.vercel.app --bypass <secreto>   # Deployment Protection

El secreto de bypass también puede venir de VERCEL_AUTOMATION_BYPASS_SECRET. Nunca se imprime.

Comprueba:
  1. GET  /api/py/salud               → JSON (no la página HTML de Next) con estado ok.
  2. POST /api/py/evaluar/precio      → colchoneta a $520.000 = RIESGO_ALTO; agua a $1.500 = NORMAL.
  3. POST /api/py/facturas/extraer    → la factura XML UBL de ejemplo con CUFE, NIT y total con confianza ≥ 0,95.
  4. Arranque en frío: la PRIMERA respuesta (salud) debe llegar en ≤ --limite-frio segundos (8 por defecto).
     Para medir un arranque en frío real, ejecutar tras un despliegue nuevo o tras ~15 min sin tráfico.
Sale con código 1 si algo falla.
"""

from __future__ import annotations

import argparse
import base64
import os
import sys
import time
from pathlib import Path

import requests

RAIZ = Path(__file__).resolve().parent.parent
FACTURA = RAIZ / "data" / "ejemplos" / "facturas" / "FE-1001_demo_ubl.xml"


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--base", required=True, help="URL del despliegue, p. ej. https://escudo-git-xyz.vercel.app")
    p.add_argument("--bypass", default=os.getenv("VERCEL_AUTOMATION_BYPASS_SECRET"))
    p.add_argument("--limite-frio", type=float, default=8.0)
    a = p.parse_args()

    s = requests.Session()
    if a.bypass:
        s.headers["x-vercel-protection-bypass"] = a.bypass
    base = a.base.rstrip("/") + "/api/py"
    fallas: list[str] = []

    def llamar(nombre: str, metodo: str, ruta: str, **kw):
        t0 = time.perf_counter()
        try:
            r = s.request(metodo, base + ruta, timeout=60, **kw)
        except requests.RequestException as e:
            fallas.append(f"{nombre}: {type(e).__name__}")
            print(f"✗ {nombre}: {type(e).__name__}")
            return None, 0.0
        dt = time.perf_counter() - t0
        tipo = r.headers.get("content-type", "")
        if "application/json" not in tipo:
            fallas.append(f"{nombre}: HTTP {r.status_code} {tipo or 'sin content-type'} (¿la reescritura /api/py no llega a Python?)")
            print(f"✗ {nombre}: HTTP {r.status_code} · {tipo} · {dt:.2f} s")
            return None, dt
        print(f"{'✓' if r.ok else '✗'} {nombre}: HTTP {r.status_code} · {dt:.2f} s")
        if not r.ok:
            fallas.append(f"{nombre}: HTTP {r.status_code} {r.text[:200]}")
        return (r.json() if r.ok else None), dt

    salud, t_frio = llamar("salud (primera llamada)", "GET", "/salud")
    if salud is not None and salud.get("estado") != "ok":
        fallas.append(f"salud: estado {salud.get('estado')}")
    if salud is not None:
        print(f"  arranque: {t_frio:.2f} s (límite {a.limite_frio:.0f} s) · versión {salud.get('version')}")
        if t_frio > a.limite_frio:
            fallas.append(f"arranque en frío {t_frio:.2f} s > {a.limite_frio:.0f} s")

    for nombre, cuerpo, esperado in [
        ("precio colchoneta $520.000", {"producto": "Colchonetas", "codigo_producto": "DEMO-PROD-4", "unidad_medida": "unidad",
                                        "cantidad": 20, "precio_unitario": 520000}, "RIESGO_ALTO"),
        ("precio agua $1.500", {"producto": "Agua embotellada", "codigo_producto": "DEMO-PROD-1", "unidad_medida": "botella",
                                "cantidad": 10000, "precio_unitario": 1500}, "NORMAL"),
    ]:
        r, _ = llamar(nombre, "POST", "/evaluar/precio", json=cuerpo)
        if r is not None:
            print(f"  estado {r.get('estado')} · efecto {r.get('efecto_motor')} · {r.get('version_modelo')} · n={r.get('n_observaciones')}")
            if r.get("estado") != esperado:
                fallas.append(f"{nombre}: esperado {esperado}, recibido {r.get('estado')}")

    r, _ = llamar("extraer factura XML", "POST", "/facturas/extraer", json={
        "nombre_archivo": FACTURA.name, "tipo_mime": "application/xml",
        "contenido_base64": base64.b64encode(FACTURA.read_bytes()).decode()})
    if r is not None:
        campos = r.get("campos", {})
        conf = {k: (campos.get(k) or {}).get("confianza") for k in ("cufe", "nit_emisor", "total")}
        print(f"  formato {r.get('formato')} · confianza {conf} · DIAN {r.get('validacion_dian', {}).get('origen')} (oficial: {r.get('validacion_dian', {}).get('oficial')})")
        if r.get("formato") != "XML_UBL_DIAN" or any((c or 0) < 0.95 for c in conf.values()):
            fallas.append(f"extraer factura: formato {r.get('formato')} confianza {conf}")

    print("\n" + ("✅ Preview OK (P2-03)" if not fallas else "❌ Fallas:\n  - " + "\n  - ".join(fallas)))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
