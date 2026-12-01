// Da de alta a un cliente nuevo. Solo lo puede usar el asesor.
// Entrada (POST JSON): { email, nombre?, nif?, bienvenida?, idioma? }  → alta nueva (idioma 'es' | 'en': app y correos; supabase/idioma.sql)
//                      { reenviar: <id del cliente> }          → contraseña nueva + correo de bienvenida
//                      { titular: <id del cliente>, nombre, nif? } → otra empresa o actividad del mismo cliente
//                        (cuenta vinculada sin login propio: entra con el email del titular; supabase/cuentas-titular.sql)
//                      { cambiar_email: <id del cliente>, email, enviar_acceso? } → el asesor corrige el email de acceso
//                      { mi_email: true, email, clave }        → el propio usuario cambia su email (con su contraseña)
// Devuelve una contraseña provisional para entregar al cliente
// (luego la cambia en "Mi perfil").

import { createClient } from "npm:@supabase/supabase-js@^2.119.0";
import nodemailer from "npm:nodemailer@6.9.16";

// Claves de Supabase dentro de las Edge Functions.
// Sirve tanto con las claves antiguas (anon / service_role) como con las nuevas
// (publishable / secret), que Supabase expone como JSON en SUPABASE_*_KEYS.

function primeraDeJson(nombre: string): string | undefined {
  const raw = Deno.env.get(nombre)
  if (!raw) return undefined
  try {
    const obj = JSON.parse(raw)
    if (typeof obj === "string") return obj
    if (obj && typeof obj === "object") return obj.default ?? Object.values(obj)[0]
  } catch {
    return raw
  }
  return undefined
}

/** Clave pública: la que envía la app en la cabecera apikey, o la del entorno */
function clavePublica(req: Request): string {
  const k = req.headers.get("apikey") ??
    Deno.env.get("SUPABASE_ANON_KEY") ??
    primeraDeJson("SUPABASE_PUBLISHABLE_KEYS")
  if (!k) throw new Error("Falta la clave pública de Supabase")
  return k
}

