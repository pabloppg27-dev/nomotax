import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CalendarClock, Check, Plus, Trash2, X } from 'lucide-react'
import { errorMessage, supabase } from '../lib/supabase'
import { fecha, hoyISO, num } from '../lib/format'
import { comunidadDe, festivosDe, type FestivoLocal } from '../lib/festivos'
import {
  PREAVISO_HORAS,
  conPreaviso,
  cruzaMedianoche,
  horasDelDia,
  horasTotales,
  ordenarDias,
  primerDiaConPreaviso,
  textoHoras,
  type DiaLlamamiento,
  type Llamamiento,
} from '../lib/llamamientos'
import type { Trabajador } from '../lib/types'
import { Badge, Button, Card, Field, Input, Modal, Textarea, confirmar, cx, notify } from './ui'
import { t as tr } from '../lib/i18n'

/* Vista previa local: los llamamientos viven en memoria */
let DEMO: Llamamiento[] = []
const avisos = new Set<() => void>()
const avisar = () => avisos.forEach((f) => f())

const ESTADO = {
  pendiente: <Badge tono="ambar">{tr('Pendiente de tramitar')}</Badge>,
  tramitada: <Badge tono="verde">{tr('Alta tramitada')}</Badge>,
  anulada: <Badge tono="gris">{tr('Anulada')}</Badge>,
}

const HORA_INICIO = '18:00'
const HORA_FIN = '21:00'

