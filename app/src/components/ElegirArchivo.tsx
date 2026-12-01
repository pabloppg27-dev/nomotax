import { useState } from 'react'
import { FileText } from 'lucide-react'
import { cx } from './ui'
import { t } from '../lib/i18n'

const ACEPTA = 'application/pdf,image/*'

/** PDF o imagen (por tipo o, si el navegador no lo da, por extensión) */
function valido(f: File) {
  if (f.type === 'application/pdf' || f.type.startsWith('image/')) return true
  return /\.(pdf|jpe?g|png|heic|heif|webp|gif)$/i.test(f.name)
}

/** Zona para elegir un archivo (PDF o foto) pulsando o arrastrándolo encima */
export default function ElegirArchivo({
  archivo,
  texto,
  onArchivo,
  compacto,
}: {
  archivo: File | null
  /** Texto cuando aún no hay archivo elegido */
  texto: string
  onArchivo: (f: File | null) => void
  compacto?: boolean
}) {
  const [encima, setEncima] = useState(false)
  const [error, setError] = useState('')

  const tomar = (f: File | null | undefined) => {
    if (!f) return
    if (!valido(f)) return setError(t('Solo PDF o imagen'))
    setError('')
    onArchivo(f)
  }

  return (
    <>
      <label
        className={cx(
          'flex cursor-pointer items-center border border-dashed text-sm transition-colors hover:border-ink/40',
          compacto ? 'h-10 gap-2 rounded-lg px-3' : 'gap-3 rounded-xl px-4 py-3',
          encima ? 'border-ink bg-lima/30' : 'border-line',
        )}
        onDragOver={(e) => {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          if (!encima) setEncima(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setEncima(false)
          tomar(e.dataTransfer.files?.[0])
        }}
      >
        <FileText className={cx('shrink-0 text-muted', compacto ? 'size-4' : 'size-5')} />
        <span className="min-w-0 flex-1 truncate">{encima ? t('Suelta el archivo aquí') : archivo ? archivo.name : texto}</span>
        <input
          type="file"
          accept={ACEPTA}
          className="hidden"
          onChange={(e) => {
            tomar(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      {error && <p className="mt-1 text-xs text-rojo">{error}</p>}
    </>
  )
}