/** Clave secreta (solo para operaciones de administración) */
function claveSecreta(): string {
  const k = primeraDeJson("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  if (!k) throw new Error("Falta la clave secreta de Supabase")
  return k
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function passwordProvisional(): string {
  // Sin caracteres que se confundan (0/O, 1/l/I)
  const abc = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Falta la sesión" }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const asUser = createClient(url, clavePublica(req), {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData } = await asUser.auth.getUser(authHeader.replace(/^Bearer\s+/i, ""));
  if (!userData?.user) return json({ error: "Sesión no válida" }, 401);

  let body: {
    email?: string; nombre?: string; nif?: string; bienvenida?: boolean; reenviar?: string; titular?: string;
    cambiar_email?: string; enviar_acceso?: boolean; mi_email?: boolean; clave?: string;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Petición no válida" }, 400);
  }

  // El propio usuario cambia su email de acceso (Configuración → Perfil): pide su contraseña actual
  // y avisa al email antiguo y al nuevo.
  if (body.mi_email) {
    const nuevo = emailValido(body.email);
    if (!nuevo) return json({ error: "Email no válido" }, 400);
    const antiguo = userData.user.email ?? "";
    if (nuevo === antiguo.toLowerCase()) return json({ error: "Ese ya es tu email" }, 400);
    if (!body.clave) return json({ error: "Escribe tu contraseña actual" }, 400);
    const comprobar = createClient(url, clavePublica(req), { auth: { autoRefreshToken: false, persistSession: false } });
    const { error: eClave } = await comprobar.auth.signInWithPassword({ email: antiguo, password: body.clave });
    if (eClave) return json({ error: "La contraseña no es correcta" }, 400);
    const admin = createClient(url, claveSecreta(), { auth: { autoRefreshToken: false, persistSession: false } });
    const r = await cambiarEmail(admin, userData.user.id, nuevo);
    if (r) return json({ error: r }, 400);
    const { data: p } = await admin.from("profiles").select("*").eq("id", userData.user.id).single();
    await avisarCambio(antiguo, nuevo, p?.nombre ?? null, lang(p?.idioma));
    return json({ email: nuevo });
  }

  const { data: me } = await asUser.from("profiles").select("role").eq("id", userData.user.id).single();
  if (me?.role !== "advisor") return json({ error: "Solo el asesor puede dar de alta clientes" }, 403);

  // El asesor corrige el email de acceso de un cliente (y, si quiere, le reenvía el acceso al nuevo)
  if (body.cambiar_email) {
    const nuevo = emailValido(body.email);
    if (!nuevo) return json({ error: "Email no válido" }, 400);
    const admin = createClient(url, claveSecreta(), { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: perfil } = await admin.from("profiles").select("*").eq("id", body.cambiar_email).single();
    if (!perfil || perfil.role !== "client") return json({ error: "Cliente no encontrado" }, 404);
    if (perfil.titular_id) return json({ error: "Esta cuenta entra con el email de su titular: cámbialo en el titular" }, 400);
    const r = await cambiarEmail(admin, perfil.id, nuevo);
    if (r) return json({ error: r }, 400);
    if (!body.enviar_acceso) return json({ id: perfil.id, email: nuevo, bienvenida: "no" });
    const nueva = passwordProvisional();
    const { error: e1 } = await admin.auth.admin.updateUserById(perfil.id, { password: nueva });
    if (e1) return json({ error: "Email cambiado, pero no se ha podido crear la contraseña nueva" }, 500);
    const b = await enviarBienvenida(nuevo, perfil.nombre, nueva, lang(perfil.idioma));
    if (b === "enviada") await admin.from("profiles").update({ bienvenida_enviada_at: new Date().toISOString() }).eq("id", perfil.id);
    return json({ id: perfil.id, email: nuevo, password: nueva, bienvenida: b });
  }

  // Reenviar el acceso a un cliente que ya existe: contraseña nueva + correo de bienvenida
  if (body.reenviar) {
    const admin = createClient(url, claveSecreta(), { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: perfil } = await admin.from("profiles").select("*").eq("id", body.reenviar).single();
    if (!perfil?.email || perfil.role !== "client") return json({ error: "Cliente no encontrado" }, 404);
    if (perfil.titular_id) {
      return json({ error: "Esta cuenta no tiene acceso propio: se entra con el email de su titular. Reenvía el acceso al titular." }, 400);
    }
    const nueva = passwordProvisional();
    const { error: e1 } = await admin.auth.admin.updateUserById(perfil.id, { password: nueva });
    if (e1) return json({ error: "No se ha podido cambiar la contraseña" }, 500);
    const r = await enviarBienvenida(perfil.email, perfil.nombre, nueva, lang(perfil.idioma));
    if (r === "enviada") await admin.from("profiles").update({ bienvenida_enviada_at: new Date().toISOString() }).eq("id", perfil.id);
    return json({ id: perfil.id, email: perfil.email, password: nueva, bienvenida: r });
  }
  // Otra empresa o actividad de un cliente que ya existe (autónomo + SL, varias SL…):
  // una cuenta vinculada, con sus propios datos y contabilidad, a la que se entra con el email del titular.
  // Por dentro es un usuario con un email técnico que no recibe nada y sin contraseña.
  if (body.titular) {
    const admin = createClient(url, claveSecreta(), { auth: { autoRefreshToken: false, persistSession: false } });
    const nombre = body.nombre?.trim();
    if (!nombre) return json({ error: "Falta el nombre de la empresa o actividad" }, 400);
    const { data: titular } = await admin.from("profiles").select("*").eq("id", body.titular).single();
    if (!titular || titular.role !== "client") return json({ error: "Cliente no encontrado" }, 404);
    if (!("titular_id" in titular)) return json({ error: "Falta ejecutar supabase/cuentas-titular.sql en Supabase" }, 500);
    if (titular.titular_id) return json({ error: "Esa cuenta ya es una cuenta vinculada: añade la empresa a su titular" }, 400);

    const tecnico = `empresa-${crypto.randomUUID()}@sin-acceso.nomotax.io`;
    const { data: creada, error } = await admin.auth.admin.createUser({
      email: tecnico,
      email_confirm: true,
      user_metadata: { nombre, cuenta_vinculada: true },
    });
    if (error || !creada.user) return json({ error: "No se ha podido crear la cuenta" }, 500);

    const { error: e2 } = await admin.from("profiles").update({
      nombre,
      nif: body.nif?.toUpperCase().replace(/[\s.-]/g, "") || null,
      email: titular.email,
      titular_id: titular.id,
    }).eq("id", creada.user.id);
    if (e2) {
      await admin.auth.admin.deleteUser(creada.user.id);
      return json({ error: `No se ha podido vincular la cuenta: ${e2.message}` }, 500);
    }
    return json({ id: creada.user.id, email: titular.email, titular: titular.id, vinculada: true });
  }

  const email = body.email?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Email no válido" }, 400);

  const admin = createClient(url, claveSecreta(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const password = passwordProvisional();
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { nombre: body.nombre ?? null },
  });
  if (error || !created.user) {
    const msg = error?.message?.toLowerCase().includes("already")
      ? "Ya existe un usuario con ese email"
      : "No se ha podido crear el usuario";
    return json({ error: msg }, 400);
  }

  if (body.nombre || body.nif) {
    await admin.from("profiles")
      .update({ nombre: body.nombre ?? null, nif: body.nif?.toUpperCase().replace(/[\s.-]/g, "") ?? null })
      .eq("id", created.user.id);
  }

  // Idioma de la app y de los correos (si aún no existe la columna, supabase/idioma.sql, no pasa nada: queda en español)
  const idioma = lang(body.idioma);
  if (body.idioma) await admin.from("profiles").update({ idioma }).eq("id", created.user.id);

  // Correo de bienvenida (sale desde info@nomotax.io por el correo de Hostinger), en su idioma
  let bienvenida: "no" | "enviada" | "error" = "no";
  if (body.bienvenida) {
    bienvenida = await enviarBienvenida(email, body.nombre ?? null, password, idioma);
    if (bienvenida === "enviada") {
      await admin.from("profiles").update({ bienvenida_enviada_at: new Date().toISOString() }).eq("id", created.user.id);
    }
  }

  return json({ id: created.user.id, email, password, bienvenida });
});

type Lang = "es" | "en";
const lang = (v: unknown): Lang => (v === "en" ? "en" : "es");

function emailValido(e?: string): string | null {
  const v = e?.trim().toLowerCase();
  return v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

/** Cambia el email de acceso y lo copia en su ficha, sus cuentas vinculadas y sus filas de miembro.
 *  Devuelve el error para el usuario, o null si ha ido bien. */
// deno-lint-ignore no-explicit-any
async function cambiarEmail(admin: any, id: string, nuevo: string): Promise<string | null> {
  const { data: u } = await admin.auth.admin.getUserById(id);
  if (u?.user?.email?.endsWith("@sin-acceso.nomotax.io")) return "Esta cuenta no tiene acceso propio";
  const { error } = await admin.auth.admin.updateUserById(id, { email: nuevo, email_confirm: true });
  if (error) {
    const m = error.message?.toLowerCase() ?? "";
    return m.includes("already") || m.includes("registered") || m.includes("exists")
      ? "Ya existe un usuario con ese email"
      : "No se ha podido cambiar el email";
  }
  await admin.from("profiles").update({ email: nuevo }).or(`id.eq.${id},titular_id.eq.${id}`);
  await admin.from("miembros").update({ email: nuevo }).eq("user_id", id);
  return null;
}

/** Aviso de cambio de email al antiguo y al nuevo (si el antiguo no lo pidió, que lo sepa). */
async function avisarCambio(antiguo: string, nuevo: string, nombre: string | null, idioma: Lang = "es") {
  const en = idioma === "en";
  const pass = Deno.env.get("SMTP_PASSWORD");
  if (!pass) return;
  const t = nodemailer.createTransport({
    host: Deno.env.get("SMTP_HOST") ?? "smtp.hostinger.com",
    port: 465,
    secure: true,
    auth: { user: Deno.env.get("SMTP_USER") ?? "info@nomotax.io", pass },
  });
  const hola = `${en ? "Hi" : "Hola"}${nombre ? " " + nombre : ""},`;
  const texto = [
    hola, "",
    en
      ? `The email you use to log in to NomoTax Business Hub has changed from ${antiguo} to ${nuevo}.`
      : `El email con el que entras en NomoTax Business Hub ha cambiado de ${antiguo} a ${nuevo}.`,
    en ? "Your password is the same." : "Tu contraseña es la misma.", "",
    (en ? "If this wasn't you, write to us right away at info@nomotax.io or on WhatsApp " : "Si no has sido tú, escríbenos enseguida a info@nomotax.io o por WhatsApp ") + TELEFONO + ".", "",
    "NomoTax",
  ].join("\n");
  const cuerpo = `<!doctype html><html><body style="margin:0;padding:32px 12px;background:#f7f7f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e7e7e2;border-radius:18px">
<tr><td style="padding:28px 30px;font:15px/1.6 Helvetica,Arial,sans-serif;color:#111110">
<p style="margin:0 0 14px 0">${esc(hola)}</p>
<p style="margin:0 0 14px 0">${en ? "The email you use to log in to NomoTax Business Hub has changed:" : "El email con el que entras en NomoTax Business Hub ha cambiado:"}</p>
<p style="margin:0 0 14px 0;background:#f7f7f5;border-radius:12px;padding:14px 16px"><span style="color:#6b6b66">${en ? "Before:" : "Antes:"}</span> ${esc(antiguo)}<br><span style="color:#6b6b66">${en ? "Now:" : "Ahora:"}</span> <strong>${esc(nuevo)}</strong></p>
<p style="margin:0 0 14px 0">${en ? "Your password is the same." : "Tu contraseña es la misma."}</p>
<p style="margin:0;color:#6b6b66">${en ? "If this wasn't you, write to us right away at" : "Si no has sido tú, escríbenos enseguida a"} <a href="mailto:info@nomotax.io" style="color:#111110">info@nomotax.io</a> ${en ? "or on" : "o por"} <a href="${WHATSAPP}" style="color:#111110">WhatsApp</a>.</p>
</td></tr></table></body></html>`;
  try {
    await t.sendMail({
      from: '"NomoTax" <info@nomotax.io>',
      to: [antiguo, nuevo],
      bcc: "pablo@nomotax.io",
      subject: en ? "Your NomoTax login email has changed" : "Has cambiado tu email de acceso a NomoTax",
      html: cuerpo,
      text: texto,
    });
  } catch (e) {
    console.error("Aviso cambio de email", e);
  }
}

/** Envía la bienvenida desde info@nomotax.io (SMTP de Hostinger). Secreto necesario: SMTP_PASSWORD */
async function enviarBienvenida(email: string, nombre: string | null, password: string, idioma: Lang = "es"): Promise<"enviada" | "error"> {
  const pass = Deno.env.get("SMTP_PASSWORD");
  if (!pass) {
    console.error("Falta el secreto SMTP_PASSWORD (contraseña del buzón info@nomotax.io)");
    return "error";
  }
  try {
    const t = nodemailer.createTransport({
      host: Deno.env.get("SMTP_HOST") ?? "smtp.hostinger.com",
      port: 465,
      secure: true,
      auth: { user: Deno.env.get("SMTP_USER") ?? "info@nomotax.io", pass },
    });
    await t.sendMail({
      from: '"NomoTax" <info@nomotax.io>',
      to: email,
      bcc: "pablo@nomotax.io",
      subject: BIENVENIDA[idioma].asunto,
      html: html({ nombre, email, password }, idioma),
      text: texto({ nombre, email, password }, idioma),
    });
    return "enviada";
  } catch (e) {
    console.error("Bienvenida", e);
    return "error";
  }
}

/** Textos del correo de bienvenida en cada idioma */
const BIENVENIDA = {
  es: {
    asunto: "Bienvenido/a a NomoTax Business Hub",
    hola: "Hola",
    titulo: "¡bienvenido/a!",
    intro: "Ya tienes acceso a NomoTax Business Hub: tus gastos, facturas y contabilidad, siempre al día y en un solo sitio.",
    ya: "Ya tienes acceso a NomoTax Business Hub.",
    entra: "Entra en",
    accesos: "TUS ACCESOS",
    usuario: "Usuario",
    clave: "Contraseña provisional",
    boton: "Entrar en Business Hub",
    cambiala: "Al entrar, cámbiala en «Mi perfil».",
    app: "Tenla como app en tu móvil u ordenador:",
    appEnlace: "así se hace, en 1 minuto",
    empezar: "Para empezar",
    pasos: [
      ["Cambia tu contraseña", "En «Mi perfil», nada más entrar."],
      ["Sube tus gastos", "Arrastra los PDF o haz una foto con el móvil: los leemos automáticamente."],
      ["Crea tus facturas y presupuestos", "Con tus datos y tu logo, listas para enviar en PDF."],
      ["Habla con tu asesor", "En «Mi asesor»: WhatsApp, llamada o una cita en el calendario."],
    ],
    dudas: "¿Dudas? Estamos a un mensaje:",
    dudasTexto: "¿Dudas?",
    saludo: "Un saludo,",
    cargo: "Tu asesor fiscal · NomoTax",
  },
  en: {
    asunto: "Welcome to NomoTax Business Hub",
    hola: "Hi",
    titulo: "welcome!",
    intro: "You now have access to NomoTax Business Hub: your expenses, invoices and accounting, always up to date and in one place.",
    ya: "You now have access to NomoTax Business Hub.",
    entra: "Log in at",
    accesos: "YOUR LOGIN DETAILS",
    usuario: "User",
    clave: "Temporary password",
    boton: "Open Business Hub",
    cambiala: "Once you're in, change it in “Settings → Profile”.",
    app: "Install it as an app on your phone or computer:",
    appEnlace: "here's how, in 1 minute",
    empezar: "Getting started",
    pasos: [
      ["Change your password", "In “Settings → Profile”, as soon as you log in."],
      ["Upload your expenses", "Drag in the PDFs or take a photo with your phone: we read them automatically."],
      ["Create your invoices and quotes", "With your details and your logo, ready to send as a PDF."],
      ["Talk to your adviser", "In “My adviser”: WhatsApp, a call or a calendar appointment."],
    ],
    dudas: "Questions? We're just a message away:",
    dudasTexto: "Questions?",
    saludo: "Best regards,",
    cargo: "Your tax adviser · NomoTax",
  },
} as const;

function texto(d: { nombre: string | null; email: string; password: string }, idioma: Lang = "es") {
  const T = BIENVENIDA[idioma];
  return [
    `${T.hola}${d.nombre ? " " + d.nombre : ""},`,
    "",
    T.ya,
    "",
    `${T.entra}: ${APP_URL}`,
    `${T.usuario}: ${d.email}`,
    `${T.clave}: ${d.password}`,
    "",
    T.cambiala,
    "",
    `${T.app} ${GUIA_APP}`,
    "",
    `${T.dudasTexto} WhatsApp ${WHATSAPP} · ${TELEFONO} · info@nomotax.io`,
    "",
    "Pablo Pérez del Pulgar · NomoTax",
  ].join("\n");
}

const APP_URL = "https://clientes.nomotax.io";
const LOGO = "https://clientes.nomotax.io/logo.png";
const WHATSAPP = "https://wa.me/34642757633";
const TELEFONO = "+34 642 75 76 33";
const GUIA_APP = "https://nomotax.io/instalar-app";

function esc(s: unknown) {
  return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]);
}

function html(d: { nombre: string | null; email: string; password: string }, idioma: Lang = "es") {
  const T = BIENVENIDA[idioma];
  const nombre = d.nombre ? ' ' + esc(d.nombre) : '';
  const paso = (n: number, t: string, s: string) => `
    <tr><td style="padding:0 0 14px 0;vertical-align:top;width:36px">
      <div style="width:26px;height:26px;border-radius:13px;background:#CDF564;color:#111110;font:600 13px/26px Helvetica,Arial,sans-serif;text-align:center">${n}</div>
    </td><td style="padding:0 0 14px 0;font:15px/1.5 Helvetica,Arial,sans-serif;color:#111110">
      <strong>${t}</strong><br><span style="color:#6b6b66">${s}</span>
    </td></tr>`;
  return `<!doctype html><html lang="${idioma}"><body style="margin:0;padding:0;background:#f7f7f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e7e7e2">
  <tr><td style="background:#111110;padding:26px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td><img src="${LOGO}" width="40" height="40" alt="NomoTax" style="display:block;border-radius:8px"></td>
      <td style="padding-left:12px;font:600 18px Helvetica,Arial,sans-serif;color:#ffffff">NomoTax<br>
        <span style="font:500 11px Helvetica,Arial,sans-serif;letter-spacing:2px;color:#CDF564">BUSINESS HUB</span></td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:32px 32px 8px 32px;font:15px/1.6 Helvetica,Arial,sans-serif;color:#111110">
    <h1 style="margin:0 0 12px 0;font:600 24px/1.25 Helvetica,Arial,sans-serif;color:#111110">${T.hola}${nombre}, ${T.titulo}</h1>
    <p style="margin:0 0 22px 0">${T.intro}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;border-radius:14px">
      <tr><td style="padding:18px 20px;font:15px/1.7 Helvetica,Arial,sans-serif;color:#111110">
        <span style="color:#6b6b66;font-size:12px;letter-spacing:1px">${T.accesos}</span><br>
        ${T.usuario}: <strong>${esc(d.email)}</strong><br>
        ${T.clave}: <strong style="font-family:Menlo,Consolas,monospace;font-size:16px;background:#CDF564;padding:2px 6px;border-radius:6px">${esc(d.password)}</strong>
      </td></tr>
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td style="background:#111110;border-radius:999px">
      <a href="${APP_URL}" style="display:inline-block;padding:14px 28px;font:600 15px Helvetica,Arial,sans-serif;color:#ffffff;text-decoration:none">${T.boton}</a>
    </td></tr></table>
    <p style="margin:-6px 0 26px 0;font:14px/1.6 Helvetica,Arial,sans-serif;color:#6b6b66">📱 ${T.app} <a href="${GUIA_APP}" style="color:#111110;font-weight:600">${T.appEnlace}</a>.</p>
    <p style="margin:0 0 16px 0;font-weight:600">${T.empezar}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${T.pasos.map(([t, s], i) => paso(i + 1, t, s)).join("")}
    </table>
  </td></tr>
  <tr><td style="padding:8px 32px 30px 32px;font:14px/1.6 Helvetica,Arial,sans-serif;color:#111110;border-top:1px solid #efefea">
    <p style="margin:18px 0 4px 0">${T.dudas}</p>
    <a href="${WHATSAPP}" style="color:#111110;font-weight:600">WhatsApp</a> &nbsp;·&nbsp;
    <a href="tel:+34642757633" style="color:#111110;font-weight:600">${TELEFONO}</a> &nbsp;·&nbsp;
    <a href="mailto:info@nomotax.io" style="color:#111110;font-weight:600">info@nomotax.io</a>
    <p style="margin:18px 0 0 0">${T.saludo}<br><strong>Pablo Pérez del Pulgar</strong><br><span style="color:#6b6b66">${T.cargo}</span></p>
  </td></tr>
</table>
<p style="font:12px Helvetica,Arial,sans-serif;color:#9a9a94;margin:16px 0 0 0">NomoTax · <a href="https://nomotax.io" style="color:#9a9a94">nomotax.io</a></p>
</td></tr></table></body></html>`;
}