/** «vie 11/12» */
const diaCorto = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`)
  return `${d.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '')} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`
}

export function AvisoPreaviso({ className }: { className?: string }) {
  return (
    <p className={cx('flex gap-2 rounded-xl bg-lima/35 px-3 py-2.5 text-sm', className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>
        <b>{tr('Necesitamos {h} horas laborables de preaviso', { h: PREAVISO_HORAS })}</b>{' '}
        {tr('(sin contar fines de semana ni festivos) para gestionar el alta correctamente. Pídela con tiempo.')}
      </span>
    </p>
  )
}

/**
 * Fijos discontinuos: la empresa pide el alta para los días y horas que va a trabajar
 * y el asesor la tramita. En la ficha del trabajador (también la ve el asesor).
 */
export function LlamamientosFijoDiscontinuo({
  trabajador: t,
  provincia,
  isAdvisor,
  demo = false,
  abrirAlEntrar = false,
}: {
  trabajador: Trabajador
  provincia?: string | null
  isAdvisor: boolean
  demo?: boolean
  abrirAlEntrar?: boolean
}) {
  const [lista, setLista] = useState<Llamamiento[]>([])
  const [locales, setLocales] = useState<FestivoLocal[]>([])
  const festivos = useMemo(() => festivosDe(comunidadDe(provincia), locales), [provincia, locales])

  const cargar = useCallback(async () => {
    if (demo) return setLista(DEMO.filter((s) => s.trabajador_id === t.id))
    const { data } = await supabase.from('llamamientos').select('*').eq('trabajador_id', t.id).order('primer_dia', { ascending: false })
    setLista((data as Llamamiento[]) ?? [])
  }, [t.id, demo])

  useEffect(() => {
    cargar()
    if (!demo) {
      supabase
        .from('festivos_empresa')
        .select('fecha, nombre')
        .eq('owner_id', t.owner_id)
        .then((r) => setLocales(r.error ? [] : ((r.data as FestivoLocal[]) ?? [])))
      return
    }
    avisos.add(cargar)
    return () => void avisos.delete(cargar)
  }, [cargar, demo, t.owner_id])

  // ---- Formulario
  const nuevoDia = useCallback(
    (prev?: DiaLlamamiento): DiaLlamamiento => {
      if (!prev) return { fecha: primerDiaConPreaviso(HORA_INICIO, festivos), desde: HORA_INICIO, hasta: HORA_FIN }
      const d = new Date(`${prev.fecha}T12:00:00`)
      d.setDate(d.getDate() + 1)
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      return { fecha: iso, desde: prev.desde, hasta: prev.hasta }
    },
    [festivos],
  )
  const [abierto, setAbierto] = useState(false)
  const [dias, setDias] = useState<DiaLlamamiento[]>([])
  const [comentario, setComentario] = useState('')
  const [enviando, setEnviando] = useState(false)

  const abrir = useCallback(() => {
    setDias([nuevoDia()])
    setComentario('')
    setAbierto(true)
  }, [nuevoDia])

  useEffect(() => {
    if (abrirAlEntrar && t.estado !== 'baja') abrir()
    // solo al entrar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirAlEntrar])

  const cambiar = (i: number, k: keyof DiaLlamamiento, v: string) => setDias((ds) => ds.map((d, j) => (j === i ? { ...d, [k]: v } : d)))
  const hoy = hoyISO()
  const validos = ordenarDias(dias)
  const enPlazo = conPreaviso(validos, festivos)
  const total = horasTotales(validos)

  const enviar = async () => {
    if (!validos.length) return notify(tr('Pon al menos un día con su hora de inicio y de fin.'), 'error')
    if (validos.length !== dias.length) return notify(tr('Hay un día sin fecha u hora, o repetido.'), 'error')
    if (validos.some((d) => d.fecha < hoy)) return notify(tr('Hay un día que ya ha pasado.'), 'error')
    if (!enPlazo) {
      const ok = await confirmar({
        titulo: tr('Menos de {h} horas laborables', { h: PREAVISO_HORAS }),
        texto: tr('El primer día empieza antes de que se cumplan las {h} horas laborables de preaviso. La enviamos igualmente y haremos lo posible, pero no podemos garantizar que el alta llegue a tiempo.', { h: PREAVISO_HORAS }),
        accion: tr('Enviar igualmente'),
      })
      if (!ok) return
    }
    const fila = {
      owner_id: t.owner_id,
      trabajador_id: t.id,
      dias: validos,
      primer_dia: validos[0].fecha,
      ultimo_dia: validos[validos.length - 1].fecha,
      horas: Math.round(total * 100) / 100,
      comentario: comentario.trim() || null,
      fuera_plazo: !enPlazo,
    }
    setEnviando(true)
    if (demo) {
      DEMO = [{ ...fila, id: crypto.randomUUID(), estado: 'pendiente', respuesta: null, resuelta_at: null, created_at: new Date().toISOString() }, ...DEMO]
      avisar()
    } else {
      const { error } = await supabase.from('llamamientos').insert(fila)
      if (error) {
        setEnviando(false)
        return notify(await errorMessage(error), 'error')
      }
    }
    setEnviando(false)
    setAbierto(false)
    notify(tr('Solicitud de alta enviada a tu asesor'))
    cargar()
  }

  const resolver = async (s: Llamamiento, estado: 'tramitada' | 'anulada') => {
    if (estado === 'anulada') {
      const ok = await confirmar({ titulo: tr('Anular solicitud'), texto: tr('¿Anular la solicitud de alta de {v1}?', { v1: s.dias.map((d) => diaCorto(d.fecha)).join(', ') }), accion: tr('Anular'), peligro: true })
      if (!ok) return
    }
    if (demo) {
      DEMO = DEMO.map((x) => (x.id === s.id ? { ...x, estado, resuelta_at: new Date().toISOString() } : x))
      avisar()
    } else {
      const { error } = await supabase.from('llamamientos').update({ estado }).eq('id', s.id)
      if (error) return notify(await errorMessage(error), 'error')
    }
    notify(estado === 'tramitada' ? tr('Marcada como tramitada') : tr('Solicitud anulada'))
    cargar()
  }

  return (
    <Card className="p-5 sm:p-6 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold">
            <CalendarClock className="size-4" /> {tr('Altas por días (fijo discontinuo)')}
          </h2>
          <p className="mt-1 text-sm text-muted">{tr('Pide el alta para los días y horas en que vaya a trabajar. Nosotros la tramitamos en la Seguridad Social.')}</p>
        </div>
        {t.estado !== 'baja' && (
          <Button variant="accent" icon={<Plus className="size-4" />} onClick={abrir}>
            {tr('Solicitar alta')}
          </Button>
        )}
      </div>

      <AvisoPreaviso className="mt-4" />

      {lista.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-t border-line text-[15px]">
          {lista.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="flex flex-wrap gap-x-3 gap-y-0.5">
                  {s.dias.map((d) => (
                    <span key={d.fecha + d.desde} className="num">
                      <span className="capitalize">{diaCorto(d.fecha)}</span> <span className="text-muted">{textoHoras(d)}</span>
                    </span>
                  ))}
                </p>
                <p className="text-sm text-muted">
                  {s.horas != null ? tr('{v1} h en total', { v1: num(Number(s.horas)) }) : ''} {tr('· pedida el')} {fecha(s.created_at)}
                  {s.comentario ? ` · «${s.comentario}»` : ''}
                </p>
                {s.fuera_plazo && <p className="mt-0.5 text-xs font-medium text-ambar">{tr('Pedida con menos de {h} h laborables', { h: PREAVISO_HORAS })}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {s.estado === 'pendiente' && isAdvisor && (
                  <Button size="sm" icon={<Check className="size-4" />} onClick={() => resolver(s, 'tramitada')}>
                    {tr('Tramitada')}
                  </Button>
                )}
                {s.estado === 'pendiente' && (
                  <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => resolver(s, 'anulada')}>
                    {tr('Anular')}
                  </Button>
                )}
                {ESTADO[s.estado]}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={abierto}
        onClose={() => setAbierto(false)}
        title={tr('Solicitar alta de {nombre}', { nombre: t.nombre.split(' ')[0] })}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setAbierto(false)}>{tr('Cancelar')}</Button>
            <Button onClick={enviar} loading={enviando}>{tr('Enviar al asesor')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <AvisoPreaviso />
          <div className="space-y-3">
            {dias.map((d, i) => {
              const h = horasDelDia(d)
              return (
                <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:border-0 sm:p-0">
                  <Field label={tr('Día')} className="col-span-2 sm:col-span-1">
                    <Input type="date" min={hoy} value={d.fecha} onChange={(e) => cambiar(i, 'fecha', e.target.value)} />
                  </Field>
                  <Field label={tr('Desde')}>
                    <Input type="time" step={900} value={d.desde} onChange={(e) => cambiar(i, 'desde', e.target.value)} />
                  </Field>
                  <Field label={tr('Hasta')}>
                    <Input type="time" step={900} value={d.hasta} onChange={(e) => cambiar(i, 'hasta', e.target.value)} />
                  </Field>
                  <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-1 sm:h-10">
                    <span className="num whitespace-nowrap text-sm text-muted">
                      {h ? `${num(h)} h` : ''}
                      {cruzaMedianoche(d) ? tr(' · acaba al día siguiente') : ''}
                    </span>
                    {dias.length > 1 && (
                      <button className="rounded-full p-1.5 text-muted hover:bg-rojo/10 hover:text-rojo" onClick={() => setDias((ds) => ds.filter((_, j) => j !== i))} aria-label={tr('Quitar día')}>
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setDias((ds) => [...ds, nuevoDia(ds[ds.length - 1])])}>
              {tr('Añadir otro día')}
            </Button>
            {total > 0 && <span className="num text-sm text-muted">{tr('{v1} h en total', { v1: num(total) })}</span>}
          </div>
          {validos.length > 0 && !enPlazo && (
            <p className="flex gap-2 rounded-xl bg-rojo/10 px-3 py-2.5 text-sm text-rojo">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {tr('El primer día no llega a las {h} horas laborables de preaviso. Puedes enviarla, pero no podemos garantizar el alta a tiempo.', { h: PREAVISO_HORAS })}
            </p>
          )}
          <Field label={tr('Comentario (opcional)')}>
            <Textarea rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder={tr('Por ejemplo: fiesta temática del sábado')} />
          </Field>
        </div>
      </Modal>
    </Card>
  )
}
