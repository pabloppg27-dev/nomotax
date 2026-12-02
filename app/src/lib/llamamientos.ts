/**
 * Llamamientos de fijos discontinuos: la empresa pide el alta para unos días y horas
 * (tabla llamamientos, supabase/llamamientos.sql). Necesitamos 48 horas laborables de preaviso:
 * solo cuentan las horas de lunes a viernes que no son festivo.
 * Cálculo puro (sin Supabase ni i18n). Pruebas: node test-data/probar-llamamientos.ts
 */

export const PREAVISO_HORAS = 48

export interface DiaLlamamiento {
  fecha: string // AAAA-MM-DD
  desde: string // HH:MM
  hasta: string // HH:MM (si es menor o igual que «desde», acaba al día siguiente)
}

export interface Llamamiento {
  id: string
  owner_id: string
  trabajador_id: string
  dias: DiaLlamamiento[]
  primer_dia: string
  ultimo_dia: string
  horas: number | null
  comentario: string | null
  fuera_plazo: boolean
  estado: 'pendiente' | 'tramitada' | 'anulada'
  respuesta: string | null
  resuelta_at: string | null
  created_at: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const minutos = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + (m || 0)
}

/** Hora local de inicio de un día del llamamiento */
export const inicioDe = (d: Pick<DiaLlamamiento, 'fecha' | 'desde'>) => new Date(`${d.fecha}T${d.desde || '00:00'}:00`)

/** ¿Acaba al día siguiente? (p. ej. de 22:00 a 02:00) */
export const cruzaMedianoche = (d: Pick<DiaLlamamiento, 'desde' | 'hasta'>) => Boolean(d.desde && d.hasta) && minutos(d.hasta) <= minutos(d.desde)

/** Horas de un día (de 22:00 a 02:00 = 4 h) */
export function horasDelDia(d: Pick<DiaLlamamiento, 'desde' | 'hasta'>): number {
  if (!d.desde || !d.hasta) return 0
  let m = minutos(d.hasta) - minutos(d.desde)
  if (m <= 0) m += 24 * 60
  return m / 60
}

export const horasTotales = (dias: DiaLlamamiento[]) => dias.reduce((s, d) => s + horasDelDia(d), 0)

const laborable = (d: Date, festivos: Map<string, string>) => d.getDay() !== 0 && d.getDay() !== 6 && !festivos.has(isoLocal(d))

/** Horas laborables (lunes a viernes, sin festivos) que hay entre dos momentos */
export function horasLaborablesEntre(desde: Date, hasta: Date, festivos: Map<string, string> = new Map()): number {
  if (hasta <= desde) return 0
  let total = 0
  const dia = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate())
  while (dia < hasta) {
    const fin = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate() + 1)
    if (laborable(dia, festivos)) {
      const a = Math.max(dia.getTime(), desde.getTime())
      const b = Math.min(fin.getTime(), hasta.getTime())
      if (b > a) total += (b - a) / 3_600_000
    }
    dia.setTime(fin.getTime())
  }
  return total
}

/** ¿Llega con el preaviso? (lo que manda es el primer día) */
export function conPreaviso(dias: DiaLlamamiento[], festivos: Map<string, string> = new Map(), ahora = new Date()): boolean {
  const validos = dias.filter((d) => d.fecha && d.desde)
  if (!validos.length) return true
  const primero = validos.map(inicioDe).sort((a, b) => a.getTime() - b.getTime())[0]
  return horasLaborablesEntre(ahora, primero, festivos) >= PREAVISO_HORAS
}

/** Primer día que se puede pedir a esa hora respetando el preaviso */
export function primerDiaConPreaviso(desde: string, festivos: Map<string, string> = new Map(), ahora = new Date()): string {
  const d = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate())
  for (let i = 0; i < 30; i++) {
    const fecha = isoLocal(d)
    if (horasLaborablesEntre(ahora, inicioDe({ fecha, desde }), festivos) >= PREAVISO_HORAS) return fecha
    d.setDate(d.getDate() + 1)
  }
  return isoLocal(d)
}

/** Días ordenados y sin duplicados (misma fecha y hora) */
export function ordenarDias(dias: DiaLlamamiento[]): DiaLlamamiento[] {
  const vistos = new Set<string>()
  return dias
    .filter((d) => d.fecha && d.desde && d.hasta)
    .sort((a, b) => (a.fecha + a.desde).localeCompare(b.fecha + b.desde))
    .filter((d) => {
      const k = `${d.fecha} ${d.desde}`
      if (vistos.has(k)) return false
      vistos.add(k)
      return true
    })
}

/** «de 18:00 a 21:00» / «de 22:00 a 02:00 (+1)» */
export const textoHoras = (d: DiaLlamamiento) => `${d.desde}–${d.hasta}${cruzaMedianoche(d) ? ' (+1)' : ''}`
