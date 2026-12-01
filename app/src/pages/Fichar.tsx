import { useCallback, useEffect, useState } from 'react'
import { Clock, Coffee, LogIn, LogOut, Play, Pencil } from 'lucide-react'
import { AVISO_SOLO_MIRAR, useAuth } from '../lib/auth'
import { errorMessage, supabase } from '../lib/supabase'
import { fecha } from '../lib/format'
import { NOMBRE_TIPO, ciudadZona, diaLocal, duracion, estadoActual, hora, horaFichaje, notaZona, resumenDias, zonaDispositivo, type Fichaje, type TipoFichaje } from '../lib/fichaje'
import { enDemo, fichajesDemo } from '../lib/demoFichaje'
import { avisarGuia, useGuia } from '../lib/guia'
import { Badge, Button, Card, Field, Input, Loading, Modal, Select, Textarea, notify } from '../components/ui'
import { t } from '../lib/i18n'

/**
 * Si el reloj del dispositivo no coincide con el del servidor (p. ej. se cambió la hora a mano al viajar en vez
 * de dejar la zona automática), lo dice: las correcciones que teclee saldrían con la hora mal.
 */
function avisarRelojMal(momentoServidor: string) {
  const dif = Math.round((Date.now() - new Date(momentoServidor).getTime()) / 60000)
  if (Math.abs(dif) < 5) return
  const cuanto = Math.abs(dif) >= 60 ? `${Math.round(Math.abs(dif) / 60)} h` : `${Math.abs(dif)} min`
  notify(
    t('El reloj de tu dispositivo va {cuanto} {v2}. Tu fichaje está bien (la hora la pone el servidor), pero pon la fecha y hora en automático en los ajustes del dispositivo.', { cuanto, v2: dif > 0 ? 'adelantado' : 'atrasado' }),
    'error',
  )
}

