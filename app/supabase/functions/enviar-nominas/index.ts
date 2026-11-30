// GENERADO con `node scripts/empaquetar-facturar.mjs enviar-nominas` a partir de fuente.ts y src/lib.
// Pega este archivo entero en Supabase → Edge Functions → enviar-nominas. No lo edites a mano.

import { createClient } from "npm:@supabase/supabase-js@^2.119.0";
import nodemailer from "npm:nodemailer@6.9.16";
import { PDFDocument } from "npm:pdf-lib@^1.17.1";
// supabase/functions/_compartido/smtp.ts
const desdeB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function claveAes() {
	const secreto = Deno.env.get("SMTP_CLAVE");
	if (!secreto || secreto.length < 24) throw new Error("Falta el secreto SMTP_CLAVE (texto largo y aleatorio)");
	const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secreto));
	return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function descifrar(guardado) {
	const [v, iv, datos] = guardado.split(":");
	if (v !== "v1" || !iv || !datos) throw new Error("Contraseña guardada en un formato desconocido");
	const plano = await crypto.subtle.decrypt({
		name: "AES-GCM",
		iv: desdeB64(iv)
	}, await claveAes(), desdeB64(datos));
	return new TextDecoder().decode(plano);
}
function transporte(c, pass) {
	return nodemailer.createTransport({
		host: c.host,
		port: c.puerto,
		secure: c.seguridad === "ssl",
		requireTLS: c.seguridad === "starttls",
		auth: {
			user: c.usuario,
			pass
		},
		connectionTimeout: 1e4,
		greetingTimeout: 1e4,
		socketTimeout: 2e4
	});
}
/** El SMTP activo de la empresa con su contraseña, o null si envía con NomoTax */
async function smtpActivo(admin, ownerId) {
	const { data: config } = await admin.from("smtp_empresas").select("*").eq("owner_id", ownerId).eq("activo", true).maybeSingle();
	if (!config) return null;
	const { data: clave } = await admin.from("smtp_claves").select("clave_cifrada").eq("owner_id", ownerId).maybeSingle();
	if (!clave) return null;
	return {
		config,
		pass: await descifrar(clave.clave_cifrada)
	};
}
/** Error de SMTP en palabras normales (para la app) */
function explicarErrorSmtp(e) {
	const err = e;
	const m = err.message ?? String(e);
	if (/smtp auth.*disabled|SmtpClientAuthentication/i.test(m)) return "Tu cuenta de Microsoft tiene desactivado el envío por SMTP. Tu administrador debe activar «SMTP autenticado» o usa el envío con NomoTax.";
	if (err.code === "EAUTH" || err.responseCode === 535 || /auth|credentials|password|username/i.test(m)) return "El servidor no acepta el usuario o la contraseña. Revisa los datos (en Gmail hace falta una contraseña de aplicación).";
	if (err.code === "ETIMEDOUT" || err.code === "ECONNECTION" || /timeout|timed out/i.test(m)) return "No se ha podido conectar con el servidor: revisa el servidor y el puerto.";
	if (err.code === "ENOTFOUND" || err.code === "EDNS" || /getaddrinfo|not known|dns/i.test(m)) return "No existe ese servidor de correo: revisa el nombre.";
	if (err.code === "ESOCKET" || /ssl|tls|certificate|wrong version/i.test(m)) return "Fallo de seguridad al conectar (SSL/TLS): prueba con el otro tipo de seguridad o puerto (465 SSL / 587 STARTTLS).";
	if (/sender|from address|not owned|send as/i.test(m)) return "El servidor no deja enviar con ese email de remitente: usa el mismo email con el que entras.";
	return `El servidor de correo ha respondido: ${m.slice(0, 200)}`;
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
// src/lib/correoFactura.ts
const VARIABLES_CORREO = [
	{
		id: "cliente",
		detalle: "Nombre del cliente"
	},
	{
		id: "numero",
		detalle: "Número de factura"
	},
	{
		id: "total",
		detalle: "Importe total"
	},
	{
		id: "fecha",
		detalle: "Fecha de la factura"
	},
	{
		id: "vencimiento",
		detalle: "Fecha de vencimiento"
	},
	{
		id: "empresa",
		detalle: "Tu nombre o marca"
	}
];
/** Plantilla por defecto. Si el cliente es de fuera (PDF en otro idioma), en inglés */
function plantillaPorDefecto(idioma = "es") {
	if (idioma === "es") return {
		asunto: "Factura {numero} | {empresa}",
		mensaje: "Estimado cliente:\n\nLe enviamos la factura {numero} por un importe de {total}, con vencimiento el {vencimiento}. Encontrará el PDF adjunto y el detalle de los conceptos a continuación.\n\nQuedamos a su disposición para cualquier consulta."
	};
	return {
		asunto: "Invoice {numero} | {empresa}",
		mensaje: "Dear Customer,\n\nPlease find attached invoice {numero} for {total}, due on {vencimiento}. The breakdown of the charges is shown below.\n\nPlease let us know if you have any questions."
	};
}
function esc(s) {
	return String(s ?? "").replace(/[&<>"']/g, (c) => ({
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		"\"": "&quot;",
		"'": "&#39;"
	})[c]);
}
const LIMA = "#CDF564";
function colorValido(hex, porDefecto = LIMA) {
	return /^#[0-9a-f]{6}$/i.test((hex ?? "").trim()) ? hex.trim() : porDefecto;
}
/** Cabecera y botón de los correos: negro de NomoTax salvo que la empresa elija otro color */
const NEGRO_CORREO = "#111110";
/** Relación de contraste entre dos colores (1 a 21; a partir de 3 se lee bien un texto grande o en negrita) */
function contraste(a, b) {
	const [x, y] = [luminancia(a), luminancia(b)];
	return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
/** El color de acento para escribir sobre la cabecera; si no se lee sobre ese fondo, blanco o negro */
function acentoSobre(acento, fondo) {
	return contraste(acento, fondo) >= 3 ? acento : textoSobre(fondo);
}
function luminancia(hex) {
	const n = parseInt(hex.slice(1), 16);
	const lin = (c) => {
		const v = c / 255;
		return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
	};
	return .2126 * lin(n >> 16 & 255) + .7152 * lin(n >> 8 & 255) + .0722 * lin(n & 255);
}
/** Negro o blanco, lo que mejor se lea sobre el color */
const textoSobre = (hex) => luminancia(hex) > .179 ? "#111110" : "#ffffff";
// src/lib/plantillasCorreo.ts
/**
* Plantillas de correo de cada empresa (Configuración → Plantillas): facturas, accesos, nóminas y presupuestos.
* Cada una tiene asunto y mensaje con {variables}; el diseño (cabecera, logo, color de marca, pie) es común.
* La factura tiene su propio diseño en correoFactura.ts; el resto usa htmlCorreoPlantilla().
* El rol «empleado» recibe un correo de acceso propio, con texto fijo (tipo 'equipo', ASUNTO_EQUIPO).
* Sin navegador: lo usan la vista previa de la app y las funciones del servidor (invitar-miembro…).
*/
const EQUIPO = {
	alta: (empresa) => `${empresa} te ha dado de alta en NomoTax, su plataforma de gestión laboral, donde ya tienes activo tu perfil de equipo.`,
	jornada: "Te recordamos que el registro diario de la jornada es obligatorio.",
	jornadaDetalle: "Deberás registrar cada día tu entrada y tu salida desde tu perfil.",
	app: "Para mayor comodidad en tu día a día, puedes instalar NomoTax como aplicación en tu móvil y en tu ordenador.",
	perfil: "Desde tu perfil podrás consultar tus nóminas, tus certificados de retenciones y tus documentos laborales, subir tus tickets de gasto, solicitar un cambio en tu retención de IRPF y, durante la campaña de la renta, solicitarnos la presentación de tu declaración."
};
const PLANTILLAS = [
	{
		tipo: "factura",
		titulo: "Facturas",
		detalle: "El correo con el que envías cada factura a tu cliente (con el PDF adjunto).",
		colAsunto: "correo_asunto",
		colMensaje: "correo_mensaje",
		variables: VARIABLES_CORREO,
		porDefecto: plantillaPorDefecto("es"),
		enUso: true
	},
	{
		tipo: "acceso",
		titulo: "Accesos",
		detalle: "El correo que recibe cada persona a la que das acceso a la empresa (administración, socio o comercial). Los datos de acceso se añaden solos.",
		colAsunto: "acceso_asunto",
		colMensaje: "acceso_mensaje",
		variables: [
			{
				id: "nombre",
				detalle: "Nombre de la persona"
			},
			{
				id: "empresa",
				detalle: "Tu nombre o marca"
			},
			{
				id: "rol",
				detalle: "Su rol (Administración, Socio…)"
			},
			{
				id: "funciones",
				detalle: "Lo que puede hacer con ese rol"
			}
		],
		porDefecto: {
			asunto: "Tienes acceso a {empresa}",
			mensaje: "Hola {nombre}:\n\n{empresa} te ha dado acceso a su Área de clientes como {rol}.\n\n{funciones}"
		},
		enUso: true
	},
	{
		tipo: "nomina",
		titulo: "Nóminas",
		detalle: "El correo con el que cada trabajador recibe su nómina (con el PDF adjunto) cuando se publican.",
		colAsunto: "nomina_asunto",
		colMensaje: "nomina_mensaje",
		variables: [
			{
				id: "trabajador",
				detalle: "Nombre del trabajador"
			},
			{
				id: "mes",
				detalle: "Mes de la nómina (por ejemplo, octubre de 2026)"
			},
			{
				id: "empresa",
				detalle: "Tu nombre o marca"
			}
		],
		porDefecto: {
			asunto: "Tu nómina de {mes} · {empresa}",
			mensaje: "Hola {trabajador}:\n\nTe adjuntamos tu nómina de {mes}. Si ves cualquier error o tienes alguna duda, responde a este correo y lo revisamos.\n\nUn saludo."
		},
		enUso: true
	},
	{
		tipo: "presupuesto",
		titulo: "Presupuestos",
		detalle: "El correo con el que envías cada presupuesto a tu cliente (con el PDF adjunto).",
		colAsunto: "presupuesto_asunto",
		colMensaje: "presupuesto_mensaje",
		variables: [
			{
				id: "cliente",
				detalle: "Nombre del cliente"
			},
			{
				id: "numero",
				detalle: "Número de presupuesto"
			},
			{
				id: "total",
				detalle: "Importe total"
			},
			{
				id: "fecha",
				detalle: "Fecha del presupuesto"
			},
			{
				id: "validez",
				detalle: "Hasta cuándo es válido"
			},
			{
				id: "empresa",
				detalle: "Tu nombre o marca"
			}
		],
		porDefecto: {
			asunto: "Presupuesto {numero} · {empresa}",
			mensaje: "Estimado cliente:\n\nLe enviamos el presupuesto {numero} por un importe de {total}, válido hasta el {validez}. Encontrará el PDF adjunto.\n\nQuedamos a su disposición para cualquier consulta."
		},
		enUso: true
	}
];
const plantillaDe = (tipo) => PLANTILLAS.find((p) => p.tipo === tipo);
/** Cambia {nombre}, {empresa}… por sus datos (las variables que no existen se quedan como están) */
function rellenarVars(texto, vars) {
	return texto.replace(/\{\s*([a-zA-Z]+)\s*\}/g, (m, k) => k.toLowerCase() in vars ? vars[k.toLowerCase()] : m);
}
/** Asunto y mensaje listos para enviar: lo que ha escrito la empresa o, si está vacío, lo de por defecto */
function correoDePlantilla(tipo, guardada, vars) {
	const def = plantillaDe(tipo).porDefecto;
	return {
		asunto: rellenarVars(guardada.asunto?.trim() || def.asunto, vars).replace(/\s+/g, " ").trim(),
		mensaje: rellenarVars(guardada.mensaje?.trim() || def.mensaje, vars).replace(/ +([:,;])/g, "$1")
	};
}
const FONT$1 = "Helvetica,Arial,sans-serif";
const APP_URL$1 = "https://clientes.nomotax.io";
/** Guía para poner el Área de clientes como app (iPhone, Android, Mac, Windows) */
const GUIA_APP = "https://nomotax.io/instalar-app";
const ETIQUETA = {
	acceso: "ACCESO",
	equipo: "PERFIL DE EQUIPO",
	nomina: "NÓMINA",
	presupuesto: "PRESUPUESTO"
};
/** Textos fijos del correo de presupuestos en cada idioma (accesos y nóminas, siempre en español) */
const FRASES = {
	es: {
		etiqueta: "PRESUPUESTO",
		titulo: (e) => `Presupuesto de ${e}`,
		total: "Total",
		valido: (f) => `Válido hasta el ${f}`,
		dudas: "Si tienes cualquier duda, responde a este correo o escríbenos a:",
		enviado: "Enviado con"
	},
	en: {
		etiqueta: "QUOTE",
		titulo: (e) => `Quote from ${e}`,
		total: "Total",
		valido: (f) => `Valid until ${f}`,
		dudas: "If you have any questions, reply to this email or write to us at:",
		enviado: "Sent with"
	}
};
/** Cuadro de resumen de cada tipo (accesos, datos de la nómina o del presupuesto) */
function cuadro(tipo, v, color, F = FRASES.es) {
	const etiqueta = (t) => `<span style="color:#6b6b66;font-size:12px;letter-spacing:1px">${t}</span><br>`;
	let dentro = "";
	if (tipo === "acceso" || tipo === "equipo") {
		const clave = v.contrasena ? `Contraseña provisional: <strong style="font-family:Menlo,Consolas,monospace;font-size:16px;background:${color};color:${textoSobre(color)};padding:2px 6px;border-radius:6px">${esc(v.contrasena)}</strong>` : "Contraseña: <strong>la que ya usas en NomoTax</strong><br><span style=\"color:#6b6b66\">Arriba, en la barra lateral, podrás elegir la empresa.</span>";
		dentro = `${etiqueta("TUS ACCESOS")}Usuario: <strong>${esc(v.usuario ?? "")}</strong><br>${clave}`;
	} else if (tipo === "nomina") dentro = `${etiqueta("NÓMINA")}<strong style="font-size:17px">${esc(v.mes ?? "")}</strong><br><span style="color:#6b6b66">📎 ${esc(v.archivo ?? "")}</span>`;
	else dentro = `${etiqueta(F.etiqueta)}<strong style="font-size:17px">${esc(v.numero ?? "")}</strong> · <span style="color:#6b6b66">${esc(v.fecha ?? "")}</span><br>${F.total}: <strong style="font-family:Menlo,Consolas,monospace;background:${color};color:${textoSobre(color)};padding:2px 8px;border-radius:6px;white-space:nowrap">${esc(v.total ?? "")}</strong><br><span style="color:#6b6b66">${esc(F.valido(v.validez ?? ""))} · 📎 ${esc(v.archivo ?? "")}</span>`;
	return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;border-radius:14px;margin-top:8px"><tr><td style="padding:18px 20px;font:15px/1.7 ${FONT$1};color:#111110">${dentro}</td></tr></table>`;
}
const TITULO = {
	acceso: (v) => `Hola${v.nombre ? " " + v.nombre : ""}, ya tienes acceso`,
	equipo: (v) => v.nombre ? `Hola, ${v.nombre}` : "Hola",
	nomina: (v) => `Tu nómina de ${v.mes ?? ""}`,
	presupuesto: (v) => `Presupuesto de ${v.empresa ?? ""}`
};
/** Cuerpo fijo del correo de equipo: alta, aviso del registro de jornada (destacado), la app y lo que puede hacer */
function cuerpoEquipo(v, color) {
	const p = (html, abajo = 18) => `<p style="margin:0 0 ${abajo}px 0">${html}</p>`;
	return [
		p(esc(EQUIPO.alta(v.empresa ?? ""))),
		`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${color};border-radius:14px;margin:0 0 18px 0"><tr><td style="padding:16px 20px;font:15px/1.6 ${FONT$1};color:${textoSobre(color)}"><strong>${EQUIPO.jornada}</strong><br>${EQUIPO.jornadaDetalle}</td></tr></table>`,
		p(`${EQUIPO.app} <a href="${GUIA_APP}" style="color:#111110;font-weight:600">Ver cómo instalarla, en 1 minuto</a>.`),
		p(EQUIPO.perfil, 14)
	].join("");
}
/** HTML del correo de accesos (y el de equipo), nóminas y presupuestos, con la marca de la empresa. En 'equipo' no se usa el mensaje. */
function htmlCorreoPlantilla(tipo, mensaje, v, diseno) {
	const color = colorValido(diseno.color);
	const cabecera = colorValido(diseno.cabecera, NEGRO_CORREO);
	const colorBoton = colorValido(diseno.boton, NEGRO_CORREO);
	const acento = acentoSobre(color, cabecera);
	const F = FRASES[tipo === "presupuesto" && diseno.lengua === "en" ? "en" : "es"];
	const etiqueta = tipo === "presupuesto" ? F.etiqueta : ETIQUETA[tipo];
	const titulo = tipo === "presupuesto" ? F.titulo(v.empresa ?? "") : TITULO[tipo](v);
	const parrafos = tipo === "equipo" ? cuerpoEquipo(v, color) : mensaje.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px 0">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
	const logo = diseno.logo ? `<td style="padding-right:14px" valign="middle"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#ffffff;border-radius:10px;padding:6px 8px"><img src="${esc(diseno.logo)}" alt="" height="32" style="display:block;height:32px;width:auto;max-width:150px;border:0"></td></tr></table></td>` : "";
	const contacto = [diseno.respuesta ? `<a href="mailto:${esc(diseno.respuesta)}" style="color:#111110;font-weight:600">${esc(diseno.respuesta)}</a>` : "", diseno.telefono ? `<a href="tel:${esc(diseno.telefono.replace(/[^\d+]/g, ""))}" style="color:#111110;font-weight:600">${esc(diseno.telefono)}</a>` : ""].filter(Boolean).join(" &nbsp;·&nbsp; ");
	const boton = tipo === "acceso" ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px 0"><tr><td style="background:${colorBoton};border-radius:999px"><a href="${APP_URL$1}" style="display:inline-block;padding:14px 28px;font:600 15px ${FONT$1};color:${textoSobre(colorBoton)};text-decoration:none">Entrar en el Área de clientes</a></td></tr></table>${v.contrasena ? `<p style="margin:0 0 10px 0;font-size:13px;color:#6b6b66">Al entrar, cambia la contraseña en «Mi perfil».</p>` : ""}<p style="margin:0 0 16px 0;font-size:13px;color:#6b6b66">📱 Tenla como app en tu móvil u ordenador: <a href="${GUIA_APP}" style="color:#111110;font-weight:600">así se hace, en 1 minuto</a>.</p>` : tipo === "equipo" ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px 0"><tr><td style="background:${colorBoton};border-radius:999px"><a href="${APP_URL$1}" style="display:inline-block;padding:14px 28px;font:600 15px ${FONT$1};color:${textoSobre(colorBoton)};text-decoration:none">Acceder a mi perfil</a></td></tr></table>${v.contrasena ? `<p style="margin:0 0 16px 0;font-size:13px;color:#6b6b66">Por seguridad, cambia la contraseña la primera vez que accedas.</p>` : ""}` : "";
	return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#f7f7f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e7e7e2">
  <tr><td style="background:${cabecera};padding:24px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      ${logo}
      <td valign="middle" style="font:600 18px/1.3 ${FONT$1};color:${textoSobre(cabecera)}">${esc(diseno.empresa)}<br>
        <span style="font:500 11px ${FONT$1};letter-spacing:2px;color:${acento}">${etiqueta}</span></td>
    </tr></table>
  </td></tr>
  <tr><td style="height:4px;line-height:4px;font-size:0;background:${color}">&nbsp;</td></tr>
  <tr><td style="padding:30px 32px 8px 32px;font:15px/1.6 ${FONT$1};color:#111110">
    <h1 style="margin:0 0 18px 0;font:600 24px/1.25 ${FONT$1};color:#111110">${esc(titulo)}</h1>
    ${parrafos}
    ${cuadro(tipo, v, color, F)}
    ${boton}
    <p style="margin:0 0 22px 0"></p>
  </td></tr>
  <tr><td style="padding:8px 32px 30px 32px;font:14px/1.6 ${FONT$1};color:#111110;border-top:1px solid #efefea">
    ${contacto ? `<p style="margin:18px 0 4px 0">${F.dudas}</p>${contacto}` : ""}
    <p style="margin:18px 0 0 0"><strong>${esc(diseno.empresa)}</strong></p>
  </td></tr>
</table>
<p style="font:12px ${FONT$1};color:#9a9a94;margin:16px 0 0 0">${F.enviado} NomoTax · <a href="https://nomotax.io" style="color:#9a9a94">nomotax.io</a></p>
</td></tr></table></body></html>`;
}
/** Versión en texto plano */
function textoCorreoPlantilla(tipo, mensaje, v, diseno) {
	const F = FRASES[tipo === "presupuesto" && diseno.lengua === "en" ? "en" : "es"];
	const extra = tipo === "acceso" ? [
		`Entra en: ${APP_URL$1}`,
		`Usuario: ${v.usuario ?? ""}`,
		v.contrasena ? `Contraseña provisional: ${v.contrasena}` : "Contraseña: la que ya usas en NomoTax.",
		"",
		`Tenla como app en tu móvil u ordenador: ${GUIA_APP}`
	] : tipo === "equipo" ? [
		`Accede a tu perfil: ${APP_URL$1}`,
		`Usuario: ${v.usuario ?? ""}`,
		v.contrasena ? `Contraseña provisional: ${v.contrasena}` : "Contraseña: la que ya usas en NomoTax."
	] : tipo === "nomina" ? [`Nómina: ${v.mes ?? ""}`, `Adjunto: ${v.archivo ?? ""}`] : [
		`${F.etiqueta.charAt(0) + F.etiqueta.slice(1).toLowerCase()} ${v.numero ?? ""} · ${v.fecha ?? ""}`,
		`${F.total}: ${v.total ?? ""}`,
		F.valido(v.validez ?? "")
	];
	return [
		tipo === "presupuesto" ? F.titulo(v.empresa ?? "") : TITULO[tipo](v),
		"",
		tipo === "equipo" ? [
			EQUIPO.alta(v.empresa ?? ""),
			"",
			`${EQUIPO.jornada} ${EQUIPO.jornadaDetalle}`,
			"",
			`${EQUIPO.app} ${GUIA_APP}`,
			"",
			EQUIPO.perfil
		].join("\n") : mensaje.trim(),
		"",
		...extra,
		"",
		[diseno.respuesta, diseno.telefono].filter(Boolean).join(" · "),
		diseno.empresa,
		"",
		`— ${F.enviado} NomoTax · nomotax.io`
	].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}
// src/lib/correoNominas.ts
/**
* Correo «Nóminas de {mes} · pendientes de pago» al propietario y a quien lleva Laboral (Edge Function enviar-nominas):
* qué hay que transferir a cada trabajador (IBAN y neto), el total y, aparte, lo que no se paga ahora
* (Seguridad Social y IRPF retenido). Lleva adjunto un PDF con todas las nóminas.
* Mismo diseño que los correos de las plantillas (cabecera con la marca de la empresa).
* HTML de correo: tablas y estilos en línea. Sin navegador: lo usan la función y scripts/muestra-nominas.ts.
*/
const FONT = "Helvetica,Arial,sans-serif";
const MONO = "Menlo,Consolas,monospace";
const GRIS = "#6b6b66";
const LINEA = "#efefea";
const APP_URL = "https://clientes.nomotax.io";
const MESES = [
	"enero",
	"febrero",
	"marzo",
	"abril",
	"mayo",
	"junio",
	"julio",
	"agosto",
	"septiembre",
	"octubre",
	"noviembre",
	"diciembre"
];
const textoMes = (anio, mes) => `${MESES[mes - 1] ?? ""} de ${anio}`;
const TIPO = {
	mensual: "",
	extra: "Paga extra",
	finiquito: "Finiquito",
	atrasos: "Atrasos",
	otro: "Otra"
};
/** «ES9121000418450200051332» → «ES91 2100 0418 4502 0005 1332» */
const ibanBonito = (iban) => (iban ?? "").replace(/\s+/g, "").toUpperCase().replace(/(.{4})(?=.)/g, "$1 ");
const suma = (xs) => Math.round(xs.reduce((a, b) => a + (Number(b) || 0), 0) * 100) / 100;
function totalesPago(d) {
	return {
		neto: suma(d.lineas.map((l) => l.neto)),
		sinIban: d.lineas.filter((l) => !l.iban?.trim()).length,
		seguridadSocial: suma([d.ssEmpresa, d.ssTrabajador]),
		coste: suma([d.bruto, d.ssEmpresa])
	};
}
const asuntoPagoNominas = (d) => `${d.prueba ? "[PRUEBA] " : ""}Nóminas de ${textoMes(d.anio, d.mes)} · pendientes de pago · ${d.empresa}`;
const n = (k) => `${k} nómina${k === 1 ? "" : "s"}`;
function htmlPagoNominas(d, diseno) {
	const color = colorValido(diseno.color);
	const cabecera = colorValido(diseno.cabecera, NEGRO_CORREO);
	const acento = acentoSobre(color, cabecera);
	const t = totalesPago(d);
	const mes = textoMes(d.anio, d.mes);
	const filas = d.lineas.map((l, i) => {
		const borde = i ? `border-top:1px solid ${LINEA};` : "";
		const iban = l.iban?.trim() ? `<span style="font:12px/1.5 ${MONO};color:${GRIS};white-space:nowrap">${esc(ibanBonito(l.iban))}</span>` : `<span style="display:inline-block;padding:1px 8px;border-radius:999px;background:#fff1d6;color:#8a5a00;font:600 11px/1.6 ${FONT}">Falta el IBAN</span>`;
		const tipo = TIPO[l.tipo] ? ` <span style="color:${GRIS};font-weight:400">· ${esc(TIPO[l.tipo])}</span>` : "";
		return `<tr>
        <td style="padding:11px 0;${borde}font:15px/1.4 ${FONT};color:#111110;vertical-align:top"><strong style="font-weight:600">${esc(l.nombre)}</strong>${tipo}<br>${iban}</td>
        <td align="right" style="padding:11px 0 11px 12px;${borde}font:600 15px/1.4 ${MONO};color:#111110;white-space:nowrap;vertical-align:top">${esc(eur(l.neto))}</td>
      </tr>`;
	}).join("");
	const dato = (k, v, nota = "") => `<tr>
      <td style="padding:7px 0;font:14px/1.5 ${FONT};color:${GRIS};vertical-align:top">${k}${nota ? `<br><span style="font-size:12px">${nota}</span>` : ""}</td>
      <td align="right" style="padding:7px 0 7px 12px;font:14px/1.5 ${MONO};color:#111110;white-space:nowrap;vertical-align:top">${esc(v)}</td>
    </tr>`;
	const logo = diseno.logo ? `<td style="padding-right:14px" valign="middle"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#ffffff;border-radius:10px;padding:6px 8px"><img src="${esc(diseno.logo)}" alt="" height="32" style="display:block;height:32px;width:auto;max-width:150px;border:0"></td></tr></table></td>` : "";
	const avisoIban = t.sinIban ? `<p style="margin:14px 0 0 0;font-size:14px;color:#8a5a00">${t.sinIban === 1 ? "Falta el IBAN de 1 trabajador" : `Faltan los IBAN de ${t.sinIban} trabajadores`}: añádelo en su ficha (Laboral → Trabajadores) o pídeselo antes de pagar.</p>` : "";
	return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#f7f7f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e7e7e2">
  <tr><td style="background:${cabecera};padding:24px 28px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      ${logo}
      <td valign="middle" style="font:600 18px/1.3 ${FONT};color:${textoSobre(cabecera)}">${esc(d.empresa)}<br>
        <span style="font:500 11px ${FONT};letter-spacing:2px;color:${acento}">NÓMINAS</span></td>
    </tr></table>
  </td></tr>
  <tr><td style="height:4px;line-height:4px;font-size:0;background:${color}">&nbsp;</td></tr>
  <tr><td style="padding:28px 28px 8px 28px;font:15px/1.6 ${FONT};color:#111110">
    ${d.prueba ? `<p style="margin:0 0 14px 0;padding:8px 12px;border-radius:10px;background:#fff1d6;color:#8a5a00;font-size:13px"><strong>Prueba.</strong> Este correo solo te llega a ti; no se ha enviado a la empresa.</p>` : ""}
    <h1 style="margin:0 0 10px 0;font:600 24px/1.25 ${FONT}">Nóminas de ${esc(mes)}, listas para pagar</h1>
    <p style="margin:0 0 18px 0;color:#3a3a36">Ya están publicadas las ${esc(n(d.lineas.length))} de ${esc(mes)}: cada trabajador ve la suya en NomoTax. Estas son las transferencias que hay que hacer; te adjuntamos un PDF con todas.</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;border-radius:14px"><tr><td style="padding:6px 18px 4px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="padding:8px 0 4px 0;font:12px ${FONT};letter-spacing:1px;color:${GRIS}">TRABAJADOR · IBAN</td>
          <td align="right" style="padding:8px 0 4px 12px;font:12px ${FONT};letter-spacing:1px;color:${GRIS}">NETO</td>
        </tr>
        ${filas}
      </table>
    </td></tr></table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${color};border-radius:14px;margin-top:10px"><tr>
      <td style="padding:16px 18px;font:600 15px/1.4 ${FONT};color:${textoSobre(color)}">Total a transferir</td>
      <td align="right" style="padding:16px 18px;font:700 20px/1.4 ${MONO};color:${textoSobre(color)};white-space:nowrap">${esc(eur(t.neto))}</td>
    </tr></table>
    ${avisoIban}

    <p style="margin:24px 0 4px 0;font:12px ${FONT};letter-spacing:1px;color:${GRIS}">NO SE PAGA AHORA</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${LINEA}">
      ${dato("Seguridad Social", eur(t.seguridadSocial), `Empresa ${eur(d.ssEmpresa)} + trabajadores ${eur(d.ssTrabajador)}. Se paga en el mes siguiente (si está domiciliada, el último día hábil).`)}
      ${dato("IRPF retenido", eur(d.irpf), "Se ingresa con el modelo 111.")}
      ${dato("Coste total de empresa", eur(t.coste), `Bruto ${eur(d.bruto)} + Seguridad Social de empresa.`)}
    </table>

    <p style="margin:18px 0 0 0;font-size:14px;color:${GRIS}">📎 ${esc(d.archivo)}</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px 0"><tr><td style="background:${NEGRO_CORREO};border-radius:999px"><a href="${APP_URL}/laboral/nominas" style="display:inline-block;padding:13px 26px;font:600 15px ${FONT};color:#ffffff;text-decoration:none">Ver las nóminas en NomoTax</a></td></tr></table>
    <p style="margin:0 0 22px 0"></p>
  </td></tr>
  <tr><td style="padding:8px 28px 26px 28px;font:13px/1.6 ${FONT};color:${GRIS};border-top:1px solid ${LINEA}">
    <p style="margin:16px 0 0 0">Te llega porque llevas la empresa o su área Laboral en NomoTax. Si ves algún importe que no cuadra, responde a este correo.</p>
  </td></tr>
</table>
<p style="font:12px ${FONT};color:#9a9a94;margin:16px 0 0 0">Enviado con NomoTax · <a href="https://nomotax.io" style="color:#9a9a94">nomotax.io</a></p>
</td></tr></table></body></html>`;
}
function textoPagoNominas(d) {
	const t = totalesPago(d);
	const mes = textoMes(d.anio, d.mes);
	return [
		`Nóminas de ${mes}, listas para pagar`,
		"",
		`Ya están publicadas las ${n(d.lineas.length)} de ${mes}. Transferencias que hay que hacer:`,
		"",
		...d.lineas.map((l) => `· ${l.nombre}${TIPO[l.tipo] ? ` (${TIPO[l.tipo]})` : ""}: ${eur(l.neto)} → ${l.iban?.trim() ? ibanBonito(l.iban) : "FALTA EL IBAN"}`),
		"",
		`Total a transferir: ${eur(t.neto)}`,
		"",
		"No se paga ahora:",
		`· Seguridad Social: ${eur(t.seguridadSocial)} (empresa ${eur(d.ssEmpresa)} + trabajadores ${eur(d.ssTrabajador)}), se paga en el mes siguiente (si está domiciliada, el último día hábil).`,
		`· IRPF retenido: ${eur(d.irpf)}, se ingresa con el modelo 111.`,
		`· Coste total de empresa: ${eur(t.coste)}.`,
		"",
		`Adjunto: ${d.archivo}`,
		`Ver las nóminas: ${APP_URL}/laboral/nominas`,
		"",
		`— ${d.empresa} · Enviado con NomoTax · nomotax.io`
	].join("\n");
}
// supabase/functions/enviar-nominas/fuente.ts
const BUCKET = "documentos";
const MAX_NOMINAS = 200;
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
/** Cuentas técnicas sin buzón (cuentas vinculadas del mismo titular, demo) */
const conBuzon = (e) => Boolean(e && EMAIL.test(e) && !/@sin-acceso\.nomotax\.io$/i.test(e) && !/\.example$/i.test(e));
/** Para nombres de archivo: «José Pérez» → «Jose-Perez» */
const slug = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "nomina";
Deno.serve(async (req) => {
	if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
	if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
	const auth = req.headers.get("Authorization");
	if (!auth) return json({ error: "Falta la sesión" }, 401);
	const url = Deno.env.get("SUPABASE_URL");
	const publica = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? primeraDeJson("SUPABASE_PUBLISHABLE_KEYS");
	const secreta = primeraDeJson("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
	if (!publica || !secreta) return json({ error: "Faltan las claves de Supabase" }, 500);
	const asUser = createClient(url, publica, { global: { headers: { Authorization: auth } } });
	const { data: u } = await asUser.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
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
	const ownerId = String(body.owner_id ?? "");
	const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
	if (!/^[0-9a-f-]{36}$/i.test(ownerId) || !ids.length) return json({ error: "Faltan la empresa o las nóminas" }, 400);
	if (ids.length > MAX_NOMINAS) return json({ error: `Como máximo ${MAX_NOMINAS} nóminas por envío` }, 400);
	if (!body.trabajadores && !body.resumen) return json({
		ok: true,
		trabajadores: null,
		resumen: null
	});
	const { data: yo } = await admin.from("profiles").select("role, email").eq("id", user.id).maybeSingle();
	let autorizado = yo?.role === "advisor" || user.id === ownerId;
	if (!autorizado) {
		const { data: puede } = await asUser.rpc("puede", {
			cuenta: ownerId,
			modulo: "laboral"
		});
		autorizado = puede === true;
	}
	if (!autorizado) return json({ error: "No puedes enviar las nóminas de esta empresa" }, 403);
	const prueba = body.prueba === true;
	const paraPrueba = prueba ? String(body.para || yo?.email || user.email || "").trim().toLowerCase() : null;
	if (prueba && !conBuzon(paraPrueba)) return json({ error: "Falta el email para la prueba" }, 400);
	const [{ data: nominasData, error: eN }, { data: perfil }, { data: trabs }, { data: miembros }] = await Promise.all([
		admin.from("nominas").select("*").eq("owner_id", ownerId).in("id", ids),
		admin.from("profiles").select("*").eq("id", ownerId).single(),
		admin.from("trabajadores").select("id, nombre, iban").eq("owner_id", ownerId),
		admin.from("miembros").select("email, nombre, rol, permisos, trabajador_id").eq("cuenta_id", ownerId).eq("activo", true)
	]);
	if (eN) return json({ error: eN.message }, 500);
	if (!perfil) return json({ error: "Empresa no encontrada" }, 404);
	const nominas = (nominasData ?? []).filter((x) => x.estado === "publicada" && x.trabajador_id);
	if (!nominas.length) return json({ error: "No hay nóminas publicadas que enviar" }, 400);
	const trabajador = new Map((trabs ?? []).map((t) => [t.id, t]));
	const ms = miembros ?? [];
	const nombreDe = (x) => trabajador.get(x.trabajador_id)?.nombre ?? x.nombre_leido ?? "Trabajador";
	nominas.sort((a, b) => nombreDe(a).localeCompare(nombreDe(b), "es"));
	const empresa = linea(perfil.nombre_comercial || perfil.nombre || perfil.email || "Empresa");
	const responder = (perfil.email_respuesta || perfil.email || "").trim().toLowerCase();
	const logo = logoDeLaApp(body.logo);
	const diseno = {
		empresa,
		color: perfil.color_marca,
		cabecera: perfil.color_cabecera ?? null,
		logo: logo ? "cid:logo-empresa" : null,
		respuesta: conBuzon(responder) ? responder : null,
		telefono: perfil.telefono ?? null
	};
	let enviar;
	try {
		enviar = await preparaEnvio(admin, ownerId, empresa);
	} catch (e) {
		return json({ error: e instanceof Error ? e.message : String(e) }, 500);
	}
	const adjuntoLogo = logo ? [{
		filename: `logo.${logo.ext}`,
		content: logo.bytes,
		contentType: logo.tipo,
		cid: "logo-empresa"
	}] : [];
	const pdfs = /* @__PURE__ */ new Map();
	const pdfDe = async (x) => {
		if (!pdfs.has(x.id)) {
			const { data, error } = await admin.storage.from(BUCKET).download(x.file_path);
			if (error || !data) throw new Error(`No se ha podido leer el PDF de ${nombreDe(x)}`);
			pdfs.set(x.id, new Uint8Array(await data.arrayBuffer()));
		}
		return pdfs.get(x.id);
	};
	let resTrab = null;
	if (body.trabajadores) {
		resTrab = {
			enviadas: 0,
			ya_enviadas: 0,
			sin_email: [],
			errores: []
		};
		for (const x of nominas) {
			const nombre = nombreDe(x);
			if (x.enviada_at && !prueba) {
				resTrab.ya_enviadas++;
				continue;
			}
			const m = ms.find((mi) => mi.trabajador_id === x.trabajador_id && conBuzon(mi.email));
			if (!m) {
				resTrab.sin_email.push(nombre);
				continue;
			}
			try {
				const archivo = `Nomina-${x.anio}-${String(x.mes).padStart(2, "0")}-${slug(nombre)}.pdf`;
				const vars = {
					trabajador: nombre,
					mes: textoMes(x.anio, x.mes),
					empresa,
					archivo
				};
				const c = correoDePlantilla("nomina", {
					asunto: perfil.nomina_asunto,
					mensaje: perfil.nomina_mensaje
				}, vars);
				const para = paraPrueba ?? m.email.toLowerCase();
				const r = await enviar({
					para,
					asunto: `${prueba ? `[PRUEBA para ${m.email}] ` : ""}${c.asunto}`,
					html: htmlCorreoPlantilla("nomina", c.mensaje, vars, diseno),
					texto: textoCorreoPlantilla("nomina", c.mensaje, vars, diseno),
					responderA: diseno.respuesta,
					adjuntos: [{
						filename: archivo,
						content: await pdfDe(x),
						contentType: "application/pdf"
					}, ...adjuntoLogo]
				});
				if (r.error) {
					resTrab.errores.push(`${nombre}: ${r.error}`);
					continue;
				}
				resTrab.enviadas++;
				if (!prueba) await admin.from("nominas").update({
					enviada_at: (/* @__PURE__ */ new Date()).toISOString(),
					enviada_a: para
				}).eq("id", x.id);
			} catch (e) {
				resTrab.errores.push(`${nombre}: ${e instanceof Error ? e.message : e}`);
			}
		}
	}
	let resResumen = null;
	if (body.resumen) {
		const pendientes = prueba ? nominas : nominas.filter((x) => !x.resumen_enviado_at);
		if (!pendientes.length) resResumen = {
			para: [],
			ya_enviado: true,
			error: null
		};
		else {
			const destinatarios = /* @__PURE__ */ new Set();
			if (conBuzon(perfil.email)) destinatarios.add(perfil.email.toLowerCase());
			for (const m of ms) if (m.rol === "admin" && m.permisos?.laboral && conBuzon(m.email)) destinatarios.add(m.email.toLowerCase());
			const para = [...destinatarios];
			if (!para.length && !prueba) resResumen = {
				para: [],
				ya_enviado: false,
				error: "La empresa no tiene un email al que enviarlo"
			};
			else try {
				const cuenta = /* @__PURE__ */ new Map();
				for (const x of pendientes) cuenta.set(`${x.anio}-${x.mes}`, (cuenta.get(`${x.anio}-${x.mes}`) ?? 0) + 1);
				const [anio, mes] = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0][0].split("-").map(Number);
				const doc = await PDFDocument.create();
				for (const x of pendientes) {
					const src = await PDFDocument.load(await pdfDe(x), { ignoreEncryption: true });
					(await doc.copyPages(src, src.getPageIndices())).forEach((p) => doc.addPage(p));
				}
				const todo = await doc.save();
				const archivo = `Nominas-${anio}-${String(mes).padStart(2, "0")}-${slug(empresa)}.pdf`;
				const suma = (k) => pendientes.reduce((a, x) => a + Number(x[k] ?? 0), 0);
				const d = {
					empresa,
					anio,
					mes,
					lineas: pendientes.map((x) => ({
						nombre: nombreDe(x),
						iban: trabajador.get(x.trabajador_id)?.iban ?? null,
						neto: Number(x.neto),
						tipo: x.tipo
					})),
					bruto: suma("bruto"),
					ssEmpresa: suma("ss_empresa"),
					ssTrabajador: suma("ss_trabajador"),
					irpf: suma("irpf"),
					archivo,
					prueba
				};
				const r = await enviar({
					para: paraPrueba ?? para.join(", "),
					asunto: asuntoPagoNominas(d) + (prueba ? ` (iría a ${para.join(", ") || "nadie: falta el email"})` : ""),
					html: htmlPagoNominas(d, diseno),
					texto: textoPagoNominas(d),
					responderA: diseno.respuesta,
					adjuntos: [{
						filename: archivo,
						content: todo,
						contentType: "application/pdf"
					}, ...adjuntoLogo]
				});
				resResumen = {
					para: paraPrueba ? [paraPrueba] : para,
					ya_enviado: false,
					error: r.error
				};
				if (!r.error && !prueba) await admin.from("nominas").update({ resumen_enviado_at: (/* @__PURE__ */ new Date()).toISOString() }).in("id", pendientes.map((x) => x.id));
			} catch (e) {
				resResumen = {
					para,
					ya_enviado: false,
					error: e instanceof Error ? e.message : String(e)
				};
			}
		}
	}
	return json({
		ok: true,
		prueba,
		trabajadores: resTrab,
		resumen: resResumen
	});
});
/** Una conexión por empresa: su SMTP propio o NomoTax («Empresa vía NomoTax») */
async function preparaEnvio(admin, ownerId, empresa) {
	let propio = null;
	try {
		propio = await smtpActivo(admin, ownerId);
	} catch (e) {
		console.warn(`enviar-nominas: SMTP propio de ${ownerId} no disponible, se envía con NomoTax: ${e instanceof Error ? e.message : e}`);
	}
	const mail = (m, desde) => ({
		from: desde,
		to: m.para,
		...m.responderA && m.responderA !== desde.address ? { replyTo: {
			name: empresa,
			address: m.responderA
		} } : {},
		subject: linea(m.asunto),
		html: m.html,
		text: m.texto,
		attachments: m.adjuntos
	});
	if (propio) {
		const c = propio.config;
		const t = transporte(c, propio.pass);
		return async (m) => {
			try {
				await t.sendMail(mail(m, {
					name: linea(c.remitente_nombre || empresa),
					address: c.remitente_email
				}));
				return {
					remitente: c.remitente_email,
					error: null
				};
			} catch (e) {
				await admin.from("smtp_empresas").update({ ultimo_error: explicarErrorSmtp(e) }).eq("owner_id", ownerId);
				return {
					remitente: c.remitente_email,
					error: explicarErrorSmtp(e)
				};
			}
		};
	}
	const usuario = Deno.env.get("SMTP_USER") ?? "info@nomotax.io";
	const pass = Deno.env.get("SMTP_PASSWORD");
	if (!pass) throw new Error("Falta configurar el correo de envío (SMTP_PASSWORD)");
	const t = nodemailer.createTransport({
		host: Deno.env.get("SMTP_HOST") ?? "smtp.hostinger.com",
		port: 465,
		secure: true,
		auth: {
			user: usuario,
			pass
		}
	});
	return async (m) => {
		try {
			await t.sendMail(mail(m, {
				name: linea(`${empresa} vía NomoTax`),
				address: usuario
			}));
			return {
				remitente: usuario,
				error: null
			};
		} catch (e) {
			return {
				remitente: usuario,
				error: e instanceof Error ? e.message : String(e)
			};
		}
	};
}
/** Logo JPEG (data URL) que manda la app (src/lib/pdf.ts → logoParaEnvio). Se comprueba que es un JPEG pequeño; no se descodifica. */
function logoDeLaApp(v) {
	if (!v || typeof v !== "object") return null;
	const { dataUrl } = v;
	if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/jpeg;base64,") || dataUrl.length > 4e5) return null;
	try {
		const bin = atob(dataUrl.slice(23));
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		if (bytes[0] !== 255 || bytes[1] !== 216) return null;
		return {
			bytes,
			tipo: "image/jpeg",
			ext: "jpg"
		};
	} catch {
		return null;
	}
}
