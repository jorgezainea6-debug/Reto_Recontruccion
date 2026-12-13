import { z } from "zod";
import { D, authorize, command, emergency, key, money, reason, requireRule, scope, scopedPage, uuid,
  type Context } from "./base";
import { record } from "./auditoria";
import { write } from "./operacion";
import { attachment, decode, describe, store, type Upload } from "./documentos";
import { active, allocation, decision, eventFields, guarded, inRange, positivePrice, positiveQuantity, day,
  policyVersion, reject, type Allocation } from "./documental";
import { consultDian, normalizeNit, normalizeNumber } from "../integrations/dian";
import { extractInvoice, modelBase, type InvoiceExtraction } from "../integrations/ml";

export const invoiceData = scope.extend({
  asignacion_id: uuid,
  nit_emisor: z.string().trim().min(3).max(40).regex(/^[0-9A-Za-z .-]+$/),
  numero: z.string().trim().min(1).max(60).regex(/^[0-9A-Za-z][0-9A-Za-z ._/-]*$/),
  cufe: z.string().trim().regex(/^[0-9A-Fa-f]{96}$/).transform(v => v.toUpperCase()),
  producto_id: uuid, cantidad: positiveQuantity, precio_unitario: positivePrice, fecha_factura: day,
  soporte: attachment,
});
// extraccion_asistida: el usuario partió de la extracción automática del soporte (pantalla de corrección).
export const invoice = invoiceData.extend({ clave_idempotencia: key, justificacion: reason,
  extraccion_asistida: z.boolean().default(false) });
type InvoiceData = z.infer<typeof invoiceData>;

const columns = `f.id,f.emergencia_id,f.asignacion_id,f.solicitud_id,f.proveedor_id,f.numero,f.cufe,f.nit_emisor,
  f.producto_id,f.fecha_factura,f.cantidad,f.precio_unitario,f.monto_total,f.estado,f.validacion_dian,
  f.hash_sha256,f.documento_id,f.usuario_registro_id,f.usuario_validacion_id,f.observaciones,f.created_at,
  f.updated_at,CASE WHEN f.documento_id IS NULL THEN 'LEGADO_DEMO_SIN_BINARIO' ELSE 'SOPORTE_CON_HUELLA' END AS soporte`;
// Evidencia de la extracción asistida: qué leyó el extractor en ESTE archivo (huella verificada) y qué campos
// registró el usuario distintos o que el extractor no leyó. Es evidencia, no un control: nunca bloquea.
// El total no se compara: el extraído puede incluir impuestos y el registrado es cantidad × precio unitario.
type Controles = { lineas: number; observaciones: string[]; senales_estadisticas: string[]; homologacion: object | null };
const noControls: Controles = { lineas: 0, observaciones: [], senales_estadisticas: [], homologacion: null };
export function extractionEvidence(x: InvoiceExtraction, p: InvoiceData, hash: string) {
  if (x.estado !== "EXTRAIDA") return { estado: x.estado, motivo: x.motivo, origen: "SERVIDOR",
    correcciones: [] as { campo: string }[], controles: noControls };
  if (x.sha256 !== hash) return { estado: "NO_CORRESPONDE", motivo: "HUELLA_DISTINTA", origen: "SERVIDOR",
    correcciones: [], controles: noControls };
  const decimal = (a: string, b: string) => { try { return new D(a).eq(new D(b)); } catch { return false; } };
  const nit = (a: string, b: string) => { const [u, v] = [normalizeNit(a), normalizeNit(b)];
    return u === v || u.slice(0, -1) === v || v.slice(0, -1) === u; }; // con o sin dígito de verificación
  const compared: [string, string | null, number, string, (a: string, b: string) => boolean][] = [
    ["cufe", x.campos.cufe?.valor ?? null, x.campos.cufe?.confianza ?? 0, p.cufe, (a, b) => a.toUpperCase() === b.toUpperCase()],
    ["numero", x.campos.numero?.valor ?? null, x.campos.numero?.confianza ?? 0, p.numero, (a, b) => normalizeNumber(a) === normalizeNumber(b)],
    ["fecha", x.campos.fecha?.valor ?? null, x.campos.fecha?.confianza ?? 0, p.fecha_factura, (a, b) => a === b],
    ["nit_emisor", x.campos.nit_emisor?.valor ?? null, x.campos.nit_emisor?.confianza ?? 0, p.nit_emisor, nit],
    ["cantidad", x.linea_unica?.cantidad ?? null, x.linea_unica?.confianza ?? 0, p.cantidad, decimal],
    ["precio_unitario", x.linea_unica?.precio_unitario ?? null, x.linea_unica?.confianza ?? 0, p.precio_unitario, decimal],
  ];
  type Correccion = { campo: string; tipo: "DIGITADO" | "CORREGIDO"; extraido: string | null; registrado: string; confianza: number };
  const correcciones = compared.flatMap(([campo, extraido, confianza, registrado, same]): Correccion[] =>
    extraido === null ? [{ campo, tipo: "DIGITADO", extraido, registrado, confianza }]
    : same(extraido, registrado) ? [] : [{ campo, tipo: "CORREGIDO", extraido, registrado, confianza }]);
  return { estado: "EXTRAIDA", origen: "SERVIDOR", version: x.version, formato: x.formato, sha256: x.sha256,
    campos: x.campos, linea_unica: x.linea_unica, requiere_correccion_manual: x.requiere_correccion_manual, correcciones,
    lineas: x.lineas, comparacion_precios: x.comparacion_precios, moneda: x.moneda, controles: extractionControls(x, p) };
}

