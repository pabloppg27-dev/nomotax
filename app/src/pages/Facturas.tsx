import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, CheckCircle2, FileText, FileUp, Loader2, MailCheck, Plus } from 'lucide-react'
import { useAlCambiarSubidas, useSubidas, type Subida } from '../lib/subidas'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { enPeriodo, eur, fecha, hoyISO, type Periodo } from '../lib/format'
import { analizarFacturas } from '../lib/estados'
import type { Invoice } from '../lib/types'
import { dinero } from '../lib/cuentasBancarias'
import IngresoExterno from '../components/IngresoExterno'
import ResumenVentas from '../components/ResumenVentas'
import PeriodPicker from '../components/PeriodPicker'
import UploadZone from '../components/UploadZone'
import { Badge, Button, Card, Empty, Loading, Modal, PageHeader, cx } from '../components/ui'
import { t } from '../lib/i18n'

type Filtro = 'todas' | 'borrador' | 'pendientes' | 'cobrada' | 'externa'

const FILTROS: { id: Filtro; label: string }[] = [
  { id: 'todas', label: t('Todas') },
  { id: 'pendientes', label: t('Pendientes de cobro') },
  { id: 'cobrada', label: t('Cobradas') },
  { id: 'borrador', label: t('Borradores') },
  { id: 'externa', label: t('Subidas') },
]

