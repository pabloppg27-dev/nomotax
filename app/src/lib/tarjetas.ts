/**
 * Tarjetas de empresa (Stripe Connect + Issuing).
 * Dos modos (ver TARJETAS_MODO en config.ts):
 *  · real: llama a la Edge Function «tarjetas» de Supabase, que habla con Stripe.
 *  · demo: lo simula todo en el navegador (localStorage) para probar el flujo sin Stripe ni claves.
 * La pantalla usa solo las funciones de aquí, así que no sabe en qué modo está.
 */
import { invocar, supabase } from './supabase'
import { TARJETAS_MODO } from './config'
import { t as tr } from './i18n.ts'

export type EstadoCuenta = 'pendiente' | 'activa' | 'restringida'
export type EstadoTarjeta = 'activa' | 'congelada' | 'cancelada'
export type EstadoMov = 'aprobada' | 'rechazada' | 'pendiente' | 'reembolsada'

export interface CuentaStripe {
  owner_id: string
  stripe_account_id: string
  estado: EstadoCuenta
  emision_activa: boolean
  requisitos: string[]
}

export interface Tarjeta {
  id: string
  alias: string
  titular_nombre: string
  tipo: 'virtual' | 'fisica'
  ultimos4: string
  marca: string
  exp_mes: number | null
  exp_anio: number | null
  estado: EstadoTarjeta
  limite_mensual: number | null
  /** Máximo por cada compra (euros); null = sin límite por compra */
  limite_compra?: number | null
  /** Trabajador de la empresa que la usa (ficha de Laboral) */
  trabajador_id?: string | null
  /** Nombre de quien la usa (el del trabajador u otro); null = la empresa */
  asignada_a?: string | null
  /** Usuario de la empresa (Usuarios) que la tiene: la ve en «Mi tarjeta» */
  user_id?: string | null
  created_at: string
}

/** Alguien a quien se le puede dar una tarjeta: un usuario de la empresa o un trabajador de Laboral */
export interface Persona {
  tipo: 'usuario' | 'trabajador'
  id: string
  nombre: string
  /** Para los usuarios: su rol (admin, comercial…) */
  detalle?: string
}

/** Lo que se puede configurar de una tarjeta: nombre, persona y límites */
export interface ConfigTarjeta {
  alias: string
  user_id: string | null
  trabajador_id: string | null
  asignada_a: string | null
  limite_mensual: number | null
  limite_compra: number | null
}

export interface Movimiento {
  id: string
  tarjeta_id: string | null
  importe: number
  moneda: string
  comercio: string | null
  categoria: string | null
  estado: EstadoMov
  motivo: string | null
  fecha: string
}

export interface EstadoTarjetas {
  cuenta: CuentaStripe | null
  /** Saldo disponible en euros (null si todavía no hay cuenta) */
  saldo: number | null
  tarjetas: Tarjeta[]
  movimientos: Movimiento[]
}

export interface DatosIngreso {
  iban?: string
  bic?: string
  titular?: string
  banco?: string
  referencia?: string
}

/**
 * Simulado (sin Stripe): en local según TARJETAS_MODO y, siempre, en la cuenta demo «NomoTax Demo, S.L.» (es_demo),
 * también en la web publicada. Lo fija useTarjetasDisponibles con la empresa que se está viendo.
 */
export let esDemo = TARJETAS_MODO === 'demo'
let cuentaDemo = false
export function usarCuentaDemo(es: boolean) {
  cuentaDemo = es
  esDemo = TARJETAS_MODO === 'demo' || es
}

/* ------------------------------------------------------------------ real */

async function llamar<T>(accion: string, ownerId: string, extra: Record<string, unknown> = {}): Promise<T> {
  return invocar<T>('cards', { accion, owner_id: ownerId, ...extra })
}

/* ------------------------------------------------------------------ demo */

interface Demo extends EstadoTarjetas {
  iban: string
}

const clave = (ownerId: string) => `nt-tarjetas-demo-${ownerId}`

function leerDemo(ownerId: string): Demo {
  try {
    const raw = localStorage.getItem(clave(ownerId))
    if (raw) return JSON.parse(raw) as Demo
  } catch {
    /* sin almacenamiento */
  }
  if (cuentaDemo) {
    const d = inicialCuentaDemo(ownerId)
    guardarDemo(ownerId, d)
    return d
  }
  return { cuenta: null, saldo: null, tarjetas: [], movimientos: [], iban: ibanDemo() }
}

