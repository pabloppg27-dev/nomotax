import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileText, Loader2, Send, Sparkles, Trash2, Upload } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { BUCKET, abrirDocumento, errorMessage, supabase } from '../../lib/supabase'
import { eur, round2 } from '../../lib/format'
import { nuevoId } from '../../lib/id'
import { MESES } from '../../lib/laboral'
import { datosDeOcr, leerNomina, sustituirAnteriores } from '../../lib/lecturaNominas'
import type { Nomina, Trabajador } from '../../lib/types'
import NumInput from '../../components/NumInput'
import SelectBuscable from '../../components/SelectBuscable'
import UploadZone from '../../components/UploadZone'
import { Badge, Button, Card, Empty, Field, Loading, Modal, Select, confirmar, notify } from '../../components/ui'
import LaboralTabs from './LaboralTabs'
import { t } from '../../lib/i18n'

export default function Nominas() {
  const { ownerId, isAdvisor } = useAuth()
  const [nominas, setNominas] = useState<Nomina[] | null>(null)
  const [trabajadores, setTrabajadores] = useState<Trabajador[]>([])
  const [anio, setAnio] = useState(new Date().getFullYear())
  const [subir, setSubir] = useState(false)

  const cargar = useCallback(async () => {
    if (!ownerId) return
    const [n, t] = await Promise.all([
      supabase.from('nominas').select('*').eq('owner_id', ownerId).order('anio', { ascending: false }).order('mes', { ascending: false }),
      supabase.from('trabajadores').select('*').eq('owner_id', ownerId).order('nombre'),
    ])
    const lista = (n.data as Nomina[]) ?? []
    setNominas(lista)
    setTrabajadores((t.data as Trabajador[]) ?? [])
    if (lista.length && !lista.some((x) => x.anio === anio)) setAnio(lista[0].anio)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId])

  useEffect(() => {
    cargar()
  }, [cargar])

  const nombreDe = useMemo(() => Object.fromEntries(trabajadores.map((t) => [t.id, t.nombre])), [trabajadores])
  const anios = useMemo(() => {
    const s = new Set((nominas ?? []).map((n) => n.anio))
    s.add(new Date().getFullYear())
    return [...s].sort((a, b) => b - a)
  }, [nominas])

  const porMes = useMemo(() => {
    const grupos = new Map<number, Nomina[]>()
    for (const n of (nominas ?? []).filter((x) => x.anio === anio)) {
      grupos.set(n.mes, [...(grupos.get(n.mes) ?? []), n])
    }
    return [...grupos.entries()].sort((a, b) => b[0] - a[0])
  }, [nominas, anio])

  const borradores = (nominas ?? []).filter((n) => n.estado === 'borrador')

  const publicar = async (ids: string[]) => {
    const { error } = await supabase
      .from('nominas')
      .update({ estado: 'publicada', publicada_at: new Date().toISOString() })
      .in('id', ids)
    if (error) return notify(await errorMessage(error), 'error')
    notify(ids.length === 1 ? t('Nómina publicada') : t('{length} nóminas publicadas', { length: ids.length }))
    cargar()
  }

  const [releyendo, setReleyendo] = useState<string | null>(null)
  const releer = async (n: Nomina) => {
    setReleyendo(n.id)
    try {
      const o = await leerNomina(n.file_path)
      const { error } = await supabase.from('nominas').update(datosDeOcr(o, trabajadores)).eq('id', n.id)
      if (error) throw new Error(await errorMessage(error))
      notify(t('Nómina leída. Revisa los importes y publícala.'))
      cargar()
    } catch (e) {
      notify((e as Error).message, 'error')
    }
    setReleyendo(null)
  }

  const borrar = async (n: Nomina) => {
    const ok = await confirmar({ titulo: t('Eliminar nómina'), texto: t('Se borrará la nómina y su PDF.'), accion: t('Eliminar'), peligro: true })
    if (!ok) return
    await supabase.storage.from(BUCKET).remove([n.file_path])
    const { error } = await supabase.from('nominas').delete().eq('id', n.id)
    if (error) return notify(await errorMessage(error), 'error')
    cargar()
  }

  if (!ownerId) return <Loading />

  return (
    <>
      <LaboralTabs
        subtitle={t('Todas las nóminas, mes a mes.')}
        actions={
          isAdvisor ? (
            <Button icon={<Upload className="size-4" />} onClick={() => setSubir(true)}>
              {t('Subir nóminas')}
            </Button>
          ) : undefined
        }
      />

      {isAdvisor && borradores.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-lima/35 px-4 py-3 text-sm">
          <span>
            {t('Tienes')} <strong>{borradores.length}</strong> {t('nómina')}{borradores.length === 1 ? '' : 's'} {t('sin publicar: el cliente todavía no las ve.')}
          </span>
          <Button
            size="sm"
            icon={<Send className="size-4" />}
            disabled={borradores.some((b) => !b.trabajador_id)}
            onClick={() => publicar(borradores.map((b) => b.id))}
          >
            {t('Publicar todas')}
          </Button>
        </div>
      )}

      <div className="mb-4 flex items-center gap-2">
        <Select className="!h-9 w-28 !text-sm" value={anio} onChange={(e) => setAnio(Number(e.target.value))} aria-label={t('Año')}>
          {anios.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </Select>
      </div>

      {nominas === null ? (
        <Loading />
      ) : porMes.length === 0 ? (
        <Card>
          <Empty
            icon={<FileText className="size-5" />}
            title={t('No hay nóminas de {anio}', { anio })}
            text={isAdvisor ? t('Sube las nóminas del mes y la IA las asignará a cada trabajador.') : t('Tu asesor las subirá aquí cada mes.')}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {porMes.map(([mes, lista]) => {
            const tot = (k: keyof Nomina) => lista.reduce((s, x) => s + Number(x[k] ?? 0), 0)
            return (
              <Card key={mes} className="overflow-hidden">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line bg-paper px-4 py-3">
                  <h2 className="font-semibold capitalize">
                    {MESES[mes - 1]} {anio}
                  </h2>
                  <p className="num text-sm text-muted">
                    {t('Bruto')} {eur(tot('bruto'))} {t('· SS empresa')} {eur(tot('ss_empresa'))} · <strong className="text-ink">{t('Coste')} {eur(tot('coste_total'))}</strong>
                  </p>
                </div>
                <ul className="divide-y divide-line">
                  {lista.map((n) => (
                    <li key={n.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                      <button onClick={() => abrirDocumento(n.file_path)} className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline">
                        <FileText className="size-4 shrink-0 text-muted" />
                        <span className="truncate font-medium">{(n.trabajador_id && nombreDe[n.trabajador_id]) || n.nombre_leido || t('Sin asignar')}</span>
                        {n.tipo !== 'mensual' && <span className="text-sm text-muted">· {n.tipo}</span>}
                      </button>
                      {isAdvisor && n.estado === 'borrador' && <Badge tono="ambar">{t('Sin publicar')}</Badge>}
                      <span className="num text-sm text-muted">neto {eur(n.neto)}</span>
                      <span className="num hidden text-sm text-muted sm:inline">{t('SS empresa')} {eur(n.ss_empresa)}</span>
                      <span className="num w-24 text-right font-medium">{eur(n.coste_total)}</span>
                      {isAdvisor && (
                        <span className="flex gap-1">
                          {n.estado === 'borrador' && (
                            <button
                              className="rounded-full p-1.5 text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-50"
                              onClick={() => releer(n)}
                              disabled={releyendo === n.id}
                              aria-label={t('Leer de nuevo')}
                              title={t('Leer de nuevo')}
                            >
                              {releyendo === n.id ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                            </button>
                          )}
                          {n.estado === 'borrador' && n.trabajador_id && (
                            <button className="rounded-full p-1.5 text-muted hover:bg-ink/5 hover:text-ink" onClick={() => publicar([n.id])} aria-label={t('Publicar')}>
                              <Send className="size-4" />
                            </button>
                          )}
                          <button className="rounded-full p-1.5 text-muted hover:bg-rojo/10 hover:text-rojo" onClick={() => borrar(n)} aria-label={t('Eliminar')}>
                            <Trash2 className="size-4" />
                          </button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            )
          })}
        </div>
      )}

      {isAdvisor && (
        <SubirNominas
          open={subir}
          onClose={() => {
            setSubir(false)
            cargar()
          }}
          ownerId={ownerId}
          trabajadores={trabajadores}
          onPublicar={publicar}
        />
      )}
    </>
  )
}

type Fila = {
  key: string
  archivo: string
  estado: 'subiendo' | 'leyendo' | 'listo' | 'error'
  error?: string
  nomina?: Nomina
  /** Había otra nómina de ese trabajador y mes, y esta la ha reemplazado */
  sustituye?: boolean
}

function mesAnterior() {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return { anio: d.getFullYear(), mes: d.getMonth() + 1 }
}

function SubirNominas({
  open,
  onClose,
  ownerId,
  trabajadores,
  onPublicar,
}: {
  open: boolean
  onClose: () => void
  ownerId: string
  trabajadores: Trabajador[]
  onPublicar: (ids: string[]) => Promise<void>
}) {
  const inicial = mesAnterior()
  const [anio, setAnio] = useState(inicial.anio)
  const [mes, setMes] = useState(inicial.mes)
  const [filas, setFilas] = useState<Fila[]>([])

  useEffect(() => {
    if (!open) setFilas([])
  }, [open])

  const actualizar = (key: string, patch: Partial<Fila>) => setFilas((fs) => fs.map((f) => (f.key === key ? { ...f, ...patch } : f)))

  const guardarNomina = async (key: string, n: Nomina, patch: Partial<Nomina>) => {
    const nueva = { ...n, ...patch }
    nueva.coste_total = round2(Number(nueva.bruto) + Number(nueva.ss_empresa))
    actualizar(key, { nomina: nueva })
    const { error } = await supabase
      .from('nominas')
      .update({
        trabajador_id: nueva.trabajador_id,
        bruto: nueva.bruto,
        neto: nueva.neto,
        irpf: nueva.irpf,
        ss_trabajador: nueva.ss_trabajador,
        ss_empresa: nueva.ss_empresa,
        variables: nueva.variables,
        coste_total: nueva.coste_total,
        anio: nueva.anio,
        mes: nueva.mes,
      })
      .eq('id', n.id)
    if (error) return notify(await errorMessage(error), 'error')
    // Al asignar trabajador o cambiar de mes, si ya había una suya de ese mes, esta la sustituye
    if ((patch.trabajador_id && patch.trabajador_id !== n.trabajador_id) || patch.mes !== undefined || patch.anio !== undefined) {
      try {
        const s = await sustituirAnteriores(nueva)
        if (s.sustituidas) actualizar(key, { nomina: s.nomina, sustituye: true })
      } catch (e) {
        notify((e as Error).message, 'error')
      }
    }
  }

  const procesar = async (files: File[]) => {
    const nuevas: Fila[] = files.map((f) => ({ key: nuevoId(), archivo: f.name, estado: 'subiendo' }))
    setFilas((fs) => [...fs, ...nuevas])
    for (let i = 0; i < files.length; i++) {
      const key = nuevas[i].key
      const f = files[i]
      try {
        if (f.type !== 'application/pdf' && !f.name.toLowerCase().endsWith('.pdf')) throw new Error(t('Tiene que ser un PDF'))
        const path = `${ownerId}/laboral/nominas/${anio}-${String(mes).padStart(2, '0')}/${nuevoId()}.pdf`
        const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: 'application/pdf' })
        if (up.error) throw new Error(await errorMessage(up.error))
        const ins = await supabase.from('nominas').insert({ owner_id: ownerId, anio, mes, file_path: path }).select().single()
        if (ins.error) throw new Error(await errorMessage(ins.error))
        let n = ins.data as Nomina
        actualizar(key, { estado: 'leyendo', nomina: n })
        try {
          const o = await leerNomina(path)
          const upd = await supabase.from('nominas').update(datosDeOcr(o, trabajadores)).eq('id', n.id).select().single()
          if (upd.error) throw new Error(await errorMessage(upd.error))
          // Si ya había una de ese trabajador y mes, esta la sustituye
          const s = await sustituirAnteriores(upd.data as Nomina)
          n = s.nomina
          actualizar(key, { estado: 'listo', nomina: n, sustituye: s.sustituidas > 0 })
        } catch (e) {
          actualizar(key, { estado: 'error', error: t('Subida, pero no se ha podido leer: {message}', { message: (e as Error).message }), nomina: n })
        }
      } catch (e) {
        actualizar(key, { estado: 'error', error: (e as Error).message })
      }
    }
  }

  const listas = filas.filter((f) => f.nomina && f.nomina.trabajador_id && f.estado !== 'subiendo' && f.estado !== 'leyendo' && f.nomina.estado === 'borrador')
  const ocupado = filas.some((f) => f.estado === 'subiendo' || f.estado === 'leyendo')
  const anioActual = new Date().getFullYear()

  return (
    <Modal
      open={open}
      onClose={() => !ocupado && onClose()}
      wide
      title={t('Subir nóminas')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={ocupado}>
            {filas.length ? t('Cerrar (quedan sin publicar)') : t('Cancelar')}
          </Button>
          <Button
            icon={<Send className="size-4" />}
            disabled={ocupado || !listas.length}
            onClick={async () => {
              await onPublicar(listas.map((f) => f.nomina!.id))
              onClose()
            }}
          >
            {t('Publicar')} {listas.length || ''} {t('nómina')}{listas.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="mb-4 grid max-w-sm grid-cols-2 gap-3">
        <Field label={t('Mes')}>
          <Select value={mes} onChange={(e) => setMes(Number(e.target.value))} disabled={filas.length > 0}>
            {MESES.map((m, i) => (
              <option key={m} value={i + 1} className="capitalize">
                {m}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Año')}>
          <Select value={anio} onChange={(e) => setAnio(Number(e.target.value))} disabled={filas.length > 0}>
            {[anioActual + 1, anioActual, anioActual - 1, anioActual - 2].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </Select>
        </Field>
      </div>

      <UploadZone compacto onFiles={procesar} disabled={ocupado} titulo={t('Arrastra aquí los PDF de las nóminas')} texto={t('Un PDF por nómina. Leemos los importes y la asignamos al trabajador por su DNI.')} />

      {filas.length > 0 && (
        <div className="mt-4 space-y-3">
          {filas.map((f) => {
            const n = f.nomina
            const periodoDistinto = n?.ocr?.periodo_mes && (n.ocr.periodo_mes !== n.mes || (n.ocr.periodo_anio && n.ocr.periodo_anio !== n.anio))
            return (
              <div key={f.key} className="rounded-xl border border-line p-4">
                <div className="mb-2 flex items-center gap-2 text-sm">
                  {f.estado === 'listo' ? (
                    <CheckCircle2 className="size-4 text-verde" />
                  ) : f.estado === 'error' ? (
                    <AlertTriangle className="size-4 text-rojo" />
                  ) : (
                    <Loader2 className="size-4 animate-spin text-muted" />
                  )}
                  <span className="min-w-0 flex-1 truncate font-medium">{f.archivo}</span>
                  <span className="text-muted">
                    {f.estado === 'subiendo' && t('Subiendo…')}
                    {f.estado === 'leyendo' && t('Leyendo la nómina…')}
                  </span>
                </div>
                {f.error && <p className="mb-2 text-sm text-rojo">{f.error}</p>}
                {n && f.sustituye && (
                  <p className="mb-2 text-sm text-ink/70">
                    {n.estado === 'publicada' ? t('Sustituye a la que había de ese mes: ya se ve esta en su lugar.') : t('Sustituye a la que había de ese mes.')}
                  </p>
                )}
                {n && f.estado !== 'subiendo' && f.estado !== 'leyendo' && (
                  <>
                    {(n.nombre_leido || n.dni_leido) && (
                      <p className="mb-2 text-sm text-muted">
                        {t('Leído:')} {n.nombre_leido} {n.dni_leido && `· ${n.dni_leido}`}
                      </p>
                    )}
                    {periodoDistinto && (
                      <p className="mb-2 flex items-center gap-1.5 text-sm text-ambar">
                        <AlertTriangle className="size-4" /> {t('La nómina es de')} {MESES[(n.ocr!.periodo_mes ?? 1) - 1]} {n.ocr!.periodo_anio}.
                        <button
                          className="underline"
                          onClick={() => guardarNomina(f.key, n, { mes: n.ocr!.periodo_mes!, anio: n.ocr!.periodo_anio ?? n.anio })}
                        >
                          {t('Usar ese mes')}
                        </button>
                      </p>
                    )}
                    {n.ocr?.notas && <p className="mb-2 text-sm text-ink/70">{n.ocr.notas}</p>}
                    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                      <Field label={t('Trabajador')} className="sm:col-span-3 lg:col-span-2">
                        <SelectBuscable
                          value={n.trabajador_id ?? ''}
                          className={!n.trabajador_id ? '!border-ambar' : ''}
                          onChange={(v) => guardarNomina(f.key, n, { trabajador_id: v || null })}
                          opciones={trabajadores.map((t) => ({ value: t.id, label: t.nombre, detalle: t.dni ?? undefined }))}
                          placeholder={t('Elige trabajador…')}
                          buscarPlaceholder={t('Buscar por nombre o DNI…')}
                        />
                      </Field>
                      <Field label={t('Bruto')}>
                        <NumInput className="text-right" value={Number(n.bruto)} onValue={(v) => guardarNomina(f.key, n, { bruto: v })} />
                      </Field>
                      <Field label={t('Neto')}>
                        <NumInput className="text-right" value={Number(n.neto)} onValue={(v) => guardarNomina(f.key, n, { neto: v })} />
                      </Field>
                      <Field label={t('SS empresa')}>
                        <NumInput className="text-right" value={Number(n.ss_empresa)} onValue={(v) => guardarNomina(f.key, n, { ss_empresa: v })} />
                      </Field>
                      <Field label={t('Coste total')}>
                        <div className="num flex h-10 items-center justify-end rounded-lg bg-paper px-3 font-medium">{eur(n.coste_total)}</div>
                      </Field>
                    </div>
                  </>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
