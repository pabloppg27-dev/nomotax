// GENERADO con `node scripts/empaquetar-facturar.mjs avisar-cliente` a partir de fuente.ts y src/lib.
// Pega este archivo entero en Supabase → Edge Functions → avisar-cliente. No lo edites a mano.

import { createClient } from "npm:@supabase/supabase-js@^2.119.0";
import nodemailer from "npm:nodemailer@6.9.16";
// src/lib/correoJornada.ts
const LOGO = "https://clientes.nomotax.io/logo.png";
const F$1 = "Helvetica,Arial,sans-serif";
const LINEA$1 = "#e7e7e2";
function esc(s) {
	return String(s ?? "").replace(/[&<>"]/g, (c) => ({
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		"\"": "&quot;"
	})[c]);
}
function cabecera(empresa, etiqueta) {
	return `
  <tr><td style="background:#111110;padding:24px 28px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td><img src="${LOGO}" width="40" height="40" alt="" style="display:block;border-radius:8px"></td>
      <td style="padding-left:12px;font:600 17px/1.3 ${F$1};color:#ffffff">${esc(empresa)}<br>
        <span style="font:500 11px ${F$1};letter-spacing:2px;color:#CDF564">${etiqueta}</span></td>
    </tr></table>
  </td></tr>`;
}
const boton = (href, texto) => `
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px 0"><tr><td style="background:#111110;border-radius:999px">
    <a href="${href}" style="display:inline-block;padding:14px 26px;font:600 15px ${F$1};color:#ffffff;text-decoration:none">${texto}</a>
  </td></tr></table>`;