export default function Facturas() {
  const { ownerId, rol, soloDe } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [lista, setLista] = useState<Invoice[] | null>(null)
  const [periodo, setPeriodo] = useState<Periodo>({ anio: new Date().getFullYear(), trimestre: 0 })
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [subir, setSubir] = useState(false)
  const [externa, setExterna] = useState<Invoice | null>(null)
  const [resumen, setResumen] = useState<Invoice | null>(null)
  // Qué se sube: facturas hechas con otro programa o resúmenes de ventas (cierres de caja, ticketeras, Stripe)
  const [queSube, setQueSube] = useState<'factura' | 'resumen'>('factura')
  const { encolar, subidas } = useSubidas()
  // Archivos añadidos desde que se abrió la ventana de subir (se queda abierta hasta pulsar OK)
  const [añadidas, setAñadidas] = useState<Subida[]>([])

  const cargar = useCallback(async () => {
    if (!ownerId) return [] as Invoice[]
    let q = supabase.from('invoices').select('*').eq('owner_id', ownerId)
    if (soloDe) q = q.eq('creado_por', soloDe) // comercial: solo las suyas
    const { data } = await q.order('fecha', { ascending: false }).order('created_at', { ascending: false })
    const l = (data as Invoice[]) ?? []
    setLista(l)
    return l
  }, [ownerId, soloDe])

  // ?ver=<id>: abre la factura subida (desde el panel de subidas o un enlace)
  const ver = params.get('ver')
  useEffect(() => {
    cargar().then((l) => {
      if (ver) {
        const f = l.find((x) => x.id === ver)
        if (f) (f.resumen ? setResumen : setExterna)(f)
        setParams({}, { replace: true })
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargar, ver])

  useAlCambiarSubidas(() => {
    cargar()
  })

  const info = useMemo(() => analizarFacturas(lista ?? [], hoyISO()), [lista])

  const visibles = useMemo(
    () =>
      (lista ?? []).filter((f) => {
        if (f.estado !== 'borrador' && !enPeriodo(f.fecha, periodo)) return false
        if (filtro === 'borrador') return f.estado === 'borrador'
        if (filtro === 'pendientes') return (info.get(f.id)?.pendiente ?? 0) > 0
        if (filtro === 'cobrada') return f.estado === 'cobrada'
        if (filtro === 'externa') return f.origen === 'externa'
        return true
      }),
    [lista, periodo, filtro, info],
  )

  const kpis = useMemo(() => {
    const emitidas = (lista ?? []).filter((f) => f.estado !== 'borrador' && enPeriodo(f.fecha, periodo))
    return {
      base: emitidas.reduce((s, f) => s + Number(f.base), 0),
      iva: emitidas.reduce((s, f) => s + Number(f.cuota_iva), 0),
      pendiente: (lista ?? []).reduce((s, f) => s + (info.get(f.id)?.pendiente ?? 0), 0),
    }
  }, [lista, periodo, info])

  // Se encolan y se procesan en segundo plano (panel flotante). La ventana sigue abierta para ir
  // añadiendo más; se cierra al pulsar OK
  const subirExternas = (files: File[]) => {
    if (!ownerId || !files.length) return
    const nuevas = encolar(queSube, ownerId, files)
    setAñadidas((a) => [...a, ...nuevas])
  }

  // Estado al día de cada archivo añadido (si el panel ya lo quitó, se queda el último estado conocido)
  useEffect(() => {
    setAñadidas((a) => (a.length ? a.map((x) => subidas.find((s) => s.key === x.key) ?? x) : a))
  }, [subidas])

  const cerrarSubir = useCallback(() => {
    setSubir(false)
    setAñadidas([])
  }, [])

  const abrir = (f: Invoice) => (f.resumen ? setResumen(f) : f.origen === 'externa' ? setExterna(f) : navigate(`/facturas/${f.id}`))

  if (!ownerId) return <Loading />

  const nueva = (
    <Button icon={<Plus className="size-4" />} onClick={() => navigate('/facturas/nueva')}>
      {t('Nueva factura')}
    </Button>
  )

  return (
    <>
      <PageHeader
        title={t('Facturas')}
        subtitle={t('Tus facturas emitidas: créalas aquí o sube las que hagas con otro programa y tus cierres de caja.')}
        actions={
          <>
            {rol !== 'comercial' && (
              <Button variant="secondary" icon={<FileUp className="size-4" />} onClick={() => setSubir(true)}>
                {t('Subir ventas')}
              </Button>
            )}
            {nueva}
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-sm text-muted">{t('Facturado (base)')}</p>
          <p className="num mt-1 text-xl font-semibold">{eur(kpis.base)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-muted">{t('IVA repercutido')}</p>
          <p className="num mt-1 text-xl font-semibold">{eur(kpis.iva)}</p>
        </Card>
        <Card className="col-span-2 p-4 sm:col-span-1">
          <p className="text-sm text-muted">{t('Pendiente de cobro')}</p>
          <p className="num mt-1 text-xl font-semibold">{eur(kpis.pendiente)}</p>
        </Card>
      </div>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <PeriodPicker value={periodo} onChange={setPeriodo} />
        <div className="flex gap-1 overflow-x-auto pb-1">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFiltro(f.id)}
              className={cx(
                'whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition-colors',
                filtro === f.id ? 'bg-ink text-white' : 'text-ink/70 hover:bg-ink/5',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <Card className="overflow-hidden">
        {lista === null ? (
          <Loading />
        ) : visibles.length === 0 ? (
          <Empty
            icon={<FileText className="size-5" />}
            title={lista.length ? t('No hay facturas con estos filtros') : t('Todavía no tienes facturas')}
            text={lista.length ? t('Cambia el periodo o el filtro.') : t('Crea tu primera factura o sube las que ya tengas.')}
            action={lista.length ? undefined : nueva}
          />
        ) : (
          <table className="w-full text-left text-[15px]">
            <thead className="hidden border-b border-line bg-paper text-xs uppercase tracking-wide text-muted sm:table-header-group">
              <tr>
                <th className="px-4 py-3 font-medium">{t('Número')}</th>
                <th className="px-4 py-3 font-medium">{t('Fecha')}</th>
                <th className="px-4 py-3 font-medium">{t('Cliente')}</th>
                <th className="px-4 py-3 font-medium">{t('Estado')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('Total')}</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((f) => {
                const est = info.get(f.id) ?? { label: f.estado, tono: 'gris' as const }
                return (
                  <tr
                    key={f.id}
                    onClick={() => abrir(f)}
                    className="grid cursor-pointer grid-cols-[1fr_auto] gap-x-3 border-b border-line px-4 py-3 last:border-0 hover:bg-paper sm:table-row sm:p-0"
                  >
                    <td className="font-medium sm:px-4 sm:py-3">
                      {f.numero || <span className="text-muted">{t('Borrador')}</span>}
                      {f.resumen ? (
                        <span className="ml-2 text-xs font-normal text-muted">{t('resumen')}</span>
                      ) : (
                        f.origen === 'externa' && <span className="ml-2 text-xs font-normal text-muted">{t('subida')}</span>
                      )}
                      {f.tipo === 'rectificativa' && <span className="ml-2 text-xs font-normal text-muted">rectificativa</span>}
                      {f.enviada_at && (
                        <span title={t('Enviada el {v1} a {v2}', { v1: fecha(f.enviada_at), v2: f.enviada_a ?? '' })} className="ml-2 inline-flex align-[-2px] text-muted">
                          <MailCheck className="size-4" aria-label={t('Enviada por email')} />
                        </span>
                      )}
                    </td>
                    <td className="order-4 text-sm text-muted sm:order-none sm:px-4 sm:py-3 sm:text-[15px] sm:text-ink">{fecha(f.fecha)}</td>
                    <td className="order-3 col-span-2 truncate text-sm text-ink/80 sm:order-none sm:max-w-64 sm:px-4 sm:py-3 sm:text-[15px] sm:text-ink">
                      {f.cliente?.nombre || '—'}
                    </td>
                    <td className="order-5 justify-self-end sm:order-none sm:px-4 sm:py-3">
                      <span className="inline-flex gap-1">
                        <Badge tono={est.tono}>{est.label}</Badge>
                        {f.contabilizado && <Badge tono="verde">{t('Contab.')}</Badge>}
                      </span>
                    </td>
                    <td className="num order-2 text-right font-medium sm:order-none sm:px-4 sm:py-3">
                      {eur(f.total)}
                      {f.moneda && f.moneda !== 'EUR' && f.importe_original !== null && f.importe_original !== undefined && (
                        <span className="block text-xs font-normal text-muted">{dinero(f.importe_original, f.moneda)}</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>

      <Modal
        open={subir}
        onClose={cerrarSubir}
        title={t('Subir ventas')}
        footer={<Button onClick={cerrarSubir}>OK</Button>}
      >
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-ink/5 p-1" role="tablist">
          {(
            [
              ['factura', t('Facturas')],
              ['resumen', t('Resumen de ventas')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={queSube === id}
              onClick={() => setQueSube(id)}
              className={cx('rounded-full px-3 py-1.5 text-sm transition-colors', queSube === id ? 'bg-white font-medium shadow-sm' : 'text-ink/70 hover:text-ink')}
            >
              {label}
            </button>
          ))}
        </div>
        {queSube === 'factura' ? (
          <UploadZone
            compacto
            onFiles={subirExternas}
            titulo={t('Arrastra aquí las facturas')}
            texto={t('Para facturas que hayas hecho con otro programa. Puedes ir añadiendo todas las que quieras y pulsar OK al acabar: se leen en segundo plano y puedes seguir trabajando.')}
          />
        ) : (
          <UploadZone
            compacto
            onFiles={subirExternas}
            titulo={t('Arrastra aquí los cierres o informes')}
            texto={t('Para lo que vendes sin factura: cierres de caja o Z del TPV, liquidaciones de la plataforma de entradas o informes de Stripe. Uno por día, evento o mes.')}
          />
        )}
        {añadidas.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-sm font-medium">
              {añadidas.length === 1 ? t('1 documento añadido') : t('{length} documentos añadidos', { length: añadidas.length })}
            </p>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {añadidas.map((s) => (
                <li key={s.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                  {s.estado === 'hecho' ? (
                    <CheckCircle2 className="size-4 shrink-0 text-verde" />
                  ) : s.estado === 'error' ? (
                    <AlertCircle className="size-4 shrink-0 text-rojo" />
                  ) : (
                    <Loader2 className={cx('size-4 shrink-0 text-muted', s.estado !== 'esperando' && 'animate-spin')} />
                  )}
                  <span className="min-w-0 flex-1 truncate">{s.nombre}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {s.estado === 'esperando' && t('En cola')}
                    {s.estado === 'subiendo' && t('Subiendo…')}
                    {s.estado === 'leyendo' && t('Leyendo…')}
                    {s.estado === 'hecho' && t('Lista')}
                    {s.estado === 'error' && t('Revisar')}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>

      <IngresoExterno factura={externa} onClose={() => setExterna(null)} onChanged={cargar} />
      <ResumenVentas factura={resumen} onClose={() => setResumen(null)} onChanged={cargar} />
    </>
  )
}
