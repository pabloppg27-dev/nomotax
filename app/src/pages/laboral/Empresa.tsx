import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Building2, Pencil, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { errorMessage, supabase } from '../../lib/supabase'
import { eur } from '../../lib/format'
import type { CategoriaConvenio, CentroTrabajo, PerfilLaboral } from '../../lib/types'
import NumInput from '../../components/NumInput'
import { Button, Card, Empty, Field, Input, Loading, Modal, Select, Textarea, confirmar, notify } from '../../components/ui'
import LaboralTabs from './LaboralTabs'
import CamposDireccion from '../../components/CamposDireccion'
import { t } from '../../lib/i18n'

const perfilVacio = (owner_id: string): PerfilLaboral => ({
  owner_id,
  convenio_nombre: '',
  convenio_codigo: '',
  periodo_prueba: '',
  pagas_convenio: 14,
  horas_semana_convenio: 40,
  notas: '',
})

export default function Empresa() {
  const { ownerId, isAdvisor } = useAuth()
  const [perfil, setPerfil] = useState<PerfilLaboral | null>(null)
  const [centros, setCentros] = useState<CentroTrabajo[] | null>(null)
  const [categorias, setCategorias] = useState<CategoriaConvenio[] | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [centro, setCentro] = useState<Partial<CentroTrabajo> | null>(null)
  const [categoria, setCategoria] = useState<Partial<CategoriaConvenio> | null>(null)

  const cargar = useCallback(async () => {
    if (!ownerId) return
    const [p, c, k] = await Promise.all([
      supabase.from('perfil_laboral').select('*').eq('owner_id', ownerId).maybeSingle(),
      supabase.from('centros_trabajo').select('*').eq('owner_id', ownerId).order('nombre'),
      supabase.from('categorias_convenio').select('*').eq('owner_id', ownerId).order('orden').order('nombre'),
    ])
    setPerfil((p.data as PerfilLaboral) ?? perfilVacio(ownerId))
    setCentros((c.data as CentroTrabajo[]) ?? [])
    setCategorias((k.data as CategoriaConvenio[]) ?? [])
  }, [ownerId])

  useEffect(() => {
    cargar()
  }, [cargar])

  if (!ownerId || !perfil || !centros || !categorias) return <Loading />
  const editable = isAdvisor

  const guardarPerfil = async (e: FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    const { error } = await supabase.from('perfil_laboral').upsert({ ...perfil, owner_id: ownerId })
    setGuardando(false)
    if (error) return notify(await errorMessage(error), 'error')
    notify(t('Convenio guardado'))
  }

  const guardarCentro = async () => {
    if (!centro?.nombre?.trim()) return notify(t('Pon un nombre al centro'), 'error')
    const datos = {
      owner_id: ownerId,
      nombre: centro.nombre.trim(),
      direccion: centro.direccion || null,
      cp: centro.cp || null,
      ciudad: centro.ciudad || null,
      provincia: centro.provincia || null,
      ccc: centro.ccc ? centro.ccc.replace(/\s/g, '') : null,
    }
    const res = centro.id
      ? await supabase.from('centros_trabajo').update(datos).eq('id', centro.id)
      : await supabase.from('centros_trabajo').insert(datos)
    if (res.error) return notify(await errorMessage(res.error), 'error')
    setCentro(null)
    notify(t('Centro guardado'))
    cargar()
  }

  const guardarCategoria = async () => {
    if (!categoria?.nombre?.trim()) return notify(t('Pon el nombre de la categoría'), 'error')
    const datos = {
      owner_id: ownerId,
      nombre: categoria.nombre.trim(),
      grupo_cotizacion: categoria.grupo_cotizacion || null,
      salario_min_mensual: categoria.salario_min_mensual || null,
      orden: categoria.orden ?? categorias.length,
    }
    const res = categoria.id
      ? await supabase.from('categorias_convenio').update(datos).eq('id', categoria.id)
      : await supabase.from('categorias_convenio').insert(datos)
    if (res.error) return notify(await errorMessage(res.error), 'error')
    setCategoria(null)
    notify(t('Categoría guardada'))
    cargar()
  }

  const borrar = async (tabla: 'centros_trabajo' | 'categorias_convenio', id: string, nombre: string) => {
    const ok = await confirmar({ titulo: t('Eliminar'), texto: t('¿Eliminar «{nombre}»?', { nombre }), accion: t('Eliminar'), peligro: true })
    if (!ok) return
    const { error } = await supabase.from(tabla).delete().eq('id', id)
    if (error) return notify(await errorMessage(error), 'error')
    cargar()
  }

  const setP = (k: keyof PerfilLaboral) => (e: { target: { value: string } }) => setPerfil({ ...perfil, [k]: e.target.value })

  return (
    <>
      <LaboralTabs
        subtitle={
          editable
            ? t('Datos laborales de la empresa: se usan para las altas y para comprobar los salarios.')
            : t('Los datos laborales de tu empresa, tal como los tiene tu asesor.')
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        {/* Centros */}
        <Card className="p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="font-semibold">{t('Centros de trabajo')}</h2>
            {editable && (
              <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setCentro({})}>
                {t('Añadir centro')}
              </Button>
            )}
          </div>
          {centros.length === 0 ? (
            <Empty
              icon={<Building2 className="size-5" />}
              title={t('Sin centros de trabajo')}
              text={editable ? t('Añade los centros para que el cliente pueda elegirlos al pedir un alta.') : t('Tu asesor los añadirá pronto.')}
            />
          ) : (
            <ul className="divide-y divide-line">
              {centros.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0 text-sm">
                    <p className="text-[15px] font-medium">{c.nombre}</p>
                    <p className="text-muted">{[c.direccion, [c.cp, c.ciudad].filter(Boolean).join(' '), c.provincia].filter(Boolean).join(', ')}</p>
                    {c.ccc && <p className="text-muted">CCC {c.ccc}</p>}
                  </div>
                  {editable && (
                    <div className="flex shrink-0">
                      <button className="rounded-full p-1.5 text-muted hover:bg-ink/5" onClick={() => setCentro(c)} aria-label={t('Editar')}>
                        <Pencil className="size-4" />
                      </button>
                      <button className="rounded-full p-1.5 text-muted hover:bg-rojo/10 hover:text-rojo" onClick={() => borrar('centros_trabajo', c.id, c.nombre)} aria-label={t('Eliminar')}>
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Convenio */}
        <Card className="p-5 sm:p-6">
          <h2 className="mb-4 font-semibold">{t('Convenio colectivo')}</h2>
          <form onSubmit={guardarPerfil} className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Convenio')} className="sm:col-span-2">
              <Input value={perfil.convenio_nombre ?? ''} onChange={setP('convenio_nombre')} disabled={!editable} placeholder={t('Ej.: Oficinas y despachos de Madrid')} />
            </Field>
            <Field label={t('Código del convenio')}>
              <Input value={perfil.convenio_codigo ?? ''} onChange={setP('convenio_codigo')} disabled={!editable} />
            </Field>
            <Field label={t('Pagas del convenio')}>
              <Select
                value={perfil.pagas_convenio}
                disabled={!editable}
                onChange={(e) => setPerfil({ ...perfil, pagas_convenio: Number(e.target.value) })}
              >
                {[12, 14, 15, 16].map((n) => (
                  <option key={n} value={n}>
                    {n} pagas
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Jornada completa (horas/semana)')}>
              <NumInput
                value={Number(perfil.horas_semana_convenio)}
                disabled={!editable}
                onValue={(n) => setPerfil({ ...perfil, horas_semana_convenio: n || 40 })}
              />
            </Field>
            <Field label={t('Periodo de prueba')}>
              <Input value={perfil.periodo_prueba ?? ''} onChange={setP('periodo_prueba')} disabled={!editable} placeholder={t('Ej.: 6 meses técnicos, 2 meses resto')} />
            </Field>
            <Field label={t('Notas')} className="sm:col-span-2">
              <Textarea value={perfil.notas ?? ''} onChange={setP('notas')} disabled={!editable} />
            </Field>
            {editable && (
              <div className="sm:col-span-2">
                <Button type="submit" loading={guardando}>
                  {t('Guardar convenio')}
                </Button>
              </div>
            )}
          </form>
        </Card>

        {/* Categorías */}
        <Card className="p-5 sm:p-6 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">{t('Categorías y salarios mínimos')}</h2>
              <p className="text-sm text-muted">{t('Salario bruto mensual a jornada completa según el convenio, en')} {perfil.pagas_convenio} pagas.</p>
            </div>
            {editable && (
              <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setCategoria({})}>
                {t('Añadir categoría')}
              </Button>
            )}
          </div>
          {categorias.length === 0 ? (
            <p className="py-6 text-sm text-muted">{t('Todavía no hay categorías.')}</p>
          ) : (
            <table className="w-full text-left text-[15px]">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-2 pr-3 font-medium">{t('Categoría')}</th>
                  <th className="py-2 pr-3 font-medium">{t('Grupo')}</th>
                  <th className="py-2 pr-3 text-right font-medium">{t('Mínimo mensual')}</th>
                  {editable && <th />}
                </tr>
              </thead>
              <tbody>
                {categorias.map((k) => (
                  <tr key={k.id} className="border-b border-line last:border-0">
                    <td className="py-2.5 pr-3">{k.nombre}</td>
                    <td className="py-2.5 pr-3 text-muted">{k.grupo_cotizacion ?? '—'}</td>
                    <td className="num py-2.5 pr-3 text-right">{k.salario_min_mensual ? eur(k.salario_min_mensual) : '—'}</td>
                    {editable && (
                      <td className="w-16 py-2.5 text-right">
                        <button className="rounded-full p-1.5 text-muted hover:bg-ink/5" onClick={() => setCategoria(k)} aria-label={t('Editar')}>
                          <Pencil className="size-4" />
                        </button>
                        <button className="rounded-full p-1.5 text-muted hover:bg-rojo/10 hover:text-rojo" onClick={() => borrar('categorias_convenio', k.id, k.nombre)} aria-label={t('Eliminar')}>
                          <Trash2 className="size-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Modal
        open={Boolean(centro)}
        onClose={() => setCentro(null)}
        title={centro?.id ? t('Editar centro') : t('Nuevo centro de trabajo')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCentro(null)}>
              {t('Cancelar')}
            </Button>
            <Button onClick={guardarCentro}>{t('Guardar')}</Button>
          </>
        }
      >
        {centro && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Nombre')} className="sm:col-span-2">
              <Input value={centro.nombre ?? ''} onChange={(e) => setCentro({ ...centro, nombre: e.target.value })} placeholder={t('Ej.: Oficina central')} autoFocus />
            </Field>
            <CamposDireccion valor={centro} conPais={false} onChange={(c) => setCentro((x) => (x ? { ...x, ...c } : x))} />
            <Field label={t('Código de cuenta de cotización')}>
              <Input value={centro.ccc ?? ''} onChange={(e) => setCentro({ ...centro, ccc: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(categoria)}
        onClose={() => setCategoria(null)}
        title={categoria?.id ? t('Editar categoría') : t('Nueva categoría')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCategoria(null)}>
              {t('Cancelar')}
            </Button>
            <Button onClick={guardarCategoria}>{t('Guardar')}</Button>
          </>
        }
      >
        {categoria && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Categoría profesional')} className="sm:col-span-2">
              <Input value={categoria.nombre ?? ''} onChange={(e) => setCategoria({ ...categoria, nombre: e.target.value })} placeholder={t('Ej.: Auxiliar administrativo')} autoFocus />
            </Field>
            <Field label={t('Grupo de cotización')}>
              <Select
                value={categoria.grupo_cotizacion ?? ''}
                onChange={(e) => setCategoria({ ...categoria, grupo_cotizacion: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">—</option>
                {Array.from({ length: 11 }, (_, i) => i + 1).map((g) => (
                  <option key={g} value={g}>
                    {t('Grupo')} {g}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Salario mínimo bruto mensual')}>
              <NumInput
                className="text-right"
                value={Number(categoria.salario_min_mensual ?? 0)}
                onValue={(n) => setCategoria({ ...categoria, salario_min_mensual: n })}
              />
            </Field>
          </div>
        )}
      </Modal>
    </>
  )
}
