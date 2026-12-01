import { useEffect, useRef, useState } from 'react'
import { Spinner } from './ui'
import { t } from '../lib/i18n'

/*
 * PDF dibujado página a página al ancho de la pantalla (pdf.js). Se usa en el móvil: en el iPhone
 * un PDF dentro de un iframe no respeta el ancho y se sale de la pantalla.
 * pdf.js solo se descarga la primera vez que se abre un PDF en el móvil (va en su propio archivo).
 */

let pdfjs: Promise<typeof import('pdfjs-dist')> | null = null
function cargarPdfjs() {
  // El worker lo empaqueta Vite como .js (un .mjs podría servirse con un tipo que el navegador rechaza)
  pdfjs ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?worker')]).then(([lib, Worker]) => {
    lib.GlobalWorkerOptions.workerPort = new Worker.default()
    return lib
  })
  return pdfjs
}

/** `onError`: si este navegador no puede con pdf.js (iPhone muy antiguo), el visor usa el iframe */
export default function PdfPaginas({ archivo, onError }: { archivo: Blob; onError: () => void }) {
  const caja = useRef<HTMLDivElement>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    const el = caja.current
    if (!el) return
    let vivo = true
    let destruir: (() => Promise<void>) | null = null
    el.replaceChildren()
    setCargando(true)
    ;(async () => {
      try {
        const lib = await cargarPdfjs()
        const datos = new Uint8Array(await archivo.arrayBuffer())
        if (!vivo) return
        const tarea = lib.getDocument({ data: datos })
        destruir = () => tarea.destroy()
        const pdf = await tarea.promise
        const ancho = el.clientWidth
        // Nitidez de pantalla retina, sin pasar de 2× (en el iPhone la memoria para dibujar es limitada)
        const nitidez = Math.min(window.devicePixelRatio || 1, 2)
        for (let n = 1; n <= pdf.numPages; n++) {
          if (!vivo) return
          const pagina = await pdf.getPage(n)
          const escala = ancho / pagina.getViewport({ scale: 1 }).width
          const vista = pagina.getViewport({ scale: escala * nitidez })
          const canvas = document.createElement('canvas')
          canvas.width = Math.floor(vista.width)
          canvas.height = Math.floor(vista.height)
          canvas.className = 'block w-full bg-white shadow-sm'
          canvas.setAttribute('role', 'img')
          canvas.setAttribute('aria-label', t('Página {n} de {total}', { n, total: pdf.numPages }))
          el.appendChild(canvas)
          await pagina.render({ canvas, viewport: vista }).promise
          if (n === 1 && vivo) setCargando(false)
        }
      } catch {
        if (vivo) onError()
      }
    })()
    return () => {
      vivo = false
      void destruir?.()
    }
  }, [archivo, onError])

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-2">
      {cargando && (
        <div className="grid place-items-center py-20">
          <Spinner />
        </div>
      )}
      <div ref={caja} className="flex flex-col gap-2" />
    </div>
  )
}