// Adenda 3: controles sobre lo que dice el documento, comparando valores homologados.
// El precio aprobado en la asignación es el valor final por unidad (lo que compromete el presupuesto), así que el
// valor registrado (cantidad × precio unitario) se compara con el TOTAL a pagar del documento, nunca con el subtotal
// antes de impuestos. Las observaciones dejan la factura en revisión con alerta que impide pagar; las señales
// estadísticas (Modelo 1 por línea) solo generan revisión y no sustituyen ningún control obligatorio.
const tolerance = new D("1.00"); // redondeo de un peso, igual que el extractor
function amount(v: string | null | undefined) { try { return v == null ? null : new D(v); } catch { return null; } }
export function extractionControls(x: Extract<InvoiceExtraction, { estado: "EXTRAIDA" }>, p: InvoiceData): Controles {
  const observaciones: string[] = [];
  // Una factura de varias líneas no se reduce en silencio a la única línea que admite el registro.
  if (x.lineas.length > 1) observaciones.push("FACTURA_MULTILINEA");
  const registrado = new D(p.cantidad).times(p.precio_unitario).toDecimalPlaces(2);
  const [sub, tax, tot] = ["subtotal", "impuestos", "total"].map(k => amount(x.campos[k]?.valor));
  if (tot && tot.minus(registrado).abs().gt(tolerance)) observaciones.push("TOTAL_EXTRAIDO_DISTINTO");
  if (sub && tot && sub.plus(tax ?? 0).minus(tot).abs().gt(tolerance)) observaciones.push("TOTALES_INCONSISTENTES");
  if (x.moneda && x.moneda.toUpperCase() !== "COP") observaciones.push("MONEDA_DISTINTA");
  const severe = x.comparacion_precios.filter(c => ["RIESGO_ALTO", "CRITICO"].includes(c.estado ?? "") || c.efecto_motor === "REVISION");
  const unitTotal = tot && new D(p.cantidad).gt(0) ? tot.div(p.cantidad).toDecimalPlaces(4) : null;
  return { lineas: x.lineas.length, observaciones, senales_estadisticas: severe.length ? ["SOBRECOSTO_ESTADISTICO"] : [],
    homologacion: { base: "VALOR_FINAL_CON_IMPUESTOS", valor_registrado: money(registrado),
      subtotal_extraido: sub && money(sub), impuestos_extraidos: tax && money(tax), total_extraido: tot && money(tot),
      precio_unitario_final_extraido: unitTotal?.toFixed(4) ?? null,
      precio_unitario_antes_impuestos_extraido: sub && new D(p.cantidad).gt(0) ? sub.div(p.cantidad).toDecimalPlaces(4).toFixed(4) : null,
      moneda_extraida: x.moneda ?? null, moneda_registrada: "COP",
      unidad_extraida: x.lineas.length === 1 ? x.lineas[0].unidad : null } };
}

// Sin el soporte en base64: la auditoría y la respuesta solo conservan su huella.
const strip = (p: InvoiceData, file: Upload) => ({ ...p, soporte: describe(file) });