function envoltorio(filas, pie, prueba) {
	return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:0;background:#f7f7f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;padding:28px 10px"><tr><td align="center">
${prueba ? `<p style="font:600 12px ${F$1};color:#a8200d;margin:0 0 10px 0">PRUEBA: este correo solo te llega a ti</p>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid ${LINEA$1}">
${filas}
</table>
<p style="font:12px/1.6 ${F$1};color:#9a9a94;margin:16px 8px 0 8px;max-width:560px">${pie}</p>
</td></tr></table></body></html>`;
}
"AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW".split(" ");
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
/** Por orden de código: las dos primeras cifras del código postal */
const PROVINCIAS = [
	"Álava",
	"Albacete",
	"Alicante",
	"Almería",
	"Ávila",
	"Badajoz",
	"Illes Balears",
	"Barcelona",
	"Burgos",
	"Cáceres",
	"Cádiz",
	"Castellón",
	"Ciudad Real",
	"Córdoba",
	"A Coruña",
	"Cuenca",
	"Girona",
	"Granada",
	"Guadalajara",
	"Gipuzkoa",
	"Huelva",
	"Huesca",
	"Jaén",
	"León",
	"Lleida",
	"La Rioja",
	"Lugo",
	"Madrid",
	"Málaga",
	"Murcia",
	"Navarra",
	"Ourense",
	"Asturias",
	"Palencia",
	"Las Palmas",
	"Pontevedra",
	"Salamanca",
	"Santa Cruz de Tenerife",
	"Cantabria",
	"Segovia",
	"Sevilla",
	"Soria",
	"Tarragona",
	"Teruel",
	"Toledo",
	"Valencia",
	"Valladolid",
	"Bizkaia",
	"Zamora",
	"Zaragoza",
	"Ceuta",
	"Melilla"
];
[...PROVINCIAS].sort((a, b) => a.localeCompare(b, "es"));
new Map(PROVINCIAS.map((p) => [norm(p), p]));
// src/lib/format.ts
/**
* Formato español de Pablo: punto de miles siempre (también en 4 cifras: 1.234),
* coma decimal y el € pegado al número: 1.234,56€
*/
function agrupar(n, decimales, fijos) {
	const v = Number.isFinite(n) ? n : 0;
	let [ent, frac = ""] = Math.abs(v).toFixed(decimales).split(".");
	if (!fijos) frac = frac.replace(/0+$/, "");
	ent = ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
	return `${v < 0 && Number(Math.abs(v).toFixed(decimales)) !== 0 ? "-" : ""}${ent}${frac ? `,${frac}` : ""}`;
}
const eur = (n) => `${agrupar(Number(n ?? 0), 2, true)}€`;
/** 2026-11-12 → 12/11/2026 */
function fecha(iso) {
	if (!iso) return "—";
	const [y, m, d] = iso.slice(0, 10).split("-");
	return `${d}/${m}/${y}`;
}
// src/lib/impuestos.ts
const MODELOS = [
	{
		id: "303",
		nombre: "IVA trimestral"
	},
	{
		id: "390",
		nombre: "Resumen anual de IVA"
	},
	{
		id: "130",
		nombre: "Pago fraccionado IRPF (autónomos)"
	},
	{
		id: "131",
		nombre: "Pago fraccionado IRPF (módulos)"
	},
	{
		id: "111",
		nombre: "Retenciones de trabajadores y profesionales"
	},
	{
		id: "190",
		nombre: "Resumen anual de retenciones"
	},
	{
		id: "115",
		nombre: "Retenciones de alquileres"
	},
	{
		id: "180",
		nombre: "Resumen anual de alquileres"
	},
	{
		id: "123",
		nombre: "Retenciones de capital mobiliario"
	},
	{
		id: "193",
		nombre: "Resumen anual de capital mobiliario"
	},
	{
		id: "202",
		nombre: "Pago fraccionado Impuesto de Sociedades"
	},
	{
		id: "200",
		nombre: "Impuesto de Sociedades"
	},
	{
		id: "100",
		nombre: "Declaración de la Renta"
	},
	{
		id: "347",
		nombre: "Operaciones con terceros"
	},
	{
		id: "349",
		nombre: "Operaciones intracomunitarias"
	},
	{
		id: "036",
		nombre: "Censo (alta, modificación, baja)"
	},
	{
		id: "CCAA",
		nombre: "Cuentas anuales"
	},
	{
		id: "otro",
		nombre: "Otro"
	}
];
const nombreModelo = (m) => MODELOS.find((x) => x.id === m)?.nombre ?? m;
const PERIODOS = [
	{
		id: "1T",
		nombre: "1er trimestre"
	},
	{
		id: "2T",
		nombre: "2º trimestre"
	},
	{
		id: "3T",
		nombre: "3er trimestre"
	},
	{
		id: "4T",
		nombre: "4º trimestre"
	},
	{
		id: "0A",
		nombre: "Anual"
	},
	{
		id: "1P",
		nombre: "1er pago (abril)"
	},
	{
		id: "2P",
		nombre: "2º pago (octubre)"
	},
	{
		id: "3P",
		nombre: "3er pago (diciembre)"
	},
	...Array.from({ length: 12 }, (_, i) => {
		return {
			id: String(i + 1).padStart(2, "0"),
			nombre: [
				"Enero",
				"Febrero",
				"Marzo",
				"Abril",
				"Mayo",
				"Junio",
				"Julio",
				"Agosto",
				"Septiembre",
				"Octubre",
				"Noviembre",
				"Diciembre"
			][i]
		};
	})
];
const nombrePeriodo = (p) => PERIODOS.find((x) => x.id === p)?.nombre ?? p;
const RESULTADOS = {
	ingresar: {
		label: "A ingresar",
		tono: "rojo"
	},
	devolver: {
		label: "A devolver",
		tono: "verde"
	},
	compensar: {
		label: "A compensar",
		tono: "ambar"
	},
	cero: {
		label: "Sin actividad / cero",
		tono: "gris"
	},
	informativa: {
		label: "Informativa",
		tono: "gris"
	}
};
const TIPOS_ARCHIVO = {
	notificacion: "Notificación",
	requerimiento: "Requerimiento",
	certificado: "Certificado",
	escritura: "Escritura",
	contrato: "Contrato",
	otro: "Otro"
};
// src/lib/correoAvisoCliente.ts
/**
* Aviso al cliente cuando el asesor sube algo en Impuestos (Edge Function «avisar-cliente»):
* un impuesto presentado (o preparado) o un documento en el Archivo.
* Sale de NomoTax (info@nomotax.io), con el mismo diseño que los correos de jornada. Sin adjunto:
* el documento se abre en el área de clientes, con su sesión.
*/
const URL_IMPUESTOS = "https://clientes.nomotax.io/impuestos";
const F = "Helvetica,Arial,sans-serif";
const GRIS = "#6b6b66";
const LINEA = "#e7e7e2";
const pila = (n) => (n ?? "").trim().split(/\s+/)[0] ?? "";
const modelo = (m) => m === "otro" || m === "CCAA" ? nombreModelo(m) : `modelo ${m}`;
const periodo = (i) => `${nombrePeriodo(i.periodo)} de ${i.anio}`.replace(/^Anual de/, "Año");
function contenido(d) {
	if (d.tipo === "impuesto") {
		const i = d.impuesto;
		const presentado = Boolean(i.fecha_presentacion);
		const res = RESULTADOS[i.resultado]?.label ?? i.resultado;
		const conImporte = [
			"ingresar",
			"devolver",
			"compensar"
		].includes(i.resultado);
		const detalle = [
			["Impuesto", i.modelo === "otro" || i.modelo === "CCAA" ? nombreModelo(i.modelo) : `${i.modelo} · ${nombreModelo(i.modelo)}`],
			["Periodo", `${nombrePeriodo(i.periodo)} ${i.anio}`],
			["Resultado", conImporte ? `${res}: ${eur(i.importe)}` : res]
		];
		if (presentado) detalle.push(["Presentado el", fecha(i.fecha_presentacion)]);
		if (i.notas) detalle.push(["Nota", i.notas]);
		return {
			etiqueta: "IMPUESTOS",
			asunto: presentado ? `Presentado tu ${modelo(i.modelo)} · ${periodo(i)}` : `Preparado tu ${modelo(i.modelo)} · ${periodo(i)}`,
			titulo: presentado ? `Hemos presentado tu ${modelo(i.modelo)}` : `Tu ${modelo(i.modelo)} está preparado`,
			parrafo: presentado ? `Ya lo tienes en tu área de clientes${i.file_path ? ", con el justificante de presentación" : ""}.` : "Está pendiente de presentar. Lo tienes en tu área de clientes; si ves algo raro, dínoslo antes del plazo.",
			detalle
		};
	}
	const x = d.doc;
	const tipo = TIPOS_ARCHIVO[x.tipo] ?? "Documento";
	const detalle = [["Documento", x.titulo], ["Tipo", tipo]];
	if (x.organismo) detalle.push(["Organismo", x.organismo]);
	detalle.push(["Fecha", fecha(x.fecha)]);
	if (x.fecha_limite) detalle.push(["Plazo para contestar", fecha(x.fecha_limite)]);
	if (x.notas) detalle.push(["Nota", x.notas]);
	return {
		etiqueta: "DOCUMENTOS",
		asunto: `Nuevo documento en tu área de clientes: ${x.titulo}`,
		titulo: x.fecha_limite ? `Tienes un${x.tipo === "notificacion" ? "a" : ""} ${tipo.toLowerCase()} con plazo` : "Hemos subido un documento",
		parrafo: x.fecha_limite ? `Lo tienes en tu área de clientes. Hay que contestar antes del <strong>${esc(fecha(x.fecha_limite))}</strong>: nosotros nos encargamos, pero échale un vistazo.` : "Lo tienes en tu área de clientes, en Impuestos → Archivo.",
		detalle,
		destacar: x.fecha_limite ? "Plazo para contestar" : void 0
	};
}
const asuntoAvisoCliente = (d) => `${d.prueba ? "[PRUEBA] " : ""}${contenido(d).asunto}`;
function htmlAvisoCliente(d) {
	const c = contenido(d);
	const hola = pila(d.nombre);
	const filas = c.detalle.map(([k, v], i) => {
		const borde = i ? `border-top:1px solid ${LINEA};` : "";
		const valor = k === c.destacar ? `<span style="background:#CDF564;padding:1px 6px;border-radius:6px;font-weight:600">${esc(v)}</span>` : esc(v);
		return `<tr><td style="padding:8px 0;${borde}font:13px/1.5 ${F};color:${GRIS};white-space:nowrap;vertical-align:top">${esc(k)}</td>
          <td align="right" style="padding:8px 0 8px 12px;${borde}font:14px/1.5 ${F};color:#111110">${valor}</td></tr>`;
	}).join("");
	return envoltorio(`${cabecera("NomoTax", c.etiqueta)}
  <tr><td style="padding:28px 28px 24px 28px;font:15px/1.6 ${F};color:#111110">
    ${hola ? `<p style="margin:0 0 14px 0">Hola, ${esc(hola)}:</p>` : ""}
    <h1 style="margin:0 0 10px 0;font:600 22px/1.25 ${F}">${esc(c.titulo)}</h1>
    <p style="margin:0 0 18px 0;color:#3a3a36">${c.parrafo}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;border-radius:14px"><tr><td style="padding:8px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${filas}</table>
    </td></tr></table>
    ${boton(URL_IMPUESTOS, "Verlo en el área de clientes")}
  </td></tr>
  <tr><td style="padding:14px 28px 26px 28px;font:13px/1.6 ${F};color:#111110;border-top:1px solid #efefea">
    <p style="margin:12px 0 4px 0">¿Alguna duda? Contesta a este correo o escríbenos:</p>
    <a href="https://wa.me/34642757633" style="color:#111110;font-weight:600">WhatsApp</a> &nbsp;·&nbsp;
    <a href="tel:+34642757633" style="color:#111110;font-weight:600">+34 642 75 76 33</a>
  </td></tr>`, `Te escribimos porque tu asesor ha subido esto a la cuenta de ${esc(d.empresa)} en NomoTax.`, d.prueba);
}
function textoAvisoCliente(d) {
	const c = contenido(d);
	const hola = pila(d.nombre);
	return [
		...hola ? [`Hola, ${hola}:`, ""] : [],
		c.titulo,
		"",
		c.parrafo.replace(/<[^>]+>/g, ""),
		"",
		...c.detalle.map(([k, v]) => `${k}: ${v}`),
		"",
		`Verlo en el área de clientes: ${URL_IMPUESTOS}`,
		"",
		"¿Alguna duda? Contesta a este correo o escríbenos por WhatsApp al +34 642 75 76 33."
	].join("\n");
}
// supabase/functions/avisar-cliente/fuente.ts
const CORS = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
	"Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body, status = 200) => new Response(JSON.stringify(body), {
	status,
	headers: {
		...CORS,
		"Content-Type": "application/json"
	}
});
function primeraDeJson(nombre) {
	const raw = Deno.env.get(nombre);
	if (!raw) return void 0;
	try {
		const obj = JSON.parse(raw);
		if (typeof obj === "string") return obj;
		if (obj && typeof obj === "object") return obj.default ?? Object.values(obj)[0];
	} catch {
		return raw;
	}
}
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const linea = (s) => s.replace(/[\r\n\t\u0000-\u001f]+/g, " ").trim();
/** Cuentas técnicas sin buzón (cuentas vinculadas sin login, demo) */
const conBuzon = (e) => Boolean(e && EMAIL.test(e) && !/@sin-acceso\.nomotax\.io$/i.test(e) && !/\.example$/i.test(e));
Deno.serve(async (req) => {
	if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
	if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
	const auth = req.headers.get("Authorization");
	if (!auth) return json({ error: "Falta la sesión" }, 401);
	const url = Deno.env.get("SUPABASE_URL");
	const publica = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? primeraDeJson("SUPABASE_PUBLISHABLE_KEYS");
	const secreta = primeraDeJson("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
	if (!publica || !secreta) return json({ error: "Faltan las claves de Supabase" }, 500);
	const { data: u } = await createClient(url, publica, { global: { headers: { Authorization: auth } } }).auth.getUser(auth.replace(/^Bearer\s+/i, ""));
	const user = u?.user;
	if (!user) return json({ error: "Sesión no válida" }, 401);
	const admin = createClient(url, secreta, { auth: {
		persistSession: false,
		autoRefreshToken: false
	} });
	let body;
	try {
		body = await req.json();
	} catch {
		return json({ error: "Petición no válida" }, 400);
	}
	const tipo = body.tipo === "impuesto" || body.tipo === "documento" ? body.tipo : null;
	const id = String(body.id ?? "");
	if (!tipo || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Falta qué avisar" }, 400);
	const { data: yo } = await admin.from("profiles").select("role, email, nombre").eq("id", user.id).maybeSingle();
	if (yo?.role !== "advisor") return json({ error: "Solo el asesor avisa al cliente" }, 403);
	const prueba = body.prueba === true;
	const paraPrueba = prueba ? String(body.para || yo?.email || user.email || "").trim().toLowerCase() : null;
	if (prueba && !conBuzon(paraPrueba)) return json({ error: "Falta el email para la prueba" }, 400);
	const tabla = tipo === "impuesto" ? "impuestos" : "archivo";
	const { data: fila, error: eF } = await admin.from(tabla).select("*").eq("id", id).maybeSingle();
	if (eF) return json({ error: eF.message }, 500);
	if (!fila) return json({ error: "No se encuentra lo que se ha subido" }, 404);
	const ownerId = fila.owner_id;
	const [{ data: perfil }, { data: miembros }] = await Promise.all([admin.from("profiles").select("email, nombre, nombre_comercial, es_demo").eq("id", ownerId).single(), admin.from("miembros").select("email, rol, permisos").eq("cuenta_id", ownerId).eq("activo", true)]);
	if (!perfil) return json({ error: "Empresa no encontrada" }, 404);
	const empresa = linea(perfil.nombre_comercial || perfil.nombre || perfil.email || "tu empresa");
	const destinatarios = /* @__PURE__ */ new Set();
	if (conBuzon(perfil.email)) destinatarios.add(perfil.email.toLowerCase());
	for (const m of miembros ?? []) if (m.rol === "admin" && m.permisos?.impuestos && conBuzon(m.email)) destinatarios.add(m.email.toLowerCase());
	const para = [...destinatarios];
	if (perfil.es_demo && !prueba) return json({
		ok: true,
		para: [],
		aviso: "Cuenta demo: no se avisa a nadie"
	});
	if (!para.length && !prueba) return json({ error: "El cliente no tiene un email al que avisar" }, 400);
	const datos = tipo === "impuesto" ? {
		tipo,
		empresa,
		nombre: null,
		impuesto: fila,
		prueba
	} : {
		tipo,
		empresa,
		nombre: null,
		doc: fila,
		prueba
	};
	const usuario = Deno.env.get("SMTP_USER") ?? "info@nomotax.io";
	const pass = Deno.env.get("SMTP_PASSWORD");
	if (!pass) return json({ error: "Falta configurar el correo de envío (SMTP_PASSWORD)" }, 500);
	const responder = conBuzon(yo?.email) ? yo.email.toLowerCase() : usuario;
	try {
		await nodemailer.createTransport({
			host: Deno.env.get("SMTP_HOST") ?? "smtp.hostinger.com",
			port: 465,
			secure: true,
			auth: {
				user: usuario,
				pass
			}
		}).sendMail({
			from: {
				name: "NomoTax",
				address: usuario
			},
			to: paraPrueba ?? para.join(", "),
			...responder !== usuario ? { replyTo: {
				name: linea(yo?.nombre || "NomoTax"),
				address: responder
			} } : {},
			subject: linea(asuntoAvisoCliente(datos) + (prueba ? ` (iría a ${para.join(", ") || "nadie: falta el email"})` : "")),
			html: htmlAvisoCliente(datos),
			text: textoAvisoCliente(datos)
		});
	} catch (e) {
		return json({ error: `No se ha podido enviar el aviso: ${e instanceof Error ? e.message : e}` }, 500);
	}
	return json({
		ok: true,
		prueba,
		para: paraPrueba ? [paraPrueba] : para
	});
});