/** La cuenta demo empieza ya dada de alta, con saldo, 4 tarjetas (de la empresa y de Marta, Pau y Javier) y movimientos recientes */
function inicialCuentaDemo(ownerId: string): Demo {
  const ahora = new Date()
  const usuario = (n: number) => `de300000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`
  const tarjeta = (id: string, alias: string, tipo: 'virtual' | 'fisica', ultimos4: string, asignada_a: string | null, user_id: string | null, limite_mensual: number | null, limite_compra: number | null, mesesAtras: number): Tarjeta => ({
    id, alias, tipo, ultimos4, asignada_a, user_id, limite_mensual, limite_compra, trabajador_id: null,
    titular_nombre: (asignada_a || 'NomoTax Demo, S.L.').slice(0, 26), marca: 'Visa', estado: 'activa',
    exp_mes: ahora.getMonth() + 1, exp_anio: ahora.getFullYear() + 3,
    created_at: new Date(ahora.getFullYear(), ahora.getMonth() - mesesAtras, 3, 10).toISOString(),
  })
  const tarjetas = [
    tarjeta('demo-empresa', tr('Marketing y software'), 'virtual', '4821', null, null, 8000, 3000, 6),
    tarjeta('demo-marta', tr('Viajes y clientes'), 'fisica', '3307', 'Marta Soler Vidal', usuario(1), 3000, 1000, 5),
    tarjeta('demo-pau', tr('Comercial'), 'fisica', '9164', 'Pau Ribas Comas', usuario(4), 1500, 300, 4),
    tarjeta('demo-javier', tr('Herramientas de desarrollo'), 'virtual', '5572', 'Javier Ortega Prats', usuario(2), 800, 400, 3),
  ]
  // [días atrás, tarjeta, importe (negativo = ingreso), comercio, rechazo]
  const M: [number, string | null, number, string, string?][] = [
    [0, 'demo-pau', 42.8, 'Restaurant El Racó del Port'],
    [1, 'demo-empresa', 1240, 'Google Ads'],
    [1, 'demo-javier', 54.45, 'GitHub, Inc.'],
    [2, 'demo-marta', 186.2, 'Renfe Viajeros'],
    [3, 'demo-pau', 18.6, 'Uber BV'],
    [4, 'demo-empresa', 690, 'LinkedIn Ads'],
    [5, 'demo-javier', 412, 'Figma, Inc.', 'Supera el límite por compra'],
    [5, 'demo-javier', 145, 'Figma, Inc.'],
    [6, 'demo-marta', 312, 'Hotel Born Palma'],
    [7, 'demo-marta', 248.6, 'Vueling Airlines'],
    [8, null, -15000, 'Ingreso por transferencia'],
    [9, 'demo-empresa', 168, 'Google Workspace'],
    [10, 'demo-pau', 11.9, 'Parking Centre Gràcia'],
    [11, 'demo-empresa', 96, 'Notion Labs'],
    [13, 'demo-javier', 39, 'JetBrains s.r.o.'],
    [15, 'demo-marta', 128.5, 'Restaurant Can Culleretes'],
    [18, 'demo-empresa', 1580, 'Google Ads'],
    [21, 'demo-pau', 32.4, 'Renfe Rodalies'],
    [24, 'demo-empresa', 720, 'LinkedIn Ads'],
    [27, 'demo-marta', 465, 'Hotel Mitte Berlin'],
    [30, null, -20000, 'Ingreso por transferencia'],
    [33, 'demo-empresa', 1390, 'Google Ads'],
    [38, 'demo-javier', 54.45, 'GitHub, Inc.'],
    [41, 'demo-pau', 64.3, 'Restaurant Jardí Eixample'],
  ]
  let saldo = 0
  const movimientos: Movimiento[] = M.map(([dias, tarjeta_id, importe, comercio, motivo], i) => {
    const estado: EstadoMov = motivo ? 'rechazada' : 'aprobada'
    if (estado === 'aprobada') saldo -= importe
    const fecha = new Date(ahora.getTime() - dias * 864e5 - (i % 5) * 37 * 6e4)
    return {
      id: `demo-mov-${i + 1}`, tarjeta_id, importe, moneda: 'EUR', estado, motivo: motivo ? tr(motivo) : null,
      comercio: importe < 0 ? tr(comercio) : comercio, categoria: importe < 0 ? 'ingreso' : null, fecha: fecha.toISOString(),
    }
  })
  return {
    cuenta: { owner_id: ownerId, stripe_account_id: 'acct_demo_nomotax', estado: 'activa', emision_activa: true, requisitos: [] },
    saldo: Math.round(saldo * 100) / 100,
    tarjetas,
    movimientos,
    iban: 'ES91 2100 0418 4502 0005 1332',
  }
}

