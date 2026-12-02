import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { BUCKET, errorMessage, supabase } from '../lib/supabase'
import { eur, round2 } from '../lib/format'
import { TIPOS_IVA_VENTAS, clienteResumen, conceptoResumen, descuadre, partida, ventasNetas, type PartidaResumen, type ResumenGuardado } from '../lib/resumenVentas'
import type { Invoice } from '../lib/types'
import DocPreview from './DocPreview'
import NumInput from './NumInput'
import { Badge, Button, Field, Input, Modal, Select, confirmar, notify } from './ui'
import { t } from '../lib/i18n'

const TIPOS_DOC: Record<ResumenGuardado['tipo_documento'], string> = {
  cierre_caja: 'Cierre de caja',
  liquidacion_ticketera: 'Liquidación de ticketera',
  informe_pasarela: 'Informe de pagos',
  otro: 'Resumen de ventas',
}

/** Revisión de un resumen de ventas subido (cierre de caja, liquidación de ticketera, informe de Stripe) */
export default function ResumenVentas({ factura, onClose, onChanged }: { factura: Invoice | null; onClose: () => void; onChanged: () => void }) {
  const { isAdvisor, owner } = useAuth()
  const [f, setF] = useState<Invoice | null>(null)
  const [r, setR] = useState<ResumenGuardado | null>(null)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    setF(factura ? { ...factura } : null)
    setR(factura?.resumen ? { ...factura.resumen, partidas: factura.resumen.partidas.map((p) => ({ ...p })) } : null)
  }, [factura])

  const config = owner?.fiscal?.ventas
  const totales = useMemo(() => {
    const ps = r?.partidas ?? []
    const s = (k: keyof Pick<PartidaResumen, 'base' | 'cuota' | 'total'>) => round2(ps.reduce((a, p) => a + Number(p[k]), 0))
    return { base: s('base'), cuota: s('cuota'), total: s('total') }
  }, [r])

  if (!factura || !f || !r) return null

  const set = <K extends keyof Invoice>(k: K, v: Invoice[K]) => setF({ ...f, [k]: v })
  const setRes = (c: Partial<ResumenGuardado>) => setR({ ...r, ...c })
  const setPartida = (i: number, c: Partial<Pick<PartidaResumen, 'concepto' | 'iva' | 'total'>>) => {
    const p = { ...r.partidas[i], ...c }
    setRes({ partidas: r.partidas.map((x, j) => (j === i ? partida(p.concepto, p.iva, p.total, true) : x)) })
  }

  // Comprobaciones al vuelo
  const netas = ventasNetas(r)
  const dif = descuadre(r)
  const difPartidas = netas !== null && r.partidas.length && !r.iva_del_documento ? round2(totales.total - netas) : 0
  const tiposFijados = config ? new Set([config.iva, ...(config.canales ?? []).map((c) => c.iva)]) : null
  const tiposRaros = tiposFijados ? [...new Set(r.partidas.map((p) => p.iva).filter((x) => !tiposFijados.has(x)))] : []
  const esCierre = r.tipo_documento === 'cierre_caja'

  const guardar = async () => {
    if (!f.fecha) return notify(t('Falta la fecha'), 'error')
    if (!r.partidas.length) return notify(t('Añade al menos una línea de ventas'), 'error')
    setGuardando(true)
    const concepto = conceptoResumen(r)
    const { error } = await supabase
      .from('invoices')
      .update({
        fecha: f.fecha,
        cliente: { ...f.cliente, nombre: clienteResumen(r) },
        base: totales.base,
        cuota_iva: totales.cuota,
        cuota_irpf: 0,
        irpf_pct: 0,
        total: totales.total,
        estado: f.estado,
        fecha_cobro: f.estado === 'cobrada' ? (f.fecha_cobro ?? f.fecha) : null,
        contabilizado: f.contabilizado,
        lineas: r.partidas.map((p) => ({ concepto: r.partidas.length > 1 ? `${concepto} · ${p.concepto}` : concepto, cantidad: 1, precio: p.base, iva: p.iva })),
        // Revisado: los avisos de la lectura ya no hacen falta (las comprobaciones se ven al vuelo)
        resumen: { ...r, avisos: [] },
      })
      .eq('id', f.id)
    setGuardando(false)
    if (error) return notify(await errorMessage(error), 'error')
    notify(t('Resumen guardado'))
    onChanged()
    onClose()
  }

  const borrar = async () => {
    const ok = await confirmar({
      titulo: t('Eliminar resumen de ventas'),
      texto: t('Se borrará el resumen y el documento adjunto. No se puede deshacer.'),
      accion: t('Eliminar'),
      peligro: true,
    })
    if (!ok) return
    if (f.file_path) await supabase.storage.from(BUCKET).remove([f.file_path])
    const { error } = await supabase.from('invoices').delete().eq('id', f.id)
    if (error) return notify(await errorMessage(error), 'error')
    notify(t('Resumen eliminado'))
    onChanged()
    onClose()
  }

  const importe = (label: string, k: 'ventas_brutas' | 'devoluciones' | 'otros_ingresos' | 'comisiones' | 'neto_liquidado' | 'efectivo' | 'tarjeta') => (
    <Field label={label}>
      <NumInput className="text-right" value={Number(r[k] ?? 0)} onValue={(n) => setRes({ [k]: n })} />
    </Field>
  )
  const opcionesIva = TIPOS_IVA_VENTAS.map((n) => (
    <option key={n} value={n}>
      {n}%
    </option>
  ))

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={[f.numero, t(TIPOS_DOC[r.tipo_documento] ?? 'Resumen de ventas')].filter(Boolean).join(' · ')}
      footer={
        <>
          <Button variant="ghost" className="mr-auto text-rojo" icon={<Trash2 className="size-4" />} onClick={borrar}>
            {t('Eliminar')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('Cancelar')}
          </Button>
          <Button icon={<Check className="size-4" />} loading={guardando} onClick={guardar}>
            {t('Guardar')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-[1fr_1.1fr]">
        <div className="md:sticky md:top-0 md:self-start">
          <DocPreview path={f.file_path} />
        </div>
        <div className="min-w-0 space-y-4">
          <div className="flex gap-2 rounded-xl bg-lima/35 px-3 py-2.5 text-sm">
            <Sparkles className="mt-0.5 size-4 shrink-0" />
            <span>
              {t('Ventas sin factura: se registran como un asiento resumen. Revisa los importes y guarda.')}
              {r.avisos.map((a) => (
                <span key={a} className="mt-1 block text-ink/75">
                  {t(a)}
                </span>
              ))}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Evento, local o tienda')} className="sm:col-span-2">
              <Input value={r.descripcion ?? ''} onChange={(e) => setRes({ descripcion: e.target.value || null })} />
            </Field>
            <Field label={t('Plataforma')}>
              <Input value={r.plataforma ?? ''} placeholder={t('Stripe, ticketera, TPV…')} onChange={(e) => setRes({ plataforma: e.target.value || null })} />
            </Field>
            <Field label={t('Fecha')}>
              <Input type="date" value={f.fecha ?? ''} onChange={(e) => set('fecha', e.target.value)} />
            </Field>
          </div>

          <div className="rounded-xl border border-line p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-ink/80">{t('Lo que dice el documento')}</p>
              {dif !== null &&
                (Math.abs(dif) <= 0.05 ? (
                  <Badge tono="verde">
                    <CheckCircle2 className="mr-1 size-3.5" />
                    {t('Cuadra')}
                  </Badge>
                ) : (
                  <Badge tono="ambar">{t('No cuadra')}</Badge>
                ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {importe(t('Ventas brutas'), 'ventas_brutas')}
              {importe(t('Devoluciones'), 'devoluciones')}
              {importe(t('Otros ingresos'), 'otros_ingresos')}
              <div className="flex flex-col justify-end pb-2 text-right">
                <span className="text-xs text-muted">{t('Ventas netas')}</span>
                <span className="num font-semibold">{netas === null ? '—' : eur(netas)}</span>
              </div>
              {!esCierre && importe(t('Comisiones'), 'comisiones')}
              {!esCierre && importe(t('Neto liquidado'), 'neto_liquidado')}
              {(esCierre || r.efectivo !== null) && importe(t('Efectivo'), 'efectivo')}
              {(esCierre || r.tarjeta !== null) && importe(t('Tarjeta'), 'tarjeta')}
            </div>
            {dif !== null && Math.abs(dif) > 0.05 && (
              <p className="mt-2 text-sm text-ambar">{t('Ventas netas − comisiones no da el neto liquidado: hay {v} de diferencia.', { v: eur(dif) })}</p>
            )}
            {!esCierre && Number(r.comisiones) > 0 && (
              <p className="mt-2 text-xs text-muted">{t('Las comisiones van aparte, como gasto, con la factura de la plataforma.')}</p>
            )}
          </div>

          <div className="rounded-xl border border-line p-4">
            <p className="mb-1 text-[13px] font-medium text-ink/80">{t('Ventas por tipo de IVA')}</p>
            <p className="mb-2 text-xs text-muted">
              {r.iva_del_documento ? t('Desglose de IVA del propio documento.') : t('Importes con IVA incluido, al tipo fijado para esta cuenta.')}
            </p>
            {r.partidas.map((p, i) => (
              <div key={i} className="mt-2 flex flex-wrap items-start gap-2 border-t border-line pt-2 first:border-0 first:pt-0">
                <Input className="min-w-0 basis-full sm:basis-0 sm:flex-1" aria-label={t('Concepto')} value={p.concepto} onChange={(e) => setPartida(i, { concepto: e.target.value })} />
                <Select className="w-24 shrink-0" aria-label={t('Tipo de IVA')} value={p.iva} onChange={(e) => setPartida(i, { iva: Number(e.target.value) })}>
                  {opcionesIva}
                </Select>
                <div className="min-w-0 flex-1 sm:w-32 sm:flex-none">
                  <NumInput className="text-right" aria-label={t('Total con IVA')} value={Number(p.total)} onValue={(n) => setPartida(i, { total: n })} />
                  <p className="num mt-0.5 text-right text-xs text-muted">
                    {eur(p.base)} + {eur(p.cuota)}
                  </p>
                </div>
                <Button variant="ghost" aria-label={t('Quitar')} icon={<X className="size-4" />} onClick={() => setRes({ partidas: r.partidas.filter((_, j) => j !== i) })} />
              </div>
            ))}
            <Button
              variant="ghost"
              className="mt-1"
              icon={<Plus className="size-4" />}
              onClick={() => setRes({ partidas: [...r.partidas, partida(t('Ventas'), config?.iva ?? 21, 0, true)] })}
            >
              {t('Añadir línea')}
            </Button>
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-right text-sm">
              <div>
                <p className="text-xs text-muted">{t('Base imponible')}</p>
                <p className="num font-medium">{eur(totales.base)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">IVA</p>
                <p className="num font-medium">{eur(totales.cuota)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">{t('Total')}</p>
                <p className="num font-semibold">{eur(totales.total)}</p>
              </div>
            </div>
            {Math.abs(difPartidas) > 0.05 && (
              <p className="mt-2 flex gap-1.5 text-sm text-ambar">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {t('Las líneas suman {a} y las ventas netas son {b}.', { a: eur(totales.total), b: eur(netas ?? 0) })}
              </p>
            )}
            {tiposRaros.length > 0 && (
              <p className="mt-2 flex gap-1.5 text-sm text-ambar">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {t('El {v} no es el tipo de IVA fijado para esta cuenta.', { v: tiposRaros.map((x) => `${x}%`).join(', ') })}
              </p>
            )}
          </div>

          <Field label={t('Estado de cobro')}>
            <Select value={f.estado} onChange={(e) => set('estado', e.target.value as Invoice['estado'])}>
              <option value="emitida">{t('Pendiente de cobro')}</option>
              <option value="cobrada">{t('Cobrada')}</option>
            </Select>
          </Field>
          {isAdvisor && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-ink" checked={f.contabilizado} onChange={(e) => set('contabilizado', e.target.checked)} />
              {t('Contabilizada por el asesor')}
            </label>
          )}
        </div>
      </div>
    </Modal>
  )
}
