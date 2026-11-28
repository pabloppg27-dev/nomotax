// FUENTE de la Edge Function enviar-nominas. NO se pega en Supabase:
// `node scripts/empaquetar-facturar.mjs enviar-nominas` genera index.ts (un solo archivo) y ese es el que se pega.
// Verify JWT ACTIVADO (la llama la app con la sesión del usuario).
//
// Al publicar las nóminas de una empresa (panel del asesor → Nóminas), dos envíos:
//   1) A cada trabajador con usuario en NomoTax (miembros.trabajador_id), su nómina en PDF con la plantilla
//      «Nóminas» de la empresa (profiles.nomina_asunto / nomina_mensaje; si están vacías, la de por defecto).
//      Queda en nominas.enviada_at / enviada_a y no se vuelve a enviar.
//   2) Al propietario (email de la cuenta) y a los administradores con Laboral, «Nóminas de {mes} · pendientes
//      de pago»: neto e IBAN de cada trabajador, total a transferir, Seguridad Social e IRPF, y UN PDF con todas
//      (se une aquí; el PDF original con todas no se guarda). Queda en nominas.resumen_enviado_at.
//
// Entrada (POST JSON):
//   { owner_id, ids: string[], trabajadores: boolean, resumen: boolean, logo?: { dataUrl, w, h } }
//   + "prueba": true → todos los correos solo a quien llama (o a "para"), con [PRUEBA] y sin apuntar nada.
// Puede llamarla el asesor o quien tiene Laboral en esa empresa (función SQL puede()).
// Necesita supabase/envio-nominas.sql.
//
// Correo: desde el SMTP propio de la empresa si lo tiene activo (Configuración → Correo); si no, desde
// info@nomotax.io como «Empresa vía NomoTax» (SMTP_USER / SMTP_PASSWORD). Las respuestas van a la empresa.
// Secretos: SMTP_PASSWORD, SMTP_CLAVE (para el SMTP propio).

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { PDFDocument } from "pdf-lib";
import { explicarErrorSmtp, smtpActivo, transporte } from "../_compartido/smtp";
import { correoDePlantilla, htmlCorreoPlantilla, textoCorreoPlantilla, type DisenoPlantilla } from "../../../src/lib/plantillasCorreo";
import { asuntoPagoNominas, htmlPagoNominas, textoMes, textoPagoNominas, type DatosPagoNominas } from "../../../src/lib/correoNominas";
import type { Nomina } from "../../../src/lib/types";