function guardarDemo(ownerId: string, d: Demo) {
  try {
    localStorage.setItem(clave(ownerId), JSON.stringify(d))
  } catch {
    /* sin almacenamiento */
  }
}

const aleatorio = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('')
const ibanDemo = () => `ES91 2100 ${aleatorio(4)} ${aleatorio(2)}${aleatorio(2)} ${aleatorio(4)} ${aleatorio(4)}`
const idDemo = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

/** Para dejar el tiempo de «hablar con Stripe» y que se vea el estado de carga */
const espera = (ms = 350) => new Promise((r) => setTimeout(r, ms))

/** Número, CVV y caducidad de ejemplo de una tarjeta de la demo (nunca son reales) */
export function datosDemo(t: Tarjeta): { numero: string; cvv: string } {
  return { numero: `4000 0072 4000 ${t.ultimos4}`, cvv: String(100 + (Number(t.ultimos4) % 900)) }
}

/* ------------------------------------------------------------- interfaz */

export async function cargarEstado(ownerId: string, nombreEmpresa: string): Promise<EstadoTarjetas> {
  if (!esDemo) return llamar<EstadoTarjetas>('estado', ownerId)
  await espera(150)
  void nombreEmpresa
  return leerDemo(ownerId)
}

/** Empieza el alta. Devuelve la dirección de Stripe a la que mandar al cliente (en la demo, no hay) */
export async function activar(ownerId: string): Promise<{ url: string | null }> {
  if (!esDemo) return llamar<{ url: string }>('activar', ownerId)
  await espera()
  const d = leerDemo(ownerId)
  if (!d.cuenta) {
    d.cuenta = { owner_id: ownerId, stripe_account_id: `acct_demo_${aleatorio(8)}`, estado: 'pendiente', emision_activa: false, requisitos: [tr('Datos de la empresa'), tr('Representante legal'), tr('Cuenta bancaria')] }
    guardarDemo(ownerId, d)
  }
  return { url: null }
}

/** Clave publicable de Stripe (no es secreta). Sin ella el alta cae al modo de página de Stripe. */
export const STRIPE_PK = (import.meta.env.VITE_STRIPE_PK as string | undefined) ?? ''

/** Alta integrada: crea la cuenta (si falta) sin enlace externo */
export async function activarIntegrado(ownerId: string): Promise<void> {
  await llamar('activar', ownerId, { sin_enlace: true })
}

/** Alta integrada: clave de un solo uso para el formulario de Stripe dentro de la app */
export async function sesionAlta(ownerId: string): Promise<string> {
  const r = await llamar<{ client_secret: string }>('sesion', ownerId)
  return r.client_secret
}

export async function enlaceAlta(ownerId: string): Promise<{ url: string | null }> {
  if (!esDemo) return llamar<{ url: string }>('enlace', ownerId)
  return { url: null }
}

/** Solo demo: da por completado el alta, como haría Stripe al terminar el formulario */
export async function completarAltaDemo(ownerId: string): Promise<void> {
  await espera()
  const d = leerDemo(ownerId)
  if (d.cuenta) d.cuenta = { ...d.cuenta, estado: 'activa', emision_activa: true, requisitos: [] }
  d.saldo = d.saldo ?? 0
  guardarDemo(ownerId, d)
}

export async function crearTarjeta(ownerId: string, datos: ConfigTarjeta & { tipo: 'virtual' | 'fisica'; titular: string }): Promise<Tarjeta> {
  if (!esDemo) {
    const r = await llamar<{ tarjeta: Tarjeta }>('crear_tarjeta', ownerId, { ...datos })
    return r.tarjeta
  }
  await espera()
  const d = leerDemo(ownerId)
  if (!d.cuenta?.emision_activa) throw new Error(tr('Falta completar el alta para poder emitir tarjetas'))
  const hoy = new Date()
  const t: Tarjeta = {
    id: idDemo(),
    alias: datos.alias,
    titular_nombre: (datos.asignada_a || datos.titular).slice(0, 26),
    tipo: datos.tipo,
    ultimos4: aleatorio(4),
    marca: 'Visa',
    exp_mes: hoy.getMonth() + 1,
    exp_anio: hoy.getFullYear() + 3,
    estado: 'activa',
    limite_mensual: datos.limite_mensual,
    limite_compra: datos.limite_compra,
    trabajador_id: datos.trabajador_id,
    user_id: datos.user_id,
    asignada_a: datos.asignada_a,
    created_at: hoy.toISOString(),
  }
  d.tarjetas = [t, ...d.tarjetas]
  guardarDemo(ownerId, d)
  return t
}

