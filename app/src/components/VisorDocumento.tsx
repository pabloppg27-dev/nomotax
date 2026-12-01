import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Download, FileText, Share, X } from 'lucide-react'
import { cerrarVisor, visor, type DocumentoVisor } from '../lib/visor'
import { usePermitirZoom } from '../lib/zoom'
import { Spinner } from './ui'
import { t } from '../lib/i18n'

const PdfPaginas = lazy(() => import('./PdfPaginas'))

/** Móvil o tableta: el PDF se dibuja al ancho de la pantalla y se ofrece «Compartir» (Guardar en Archivos, WhatsApp…) */
const esMovil = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px), (pointer: coarse)').matches

function puedeCompartir(archivo: File | null) {
  try {
    return Boolean(archivo && navigator.canShare?.({ files: [archivo] }))
  } catch {
    return false
  }
}

/** Documento a pantalla completa dentro de la app, con «Cerrar» siempre a la vista (también Esc). */
export function VisorHost() {
  const doc = useSyncExternalStore(visor.suscribir, visor.leer)
  // En el resto de la app el zoom con los dedos está bloqueado; aquí sí se puede ampliar el documento
  usePermitirZoom(Boolean(doc))

  useEffect(() => {
    if (!doc) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cerrarVisor()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [doc])

  if (!doc) return null
  const movil = esMovil()
  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink/60 backdrop-blur-[2px] sm:p-4" onClick={cerrarVisor}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={doc.nombre}
        className="relative mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-1 border-b border-line py-2 pl-4 pr-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:gap-2 sm:pl-5">
          <FileText className="size-4 shrink-0 text-muted" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{doc.nombre}</h2>
          <BotonGuardar doc={doc} movil={movil} />
          <button
            onClick={cerrarVisor}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-medium text-white hover:bg-ink/85"
            aria-label={t('Cerrar')}
          >
            <X className="size-5" /> {t('Cerrar')}
          </button>
        </div>
        <div className="min-h-0 flex-1 bg-paper">
          <Contenido doc={doc} movil={movil} />
        </div>
      </div>
    </div>,
    document.body,
  )
}

function Contenido({ doc, movil }: { doc: DocumentoVisor; movil: boolean }) {
  const [sinPdfjs, setSinPdfjs] = useState(false)
  const fallo = useCallback(() => setSinPdfjs(true), [])
  useEffect(() => setSinPdfjs(false), [doc.archivo])

  if (doc.error) {
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <p className="text-sm text-muted">{t('No se ha podido abrir el documento. Inténtalo de nuevo en unos segundos.')}</p>
      </div>
    )
  }
  if (!doc.archivo || !doc.url) {
    return (
      <div className="grid h-full place-items-center">
        <Spinner />
      </div>
    )
  }
  if (doc.tipo === 'pdf') {
    if (movil && !sinPdfjs) {
      return (
        <Suspense
          fallback={
            <div className="grid h-full place-items-center">
              <Spinner />
            </div>
          }
        >
          <PdfPaginas archivo={doc.archivo} onError={fallo} />
        </Suspense>
      )
    }
    return <iframe src={doc.url} title={doc.nombre} className="block h-full w-full" />
  }
  if (doc.tipo === 'imagen') {
    return <img src={doc.url} alt={doc.nombre} className="h-full w-full object-contain p-2" />
  }
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div>
        <p className="mb-4 text-sm text-muted">{t('Este tipo de archivo no se puede ver aquí.')}</p>
        <BotonGuardar doc={doc} movil={esMovil()} grande />
      </div>
    </div>
  )
}

/**
 * En el móvil, «Compartir» abre la hoja del sistema (Guardar en Archivos, imprimir, WhatsApp, Mail…);
 * en el ordenador, o si el móvil no deja compartir archivos, «Descargar» con el nombre del documento.
 */
function BotonGuardar({ doc, movil, grande = false }: { doc: DocumentoVisor; movil: boolean; grande?: boolean }) {
  if (!doc.archivo || !doc.url) return null
  const estilo = grande
    ? 'inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-white'
    : 'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm text-muted hover:bg-paper hover:text-ink'
  if (movil && puedeCompartir(doc.archivo)) {
    const archivo = doc.archivo
    const compartir = () => navigator.share({ files: [archivo], title: doc.nombre }).catch(() => {}) // cancelar no es un error
    return (
      <button onClick={compartir} className={estilo} aria-label={t('Compartir')}>
        <Share className="size-4" /> <span className={grande ? '' : 'max-sm:sr-only'}>{t('Compartir')}</span>
      </button>
    )
  }
  return (
    <a href={doc.url} download={doc.nombre} className={estilo} aria-label={t('Descargar')}>
      <Download className="size-4" /> <span className={grande ? '' : 'max-sm:sr-only'}>{t('Descargar')}</span>
    </a>
  )
}
