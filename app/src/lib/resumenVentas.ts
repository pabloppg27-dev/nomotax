/**
 * Resumen de ventas: ventas sin factura a nombre de cada cliente (cierre de caja o Z del TPV,
 * liquidación de una ticketera, informe de Stripe…). Se registra como una factura subida
 * (origen 'externa') con invoices.resumen (supabase/resumen-ventas.sql): un asiento resumen
 * con su propia numeración R-AAAA-NNNN.
 * El tipo de IVA lo fija el asesor por cliente en profiles.fiscal.ventas (Régimen fiscal).
 * Cálculo puro (sin Supabase ni i18n: lo usan las pruebas). Pruebas: node test-data/probar-resumen-ventas.ts
 */

/** Lo que pone el asesor en Régimen fiscal → «Ventas sin factura» */
export interface VentasConfig {
  /** Tipo de IVA por defecto (21, 10, 5, 4, 0) */
  iva: number
  /** Los importes de los cierres y liquidaciones llevan el IVA incluido (lo normal) */
  incluido: boolean
  /** Si vende a tipos distintos: cada canal con el suyo (p. ej. «Entradas» 10%, «Barra» 21%) */
  canales?: { nombre: string; iva: number }[]
}

export const TIPOS_IVA_VENTAS = [21, 10, 5, 4, 0]

/** Lo que devuelve ocr-factura con { tipo: "resumen" } */
export interface LecturaResumen {
  es_resumen: boolean
  tipo_documento: 'cierre_caja' | 'liquidacion_ticketera' | 'informe_pasarela' | 'otro'
  plataforma: string | null
  descripcion: string | null
  fecha: string | null
  periodo_desde: string | null
  periodo_hasta: string | null
  moneda: string | null
  iva_incluido: boolean
  ventas_brutas: number | null
  devoluciones: number | null
  otros_ingresos: number | null
  comisiones: number | null
  neto_liquidado: number | null
  efectivo: number | null
  tarjeta: number | null
  desglose_iva: { tipo: number; base: number; cuota: number }[]
  partidas: { canal: string; importe: number }[]
  notas: string | null
}

/** Una línea del resumen: lo vendido a un tipo de IVA */
export interface PartidaResumen {
  concepto: string
  iva: number
  base: number
  cuota: number
  total: number
}

/** Lo que se guarda en invoices.resumen */
export interface ResumenGuardado {
  tipo_documento: LecturaResumen['tipo_documento']
  plataforma: string | null
  descripcion: string | null
  periodo_desde: string | null
  periodo_hasta: string | null
  ventas_brutas: number | null
  devoluciones: number | null
  otros_ingresos: number | null
  comisiones: number | null
  neto_liquidado: number | null
  efectivo: number | null
  tarjeta: number | null
  partidas: PartidaResumen[]
  /** El IVA salió del propio documento (true) o del tipo fijado para el cliente (false) */
  iva_del_documento: boolean
  /** Avisos para revisar (tipo de IVA distinto del fijado, no cuadra, posible repetido…) */
  avisos: string[]
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const suma = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0))
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Ventas netas (IVA incluido si así vienen): brutas − devoluciones + otros ingresos */
export function ventasNetas(l: Pick<LecturaResumen, 'ventas_brutas' | 'devoluciones' | 'otros_ingresos'>): number | null {
  if (l.ventas_brutas === null || l.ventas_brutas === undefined) return null
  return r2(l.ventas_brutas - Math.abs(l.devoluciones ?? 0) + (l.otros_ingresos ?? 0))
}

/**
 * Comprueba ventas − comisiones = neto liquidado. null si el documento no trae neto (un cierre Z).
 * Devuelve la diferencia (0 = cuadra).
 */
export function descuadre(l: Pick<LecturaResumen, 'ventas_brutas' | 'devoluciones' | 'otros_ingresos' | 'comisiones' | 'neto_liquidado'>): number | null {
  const netas = ventasNetas(l)
  if (netas === null || l.neto_liquidado === null || l.neto_liquidado === undefined) return null
  return r2(netas - Math.abs(l.comisiones ?? 0) - l.neto_liquidado)
}

/** Base y cuota de un importe a un tipo, con el IVA incluido o no */
export function partida(concepto: string, iva: number, importe: number, incluido: boolean): PartidaResumen {
  const base = incluido ? r2(importe / (1 + iva / 100)) : r2(importe)
  const total = incluido ? r2(importe) : r2(importe * (1 + iva / 100))
  return { concepto, iva, base, cuota: r2(total - base), total }
}

/** Tipo de IVA de un canal según la configuración (por nombre, sin tildes ni mayúsculas) */
function tipoDeCanal(canal: string, config: VentasConfig): number {
  const c = sinTildes(canal)
  const hit = config.canales?.find((x) => sinTildes(x.nombre) === c)
  return hit ? hit.iva : config.iva
}

/**
 * De la lectura a las partidas por tipo de IVA.
 * 1) Si el documento trae desglose de IVA que cuadra con las ventas netas, se usa (y se avisa si el tipo no es el fijado).
 * 2) Si no, las partidas por canal (o el total) al tipo fijado para el cliente.
 * Sin configuración: 21% con IVA incluido, y se avisa.
 */