export async function cambiarEstadoTarjeta(ownerId: string, tarjetaId: string, estado: EstadoTarjeta): Promise<void> {
  if (!esDemo) {
    await llamar('estado_tarjeta', ownerId, { tarjeta_id: tarjetaId, estado })
    return
  }
  await espera(200)
  const d = leerDemo(ownerId)
  d.tarjetas = d.tarjetas.map((t) => (t.id === tarjetaId ? { ...t, estado } : t))
  guardarDemo(ownerId, d)
}

/** Cambia el nombre, la persona asignada y los límites de una tarjeta */
export async function configurarTarjeta(ownerId: string, tarjetaId: string, c: ConfigTarjeta, nombreEmpresa: string): Promise<void> {
  if (!esDemo) {
    await llamar('configurar', ownerId, { tarjeta_id: tarjetaId, ...c })
    return
  }
  await espera(200)
  const d = leerDemo(ownerId)
  d.tarjetas = d.tarjetas.map((t) => (t.id === tarjetaId ? { ...t, ...c, titular_nombre: (c.asignada_a || nombreEmpresa).slice(0, 26) } : t))
  guardarDemo(ownerId, d)
}

export async function cambiarLimite(ownerId: string, tarjetaId: string, limite: number | null): Promise<void> {
  if (!esDemo) {
    await llamar('limite', ownerId, { tarjeta_id: tarjetaId, limite_mensual: limite })
    return
  }
  await espera(200)
  const d = leerDemo(ownerId)
  d.tarjetas = d.tarjetas.map((t) => (t.id === tarjetaId ? { ...t, limite_mensual: limite } : t))
  guardarDemo(ownerId, d)
}

/** Datos para ingresar saldo por transferencia (IBAN de la cuenta de la empresa) */
export async function datosIngreso(ownerId: string, nombreEmpresa: string): Promise<DatosIngreso> {
  if (!esDemo) {
    const r = await llamar<{ instrucciones: Record<string, any> }>('fondos', ownerId)
    const i = r.instrucciones
    const a = i?.financial_addresses?.[0]?.iban ?? i?.iban ?? {}
    return { iban: a.iban, bic: a.bic, titular: a.account_holder_name, banco: a.bank_name, referencia: i?.reference }
  }
  await espera(200)
  const d = leerDemo(ownerId)
  return { iban: d.iban, bic: tr('NOMOESXXX'), titular: nombreEmpresa, banco: tr('Cuenta de demostración (no es real)'), referencia: tr('Tarjetas NomoTax') }
}

/** Solo demo: simula que ha llegado una transferencia al IBAN */
export async function ingresarDemo(ownerId: string, importe: number): Promise<void> {
  await espera(200)
  const d = leerDemo(ownerId)
  d.saldo = Math.round(((d.saldo ?? 0) + importe) * 100) / 100
  d.movimientos = [{ id: idDemo(), tarjeta_id: null, importe: -importe, moneda: 'EUR', comercio: tr('Ingreso por transferencia'), categoria: 'ingreso', estado: 'aprobada', motivo: null, fecha: new Date().toISOString() }, ...d.movimientos]
  guardarDemo(ownerId, d)
}

/** Solo demo: simula una compra con la tarjeta (se aprueba o se rechaza como lo haría Stripe) */
export async function comprarDemo(ownerId: string, tarjetaId: string, importe: number, comercio: string): Promise<Movimiento> {
  await espera(250)
  const d = leerDemo(ownerId)
  const t = d.tarjetas.find((x) => x.id === tarjetaId)
  if (!t) throw new Error(tr('Tarjeta no encontrada'))
  const mes = new Date().toISOString().slice(0, 7)
  const gastadoMes = d.movimientos.filter((m) => m.tarjeta_id === t.id && m.estado === 'aprobada' && m.fecha.slice(0, 7) === mes && m.importe > 0).reduce((s, m) => s + m.importe, 0)
  let estado: EstadoMov = 'aprobada'
  let motivo: string | null = null
  if (t.estado === 'congelada') [estado, motivo] = ['rechazada', tr('Tarjeta congelada')]
  else if (t.estado === 'cancelada') [estado, motivo] = ['rechazada', tr('Tarjeta cancelada')]
  else if ((d.saldo ?? 0) < importe) [estado, motivo] = ['rechazada', tr('Saldo insuficiente')]
  else if (t.limite_compra != null && importe > t.limite_compra) [estado, motivo] = ['rechazada', tr('Supera el límite por compra')]
  else if (t.limite_mensual !== null && gastadoMes + importe > t.limite_mensual) [estado, motivo] = ['rechazada', tr('Supera el límite mensual')]
  const mov: Movimiento = { id: idDemo(), tarjeta_id: t.id, importe, moneda: 'EUR', comercio, categoria: null, estado, motivo, fecha: new Date().toISOString() }
  if (estado === 'aprobada') d.saldo = Math.round(((d.saldo ?? 0) - importe) * 100) / 100
  d.movimientos = [mov, ...d.movimientos]
  guardarDemo(ownerId, d)
  return mov
}