type Cliente = SupabaseClient;
const BUCKET = "documentos";
const MAX_NOMINAS = 200;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function primeraDeJson(nombre: string): string | undefined {
  const raw = Deno.env.get(nombre);
  if (!raw) return undefined;
  try {
    const obj = JSON.parse(raw);
    if (typeof obj === "string") return obj;
    if (obj && typeof obj === "object") return obj.default ?? Object.values(obj)[0];
  } catch {
    return raw;
  }
  return undefined;
}

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const linea = (s: string) => s.replace(/[\r\n\t\u0000-\u001f]+/g, " ").trim();
/** Cuentas técnicas sin buzón (cuentas vinculadas del mismo titular, demo) */
const conBuzon = (e: string | null | undefined): e is string => Boolean(e && EMAIL.test(e) && !/@sin-acceso\.nomotax\.io$/i.test(e) && !/\.example$/i.test(e));
/** Para nombres de archivo: «José Pérez» → «Jose-Perez» */
const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "nomina";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "Falta la sesión" }, 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  const publica = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? primeraDeJson("SUPABASE_PUBLISHABLE_KEYS");
  const secreta = primeraDeJson("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!publica || !secreta) return json({ error: "Faltan las claves de Supabase" }, 500);
  const asUser = createClient(url, publica, { global: { headers: { Authorization: auth } } });
  const { data: u } = await asUser.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  const user = u?.user;
  if (!user) return json({ error: "Sesión no válida" }, 401);
  const admin = createClient(url, secreta, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: { owner_id?: string; ids?: unknown; trabajadores?: boolean; resumen?: boolean; logo?: unknown; prueba?: boolean; para?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Petición no válida" }, 400);
  }
  const ownerId = String(body.owner_id ?? "");
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (!/^[0-9a-f-]{36}$/i.test(ownerId) || !ids.length) return json({ error: "Faltan la empresa o las nóminas" }, 400);
  if (ids.length > MAX_NOMINAS) return json({ error: `Como máximo ${MAX_NOMINAS} nóminas por envío` }, 400);
  if (!body.trabajadores && !body.resumen) return json({ ok: true, trabajadores: null, resumen: null });

  // ------------------------------------------------ Permiso: el asesor o quien lleva Laboral
  const { data: yo } = await admin.from("profiles").select("role, email").eq("id", user.id).maybeSingle();
  let autorizado = yo?.role === "advisor" || user.id === ownerId;
  if (!autorizado) {
    const { data: puede } = await asUser.rpc("puede", { cuenta: ownerId, modulo: "laboral" });
    autorizado = puede === true;
  }
  if (!autorizado) return json({ error: "No puedes enviar las nóminas de esta empresa" }, 403);

  const prueba = body.prueba === true;
  const paraPrueba = prueba ? String(body.para || yo?.email || user.email || "").trim().toLowerCase() : null;
  if (prueba && !conBuzon(paraPrueba)) return json({ error: "Falta el email para la prueba" }, 400);

  // ------------------------------------------------ Datos
  const [{ data: nominasData, error: eN }, { data: perfil }, { data: trabs }, { data: miembros }] = await Promise.all([
    admin.from("nominas").select("*").eq("owner_id", ownerId).in("id", ids),
    admin.from("profiles").select("*").eq("id", ownerId).single(),
    admin.from("trabajadores").select("id, nombre, iban").eq("owner_id", ownerId),
    admin.from("miembros").select("email, nombre, rol, permisos, trabajador_id").eq("cuenta_id", ownerId).eq("activo", true),
  ]);
  if (eN) return json({ error: eN.message }, 500);
  if (!perfil) return json({ error: "Empresa no encontrada" }, 404);
  const nominas = ((nominasData ?? []) as (Nomina & { enviada_at?: string | null; resumen_enviado_at?: string | null })[]).filter(
    (x) => x.estado === "publicada" && x.trabajador_id,
  );
  if (!nominas.length) return json({ error: "No hay nóminas publicadas que enviar" }, 400);

  const trabajador = new Map(((trabs ?? []) as { id: string; nombre: string; iban: string | null }[]).map((t) => [t.id, t]));
  const ms = (miembros ?? []) as { email: string; nombre: string | null; rol: string; permisos: Record<string, boolean> | null; trabajador_id: string | null }[];
  const nombreDe = (x: Nomina) => trabajador.get(x.trabajador_id!)?.nombre ?? x.nombre_leido ?? "Trabajador";
  nominas.sort((a, b) => nombreDe(a).localeCompare(nombreDe(b), "es"));

  const empresa = linea(perfil.nombre_comercial || perfil.nombre || perfil.email || "Empresa");
  const responder = (perfil.email_respuesta || perfil.email || "").trim().toLowerCase();
  const logo = logoDeLaApp(body.logo);
  const diseno: DisenoPlantilla = {
    empresa,
    color: perfil.color_marca,
    cabecera: perfil.color_cabecera ?? null,
    logo: logo ? "cid:logo-empresa" : null,
    respuesta: conBuzon(responder) ? responder : null,
    telefono: perfil.telefono ?? null,
  };

  let enviar: Enviar;
  try {
    enviar = await preparaEnvio(admin, ownerId, empresa);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
  const adjuntoLogo = logo ? [{ filename: `logo.${logo.ext}`, content: logo.bytes, contentType: logo.tipo, cid: "logo-empresa" }] : [];

  // PDF de cada nómina (se descargan una vez y sirven para los dos envíos)
  const pdfs = new Map<string, Uint8Array>();
  const pdfDe = async (x: Nomina) => {
    if (!pdfs.has(x.id)) {
      const { data, error } = await admin.storage.from(BUCKET).download(x.file_path);
      if (error || !data) throw new Error(`No se ha podido leer el PDF de ${nombreDe(x)}`);
      pdfs.set(x.id, new Uint8Array(await data.arrayBuffer()));
    }
    return pdfs.get(x.id)!;
  };

  // ------------------------------------------------ 1) A cada trabajador
  let resTrab: { enviadas: number; ya_enviadas: number; sin_email: string[]; errores: string[] } | null = null;
  if (body.trabajadores) {
    resTrab = { enviadas: 0, ya_enviadas: 0, sin_email: [], errores: [] };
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
        const vars = { trabajador: nombre, mes: textoMes(x.anio, x.mes), empresa, archivo };
        const c = correoDePlantilla("nomina", { asunto: perfil.nomina_asunto, mensaje: perfil.nomina_mensaje }, vars);
        const para = paraPrueba ?? m.email.toLowerCase();
        const r = await enviar({
          para,
          asunto: `${prueba ? `[PRUEBA para ${m.email}] ` : ""}${c.asunto}`,
          html: htmlCorreoPlantilla("nomina", c.mensaje, vars, diseno),
          texto: textoCorreoPlantilla("nomina", c.mensaje, vars, diseno),
          responderA: diseno.respuesta,
          adjuntos: [{ filename: archivo, content: await pdfDe(x), contentType: "application/pdf" }, ...adjuntoLogo],
        });
        if (r.error) {
          resTrab.errores.push(`${nombre}: ${r.error}`);
          continue;
        }
        resTrab.enviadas++;
        if (!prueba) await admin.from("nominas").update({ enviada_at: new Date().toISOString(), enviada_a: para }).eq("id", x.id);
      } catch (e) {
        resTrab.errores.push(`${nombre}: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  // ------------------------------------------------ 2) Resumen para pagar, al propietario y a quien lleva Laboral
  let resResumen: { para: string[]; ya_enviado: boolean; error: string | null } | null = null;
  if (body.resumen) {
    const pendientes = prueba ? nominas : nominas.filter((x) => !x.resumen_enviado_at);
    if (!pendientes.length) {
      resResumen = { para: [], ya_enviado: true, error: null };
    } else {
      const destinatarios = new Set<string>();
      if (conBuzon(perfil.email)) destinatarios.add(perfil.email.toLowerCase());
      for (const m of ms) if (m.rol === "admin" && m.permisos?.laboral && conBuzon(m.email)) destinatarios.add(m.email.toLowerCase());
      const para = [...destinatarios];
      if (!para.length && !prueba) {
        resResumen = { para: [], ya_enviado: false, error: "La empresa no tiene un email al que enviarlo" };
      } else {
        try {
          // El mes del resumen: el que más se repite (normalmente todas son del mismo)
          const cuenta = new Map<string, number>();
          for (const x of pendientes) cuenta.set(`${x.anio}-${x.mes}`, (cuenta.get(`${x.anio}-${x.mes}`) ?? 0) + 1);
          const [anio, mes] = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0][0].split("-").map(Number);

          const doc = await PDFDocument.create();
          for (const x of pendientes) {
            const src = await PDFDocument.load(await pdfDe(x), { ignoreEncryption: true });
            (await doc.copyPages(src, src.getPageIndices())).forEach((p) => doc.addPage(p));
          }
          const todo = await doc.save();
          const archivo = `Nominas-${anio}-${String(mes).padStart(2, "0")}-${slug(empresa)}.pdf`;
          const suma = (k: "bruto" | "ss_empresa" | "ss_trabajador" | "irpf") => pendientes.reduce((a, x) => a + Number(x[k] ?? 0), 0);
          const d: DatosPagoNominas = {
            empresa,
            anio,
            mes,
            lineas: pendientes.map((x) => ({ nombre: nombreDe(x), iban: trabajador.get(x.trabajador_id!)?.iban ?? null, neto: Number(x.neto), tipo: x.tipo })),
            bruto: suma("bruto"),
            ssEmpresa: suma("ss_empresa"),
            ssTrabajador: suma("ss_trabajador"),
            irpf: suma("irpf"),
            archivo,
            prueba,
          };
          const r = await enviar({
            para: paraPrueba ?? para.join(", "),
            asunto: asuntoPagoNominas(d) + (prueba ? ` (iría a ${para.join(", ") || "nadie: falta el email"})` : ""),
            html: htmlPagoNominas(d, diseno),
            texto: textoPagoNominas(d),
            responderA: diseno.respuesta,
            adjuntos: [{ filename: archivo, content: todo, contentType: "application/pdf" }, ...adjuntoLogo],
          });
          resResumen = { para: paraPrueba ? [paraPrueba] : para, ya_enviado: false, error: r.error };
          if (!r.error && !prueba) {
            await admin.from("nominas").update({ resumen_enviado_at: new Date().toISOString() }).in("id", pendientes.map((x) => x.id));
          }
        } catch (e) {
          resResumen = { para, ya_enviado: false, error: e instanceof Error ? e.message : String(e) };
        }
      }
    }
  }

  return json({ ok: true, prueba, trabajadores: resTrab, resumen: resResumen });
});

// ================================================================== Envío

interface Correo {
  para: string;
  asunto: string;
  html: string;
  texto: string;
  responderA?: string | null;
  adjuntos: { filename: string; content: Uint8Array; contentType: string; cid?: string }[];
}
type Enviar = (c: Correo) => Promise<{ remitente: string; error: string | null }>;

/** Una conexión por empresa: su SMTP propio o NomoTax («Empresa vía NomoTax») */
async function preparaEnvio(admin: Cliente, ownerId: string, empresa: string): Promise<Enviar> {
  let propio: Awaited<ReturnType<typeof smtpActivo>> = null;
  try {
    propio = await smtpActivo(admin, ownerId);
  } catch (e) {
    console.warn(`enviar-nominas: SMTP propio de ${ownerId} no disponible, se envía con NomoTax: ${e instanceof Error ? e.message : e}`);
  }
  const mail = (m: Correo, desde: { name: string; address: string }) => ({
    from: desde,
    to: m.para,
    ...(m.responderA && m.responderA !== desde.address ? { replyTo: { name: empresa, address: m.responderA } } : {}),
    subject: linea(m.asunto),
    html: m.html,
    text: m.texto,
    attachments: m.adjuntos,
  });
  if (propio) {
    const c = propio.config;
    const t = transporte(c, propio.pass);
    return async (m) => {
      try {
        await t.sendMail(mail(m, { name: linea(c.remitente_nombre || empresa), address: c.remitente_email }));
        return { remitente: c.remitente_email, error: null };
      } catch (e) {
        await admin.from("smtp_empresas").update({ ultimo_error: explicarErrorSmtp(e) }).eq("owner_id", ownerId);
        return { remitente: c.remitente_email, error: explicarErrorSmtp(e) };
      }
    };
  }
  const usuario = Deno.env.get("SMTP_USER") ?? "info@nomotax.io";
  const pass = Deno.env.get("SMTP_PASSWORD");
  if (!pass) throw new Error("Falta configurar el correo de envío (SMTP_PASSWORD)");
  const t = nodemailer.createTransport({ host: Deno.env.get("SMTP_HOST") ?? "smtp.hostinger.com", port: 465, secure: true, auth: { user: usuario, pass } });
  return async (m) => {
    try {
      await t.sendMail(mail(m, { name: linea(`${empresa} vía NomoTax`), address: usuario }));
      return { remitente: usuario, error: null };
    } catch (e) {
      return { remitente: usuario, error: e instanceof Error ? e.message : String(e) };
    }
  };
}

/** Logo JPEG (data URL) que manda la app (src/lib/pdf.ts → logoParaEnvio). Se comprueba que es un JPEG pequeño; no se descodifica. */
function logoDeLaApp(v: unknown): { bytes: Uint8Array; tipo: string; ext: string } | null {
  if (!v || typeof v !== "object") return null;
  const { dataUrl } = v as { dataUrl?: unknown };
  const PREFIJO = "data:image/jpeg;base64,";
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(PREFIJO) || dataUrl.length > 400_000) return null;
  try {
    const bin = atob(dataUrl.slice(PREFIJO.length));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    return { bytes, tipo: "image/jpeg", ext: "jpg" };
  } catch {
    return null;
  }
}
