/**
 * Registro de jornada (art. 34.9 ET). Los fichajes no se editan ni se borran (supabase/fichajes.sql):
 * aquí solo se calculan las horas a partir de los válidos, ignorando los que una corrección sustituye.
 */
export type TipoFichaje = 'entrada' | 'pausa' | 'reanudar' | 'salida'

export interface Fichaje {
  id: string
  owner_id: string
  trabajador_id: string
  tipo: TipoFichaje
  momento: string
  origen: 'app' | 'correccion'
  estado: 'valido' | 'pendiente' | 'rechazado'
  motivo: string | null
  anula_id: string | null
  registrado_por: string | null
  revisado_por: string | null
  revisado_at: string | null
  created_at: string
  /** Zona horaria del dispositivo al fichar (p. ej. America/Mexico_City); null en los anteriores */
  zona?: string | null
}

export const NOMBRE_TIPO: Record<TipoFichaje, string> = {
  entrada: 'Entrada',
  pausa: 'Inicio de pausa',
  reanudar: 'Fin de pausa',
  salida: 'Salida',
}

/** Fichajes que cuentan: válidos y no sustituidos por una corrección válida */
export function vigentes(fs: Fichaje[]): Fichaje[] {
  const anulados = new Set(fs.filter((f) => f.estado === 'valido' && f.anula_id).map((f) => f.anula_id))
  return fs.filter((f) => f.estado === 'valido' && !anulados.has(f.id)).sort((a, b) => a.momento.localeCompare(b.momento))
}

/** Zona horaria del dispositivo (la que tiene puesta el ordenador o el móvil, se actualiza sola al viajar) */
export function zonaDispositivo(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid'
  } catch {
    return 'Europe/Madrid'
  }
}

/** La zona si el navegador la conoce; si no, undefined (= la del dispositivo) */
function zonaUsable(zona?: string | null): string | undefined {
  if (!zona) return undefined
  try {
    new Intl.DateTimeFormat('es-ES', { timeZone: zona })
    return zona
  } catch {
    return undefined
  }
}

/** Día (AAAA-MM-DD) de un instante: en `zona` si se da, si no en la del dispositivo */
export function diaLocal(iso: string | Date, zona?: string | null): string {
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: zonaUsable(zona) })
}

/** «09:02» en `zona` (la del sitio donde se fichó) o, sin zona, en la del dispositivo */
export const hora = (iso: string, zona?: string | null) =>
  new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: zonaUsable(zona) })

/** «Mexico City» a partir de «America/Mexico_City» */
export const ciudadZona = (zona: string) => zona.split('/').pop()!.replace(/_/g, ' ')

/** Si se fichó en otra zona que la de quien mira: « (hora de Mexico City)»; si no, '' */
export function notaZona(zona?: string | null): string {
  const z = zonaUsable(zona)
  if (!z || z === zonaDispositivo()) return ''
  // Misma hora ahora mismo (p. ej. Madrid y París): no hace falta decir nada
  const ahora = new Date()
  if (hora(ahora.toISOString(), z) === hora(ahora.toISOString())) return ''
  return ` (hora de ${ciudadZona(z)})`
}

/** Hora de un fichaje en el sitio donde se hizo, con la ciudad si no es la de quien mira */
export const horaFichaje = (f: Pick<Fichaje, 'momento' | 'zona'>) => `${hora(f.momento, f.zona)}${notaZona(f.zona)}`

