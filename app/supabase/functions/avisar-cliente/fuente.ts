// FUENTE de la Edge Function avisar-cliente. NO se pega en Supabase:
// `node scripts/empaquetar-facturar.mjs avisar-cliente` genera index.ts (un solo archivo) y ese es el que se pega.
// Verify JWT ACTIVADO (la llama la app con la sesión del asesor).
//
// Cuando el asesor sube algo en Impuestos (casilla «Avisar al cliente», marcada por defecto al subir):
//   - un impuesto (tabla impuestos): «Hemos presentado tu modelo 303» o «Tu modelo 303 está preparado»
//   - un documento del Archivo (tabla archivo): «Hemos subido un documento» / «Tienes un requerimiento con plazo»
// El correo va al email de la cuenta (en las cuentas vinculadas, el del titular) y a los administradores
// con el permiso Impuestos. Sale de info@nomotax.io como «NomoTax» y las respuestas van al asesor.
// No adjunta el archivo: el botón lleva al área de clientes (hace falta su sesión para abrirlo).
//
// Entrada (POST JSON): { tipo: "impuesto" | "documento", id }
//   + "prueba": true → solo a quien llama (o a "para"), con [PRUEBA].
// Solo puede llamarla el asesor (profiles.role = 'advisor').
// Secretos: SMTP_PASSWORD (buzón info@nomotax.io).

import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { asuntoAvisoCliente, htmlAvisoCliente, textoAvisoCliente, type DatosAvisoCliente } from "../../../src/lib/correoAvisoCliente";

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
/** Cuentas técnicas sin buzón (cuentas vinculadas sin login, demo) */
const conBuzon = (e: string | null | undefined): e is string =>
  Boolean(e && EMAIL.test(e) && !/@sin-acceso\.nomotax\.io$/i.test(e) && !/\.example$/i.test(e));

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

  let body: { tipo?: string; id?: string; prueba?: boolean; para?: string };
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

  // ------------------------------------------------ Qué se ha subido y de qué empresa
  const tabla = tipo === "impuesto" ? "impuestos" : "archivo";
  const { data: fila, error: eF } = await admin.from(tabla).select("*").eq("id", id).maybeSingle();
  if (eF) return json({ error: eF.message }, 500);
  if (!fila) return json({ error: "No se encuentra lo que se ha subido" }, 404);
  const ownerId = fila.owner_id as string;

  const [{ data: perfil }, { data: miembros }] = await Promise.all([
    admin.from("profiles").select("email, nombre, nombre_comercial, es_demo").eq("id", ownerId).single(),
    admin.from("miembros").select("email, rol, permisos").eq("cuenta_id", ownerId).eq("activo", true),
  ]);
  if (!perfil) return json({ error: "Empresa no encontrada" }, 404);
  const empresa = linea(perfil.nombre_comercial || perfil.nombre || perfil.email || "tu empresa");

  const destinatarios = new Set<string>();
  if (conBuzon(perfil.email)) destinatarios.add(perfil.email.toLowerCase());
  for (const m of (miembros ?? []) as { email: string; rol: string; permisos: Record<string, boolean> | null }[]) {
    if (m.rol === "admin" && m.permisos?.impuestos && conBuzon(m.email)) destinatarios.add(m.email.toLowerCase());
  }
  const para = [...destinatarios];
  if (perfil.es_demo && !prueba) return json({ ok: true, para: [], aviso: "Cuenta demo: no se avisa a nadie" });
  if (!para.length && !prueba) return json({ error: "El cliente no tiene un email al que avisar" }, 400);

  const datos: DatosAvisoCliente =
    tipo === "impuesto"
      ? { tipo, empresa, nombre: null, impuesto: fila, prueba }
      : { tipo, empresa, nombre: null, doc: fila, prueba };

  // ------------------------------------------------ Envío desde info@nomotax.io
  const usuario = Deno.env.get("SMTP_USER") ?? "info@nomotax.io";
  const pass = Deno.env.get("SMTP_PASSWORD");
  if (!pass) return json({ error: "Falta configurar el correo de envío (SMTP_PASSWORD)" }, 500);
  const responder = conBuzon(yo?.email) ? yo.email.toLowerCase() : usuario;
  try {
    const t = nodemailer.createTransport({ host: Deno.env.get("SMTP_HOST") ?? "smtp.hostinger.com", port: 465, secure: true, auth: { user: usuario, pass } });
    await t.sendMail({
      from: { name: "NomoTax", address: usuario },
      to: paraPrueba ?? para.join(", "),
      ...(responder !== usuario ? { replyTo: { name: linea(yo?.nombre || "NomoTax"), address: responder } } : {}),
      subject: linea(asuntoAvisoCliente(datos) + (prueba ? ` (iría a ${para.join(", ") || "nadie: falta el email"})` : "")),
      html: htmlAvisoCliente(datos),
      text: textoAvisoCliente(datos),
    });
  } catch (e) {
    return json({ error: `No se ha podido enviar el aviso: ${e instanceof Error ? e.message : e}` }, 500);
  }
  return json({ ok: true, prueba, para: paraPrueba ? [paraPrueba] : para });
});