/** Página del trabajador: fichar entrada, pausas y salida, y ver su registro */
export default function Fichar() {
  const { ownerId, owner, miembro, viendoComo, soloMirar } = useAuth()
  const local = enDemo()
  // «Ver lo que ve X» (cuenta demo o asesor): el fichaje se simula (no se guarda nada)
  const demo = local || Boolean(viendoComo)
  const trabajadorId = local ? 'd1' : miembro?.trabajador_id && miembro.trabajador_id !== 'demo' ? miembro.trabajador_id : null
  const [fs, setFs] = useState<Fichaje[] | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [, setTick] = useState(0)
  const [corregir, setCorregir] = useState(false)
  // Guía rápida: lo que se ficha durante la guía es de prueba y no sale de esta pantalla
  const { simulando } = useGuia()
  const [sim, setSim] = useState<Fichaje[]>([])
  useEffect(() => {
    if (!simulando) setSim([])
  }, [simulando])

  const cargar = useCallback(async () => {
    if (local) return setFs((x) => x ?? fichajesDemo().filter((f) => f.trabajador_id === 'd1'))
    if (!ownerId || !trabajadorId) return setFs([])
    const desde = new Date(Date.now() - 62 * 86400000).toISOString()
    const { data } = await supabase.from('fichajes').select('*').eq('trabajador_id', trabajadorId).gte('momento', desde).order('momento')
    // «Ver lo que ve X»: su registro real; si la demo no tiene fichajes cargados, uno de ejemplo
    if (viendoComo && owner?.es_demo && !data?.length) return setFs((x) => x ?? fichajesDemo().filter((f) => f.trabajador_id === 'd1'))
    setFs((x) => (viendoComo && x?.length ? x : (data as Fichaje[]) ?? []))
  }, [ownerId, trabajadorId, local, viendoComo, owner?.es_demo])

  useEffect(() => {
    cargar()
    const t = setInterval(() => setTick((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [cargar])

  if (!fs) return <Loading />

  if (!demo && (!trabajadorId || !miembro?.fichaje)) {
    return (
      <Card className="p-5 sm:p-6">
        <p className="text-sm text-muted">{t('La empresa aún no te ha activado el fichaje. Pídeselo a administración.')}</p>
      </Card>
    )
  }

  const hoyDia = diaLocal(new Date())
  // En la guía se empieza el día «fuera», para poder probar «Fichar entrada»
  const ver = simulando ? [...fs.filter((f) => diaLocal(f.momento, f.zona) !== hoyDia), ...sim] : fs
  const estado = estadoActual(ver)
  const dias = resumenDias(ver)
  const hoy = dias.find((d) => d.dia === hoyDia)
  const zona = zonaDispositivo()
  const pendientes = ver.filter((f) => f.estado === 'pendiente')

  const fichar = async (tipo: TipoFichaje) => {
    if (soloMirar) return notify(AVISO_SOLO_MIRAR)
    if (simulando) {
      const ahora = new Date().toISOString()
      setSim((x) => [
        ...x,
        { id: `guia-${Date.now()}`, owner_id: ownerId ?? 'guia', trabajador_id: trabajadorId ?? 'guia', tipo, momento: ahora, origen: 'app', estado: 'valido', motivo: null, anula_id: null, registrado_por: null, revisado_por: null, revisado_at: null, created_at: ahora, zona },
      ])
      notify(t('{v1} a las {v2} · era una prueba, no se ha guardado', { v1: NOMBRE_TIPO[tipo], v2: hora(ahora) }))
      return avisarGuia('fichado')
    }
    if (demo) {
      const ahora = new Date().toISOString()
      setFs((x) => [...(x ?? []), { ...x![0], id: `n${Date.now()}`, tipo, momento: ahora, origen: 'app', estado: 'valido', motivo: null, anula_id: null, zona }])
      return notify(t('{v1} registrada a las {v2} (demo)', { v1: NOMBRE_TIPO[tipo], v2: hora(ahora) }))
    }
    setEnviando(true)
    // Con la zona horaria del dispositivo (si la base de datos aún no la acepta, sin ella)
    let r = await supabase.rpc('fichar', { p_cuenta: ownerId, p_tipo: tipo, p_zona: zona })
    if (r.error?.code === 'PGRST202') r = await supabase.rpc('fichar', { p_cuenta: ownerId, p_tipo: tipo })
    setEnviando(false)
    if (r.error) return notify(await errorMessage(r.error), 'error')
    const momento = (r.data as Fichaje | null)?.momento ?? new Date().toISOString()
    notify(t('{v1} registrada a las {v2}', { v1: NOMBRE_TIPO[tipo], v2: hora(momento) }))
    avisarRelojMal(momento)
    cargar()
  }

  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{t('Registro de jornada')}</h1>
        {local && <p className="mb-2 inline-block rounded-xl bg-lima/40 px-3 py-1 text-sm">{t('Modo demo: así lo ve Laura, una trabajadora')}</p>}
        <p className="mt-1 text-[15px] text-muted">{t('Pulsa al empezar y al acabar. La hora la pone el servidor y la ves en la de tu dispositivo (')}{ciudadZona(zona)}).</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr] lg:items-start">
        <Card className="p-5 text-center sm:p-6" guia="fichar-estado">
          <Badge tono={estado === 'dentro' ? 'verde' : estado === 'pausa' ? 'ambar' : 'gris'}>
            {estado === 'dentro' ? t('Trabajando') : estado === 'pausa' ? t('En pausa') : t('Fuera')}
          </Badge>
          <p className="num mt-3 text-4xl font-semibold">{duracion(hoy?.trabajadoMin ?? 0)}</p>
          <p className="text-sm text-muted">{t('trabajado hoy')}{hoy?.entrada ? t(' · entrada {v1}', { v1: hora(hoy.entrada) }) : ''}</p>

          <div className="mt-6 grid gap-2" data-guia="fichar-boton">
            {estado === 'fuera' && (
              <Button className="h-14 text-lg" loading={enviando} icon={<LogIn className="size-5" />} onClick={() => fichar('entrada')}>
                {t('Fichar entrada')}
              </Button>
            )}
            {estado === 'dentro' && (
              <>
                <Button className="h-14 text-lg" loading={enviando} icon={<LogOut className="size-5" />} onClick={() => fichar('salida')}>
                  {t('Fichar salida')}
                </Button>
                <Button variant="secondary" disabled={enviando} icon={<Coffee className="size-4" />} onClick={() => fichar('pausa')}>
                  {t('Empezar pausa')}
                </Button>
              </>
            )}
            {estado === 'pausa' && (
              <>
                <Button className="h-14 text-lg" loading={enviando} icon={<Play className="size-5" />} onClick={() => fichar('reanudar')}>
                  {t('Volver de la pausa')}
                </Button>
                <Button variant="secondary" disabled={enviando} icon={<LogOut className="size-4" />} onClick={() => fichar('salida')}>
                  {t('Fichar salida')}
                </Button>
              </>
            )}
          </div>
          <button onClick={() => (soloMirar ? notify(AVISO_SOLO_MIRAR) : setCorregir(true))} className="mt-4 inline-flex items-center gap-1.5 text-sm text-muted underline hover:text-ink">
            <Pencil className="size-3.5" /> {t('Se me olvidó fichar')}
          </button>
          {pendientes.length > 0 && <p className="mt-2 text-xs text-muted">{pendientes.length} {t('corrección(es) pendiente(s) de aprobar')}</p>}
        </Card>

        <Card className="divide-y divide-line">
          <h2 className="flex items-center gap-2 px-4 py-3 font-semibold sm:px-5">
            <Clock className="size-4" /> {t('Mis últimos días')}
          </h2>
          {dias.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted sm:px-5">{t('Todavía no has fichado.')}</p>
          ) : (
            dias.slice(0, 31).map((d) => (
              <div key={d.dia} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0">
                  <p className="font-medium">{fecha(d.dia)}</p>
                  <p className="num text-sm text-muted">
                    {d.entrada ? hora(d.entrada, d.zona) : '—'} – {d.salida ? hora(d.salida, d.zona) : d.abierto ? 'abierto' : '—'}
                    {notaZona(d.zona)}
                    {d.pausaMin >= 1 ? t(' · pausa {v1}', { v1: duracion(d.pausaMin) }) : ''}
                  </p>
                </div>
                <p className="num font-medium">{duracion(d.trabajadoMin)}</p>
              </div>
            ))
          )}
        </Card>
      </div>

      <ModalCorreccion
        open={corregir}
        onClose={() => setCorregir(false)}
        cuenta={ownerId!}
        trabajadorId={trabajadorId!}
        fichajes={fs}
        onHecho={() => {
          setCorregir(false)
          cargar()
        }}
      />
    </>
  )
}