/** «7 h 30 min» */
export function duracion(min: number): string {
  const m = Math.max(0, Math.round(min))
  const h = Math.floor(m / 60)
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`
}

export interface Dia {
  dia: string
  entrada: string | null
  salida: string | null
  trabajadoMin: number
  pausaMin: number
  abierto: boolean
  fichajes: Fichaje[]
  /** Zona horaria del día (la de su primer fichaje con zona): entrada y salida se enseñan en ella */
  zona: string | null
}

/**
 * Agrupa por día (el de la entrada, en la zona horaria donde se fichó) y suma el tiempo trabajado y de pausa.
 * `ahora` cierra el tramo abierto (con `cerrarAbierto = false` no se cuenta: informe semanal). `diaDe` da el
 * día de un instante en una zona (sin zona: la del dispositivo; el informe usa Madrid porque el servidor está en UTC).
 */
export function resumenDias(
  fs: Fichaje[],
  ahora = new Date(),
  diaDe: (iso: string, zona?: string | null) => string = diaLocal,
  cerrarAbierto = true,
): Dia[] {
  const dias = new Map<string, Dia>()
  let actual: Dia | null = null
  let desde: number | null = null
  let pausaDesde: number | null = null
  for (const f of vigentes(fs)) {
    const t = new Date(f.momento).getTime()
    if (f.tipo === 'entrada' && actual && (desde !== null || pausaDesde !== null)) actual.abierto = true
    if (f.tipo === 'entrada' || !actual) {
      const d = diaDe(f.momento, f.zona)
      actual = dias.get(d) ?? { dia: d, entrada: null, salida: null, trabajadoMin: 0, pausaMin: 0, abierto: false, fichajes: [], zona: null }
      dias.set(d, actual)
    }
    actual.fichajes.push(f)
    actual.zona ??= f.zona ?? null
    if (f.tipo === 'entrada') {
      actual.entrada ??= f.momento
      desde = t
      pausaDesde = null
    } else if (f.tipo === 'pausa' && desde !== null) {
      actual.trabajadoMin += (t - desde) / 60000
      desde = null
      pausaDesde = t
    } else if (f.tipo === 'reanudar') {
      if (pausaDesde !== null) actual.pausaMin += (t - pausaDesde) / 60000
      pausaDesde = null
      desde = t
    } else if (f.tipo === 'salida') {
      if (desde !== null) actual.trabajadoMin += (t - desde) / 60000
      if (pausaDesde !== null) actual.pausaMin += (t - pausaDesde) / 60000
      actual.salida = f.momento
      desde = pausaDesde = null
    }
  }
  if (actual && (desde !== null || pausaDesde !== null)) {
    actual.abierto = true
    // Solo cuenta hasta ahora si el día abierto es hoy: un día pasado sin salida no suma horas ni pausa infinitas
    if (actual.dia !== diaDe(ahora.toISOString(), actual.zona)) cerrarAbierto = false
    if (cerrarAbierto && desde !== null) actual.trabajadoMin += (ahora.getTime() - desde) / 60000
    if (cerrarAbierto && pausaDesde !== null) actual.pausaMin += (ahora.getTime() - pausaDesde) / 60000
  }
  return [...dias.values()].sort((a, b) => b.dia.localeCompare(a.dia))
}

/** Estado actual según el último fichaje vigente */
export function estadoActual(fs: Fichaje[]): 'fuera' | 'dentro' | 'pausa' {
  const v = vigentes(fs)
  const u = v[v.length - 1]
  if (!u || Date.now() - new Date(u.momento).getTime() > 24 * 3600 * 1000) return 'fuera'
  return u.tipo === 'pausa' ? 'pausa' : u.tipo === 'salida' ? 'fuera' : 'dentro'
}

/** CSV mensual para Excel / Inspección (separador ;) */
export function csvRegistro(nombre: string, nif: string | null, dias: Dia[]): string {
  const filas = [
    ['Trabajador', nombre],
    ['NIF', nif ?? ''],
    [],
    ['Día', 'Entrada', 'Salida', 'Pausas', 'Horas trabajadas', 'Zona horaria', 'Detalle'],
    ...[...dias]
      .sort((a, b) => a.dia.localeCompare(b.dia))
      .map((d) => [
        d.dia.split('-').reverse().join('/'),
        d.entrada ? hora(d.entrada, d.zona) : '',
        d.salida ? hora(d.salida, d.zona) : d.abierto ? 'Sin cerrar' : '',
        duracion(d.pausaMin),
        (d.trabajadoMin / 60).toFixed(2).replace('.', ','),
        d.zona ?? '',
        d.fichajes.map((f) => `${NOMBRE_TIPO[f.tipo]} ${hora(f.momento, f.zona ?? d.zona)}${f.origen === 'correccion' ? ` (corrección: ${f.motivo})` : ''}`).join(' | '),
      ]),
    [],
    ['Total horas', '', '', '', (dias.reduce((s, d) => s + d.trabajadoMin, 0) / 60).toFixed(2).replace('.', ',')],
  ]
  return '﻿' + filas.map((f) => f.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')
}

export function descargar(nombreArchivo: string, contenido: string) {
  const url = URL.createObjectURL(new Blob([contenido], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo
  a.click()
  URL.revokeObjectURL(url)
}
