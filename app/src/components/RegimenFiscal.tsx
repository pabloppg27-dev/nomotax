import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { errorMessage, supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'
import {
  FORMAS,
  METODOS_IRPF,
  REGIMENES_IVA,
  TIPOS_IS,
  formaPorNif,
  type Fiscal,
  type Forma,
  type MetodoIrpf,
  type RegimenIva,
  type TipoIs,
} from '../lib/regimenFiscal'
import { TIPOS_IVA_VENTAS, type VentasConfig } from '../lib/resumenVentas'
import { Button, Field, Input, Modal, Select, cx, notify } from './ui'
import { t } from '../lib/i18n'

type PerfilFiscal = Pick<Profile, 'id' | 'nombre' | 'email' | 'nif' | 'fiscal'>

/** Ventana del asesor para poner el régimen fiscal de un cliente (Panel → Clientes) */
export function EditorFiscal({ perfil, onClose, onGuardado }: { perfil: PerfilFiscal | null; onClose: () => void; onGuardado: () => Promise<void> | void }) {
  const [f, setF] = useState<Fiscal>({})
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (!perfil) return
    const inicial = perfil.fiscal ?? {}
    setF({ ...inicial, forma: inicial.forma ?? formaPorNif(perfil.nif) ?? 'autonomo', iva: inicial.iva ?? [] })
  }, [perfil])

  const cambiar = (c: Partial<Fiscal>) => setF((x) => ({ ...x, ...c }))
  const conIva = (id: RegimenIva, si: boolean) => {
    const iva = new Set(f.iva ?? [])
    if (si) iva.add(id)
    else iva.delete(id)
    // Módulos de IRPF y régimen simplificado de IVA suelen ir juntos: se propone, se puede quitar
    cambiar({ iva: REGIMENES_IVA.map((r) => r.id).filter((r) => iva.has(r)) })
  }

  const guardar = async () => {
    if (!perfil) return
    setGuardando(true)
    // Solo lo que aplica a su forma: el IRPF al autónomo, el Impuesto de Sociedades a la sociedad
    const fiscal: Fiscal = {
      forma: f.forma,
      ...(f.forma === 'autonomo' || f.forma === 'comunidad' ? { irpf: f.irpf ?? 'directa_simplificada' } : {}),
      ...(f.forma === 'sociedad' ? { is: f.is ?? 'general' } : {}),
      iva: f.iva ?? [],
      roi: Boolean(f.roi),
      redeme: Boolean(f.redeme),
      sii: Boolean(f.sii),
      ...(f.ventas
        ? { ventas: { iva: f.ventas.iva, incluido: f.ventas.incluido, canales: (f.ventas.canales ?? []).map((c) => ({ ...c, nombre: c.nombre.trim() })).filter((c) => c.nombre) } }
        : {}),
    }
    const { error } = await supabase.from('profiles').update({ fiscal }).eq('id', perfil.id)
    setGuardando(false)
    if (error) {
      const msg = await errorMessage(error)
      return notify(/fiscal/.test(msg) ? t('Falta ejecutar supabase/panel-asesor.sql en Supabase') : msg, 'error')
    }
    notify(t('Régimen fiscal guardado'))
    await onGuardado()
    onClose()
  }

  // Ventas sin factura: tipo de IVA por defecto y, si vende a tipos distintos, uno por canal
  const ventas = f.ventas
  const setVentas = (c: Partial<VentasConfig>) => ventas && cambiar({ ventas: { ...ventas, ...c } })
  const canales = ventas?.canales ?? []
  const setCanal = (i: number, c: Partial<{ nombre: string; iva: number }>) => setVentas({ canales: canales.map((x, j) => (j === i ? { ...x, ...c } : x)) })
  const opcionesIva = TIPOS_IVA_VENTAS.map((n) => (
    <option key={n} value={n}>
      {n === 0 ? t('Exento (0%)') : `${n}%`}
    </option>
  ))

  const casilla = (checked: boolean, onChange: (v: boolean) => void, titulo: string, detalle?: string) => (
    <label key={titulo} className={cx('flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5', checked ? 'border-ink bg-lima/20' : 'border-line hover:bg-paper')}>
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-ink" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="block text-[15px] font-medium">{titulo}</span>
        {detalle && <span className="block text-xs text-muted">{detalle}</span>}
      </span>
    </label>
  )

  return (
    <Modal
      open={Boolean(perfil)}
      onClose={onClose}
      title={t('Régimen fiscal{v1}', { v1: perfil?.nombre ? ` · ${perfil.nombre}` : '' })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('Cancelar')}
          </Button>
          <Button onClick={guardar} loading={guardando}>
            {t('Guardar')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label={t('Forma')}>
          <Select value={f.forma ?? 'autonomo'} onChange={(e) => cambiar({ forma: e.target.value as Forma })}>
            {Object.entries(FORMAS).map(([id, nombre]) => (
              <option key={id} value={id}>
                {nombre}
              </option>
            ))}
          </Select>
        </Field>

        {(f.forma === 'autonomo' || f.forma === 'comunidad') && (
          <Field label="IRPF">
            <Select
              value={f.irpf ?? 'directa_simplificada'}
              onChange={(e) => {
                const irpf = e.target.value as MetodoIrpf
                const iva = new Set(f.iva ?? [])
                if (irpf === 'modulos' && f.irpf !== 'modulos') iva.add('simplificado')
                cambiar({ irpf, iva: REGIMENES_IVA.map((r) => r.id).filter((r) => iva.has(r)) })
              }}
            >
              {Object.entries(METODOS_IRPF).map(([id, nombre]) => (
                <option key={id} value={id}>
                  {nombre}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {f.forma === 'sociedad' && (
          <Field label={t('Impuesto de Sociedades')}>
            <Select value={f.is ?? 'general'} onChange={(e) => cambiar({ is: e.target.value as TipoIs })}>
              {Object.entries(TIPOS_IS).map(([id, nombre]) => (
                <option key={id} value={id}>
                  {nombre}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <div>
          <p className="mb-1 text-[13px] font-medium text-ink/80">{t('IVA: regímenes especiales')}</p>
          <p className="mb-2 text-xs text-muted">{t('Sin marcar ninguno, va por el régimen general.')}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {REGIMENES_IVA.map((r) => casilla(Boolean(f.iva?.includes(r.id)), (v) => conIva(r.id, v), r.nombre, r.detalle))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-medium text-ink/80">{t('Registros')}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {casilla(Boolean(f.roi), (v) => cambiar({ roi: v }), 'ROI', 'Operador intracomunitario')}
            {casilla(Boolean(f.redeme), (v) => cambiar({ redeme: v }), 'REDEME', 'Devolución mensual de IVA')}
            {casilla(Boolean(f.sii), (v) => cambiar({ sii: v }), 'SII', 'Libros de IVA al día')}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-medium text-ink/80">{t('Ventas sin factura')}</p>
          {casilla(
            Boolean(ventas),
            (v) => cambiar({ ventas: v ? { iva: 10, incluido: true, canales: [] } : undefined }),
            t('Sube cierres de caja, liquidaciones o informes de Stripe'),
            t('Restaurantes, eventos, tiendas online… Se contabilizan con el tipo de IVA que pongas aquí.'),
          )}
          {ventas && (
            <div className="mt-2 space-y-3 rounded-xl border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
                <Field label={t('Tipo de IVA')}>
                  <Select value={ventas.iva} onChange={(e) => setVentas({ iva: Number(e.target.value) })}>
                    {opcionesIva}
                  </Select>
                </Field>
                <label className="flex items-center gap-2 pb-2.5 text-sm">
                  <input type="checkbox" className="size-4 accent-ink" checked={ventas.incluido} onChange={(e) => setVentas({ incluido: e.target.checked })} />
                  {t('Los importes llevan el IVA incluido')}
                </label>
              </div>
              <div>
                <p className="text-xs text-muted">{t('Solo si vende a tipos distintos: cada canal con el nombre que sale en el cierre (Entradas, Barra…). Lo demás va al tipo de arriba.')}</p>
                {canales.map((c, i) => (
                  <div key={i} className="mt-2 flex gap-2">
                    <Input className="min-w-0 flex-1" placeholder={t('Canal')} aria-label={t('Canal')} value={c.nombre} onChange={(e) => setCanal(i, { nombre: e.target.value })} />
                    <Select className="w-28 shrink-0" aria-label={t('Tipo de IVA')} value={c.iva} onChange={(e) => setCanal(i, { iva: Number(e.target.value) })}>
                      {opcionesIva}
                    </Select>
                    <Button variant="ghost" aria-label={t('Quitar')} icon={<X className="size-4" />} onClick={() => setVentas({ canales: canales.filter((_, j) => j !== i) })} />
                  </div>
                ))}
                <Button variant="ghost" className="mt-1" icon={<Plus className="size-4" />} onClick={() => setVentas({ canales: [...canales, { nombre: '', iva: ventas.iva }] })}>
                  {t('Añadir canal')}
                </Button>
              </div>
            </div>
          )}
        </div>

        <p className="rounded-xl bg-paper px-3 py-2.5 text-sm text-muted">
          {t('De momento queda anotado en su ficha. Los cálculos propios de módulos, recargo de equivalencia, REBU y demás se irán añadiendo, y el apartado Trimestre lo usará para decir qué modelos le tocan.')}
        </p>
      </div>
    </Modal>
  )
}
