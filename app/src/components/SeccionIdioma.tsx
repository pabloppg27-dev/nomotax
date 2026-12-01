/**
 * Configuración → «Idioma»: español o inglés para la app y los correos de NomoTax (profiles.idioma, supabase/idioma.sql).
 * Cada persona elige el suyo. Dentro de la cuenta de un cliente, el asesor cambia el del cliente (él lo sigue viendo en el suyo).
 */
import { useState } from 'react'
import { Check } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { IDIOMAS_APP, idiomaApp, idiomaDe, setIdiomaApp, t, type IdiomaApp } from '../lib/i18n'
import { errorMessage, supabase } from '../lib/supabase'
import { Card, cx, notify } from './ui'

/** sessionStorage: sección de Configuración que se reabre después de cambiar de idioma */
export const REABRIR_CONFIG = 'nt-reabrir-config'

export default function SeccionIdioma() {
  const { me, owner, viewingOther, isAdvisor, rol, refresh } = useAuth()
  const [guardando, setGuardando] = useState<IdiomaApp | null>(null)
  if (!me || !owner) return null

  // De quién es el idioma que se cambia: el del cliente (asesor dentro de su cuenta) o el propio
  const perfil = viewingOther ? owner : me
  const empresa = viewingOther || rol === 'titular' ? null : owner.idioma
  const actual = viewingOther ? idiomaDe(owner.idioma) : idiomaApp()
  const sinElegir = !perfil.idioma

  const elegir = async (id: IdiomaApp) => {
    if (guardando || (id === actual && !sinElegir)) return
    setGuardando(id)
    const { error } = await supabase.from('profiles').update({ idioma: id }).eq('id', perfil.id)
    setGuardando(null)
    if (error) {
      const msg = await errorMessage(error)
      if (/idioma/.test(msg)) notify(t('Falta ejecutar supabase/idioma.sql en Supabase: el idioma solo cambia en este dispositivo.'), 'error')
      else return notify(msg, 'error')
    }
    if (viewingOther) {
      await refresh()
      return notify(t('Idioma del cliente guardado'))
    }
    // La app se vuelve a montar en el idioma nuevo: que la ventana de Configuración siga abierta aquí
    try {
      sessionStorage.setItem(REABRIR_CONFIG, 'idioma')
    } catch {
      /* almacenamiento no disponible */
    }
    if (!error) await refresh()
    setIdiomaApp(id)
  }

  return (
    <div className="space-y-6">
      <Card className="divide-y divide-line overflow-hidden">
        {IDIOMAS_APP.map((i) => {
          const sel = i.id === actual
          return (
            <button
              key={i.id}
              type="button"
              onClick={() => elegir(i.id)}
              aria-pressed={sel}
              disabled={Boolean(guardando)}
              className={cx('flex w-full items-center gap-4 px-5 py-4 text-left transition-colors', sel ? 'bg-lima/25' : 'hover:bg-paper')}
            >
              <span
                className={cx(
                  'grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold uppercase',
                  sel ? 'bg-ink text-lima' : 'bg-paper text-ink',
                )}
              >
                {i.id}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{i.nombre}</span>
                <span className="block text-sm text-muted">{i.detalle}</span>
              </span>
              {guardando === i.id ? (
                <span className="size-5 shrink-0 animate-spin rounded-full border-2 border-ink/20 border-t-ink" />
              ) : sel ? (
                <Check className="size-5 shrink-0" />
              ) : null}
            </button>
          )
        })}
      </Card>
      <p className="text-sm text-muted">
        {viewingOther
          ? t('Es el idioma en el que el cliente ve la app y recibe los correos de NomoTax. Tú lo sigues viendo en el tuyo.')
          : rol === 'titular' && !isAdvisor
            ? t('Solo cambia para ti. Las personas de tu equipo que aún no hayan elegido idioma verán la app en el de la empresa (este).')
            : sinElegir && empresa
              ? t('Ahora ves la app en el idioma de la empresa. Si eliges uno, solo cambia para ti.')
              : t('Solo cambia para ti: cada persona de la empresa elige el suyo.')}
      </p>
    </div>
  )
}