/** Solo demo: borra todo para volver a probar desde cero */
export function reiniciarDemo(ownerId: string) {
  try {
    localStorage.removeItem(clave(ownerId))
  } catch {
    /* nada */
  }
}

/** Importe gastado este mes con una tarjeta (para la barra del límite) */
export function gastadoEsteMes(tarjetaId: string, movimientos: Movimiento[]): number {
  const mes = new Date().toISOString().slice(0, 7)
  return movimientos.filter((m) => m.tarjeta_id === tarjetaId && m.estado === 'aprobada' && m.importe > 0 && m.fecha.slice(0, 7) === mes).reduce((s, m) => s + m.importe, 0)
}

/* --------------------------------------------------- personas y «Mi tarjeta» */

const ROL: Record<string, string> = { admin: tr('Administración'), socio: tr('Socio'), comercial: tr('Comercial'), empleado: tr('Empleado') }

/** Usuarios activos de la empresa y trabajadores de alta (sin repetir a quien es las dos cosas) */
export async function cargarPersonas(ownerId: string): Promise<Persona[]> {
  const [m, t] = await Promise.all([
    supabase.from('miembros').select('user_id, nombre, email, rol, trabajador_id').eq('cuenta_id', ownerId).eq('activo', true),
    supabase.from('trabajadores').select('id, nombre, estado').eq('owner_id', ownerId).neq('estado', 'baja').order('nombre'),
  ])
  const miembros = (m.data as { user_id: string; nombre: string | null; email: string; rol: string; trabajador_id: string | null }[] | null) ?? []
  const vinculados = new Set(miembros.map((x) => x.trabajador_id).filter(Boolean))
  const usuarios: Persona[] = miembros
    .map((x) => ({ tipo: 'usuario' as const, id: x.user_id, nombre: x.nombre || x.email, detalle: ROL[x.rol] ?? x.rol }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
  const trabajadores: Persona[] = ((t.data as { id: string; nombre: string | null }[] | null) ?? [])
    .filter((x) => x.nombre && !vinculados.has(x.id))
    .map((x) => ({ tipo: 'trabajador' as const, id: x.id, nombre: x.nombre! }))
  return [...usuarios, ...trabajadores]
}

/** Las tarjetas que tiene una persona en esta empresa (para «Mi tarjeta») y sus movimientos */
export async function misTarjetas(ownerId: string, userId: string): Promise<{ tarjetas: Tarjeta[]; movimientos: Movimiento[] }> {
  if (esDemo) {
    const d = leerDemo(ownerId)
    const tarjetas = d.tarjetas.filter((t) => t.user_id === userId && t.estado !== 'cancelada')
    const ids = new Set(tarjetas.map((t) => t.id))
    return { tarjetas, movimientos: d.movimientos.filter((m) => m.tarjeta_id && ids.has(m.tarjeta_id)) }
  }
  const { data } = await supabase.from('tarjetas').select('*').eq('owner_id', ownerId).eq('user_id', userId).neq('estado', 'cancelada').order('created_at')
  const tarjetas = (data as Tarjeta[] | null) ?? []
  if (!tarjetas.length) return { tarjetas, movimientos: [] }
  const { data: movs } = await supabase
    .from('tarjetas_movimientos')
    .select('*')
    .in('tarjeta_id', tarjetas.map((t) => t.id))
    .order('fecha', { ascending: false })
    .limit(100)
  return { tarjetas, movimientos: (movs as Movimiento[] | null) ?? [] }
}

/** Las tarjetas de una persona vistas por quien gestiona (pantalla de Usuarios) */
export async function tarjetasDeUsuario(ownerId: string, userId: string): Promise<Tarjeta[]> {
  return (await misTarjetas(ownerId, userId)).tarjetas
}
