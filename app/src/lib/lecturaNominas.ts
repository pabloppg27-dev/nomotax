/**
 * Lectura de nóminas con la función leer-nomina (Claude): una nómina, o el mapa de
 * páginas de un PDF con las de todos los trabajadores (panel del asesor → Nóminas).
 */
import { BUCKET, errorMessage, invocar, supabase } from './supabase'
import { round2 } from './format'
import { limpiarDni } from './laboral'
import type { Nomina, NominaOcr, Trabajador } from './types'

export async function leerNomina(path: string): Promise<NominaOcr> {
  const data = await invocar<{ datos?: NominaOcr }>('leer-nomina', { path })
  if (!data?.datos) throw new Error('No se han podido leer los datos')
  return data.datos
}

/** Pasa lo leído a los campos de la nómina */
export function datosDeOcr(o: NominaOcr, trabajadores: Trabajador[]) {
  const bruto = Number(o.total_devengado ?? 0)
  const ssEmp = Number(o.ss_empresa ?? 0)
  return {
    trabajador_id: buscarTrabajador(o, trabajadores),
    nombre_leido: o.trabajador?.nombre ?? null,
    dni_leido: limpiarDni(o.trabajador?.dni) || null,
    tipo: o.tipo ?? 'mensual',
    bruto,
    neto: Number(o.liquido ?? 0),
    irpf: Number(o.irpf_importe ?? 0),
    irpf_pct: o.irpf_pct,
    ss_trabajador: Number(o.ss_trabajador ?? 0),
    ss_empresa: ssEmp,
    variables: Number(o.variables ?? 0),
    coste_total: round2(bruto + ssEmp),
    conceptos: o.conceptos_variables,
    ocr: o,
  }
}

export function buscarTrabajador(ocr: NominaOcr, lista: Trabajador[]): string | null {
  const dni = limpiarDni(ocr.trabajador?.dni)
  if (dni) {
    const t = lista.find((w) => limpiarDni(w.dni) === dni)
    if (t) return t.id
  }
  const nombre = (ocr.trabajador?.nombre ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (nombre) {
    const palabras = nombre.split(/[\s,]+/).filter((p) => p.length > 2)
    const t = lista.find((w) => {
      const n = w.nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      return palabras.length > 1 && palabras.every((p) => n.includes(p))
    })
    if (t) return t.id
  }
  return null
}

/** Una nómina dentro de un PDF con varias: sus páginas (desde 1) y de quién es */
export interface TrozoNomina {
  paginas: number[]
  nombre: string | null
  dni: string | null
  periodo_mes: number | null
  periodo_anio: number | null
  tipo: Nomina['tipo']
}

export interface MapaNominas {
  nominas: TrozoNomina[]
  otras_paginas: number[]
  notas: string | null
}

/** Qué páginas son de cada trabajador (leer-nomina en modo «mapa») */
export async function mapaNominas(path: string): Promise<MapaNominas> {
  const data = await invocar<{ mapa?: MapaNominas; datos?: unknown }>('leer-nomina', { path, modo: 'mapa' })
  if (!data?.mapa) {
    if (data?.datos) throw new Error('Falta publicar la nueva versión de la función leer-nomina en Supabase')
    throw new Error('No se ha podido leer el PDF')
  }
  return data.mapa
}

/**
 * Al cargar una nómina de un trabajador y mes que ya tenía otra (mismo tipo), la nueva sustituye
 * a la anterior: se borra la vieja con su PDF. Si la vieja ya estaba publicada, la nueva queda
 * publicada en su lugar (el trabajador y la empresa ven directamente la nueva).
 * Devuelve la nómina nueva y si ha sustituido a alguna.
 */
export async function sustituirAnteriores(n: Nomina): Promise<{ nomina: Nomina; sustituidas: number }> {
  if (!n.trabajador_id) return { nomina: n, sustituidas: 0 }
  const { data, error } = await supabase
    .from('nominas')
    .select('id, file_path, estado')
    .eq('owner_id', n.owner_id)
    .eq('trabajador_id', n.trabajador_id)
    .eq('anio', n.anio)
    .eq('mes', n.mes)
    .eq('tipo', n.tipo)
    .neq('id', n.id)
  if (error) throw new Error(await errorMessage(error))
  const viejas = (data as Pick<Nomina, 'id' | 'file_path' | 'estado'>[]) ?? []
  if (!viejas.length) return { nomina: n, sustituidas: 0 }
  let nomina = n
  if (n.estado !== 'publicada' && viejas.some((v) => v.estado === 'publicada')) {
    const upd = await supabase.from('nominas').update({ estado: 'publicada', publicada_at: new Date().toISOString() }).eq('id', n.id).select().single()
    if (upd.error) throw new Error(await errorMessage(upd.error))
    nomina = upd.data as Nomina
  }
  const del = await supabase.from('nominas').delete().in('id', viejas.map((v) => v.id))
  if (del.error) throw new Error(await errorMessage(del.error))
  const rutas = viejas.map((v) => v.file_path).filter((p) => p && p !== n.file_path)
  if (rutas.length) await supabase.storage.from(BUCKET).remove(rutas)
  return { nomina, sustituidas: viejas.length }
}
