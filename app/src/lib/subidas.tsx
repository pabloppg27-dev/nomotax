/**
 * Subidas en segundo plano: gastos, tickets y facturas emitidas de otro programa.
 * Se encolan aquí y se procesan de 3 en 3 aunque cierres la ventana o cambies de página
 * (mientras la pestaña de la app siga abierta). El progreso se ve en el panel flotante (PanelSubidas).
 * Sirve para cualquier rol: titular, asesor, admin, comercial o empleado (cada uno sube a la cuenta en la que está).
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { errorMessage, supabase } from './supabase'
import { hoyISO } from './format'
import { necesitaRevision } from './contabilidad.ts'
import { columnasDivisa } from './divisas'
import { importesDe, leerFactura, leerResumen, prepararArchivo, subirDocumento } from './upload'
import { calcularResumen, clienteResumen, conceptoResumen, siguienteNumero, type LecturaResumen, type ResumenGuardado, type VentasConfig } from './resumenVentas'
import { nuevoId } from './id'
import { lineasVentaExterna, vincularLineasCompra } from './productos'
import { t as tr } from './i18n.ts'

/**
 * gasto = Gastos · ticket = ticket de un empleado (Mi espacio) · factura = factura emitida con otro programa
 * resumen = resumen de ventas sin factura (cierre de caja, ticketera, Stripe)
 */
export type TipoSubida = 'gasto' | 'ticket' | 'factura' | 'resumen'

export interface Subida {
  key: string
  nombre: string
  tipo: TipoSubida
  estado: 'esperando' | 'subiendo' | 'leyendo' | 'hecho' | 'error'
  /** Guardada pero sin leer, o el motivo del fallo */
  error?: string
  /** id del gasto o de la factura creada */
  id?: string
}

type Avisar = (p: Partial<Subida>) => void

const SIMULTANEAS = 3

async function procesarGasto(ownerId: string, file: File, avisar: Avisar) {
  const archivo = await prepararArchivo(file)
  const path = await subirDocumento(ownerId, 'gastos', archivo)
  // Se crea ya (sale en la lista como pendiente) y luego se rellena con lo que lee la IA
  const { data: fila, error } = await supabase.from('expenses').insert({ owner_id: ownerId, file_path: path, estado: 'pendiente' }).select().single()
  if (error) throw new Error(await errorMessage(error))
  avisar({ estado: 'leyendo', id: fila.id })
  emitir()
  try {
    const ocr = await leerFactura(path, 'gasto', ownerId)
    const imp = importesDe(ocr)
    // Compra de existencias: cada línea con su producto (se crea si no existe) para el inventario
    const lineas =
      ocr.categoria === 'compras' && ocr.lineas?.some((l) => l.es_existencia)
        ? await vincularLineasCompra(ownerId, ocr.lineas).catch(() => null)
        : null
    const { error: e2 } = await supabase
      .from('expenses')
      .update({
        fecha: ocr.fecha,
        proveedor: ocr.emisor.nombre,
        proveedor_nif: ocr.emisor.nif,
        numero: ocr.numero,
        concepto: ocr.concepto,
        categoria: ocr.categoria,
        ...imp,
        naturaleza: ocr.naturaleza === 'inversion' ? 'inversion' : 'gasto',
        revision: necesitaRevision(ocr.naturaleza, imp.base) ? 'pendiente' : null,
        ...columnasDivisa(ocr),
        ocr,
        // Solo si algún producto se ha podido casar o crear (así, sin inventario.sql, no falla)
        ...(lineas?.some((l) => l.producto_id) ? { lineas } : {}),
      })
      .eq('id', fila.id)
    if (e2) throw new Error(await errorMessage(e2))
    avisar({ estado: 'hecho' })
  } catch (e) {
    avisar({ estado: 'error', error: tr('Guardado, pero no se ha podido leer: {message}', { message: (e as Error).message }) })
  }
}

async function procesarFactura(ownerId: string, file: File, avisar: Avisar) {
  const archivo = await prepararArchivo(file)
  const path = await subirDocumento(ownerId, 'facturas', archivo)
  avisar({ estado: 'leyendo' })
  let datos: Record<string, unknown> = {}
  let fallo: string | undefined
  let esResumen = false
  try {
    const ocr = await leerFactura(path, 'emitida', ownerId)
    // Era un cierre de caja, una liquidación o un informe de Stripe: va como resumen de ventas
    esResumen = ocr.tipo_documento === 'resumen_ventas'
    if (esResumen) throw new Error('resumen')
    const imp = importesDe(ocr)
    datos = {
      numero: ocr.numero,
      fecha: ocr.fecha || hoyISO(),
      vencimiento: ocr.vencimiento,
      cliente: { nombre: ocr.receptor.nombre, nif: ocr.receptor.nif, direccion: ocr.receptor.direccion },
      base: imp.base,
      cuota_iva: imp.cuota_iva,
      cuota_irpf: imp.cuota_irpf,
      irpf_pct: imp.irpf_pct ?? 0,
      total: imp.total,
      // Con productos del inventario, las líneas (si cuadran con la base) para que resten stock
      lineas: (await lineasVentaExterna(ownerId, ocr.lineas, imp.base, imp.iva_pct).catch(() => null)) ?? [
        { concepto: ocr.concepto || tr('Según factura'), cantidad: 1, precio: imp.base, iva: imp.iva_pct ?? 0 },
      ],
      ...columnasDivisa(ocr),
      ocr,
    }
  } catch (e) {
    if (!esResumen) fallo = tr('Guardada, pero no se ha podido leer: {message}', { message: (e as Error).message })
  }
  if (esResumen) return crearResumen(ownerId, path, avisar)
  const { data, error } = await supabase
    .from('invoices')
    .insert({ owner_id: ownerId, origen: 'externa', estado: 'emitida', file_path: path, ...datos })
    .select()
    .single()
  if (error) throw new Error(await errorMessage(error))
  avisar(fallo ? { estado: 'error', error: fallo, id: data.id } : { estado: 'hecho', id: data.id })
}