// Duplicidad global: CUFE, emisor + número normalizado y huella del archivo, en cualquier emergencia.
async function duplicates(ctx: Context, p: InvoiceData, a: Allocation, hash: string) {
  const { rows: [d] } = await ctx.db.query(`SELECT
    (SELECT id FROM escudo.facturas WHERE cufe=$1 LIMIT 1) AS cufe,
    (SELECT id FROM escudo.facturas WHERE (nit_emisor=$2 OR proveedor_id=$3)
      AND upper(regexp_replace(numero,'[[:space:]-]+','','g'))=$4 LIMIT 1) AS numero,
    coalesce((SELECT id FROM escudo.facturas WHERE hash_sha256=$5 LIMIT 1),
      (SELECT id FROM escudo.documentos WHERE hash_sha256=$5 LIMIT 1)) AS hash`,
  [p.cufe, normalizeNit(p.nit_emisor), a.proveedor_id, normalizeNumber(p.numero), hash]);
  const criteria = (["cufe", "numero", "hash"] as const).filter(k => d[k]);
  return { criterios: criteria.map(k => k.toUpperCase()), coincidencias: criteria.map(k => d[k] as string) };
}

async function inspect(ctx: Context, p: InvoiceData, file: Upload, lock: boolean) {
  const a = await allocation(ctx, p.emergencia_id, p.asignacion_id, lock);
  const total = new D(p.cantidad).times(p.precio_unitario).toDecimalPlaces(2);
  const { rows: [used] } = await ctx.db.query(`SELECT coalesce(sum(cantidad),0) AS cantidad,
    coalesce(sum(monto_total),0) AS monto FROM escudo.facturas
    WHERE asignacion_id=$1 AND estado IN ('PENDIENTE','VALIDADA')`, [a.id]);
  const dup = await duplicates(ctx, p, a, file.hash);
  const dian = consultDian({ cufe: p.cufe, nit_emisor: p.nit_emisor, numero: p.numero,
    fecha_factura: p.fecha_factura, monto_total: money(total) }, true);
  const current = new D(a.monto_aprobado).minus(a.monto_cancelado);
  const motivos: string[] = [];
  if (!active(a)) motivos.push("ASIGNACION_NO_VIGENTE");
  if (a.estado_validacion !== "VALIDADO" || a.inhabilidad_confirmada) motivos.push("PROVEEDOR_NO_AUTORIZADO");
  if (normalizeNit(p.nit_emisor) !== normalizeNit(a.nit_proveedor)) motivos.push("NIT_EMISOR_DISTINTO");
  if (p.producto_id !== a.producto_id) motivos.push("PRODUCTO_DISTINTO");
  if (!inRange(a, p.fecha_factura)) motivos.push("FECHA_INVALIDA");
  if (!total.gt(0) || total.gte("1e18")) motivos.push("MONTO_INVALIDO");
  if (new D(used.cantidad).plus(p.cantidad).gt(a.cantidad_autorizada)) motivos.push("CANTIDAD_EXCEDIDA");
  if (new D(used.monto).plus(total).gt(current)) motivos.push("MONTO_EXCEDIDO");
  if (dian.resultado === "NO_ENCONTRADA_SIMULADA") motivos.push("DIAN_NO_ENCONTRADA");
  if (dian.resultado === "DATOS_INCONSISTENTES") motivos.push("DIAN_DATOS_INCONSISTENTES");
  // Observaciones: la factura se registra, pero queda en revisión y no habilita pagos.
  const observaciones: string[] = [];
  if (!new D(p.precio_unitario).eq(a.precio_aprobado)) observaciones.push("PRECIO_DIFERENTE");
  if (dian.resultado === "NO_DISPONIBLE") observaciones.push("DIAN_NO_DISPONIBLE");
  return { allocation: a, monto_total: money(total), dian, motivos, observaciones, ...dup,
    precio_aprobado: new D(a.precio_aprobado).toFixed(4), facturado_previo: money(used.monto),
    cantidad_facturada_previa: new D(used.cantidad).toFixed(4) };
}

export const invoicePreview = invoiceData;
export async function evaluateInvoice(ctx: Context, p: InvoiceData) {
  authorize(ctx, "COORDINADOR", "ACTOR");
  await emergency(ctx, p.emergencia_id);
  const file = decode(p.soporte);
  const r = await inspect(ctx, p, file, false);
  const estado = r.criterios.length ? "DUPLICADA" : r.motivos.length ? "BLOQUEADA" :
    r.observaciones.length ? "REVISION" : "REGISTRABLE";
  // La vista previa no expone qué factura coincide: solo los criterios.
  return { estado, motivos: r.motivos, observaciones: r.observaciones, criterios_duplicidad: r.criterios,
    monto_total: r.monto_total, precio_aprobado: r.precio_aprobado, validacion_dian: r.dian,
    soporte: describe(file) };
}