/** Corrección: añade un fichaje olvidado o sustituye uno (el original se conserva). La usan trabajador y admin. */
export function ModalCorreccion({
  open,
  onClose,
  cuenta,
  trabajadorId,
  fichajes,
  onHecho,
  admin = false,
}: {
  open: boolean
  onClose: () => void
  cuenta: string
  trabajadorId: string
  fichajes: Fichaje[]
  onHecho: () => void
  admin?: boolean
}) {
  const ahora = new Date()
  const [tipo, setTipo] = useState<TipoFichaje>('salida')
  const [dia, setDia] = useState(diaLocal(ahora))
  const [h, setH] = useState('')
  const [motivo, setMotivo] = useState('')
  const [anula, setAnula] = useState('')
  const [enviando, setEnviando] = useState(false)

  const delDia = fichajes.filter((f) => f.estado === 'valido' && diaLocal(f.momento, f.zona) === dia)

  const enviar = async () => {
    if (!h) return notify(t('Pon la hora'), 'error')
    if (!motivo.trim()) return notify(t('Pon el motivo'), 'error')
    // Día y hora tecleados en la hora del dispositivo (la del país donde está)
    const momento = new Date(`${dia}T${h}:00`)
    if (momento.getTime() > Date.now()) return notify(t('Esa hora aún no ha llegado: revisa el día y la hora'), 'error')
    if (enDemo()) {
      notify(t('Modo demo: no se guarda nada'))
      return onHecho()
    }
    setEnviando(true)
    const args = {
      p_cuenta: cuenta,
      p_trabajador: trabajadorId,
      p_tipo: tipo,
      p_momento: momento.toISOString(),
      p_motivo: motivo.trim(),
      p_anula: anula || null,
    }
    let { error } = await supabase.rpc('corregir_fichaje', { ...args, p_zona: zonaDispositivo() })
    if (error?.code === 'PGRST202') ({ error } = await supabase.rpc('corregir_fichaje', args))
    setEnviando(false)
    if (error) return notify(await errorMessage(error), 'error')
    notify(admin ? t('Corrección registrada') : t('Corrección enviada: la verá administración'))
    setMotivo('')
    setH('')
    setAnula('')
    onHecho()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={admin ? t('Corregir fichaje') : t('Pedir una corrección')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('Cancelar')}
          </Button>
          <Button loading={enviando} onClick={enviar}>
            {admin ? t('Registrar') : t('Enviar')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          {t('El registro no se borra ni se edita: la corrección queda guardada con su motivo')}{admin ? '' : t(' y la tiene que aprobar la empresa')}.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Día')}>
            <Input type="date" value={dia} max={diaLocal(ahora)} onChange={(e) => setDia(e.target.value)} />
          </Field>
          <Field label={t('Hora')}>
            <Input type="time" value={h} onChange={(e) => setH(e.target.value)} />
          </Field>
        </div>
        <Field label={t('Qué fichaje')}>
          <Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoFichaje)}>
            {(Object.keys(NOMBRE_TIPO) as TipoFichaje[]).map((t) => (
              <option key={t} value={t}>
                {NOMBRE_TIPO[t]}
              </option>
            ))}
          </Select>
        </Field>
        {delDia.length > 0 && (
          <Field label={t('¿Sustituye a uno que está mal?')} hint={t('El original no se borra: queda marcado como corregido.')}>
            <Select value={anula} onChange={(e) => setAnula(e.target.value)}>
              <option value="">{t('No, es uno que faltaba')}</option>
              {delDia.map((f) => (
                <option key={f.id} value={f.id}>
                  {NOMBRE_TIPO[f.tipo]} {horaFichaje(f)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t('Motivo')}>
          <Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={t('Ej.: olvidé fichar la salida')} />
        </Field>
      </div>
    </Modal>
  )
}