async function procesarResumen(ownerId: string, file: File, avisar: Avisar) {
  const archivo = await prepararArchivo(file)
  const path = await subirDocumento(ownerId, 'facturas', archivo)
  await crearResumen(ownerId, path, avisar)
}

// Los números R-AAAA-NNNN se dan de uno en uno aunque se suban varios a la vez
let turno: Promise<unknown> = Promise.resolve()
function enOrden<T>(fn: () => Promise<T>): Promise<T> {
  const p = turno.then(fn)
  turno = p.catch(() => undefined)
  return p
}

/** Lee el resumen ya subido y lo guarda como factura subida con invoices.resumen y su número R-AAAA-NNNN */
async function crearResumen(ownerId: string, path: string, avisar: Avisar) {
  avisar({ estado: 'leyendo' })
  const { data: perfil } = await supabase.from('profiles').select('fiscal').eq('id', ownerId).maybeSingle()
  const config = ((perfil as { fiscal?: { ventas?: VentasConfig } } | null)?.fiscal?.ventas ?? null) as VentasConfig | null
  let l: LecturaResumen | null = null
  let fallo: string | undefined
  try {
    l = await leerResumen(path, ownerId)
  } catch (e) {
    fallo = tr('Guardado, pero no se ha podido leer: {message}', { message: (e as Error).message })
  }
  const fecha = l?.fecha || l?.periodo_hasta || hoyISO()
  const calc = l ? calcularResumen(l, config) : { partidas: [], iva_del_documento: false, avisos: [], base: 0, cuota_iva: 0, total: 0 }
  const avisos = [...calc.avisos]
  if (l && !l.es_resumen) avisos.unshift('No parece un resumen de ventas: revísalo.')
  if (l?.moneda && l.moneda !== 'EUR') avisos.push(`Importes en ${l.moneda}: ponlos en euros.`)
  if (l?.notas) avisos.push(l.notas)
  if (fallo) avisos.push('No se ha podido leer: rellénalo a mano.')
  const tipoDoc = l?.tipo_documento ?? 'otro'

  const fila = await enOrden(async () => {
    const anio = Number(fecha.slice(0, 4)) || new Date().getFullYear()
    const { data: previos, error: e1 } = await supabase
      .from('invoices')
      .select('numero, fecha, total, resumen')
      .eq('owner_id', ownerId)
      .not('resumen', 'is', null)
    if (e1) throw new Error(/resumen/.test(e1.message) ? tr('Falta ejecutar supabase/resumen-ventas.sql en Supabase') : await errorMessage(e1))
    const lista = (previos ?? []) as { numero: string | null; fecha: string; total: number; resumen: ResumenGuardado }[]
    // Posible repetido: misma fecha, mismo total y misma plataforma
    const igual = l && calc.total
      ? lista.find((p) => p.fecha === fecha && Math.abs(Number(p.total) - calc.total) < 0.01 && (p.resumen?.plataforma ?? null) === (l.plataforma ?? null))
      : undefined
    if (igual) avisos.unshift(`Puede estar repetido: ya hay uno igual (${igual.numero}).`)
    const resumen: ResumenGuardado = {
      tipo_documento: tipoDoc,
      plataforma: l?.plataforma ?? null,
      descripcion: l?.descripcion ?? null,
      periodo_desde: l?.periodo_desde ?? null,
      periodo_hasta: l?.periodo_hasta ?? null,
      ventas_brutas: l?.ventas_brutas ?? null,
      devoluciones: l?.devoluciones ?? null,
      otros_ingresos: l?.otros_ingresos ?? null,
      comisiones: l?.comisiones ?? null,
      neto_liquidado: l?.neto_liquidado ?? null,
      efectivo: l?.efectivo ?? null,
      tarjeta: l?.tarjeta ?? null,
      partidas: calc.partidas,
      iva_del_documento: calc.iva_del_documento,
      avisos,
    }
    const concepto = l ? conceptoResumen(l) : 'Resumen de ventas'
    // Un cierre de caja ya está cobrado ese día; una liquidación o un informe de pagos, cuando llegue al banco
    const cobrado = tipoDoc === 'cierre_caja'
    const { data, error } = await supabase
      .from('invoices')
      .insert({
        owner_id: ownerId,
        origen: 'externa',
        estado: cobrado ? 'cobrada' : 'emitida',
        fecha_cobro: cobrado ? fecha : null,
        file_path: path,
        numero: siguienteNumero(lista.map((p) => p.numero), anio),
        fecha,
        cliente: { nombre: l ? clienteResumen(l) : 'Ventas al público', nif: null, direccion: null },
        base: calc.base,
        cuota_iva: calc.cuota_iva,
        cuota_irpf: 0,
        irpf_pct: 0,
        total: calc.total,
        lineas: calc.partidas.map((p) => ({ concepto: calc.partidas.length > 1 ? `${concepto} · ${p.concepto}` : concepto, cantidad: 1, precio: p.base, iva: p.iva })),
        resumen,
      })
      .select()
      .single()
    if (error) throw new Error(/resumen/.test(error.message) ? tr('Falta ejecutar supabase/resumen-ventas.sql en Supabase') : await errorMessage(error))
    return data
  })
  avisar(fallo ? { estado: 'error', error: fallo, id: fila.id } : { estado: 'hecho', id: fila.id })
}