const flagged: Record<string, { severidad: "MEDIA" | "ALTA"; descripcion: string }> = {
  PRECIO_DIFERENTE: { severidad: "ALTA", descripcion: "Precio facturado distinto del aprobado" },
  DIAN_NO_DISPONIBLE: { severidad: "MEDIA", descripcion: "Validación simulada no disponible" },
  FACTURA_MULTILINEA: { severidad: "MEDIA", descripcion:
    "El documento tiene varias líneas y el registro admite una: requiere revisión manual de todas las líneas" },
  TOTAL_EXTRAIDO_DISTINTO: { severidad: "ALTA", descripcion: "El total a pagar del documento difiere del valor registrado" },
  TOTALES_INCONSISTENTES: { severidad: "ALTA", descripcion: "Subtotal más impuestos no coincide con el total del documento" },
  MONEDA_DISTINTA: { severidad: "ALTA", descripcion: "El documento no está expresado en COP" },
};

export async function registerInvoice(ctx: Context, p: z.infer<typeof invoice>) {
  const file = decode(p.soporte);
  // Fuera de la transacción: la llamada al extractor nunca retiene bloqueos.
  // Con el extractor configurado se lee siempre el soporte: así una factura de varias líneas o con totales distintos
  // no pasa sin revisión solo porque el usuario digitó los datos sin la asistencia.
  const extraccion = p.extraccion_asistida || modelBase()
    ? extractionEvidence(await extractInvoice(p.soporte), p, file.hash) : null;
  return write(ctx, p, "FACTURA", async () => {
    const r = await inspect(ctx, p, file, true);
    const a = r.allocation;
    const extra = extraccion?.controles ?? noControls;
    r.observaciones.push(...extra.observaciones);
    const entrada = { ...strip(p, file), ...(extraccion ? { extraccion } : {}) };
    const base = { allocation: a, entrada, justificacion: p.justificacion,
      extra: { cantidad: p.cantidad, monto: r.monto_total, resultado_inicial: "REGISTRO" } };
    const duplicate = (criterios: string[], coincidencias: string[]) => reject(ctx, { ...base,
      motivos: ["FACTURA_DUPLICADA", ...r.motivos], evento: "FACTURA_DUPLICADA_DETECTADA",
      codigo: "FACTURA_DUPLICADA", mensaje: "La factura ya fue registrada.",
      alerta: { tipo: "FACTURA_DUPLICADA", severidad: "ALTA", descripcion: "Intento de factura duplicada" },
      evidencia: { criterios, facturas_coincidentes: coincidencias, hash_sha256: file.hash, cufe: p.cufe } });
    if (r.criterios.length) return duplicate(r.criterios, r.coincidencias);
    if (r.motivos.length) return reject(ctx, { ...base, motivos: r.motivos, evento: "FACTURA_BLOQUEADA",
      codigo: "FACTURA_BLOQUEADA", mensaje: "La factura no cumple las condiciones de la asignación.",
      alerta: { tipo: "FACTURA_BLOQUEADA", severidad: "ALTA", descripcion: "Factura rechazada en el registro" },
      evidencia: { validacion_dian: r.dian, monto_total: r.monto_total } });

    const saved = await guarded(ctx, async () => {
      const documentId = await store(ctx, p.emergencia_id, a.actor_id, file, "FACTURA");
      const { rows: [row] } = await ctx.db.query(`INSERT INTO escudo.facturas (asignacion_id,emergencia_id,
        solicitud_id,proveedor_id,numero,cufe,hash_sha256,fecha_factura,cantidad,precio_unitario,monto_total,
        estado,validacion_dian,referencia_soporte,documento_id,nit_emisor,producto_id,usuario_registro_id,
        observaciones) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PENDIENTE',$12,$13,$14,$15,$16,$17,$18)
        RETURNING id`, [a.id, p.emergencia_id, a.solicitud_id, a.proveedor_id, p.numero, p.cufe, file.hash,
        p.fecha_factura, p.cantidad, p.precio_unitario, r.monto_total, r.dian, "DOC:" + documentId, documentId,
        normalizeNit(p.nit_emisor), p.producto_id, ctx.user.id, JSON.stringify(r.observaciones)]);
      return row.id as string;
    });
    // Otra transacción confirmó el mismo documento entre la consulta y la inserción.
    if (!saved.ok) return duplicate(["CONCURRENTE"], [saved.constraint]);
    const id = saved.result;
    for (const code of r.observaciones) await ctx.db.query(`INSERT INTO escudo.alertas (emergencia_id,
      solicitud_id,factura_id,tipo,severidad,estado,descripcion,evidencia,version_politica,bloquea_pago)
      VALUES ($1,$2,$3,$4,$5,'ABIERTA',$6,$7,$8,true)`, [p.emergencia_id, a.solicitud_id,
      id, "FACTURA_" + code, flagged[code].severidad, flagged[code].descripcion, { es_demo: true,
        precio_aprobado: r.precio_aprobado, precio_facturado: p.precio_unitario, validacion_dian: r.dian,
        operacion_id: ctx.correlation }, policyVersion]);
    // Señal estadística: alerta abierta para el revisor, sin bloquear el pago (no es un control obligatorio).
    for (const code of extra.senales_estadisticas) await ctx.db.query(`INSERT INTO escudo.alertas (emergencia_id,
      solicitud_id,factura_id,tipo,severidad,estado,descripcion,evidencia,version_politica,bloquea_pago)
      VALUES ($1,$2,$3,$4,'MEDIA','ABIERTA',$5,$6,$7,false)`, [p.emergencia_id, a.solicitud_id, id, "FACTURA_" + code,
      "Señal estadística de sobrecosto en el documento: requiere revisión, no prueba irregularidad",
      { es_demo: true, naturaleza: "ESTADISTICA", comparacion_precios: extraccion && "comparacion_precios" in extraccion
        ? extraccion.comparacion_precios : [], operacion_id: ctx.correlation }, policyVersion]);
    const { rows: [stored] } = await ctx.db.query(`SELECT ${columns} FROM escudo.facturas f WHERE f.id=$1`, [id]);
    if (extraccion) await ctx.db.query(`INSERT INTO escudo.extracciones_factura (emergencia_id,factura_id,documento_id,
      hash_sha256,estado,version_extractor,formato,campos_extraidos,lineas_extraidas,comparacion_precios,
      valores_registrados,correcciones,controles,usuario_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [p.emergencia_id, id, stored.documento_id, file.hash, extraccion.estado,
      "version" in extraccion ? extraccion.version : null, "formato" in extraccion ? extraccion.formato : null,
      "campos" in extraccion ? extraccion.campos : {}, JSON.stringify("lineas" in extraccion ? extraccion.lineas : []),
      JSON.stringify("comparacion_precios" in extraccion ? extraccion.comparacion_precios : []),
      { cufe: p.cufe, numero: p.numero, fecha: p.fecha_factura, nit_emisor: p.nit_emisor, producto_id: p.producto_id,
        cantidad: p.cantidad, precio_unitario: p.precio_unitario, monto_total: r.monto_total, moneda: "COP",
        extraccion_asistida: p.extraccion_asistida },
      JSON.stringify(extraccion.correcciones), extraccion.controles, ctx.user.id]);
    const estado = r.observaciones.length || extra.senales_estadisticas.length ? "REVISION" : "PENDIENTE_VALIDACION";
    await record(ctx, p.emergencia_id, "FACTURA_REGISTRADA", "facturas", id, null, { ...stored, entrada },
      p.justificacion, eventFields(a, { factura_id: id, cantidad: p.cantidad, monto: r.monto_total,
        resultado_inicial: "REGISTRO", resultado_final: estado, motivo: r.observaciones.join(",") || null,
        extraccion: extraccion && { estado: extraccion.estado, campos_corregidos: extraccion.correcciones.map(c => c.campo),
          lineas: extra.lineas, observaciones: extra.observaciones, senales_estadisticas: extra.senales_estadisticas } }));
    return { factura: stored, estado, observaciones: r.observaciones, senales_estadisticas: extra.senales_estadisticas,
      validacion_dian: r.dian, extraccion };
  }, ["ACTOR", "COORDINADOR"]);
}

export const invoiceReview = command.extend({ factura_id: uuid, decision });
export async function reviewInvoice(ctx: Context, p: z.infer<typeof invoiceReview>) {
  return write(ctx, p, "FACTURA_VALIDACION", async () => {
    const { rows: [before] } = await ctx.db.query(`SELECT ${columns} FROM escudo.facturas f
      WHERE f.id=$1 AND f.emergencia_id=$2 FOR UPDATE`, [p.factura_id, p.emergencia_id]);
    requireRule(before, "FACTURA_NO_ENCONTRADA", "Factura no disponible.", 404);
    const a = await allocation(ctx, p.emergencia_id, before.asignacion_id, true);
    requireRule(before.estado === "PENDIENTE", "TRANSICION_INVALIDA", "La factura ya fue decidida.");
    requireRule(before.usuario_registro_id !== ctx.user.id, "CONTROL_DUAL",
      "Quien registra la factura no puede validarla.", 403);
    const fields = (resultado_final: string, motivo: string | null) => eventFields(a, {
      factura_id: before.id, cantidad: before.cantidad, monto: before.monto_total,
      resultado_inicial: "PENDIENTE", resultado_final, motivo });
    if (p.decision === "RECHAZAR") {
      const { rows: [after] } = await ctx.db.query(`UPDATE escudo.facturas SET estado='RECHAZADA',
        usuario_validacion_id=$2 WHERE id=$1 RETURNING id,estado,usuario_validacion_id`, [before.id, ctx.user.id]);
      await ctx.db.query(`UPDATE escudo.alertas SET estado='CERRADA' WHERE factura_id=$1 AND estado<>'CERRADA'`,
        [before.id]);
      await record(ctx, p.emergencia_id, "FACTURA_RECHAZADA", "facturas", before.id, before, after,
        p.justificacion, fields("RECHAZADA", "DECISION_REVISOR"));
      return { factura: { ...before, ...after } };
    }
    const dian = before.documento_id ? consultDian({ cufe: before.cufe, nit_emisor: before.nit_emisor,
      numero: before.numero, fecha_factura: before.fecha_factura, monto_total: money(before.monto_total) }, true) : null;
    const { rows: [open] } = await ctx.db.query(`SELECT count(*)::int AS n FROM escudo.alertas
      WHERE factura_id=$1 AND estado<>'CERRADA' AND bloquea_pago`, [before.id]);
    const motivos: string[] = [];
    if (!before.documento_id) motivos.push("SOPORTE_LEGADO_SIN_BINARIO");
    if (dian && dian.resultado !== "VALIDADA_SIMULADA") motivos.push("DIAN_NO_VALIDADA");
    if (!new D(before.precio_unitario).eq(a.precio_aprobado)) motivos.push("PRECIO_DIFERENTE");
    if (!active(a)) motivos.push("ASIGNACION_NO_VIGENTE");
    if (a.estado_validacion !== "VALIDADO" || a.inhabilidad_confirmada) motivos.push("PROVEEDOR_NO_AUTORIZADO");
    if (open.n) motivos.push("ALERTA_ABIERTA");
    if (motivos.length) return reject(ctx, { allocation: a, entrada: p, motivos, evento: "FACTURA_BLOQUEADA",
      codigo: "FACTURA_NO_VALIDABLE", mensaje: "La factura no puede validarse.", justificacion: p.justificacion,
      extra: { factura_id: before.id, monto: before.monto_total, resultado_inicial: "PENDIENTE" } });
    const { rows: [after] } = await ctx.db.query(`UPDATE escudo.facturas SET estado='VALIDADA',
      usuario_validacion_id=$2 WHERE id=$1 RETURNING id,estado,usuario_validacion_id`, [before.id, ctx.user.id]);
    await record(ctx, p.emergencia_id, "FACTURA_VALIDADA", "facturas", before.id, before, after,
      p.justificacion, fields("VALIDADA", null));
    return { factura: { ...before, ...after } };
  }, ["REVISOR", "COORDINADOR"]);
}

export const invoiceQuery = scopedPage.extend({ asignacion_id: uuid.optional() });
export async function listInvoices(ctx: Context, p: z.infer<typeof invoiceQuery>) {
  await emergency(ctx, p.emergencia_id);
  return (await ctx.db.query(`SELECT ${columns} FROM escudo.facturas f
    JOIN escudo.solicitudes s ON s.id=f.solicitud_id
    WHERE f.emergencia_id=$1 AND s.es_demo AND ($2::uuid IS NULL OR f.asignacion_id=$2)
      AND ($3::uuid IS NULL OR s.actor_id=$3)
    ORDER BY f.created_at DESC,f.id LIMIT $4 OFFSET $5`, [p.emergencia_id, p.asignacion_id ?? null,
    ctx.user.rol === "ACTOR" ? ctx.user.actor_id : null, p.limite, p.desplazamiento])).rows;
}
