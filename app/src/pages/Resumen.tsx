import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowRight, CalendarClock, ClipboardList, FileText, Plus, Wallet } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { enPeriodo, eur, hoyISO, proximoPlazoTrimestral, rangoPeriodo, textoPeriodo, trimestreActual, type Periodo } from '../lib/format'
import { nombreCategoria } from '../lib/categorias'
import { analizarFacturas } from '../lib/estados'
import type { Expense, Invoice, Nomina, Quote } from '../lib/types'
import MonthlyChart, { type Mes } from '../components/MonthlyChart'
import { AsesorCard } from './MiAsesor'
import { AvisoPlazos } from './Impuestos'
import { conPlazo, type DocArchivo } from '../lib/impuestos'
import PeriodPicker from '../components/PeriodPicker'
import { Button, Card, Loading, cx } from '../components/ui'
import { localeApp, t } from '../lib/i18n'

type Datos = { facturas: Invoice[]; gastos: Expense[]; presupuestos: Quote[]; nominas: Nomina[] }

export default function Resumen() {
  const { ownerId, owner, viewingOther, puede, soloDe } = useAuth()
  // Cada uno ve lo de sus módulos: el comercial, por ejemplo, solo las ventas
  const verGastos = puede('gastos')
  // Las nóminas cuentan como gasto de personal (solo para quien puede ver nóminas)
  const verNominas = verGastos && puede('nominas')
  const verVentas = puede('ventas')
  const verImpuestos = puede('impuestos')
  const verAsesor = puede('asesor')
  const navigate = useNavigate()
  const [periodo, setPeriodo] = useState<Periodo>(trimestreActual())
  const [datos, setDatos] = useState<Datos | null>(null)
  const [plazos, setPlazos] = useState<DocArchivo[]>([])

  useEffect(() => {
    if (!ownerId || !verImpuestos) return
    supabase
      .from('archivo')
      .select('*')
      .eq('owner_id', ownerId)
      .not('fecha_limite', 'is', null)
      .eq('atendida', false)
      .then(({ data }) => setPlazos(conPlazo((data as DocArchivo[]) ?? [])))
  }, [ownerId, verImpuestos])

  // Se cargan los gastos de todo el año (para el gráfico) y, si las fechas a medida se salen del año, también esas
  const rango = rangoPeriodo(periodo)
  const cargaDesde = [`${periodo.anio}-01-01`, rango.desde].sort()[0]
  const cargaHasta = [`${periodo.anio}-12-31`, rango.hasta].sort()[1]

  useEffect(() => {
    if (!ownerId) return
    setDatos(null)
    const desde = cargaDesde
    const hasta = cargaHasta
    const nada = Promise.resolve({ data: [] })
    // Comercial: solo sus ventas
    const deComercial = <T extends { eq: (c: string, v: string) => T }>(q: T) => (soloDe ? q.eq('creado_por', soloDe) : q)
    Promise.all([
      verVentas ? deComercial(supabase.from('invoices').select('*').eq('owner_id', ownerId).neq('estado', 'borrador')) : nada,
      verGastos
        ? supabase.from('expenses').select('*').eq('owner_id', ownerId).or(`and(fecha.gte.${desde},fecha.lte.${hasta}),estado.eq.pendiente`)
        : nada,
      verVentas ? deComercial(supabase.from('quotes').select('*').eq('owner_id', ownerId).in('estado', ['enviado', 'aceptado'])) : nada,
      verNominas
        ? supabase.from('nominas').select('*').eq('owner_id', ownerId).eq('estado', 'publicada')
            .gte('anio', Number(desde.slice(0, 4))).lte('anio', Number(hasta.slice(0, 4)))
        : nada,
    ]).then(([f, g, p, n]) =>
      setDatos({
        facturas: (f.data as Invoice[]) ?? [],
        gastos: (g.data as Expense[]) ?? [],
        presupuestos: (p.data as Quote[]) ?? [],
        nominas: (n.data as Nomina[]) ?? [],
      }),
    )
  }, [ownerId, cargaDesde, cargaHasta, verVentas, verGastos, verNominas, soloDe])

  const calc = useMemo(() => {
    if (!datos) return null
    const fPer = datos.facturas.filter((f) => enPeriodo(f.fecha, periodo))
    const gPer = datos.gastos.filter((g) => g.fecha && enPeriodo(g.fecha, periodo))
    const ingresos = fPer.reduce((s, f) => s + Number(f.base), 0)
    // Nómina: gasto del último día del mes (bruto + Seguridad Social de la empresa)
    const nominas = datos.nominas.map((n) => ({
      fecha: new Date(Date.UTC(n.anio, n.mes, 0)).toISOString().slice(0, 10),
      coste: Number(n.coste_total) || Number(n.bruto) + Number(n.ss_empresa),
    }))
    const nPer = nominas.filter((n) => enPeriodo(n.fecha, periodo))
    const personal = nPer.reduce((s, n) => s + n.coste, 0)
    const gastos = gPer.reduce((s, g) => s + Number(g.base), 0) + personal
    const ivaRep = fPer.reduce((s, f) => s + Number(f.cuota_iva), 0)
    const ivaSop = gPer.reduce((s, g) => s + Number(g.cuota_iva), 0)
    const retenciones = fPer.reduce((s, f) => s + Number(f.cuota_irpf), 0)

    const meses: Mes[] = Array.from({ length: 12 }, () => ({ ingresos: 0, gastos: 0 }))
    for (const f of datos.facturas) {
      if (f.fecha.startsWith(String(periodo.anio))) meses[Number(f.fecha.slice(5, 7)) - 1].ingresos += Number(f.base)
    }
    for (const g of datos.gastos) {
      if (g.fecha?.startsWith(String(periodo.anio))) meses[Number(g.fecha.slice(5, 7)) - 1].gastos += Number(g.base)
    }
    for (const n of nominas) {
      if (n.fecha.startsWith(String(periodo.anio))) meses[Number(n.fecha.slice(5, 7)) - 1].gastos += n.coste
    }

    const porCat = new Map<string, number>()
    for (const g of gPer) porCat.set(g.categoria, (porCat.get(g.categoria) ?? 0) + Number(g.base))
    if (personal) porCat.set('personal', personal)
    const categorias = [...porCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)

    const info = analizarFacturas(datos.facturas, hoyISO())
    const pendienteCobro = datos.facturas.filter((f) => (info.get(f.id)?.pendiente ?? 0) > 0)
    const vencidas = pendienteCobro.filter((f) => info.get(f.id)?.vencida)
    return {
      ingresos,
      gastos,
      resultado: ingresos - gastos,
      ivaRep,
      ivaSop,
      iva: ivaRep - ivaSop,
      retenciones,
      meses,
      categorias,
      pendienteCobro: pendienteCobro.reduce((s, f) => s + (info.get(f.id)?.pendiente ?? 0), 0),
      nPendienteCobro: pendienteCobro.length,
      vencidas: vencidas.length,
      porRevisar: datos.gastos.filter((g) => g.estado === 'pendiente').length,
      presupuestosAbiertos: datos.presupuestos.reduce((s, q) => s + Number(q.base), 0),
      nPresupuestos: datos.presupuestos.length,
    }
  }, [datos, periodo])

  const plazo = proximoPlazoTrimestral()
  const diasPlazo = Math.ceil((plazo.fecha.getTime() - Date.now()) / 86400000)
  const { en: nombrePeriodo, del: delPeriodo } = textoPeriodo(periodo)
  const saludo = owner?.nombre?.trim()

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">
            {viewingOther ? owner?.nombre || t('Resumen') : saludo ? t('Hola, {saludo}', { saludo }) : t('Resumen')}
          </h1>
          <p className="mt-1 text-[15px] text-muted">
            {verGastos ? t('Así va tu negocio') : t('Así van las ventas')} {nombrePeriodo}{t('. Importes sin IVA.')}
          </p>
        </div>
        <PeriodPicker value={periodo} onChange={setPeriodo} />
      </div>

      {plazos.length > 0 && <AvisoPlazos lista={plazos} onVer={() => navigate('/impuestos')} />}

      {!calc ? (
        <Loading />
      ) : (
        <div className="space-y-6">
          {/* Cifra principal + KPIs */}
          <div className="grid gap-4 lg:grid-cols-[1.2fr_2fr]">
            <div className="relative overflow-hidden rounded-2xl bg-ink p-6 text-white">
              <p className="text-sm text-white/60">{verGastos ? t('Resultado') : t('Ventas')}</p>
              <p className={cx('num mt-2 text-5xl font-semibold tracking-tight', verGastos && calc.resultado < 0 && 'text-red-300')}>
                {eur(verGastos ? calc.resultado : calc.ingresos)}
              </p>
              <p className="mt-3 text-sm text-white/60">{verGastos ? t('Ingresos menos gastos') : t('Facturado')} {delPeriodo}.</p>
              <div className="pointer-events-none absolute -bottom-16 -right-16 size-48 rounded-full bg-lima/15 blur-2xl" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              {verGastos ? (
                <>
                  <Kpi label={t('Ingresos')} valor={eur(calc.ingresos)} />
                  <Kpi label={t('Gastos')} valor={eur(calc.gastos)} />
                  <Kpi
                    label={calc.iva >= 0 ? t('IVA a ingresar (estimado)') : t('IVA a compensar (estimado)')}
                    valor={eur(Math.abs(calc.iva))}
                    nota={t('Repercutido {v1} − soportado {v2}', { v1: eur(calc.ivaRep), v2: eur(calc.ivaSop) })}
                  />
                  <Kpi label={t('Retenciones que te han practicado')} valor={eur(calc.retenciones)} nota={t('IRPF de tus facturas')} />
                </>
              ) : (
                <>
                  <Kpi label={t('Pendiente de cobro')} valor={eur(calc.pendienteCobro)} nota={t('{nPendienteCobro} factura{v2} sin cobrar', { nPendienteCobro: calc.nPendienteCobro, v2: calc.nPendienteCobro === 1 ? '' : 's' })} />
                  <Kpi label={t('En presupuestos')} valor={eur(calc.presupuestosAbiertos)} nota={t('{nPresupuestos} enviados o aceptados sin facturar', { nPresupuestos: calc.nPresupuestos })} />
                </>
              )}
            </div>
          </div>

          {/* Avisos */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {verImpuestos && (
            <Aviso
              icon={<CalendarClock className="size-4" />}
              titulo={t('Próximo plazo: {v1}', { v1: plazo.fecha.toLocaleDateString(localeApp(), { day: 'numeric', month: 'long' }) })}
              texto={t('Declaraciones del {trimestre} · {v2}', { trimestre: plazo.trimestre, v2: diasPlazo === 1 ? t('queda 1 día') : t('quedan {diasPlazo} días', { diasPlazo }) })}
              destacado={diasPlazo <= 15}
            />
            )}
            {verGastos && (
            <Aviso
              icon={<Wallet className="size-4" />}
              titulo={calc.porRevisar ? t('{porRevisar} gasto{v2} por revisar', { porRevisar: calc.porRevisar, v2: calc.porRevisar > 1 ? 's' : '' }) : t('Gastos al día')}
              texto={calc.porRevisar ? t('Confirma los datos leídos para que cuenten.') : t('No tienes gastos pendientes de revisar.')}
              to="/gastos"
              destacado={calc.porRevisar > 0}
            />
            )}
            {verVentas && (
            <>
            <Aviso
              icon={calc.vencidas ? <AlertCircle className="size-4" /> : <FileText className="size-4" />}
              titulo={t('{v1} pendiente de cobro', { v1: eur(calc.pendienteCobro) })}
              texto={
                calc.vencidas
                  ? t('{vencidas} factura{v2} vencida{v3}', { vencidas: calc.vencidas, v2: calc.vencidas > 1 ? 's' : '', v3: calc.vencidas > 1 ? 's' : '' })
                  : t('{nPendienteCobro} factura{v2} sin cobrar', { nPendienteCobro: calc.nPendienteCobro, v2: calc.nPendienteCobro === 1 ? '' : 's' })
              }
              to="/facturas"
              alerta={calc.vencidas > 0}
            />
            <Aviso
              icon={<ClipboardList className="size-4" />}
              titulo={t('{v1} en presupuestos', { v1: eur(calc.presupuestosAbiertos) })}
              texto={t('{nPresupuestos} enviado{v2} o aceptado{v3} sin facturar', { nPresupuestos: calc.nPresupuestos, v2: calc.nPresupuestos === 1 ? '' : 's', v3: calc.nPresupuestos === 1 ? '' : 's' })}
              to="/presupuestos"
            />
            </>
            )}
          </div>

          {/* Gráfico mensual */}
          <Card className="p-5 sm:p-6">
            <h2 className="font-semibold">{verGastos ? t('Ingresos y gastos por mes') : t('Ventas por mes')}</h2>
            <p className="mb-4 text-sm text-muted">{periodo.anio} {t('· base imponible')}</p>
            {verGastos ? (
              <MonthlyChart meses={calc.meses} anio={periodo.anio} />
            ) : (
              <MonthlyChart meses={calc.meses} anio={periodo.anio} series={[{ key: 'ingresos', label: t('Ventas'), color: '#111110' }]} total={{ label: t('Ventas'), modo: 'suma' }} />
            )}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            {verGastos && (
            <Card className="p-5 sm:p-6">
              <h2 className="font-semibold">{t('En qué se va el dinero')}</h2>
              <p className="mb-4 text-sm text-muted">{t('Gastos por categoría')} {nombrePeriodo}</p>
              {calc.categorias.length === 0 ? (
                <p className="py-6 text-sm text-muted">{t('Aún no hay gastos en este periodo.')}</p>
              ) : (
                <div className="space-y-3">
                  {calc.categorias.map(([cat, valor]) => (
                    <div key={cat}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>{nombreCategoria(cat)}</span>
                        <span className="num font-medium">{eur(valor)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-ink/[0.06]">
                        <div className="h-2 rounded-full bg-ink" style={{ width: `${(valor / calc.categorias[0][1]) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            )}

            <Card className="flex flex-col p-5 sm:p-6">
              {verAsesor && (
                <div className="mb-5 border-b border-line pb-5">
                  <AsesorCard compacta onAgendar={() => navigate('/mi-asesor')} />
                </div>
              )}
              <h2 className="font-semibold">{t('Acciones rápidas')}</h2>
              <p className="mb-4 text-sm text-muted">{t('Lo que más vas a usar.')}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {verGastos && (
                  <Button variant="accent" icon={<Wallet className="size-4" />} onClick={() => navigate('/gastos')}>
                    {t('Subir un gasto')}
                  </Button>
                )}
                {verVentas && (
                  <>
                    <Button icon={<Plus className="size-4" />} onClick={() => navigate('/facturas/nueva')}>
                      {t('Nueva factura')}
                    </Button>
                    <Button variant="secondary" icon={<ClipboardList className="size-4" />} onClick={() => navigate('/presupuestos/nuevo')}>
                      {t('Nuevo presupuesto')}
                    </Button>
                    <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => navigate('/clientes')}>
                      {t('Añadir cliente')}
                    </Button>
                  </>
                )}
              </div>
              <p className="mt-auto pt-6 text-xs text-muted">
                {t('Las cifras son orientativas y se calculan con lo que has registrado aquí. Tu asesor revisa los importes definitivos antes de cada declaración.')}
              </p>
            </Card>
          </div>
        </div>
      )}
    </>
  )
}

function Kpi({ label, valor, nota }: { label: string; valor: string; nota?: string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="num mt-1 text-xl font-semibold sm:text-2xl">{valor}</p>
      {nota && <p className="mt-1 text-xs text-muted">{nota}</p>}
    </Card>
  )
}

function Aviso({
  icon,
  titulo,
  texto,
  to,
  destacado,
  alerta,
}: {
  icon: ReactNode
  titulo: string
  texto: string
  to?: string
  destacado?: boolean
  alerta?: boolean
}) {
  const cuerpo = (
    <div
      className={cx(
        'flex h-full gap-3 rounded-2xl border p-4 transition-colors',
        alerta ? 'border-rojo/20 bg-rojo/5' : destacado ? 'border-lima bg-lima/30' : 'border-line bg-white',
        to && 'hover:border-ink/30',
      )}
    >
      <span className={cx('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', alerta ? 'bg-rojo/10 text-rojo' : 'bg-ink text-lima')}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="num font-medium">{titulo}</p>
        <p className="text-sm text-muted">{texto}</p>
      </div>
      {to && <ArrowRight className="mt-1 size-4 shrink-0 text-muted" />}
    </div>
  )
  return to ? <Link to={to}>{cuerpo}</Link> : cuerpo
}