// Aviso a las páginas abiertas (Gastos, Facturas, Mi espacio) para que recarguen su lista
const eventos = new EventTarget()
function emitir() {
  eventos.dispatchEvent(new Event('cambio'))
}
/** La página vuelve a cargar su lista cada vez que una subida avanza o termina */
export function useAlCambiarSubidas(cb: () => void) {
  const ref = useRef(cb)
  ref.current = cb
  useEffect(() => {
    const h = () => ref.current()
    eventos.addEventListener('cambio', h)
    return () => eventos.removeEventListener('cambio', h)
  }, [])
}

interface Ctx {
  subidas: Subida[]
  /** Pone los archivos en la cola y vuelve enseguida: se procesan en segundo plano. Devuelve las subidas creadas */
  encolar: (tipo: TipoSubida, ownerId: string, files: File[]) => Subida[]
  /** Quita del panel las ya terminadas */
  limpiar: () => void
}

const SubidasCtx = createContext<Ctx | null>(null)

export function SubidasProvider({ children }: { children: ReactNode }) {
  const [subidas, setSubidas] = useState<Subida[]>([])
  const cola = useRef<{ key: string; tipo: TipoSubida; ownerId: string; file: File }[]>([])
  const activas = useRef(0)

  const avisar = useCallback((key: string, p: Partial<Subida>) => setSubidas((ss) => ss.map((s) => (s.key === key ? { ...s, ...p } : s))), [])

  const bombear = useCallback(() => {
    while (activas.current < SIMULTANEAS && cola.current.length) {
      const t = cola.current.shift()!
      activas.current++
      const av: Avisar = (p) => avisar(t.key, p)
      av({ estado: 'subiendo' })
      const trabajo =
        t.tipo === 'factura'
          ? procesarFactura(t.ownerId, t.file, av)
          : t.tipo === 'resumen'
            ? procesarResumen(t.ownerId, t.file, av)
            : procesarGasto(t.ownerId, t.file, av)
      trabajo
        .catch((e) => av({ estado: 'error', error: (e as Error)?.message ?? String(e) }))
        .finally(() => {
          activas.current--
          emitir()
          bombear()
        })
    }
  }, [avisar])

  const encolar = useCallback(
    (tipo: TipoSubida, ownerId: string, files: File[]) => {
      if (!files.length) return []
      const nuevas: Subida[] = files.map((f) => ({ key: nuevoId(), nombre: f.name, tipo, estado: 'esperando' }))
      // Al empezar un lote nuevo, las ya terminadas se quitan del panel
      setSubidas((ss) => [...ss.filter((s) => s.estado !== 'hecho' && s.estado !== 'error'), ...nuevas])
      nuevas.forEach((s, i) => cola.current.push({ key: s.key, tipo, ownerId, file: files[i] }))
      bombear()
      return nuevas
    },
    [bombear],
  )

  const limpiar = useCallback(() => setSubidas((ss) => ss.filter((s) => s.estado !== 'hecho' && s.estado !== 'error')), [])

  // Si quedan subidas en marcha, el navegador avisa antes de cerrar o recargar la pestaña
  const pendientes = subidas.some((s) => s.estado === 'esperando' || s.estado === 'subiendo' || s.estado === 'leyendo')
  useEffect(() => {
    if (!pendientes) return
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [pendientes])

  return <SubidasCtx.Provider value={{ subidas, encolar, limpiar }}>{children}</SubidasCtx.Provider>
}

export function useSubidas(): Ctx {
  const c = useContext(SubidasCtx)
  if (!c) throw new Error('useSubidas fuera de SubidasProvider')
  return c
}