export function calcularResumen(l: LecturaResumen, config: VentasConfig | null | undefined): Pick<ResumenGuardado, 'partidas' | 'iva_del_documento' | 'avisos'> & {
  base: number
  cuota_iva: number
  total: number
} {
  const avisos: string[] = []
  const cfg: VentasConfig = config ?? { iva: 21, incluido: true }
  if (!config) avisos.push('Sin tipo de IVA fijado para este cliente: se ha aplicado el 21%.')
  const incluido = config ? config.incluido : l.iva_incluido
  const netas = ventasNetas(l)
  const tiposFijados = new Set([cfg.iva, ...(cfg.canales ?? []).map((c) => c.iva)])

  let partidas: PartidaResumen[] = []
  let delDocumento = false
  const desglose = (l.desglose_iva ?? []).filter((d) => d.base || d.cuota)
  const totalDesglose = suma(desglose.map((d) => d.base + d.cuota))
  if (desglose.length && (netas === null || Math.abs(totalDesglose - (l.iva_incluido ? netas : r2(netas + suma(desglose.map((d) => d.cuota))))) <= 0.05)) {
    delDocumento = true
    partidas = desglose.map((d) => ({ concepto: `Ventas al ${d.tipo}%`, iva: d.tipo, base: r2(d.base), cuota: r2(d.cuota), total: r2(d.base + d.cuota) }))
    const otros = [...new Set(desglose.map((d) => d.tipo).filter((t) => !tiposFijados.has(t)))]
    if (config && otros.length) avisos.push(`El documento trae IVA al ${otros.join('% y ')}%, distinto del fijado (${[...tiposFijados].join('%, ')}%).`)
  } else {
    // Por canal: se juntan los de un mismo tipo
    const porTipo = new Map<number, { nombres: string[]; importe: number }>()
    const ps = (l.partidas ?? []).filter((p) => p.importe)
    const sumaPartidas = suma(ps.map((p) => p.importe))
    const usarPartidas = ps.length > 0 && (netas === null || Math.abs(sumaPartidas - netas) <= 0.05)
    if (usarPartidas) {
      for (const p of ps) {
        const t = tipoDeCanal(p.canal, cfg)
        const x = porTipo.get(t) ?? { nombres: [], importe: 0 }
        if (p.canal && !x.nombres.includes(p.canal)) x.nombres.push(p.canal)
        x.importe = r2(x.importe + p.importe)
        porTipo.set(t, x)
      }
    } else if (netas !== null) {
      porTipo.set(cfg.iva, { nombres: [], importe: netas })
      if (ps.length) avisos.push('Las partidas por canal no suman las ventas netas: se ha aplicado el tipo por defecto a todo.')
    }
    partidas = [...porTipo.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([iva, x]) => partida(x.nombres.length && porTipo.size > 1 ? `Ventas ${x.nombres.join(', ')}` : 'Ventas', iva, x.importe, incluido))
  }

  if (!partidas.length) avisos.push('No se han encontrado las ventas: ponlas a mano.')
  const dif = descuadre(l)
  if (dif !== null && Math.abs(dif) > 0.05) avisos.push(`Ventas − comisiones no da el neto liquidado: hay ${dif.toFixed(2).replace('.', ',')}€ de diferencia.`)

  return {
    partidas,
    iva_del_documento: delDocumento,
    avisos,
    base: suma(partidas.map((p) => p.base)),
    cuota_iva: suma(partidas.map((p) => p.cuota)),
    total: suma(partidas.map((p) => p.total)),
  }
}

/** Siguiente número de la serie de resúmenes: R-2026-0001, R-2026-0002… (a partir de los que ya hay) */
export function siguienteNumero(existentes: (string | null)[], anio: number): string {
  const pre = `R-${anio}-`
  let max = 0
  for (const n of existentes) {
    if (!n?.startsWith(pre)) continue
    const k = Number(n.slice(pre.length))
    if (Number.isFinite(k) && k > max) max = k
  }
  return `${pre}${String(max + 1).padStart(4, '0')}`
}

/** Nombre del «cliente» del resumen, para listas y contabilidad */
export function clienteResumen(l: Pick<LecturaResumen, 'plataforma' | 'tipo_documento'>): string {
  const base = 'Ventas al público'
  return l.plataforma ? `${base} · ${l.plataforma}` : base
}

/** Concepto de la línea: «Liquidación UNPARDE Edició Tardor», «Cierre de caja 14/11/2026»… */
export function conceptoResumen(l: Pick<LecturaResumen, 'tipo_documento' | 'descripcion' | 'plataforma'>): string {
  const que = { cierre_caja: 'Cierre de caja', liquidacion_ticketera: 'Liquidación', informe_pasarela: 'Informe de pagos', otro: 'Resumen de ventas' }[l.tipo_documento] ?? 'Resumen de ventas'
  const de = l.descripcion || l.plataforma
  return de ? `${que} ${de}` : que
}
