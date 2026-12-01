/**
 * Idioma de la app (español o inglés). Cada usuario lo elige en Configuración → «Idioma» (profiles.idioma);
 * si no lo ha elegido, el de la empresa en la que está y, si tampoco, español.
 *
 * Los textos se escriben en español y se envuelven en t(): t('Facturas'). En inglés se busca la frase
 * en el diccionario EN (src/lib/en.ts); si no está, sale en español (nunca se rompe).
 * Con variables: t('Ahora estás en {empresa}', { empresa }).
 * Faltan traducciones: node scripts/i18n-faltan.mjs
 *
 * El idioma se fija al cargar la página (el último de este dispositivo). Si cambia (lo elige el usuario o su perfil
 * dice otro), se guarda y se recarga la página: así t() vale en cualquier sitio, también en constantes de módulo.
 */
import { useSyncExternalStore } from 'react'
import { EN } from './en.ts'
import { setIdiomaFormato } from './format.ts'

export type IdiomaApp = 'es' | 'en'

export const IDIOMAS_APP: { id: IdiomaApp; nombre: string; detalle: string }[] = [
  { id: 'es', nombre: 'Español', detalle: 'La app, los avisos y los correos de NomoTax en español' },
  { id: 'en', nombre: 'English', detalle: 'The app, notifications and NomoTax emails in English' },
]

const CLAVE = 'nt-idioma'

const esIdioma = (v: unknown): v is IdiomaApp => v === 'es' || v === 'en'

/** Antes de entrar: el último elegido en este dispositivo; si no, el del navegador (español, catalán, gallego o euskera → español) */
function inicial(): IdiomaApp {
  // Fuera del navegador (pruebas con node): español
  if (typeof window === 'undefined') return 'es'
  try {
    const v = localStorage.getItem(CLAVE)
    if (esIdioma(v)) return v
  } catch {
    /* almacenamiento no disponible */
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'es'
  return /^(es|ca|gl|eu)\b/.test(nav) ? 'es' : 'en'
}

let actual: IdiomaApp = inicial()
const oyentes = new Set<() => void>()
if (typeof document !== 'undefined') document.documentElement.lang = actual
setIdiomaFormato(actual)

export const idiomaApp = (): IdiomaApp => actual

/** Idioma en formato del navegador, para fechas: es-ES / en-GB */
export const localeApp = (): string => (actual === 'en' ? 'en-GB' : 'es-ES')

/** Cambia el idioma: lo guarda en este dispositivo y recarga la página para que todo salga en el nuevo */
export function setIdiomaApp(i: IdiomaApp) {
  if (!esIdioma(i) || i === actual) return
  try {
    localStorage.setItem(CLAVE, i)
  } catch {
    /* almacenamiento no disponible: se cambia sin recargar (lo de las constantes queda en el anterior) */
    actual = i
    setIdiomaFormato(i)
    document.documentElement.lang = i
    oyentes.forEach((f) => f())
    return
  }
  location.reload()
}

export function useIdiomaApp(): IdiomaApp {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f)
      return () => oyentes.delete(f)
    },
    () => actual,
  )
}

/** El idioma que toca: el elegido por el usuario; si no, el de la empresa; si no, español */
export function idiomaDe(propio?: string | null, empresa?: string | null): IdiomaApp {
  if (esIdioma(propio)) return propio
  if (esIdioma(empresa)) return empresa
  return 'es'
}

const avisados = new Set<string>()

/** Texto en el idioma de la app. `es` es la frase en español (y la clave del diccionario) */
export function t(es: string, vars?: Record<string, string | number | null | undefined>): string {
  let s = es
  if (actual === 'en') {
    const en = EN[es]
    if (en !== undefined) s = en
    else if (import.meta.env?.DEV && !avisados.has(es)) {
      avisados.add(es)
      console.warn(`[i18n] Falta en inglés: ${JSON.stringify(es)}`)
    }
  }
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? '') : m))
  return s
}
