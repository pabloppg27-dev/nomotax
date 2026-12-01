import { useRef, useState, type ReactNode } from 'react'
import { Camera, Upload } from 'lucide-react'
import { ACCEPT_ATTR } from '../lib/upload'
import { Button, cx, notify } from './ui'
import { t } from '../lib/i18n'

export default function UploadZone({
  onFiles,
  titulo,
  texto,
  disabled,
  compacto,
  fotoPrimero,
}: {
  onFiles: (files: File[]) => void | Promise<void>
  titulo: string
  texto?: ReactNode
  disabled?: boolean
  compacto?: boolean
  /** En el móvil, «Hacer foto» va primero y destacado (tickets de empleados) */
  fotoPrimero?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const camRef = useRef<HTMLInputElement>(null)
  const [encima, setEncima] = useState(false)

  const recibir = (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!files.length) return
    try {
      Promise.resolve(onFiles(files)).catch((e) => notify(t('No se ha podido subir: {v1}', { v1: (e as Error)?.message ?? e }), 'error'))
    } catch (e) {
      notify(t('No se ha podido subir: {v1}', { v1: (e as Error)?.message ?? e }), 'error')
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setEncima(true)
      }}
      onDragLeave={() => setEncima(false)}
      onDrop={(e) => {
        e.preventDefault()
        setEncima(false)
        if (!disabled) recibir(e.dataTransfer.files)
      }}
      className={cx(
        'rounded-2xl border-2 border-dashed text-center transition-colors',
        compacto ? 'px-4 py-5' : 'px-6 py-9',
        encima ? 'border-ink bg-lima/30' : 'border-line bg-white',
      )}
    >
      <div className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-lima">
        <Upload className="size-5" />
      </div>
      <p className="font-medium">{titulo}</p>
      {texto && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{texto}</p>}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button
          variant={fotoPrimero ? 'secondary' : 'primary'}
          disabled={disabled}
          icon={<Upload className="size-4" />}
          onClick={() => inputRef.current?.click()}
          className={fotoPrimero ? 'order-2 max-sm:w-full' : undefined}
        >
          {t('Subir archivos')}
        </Button>
        <Button
          variant={fotoPrimero ? 'primary' : 'secondary'}
          disabled={disabled}
          icon={<Camera className="size-4" />}
          onClick={() => camRef.current?.click()}
          className={fotoPrimero ? 'order-1 w-full sm:hidden' : 'sm:hidden'}
        >
          {t('Hacer foto')}
        </Button>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          recibir(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={camRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          recibir(e.target.files)
          e.target.value = ''
        }}
      />
    </div>
  )
}
