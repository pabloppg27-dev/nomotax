/**
 * Visor de documentos dentro de la app. Todos los documentos se abren aquí: el archivo se descarga
 * desde la app y se enseña sin salir de ella, así el cliente nunca ve la dirección del almacenamiento
 * (antes se abría una pestaña con el enlace de Supabase).
 */
export type TipoDocumento = 'pdf' | 'imagen' | 'otro'
export type DocumentoVisor = {
  nombre: string
  tipo: TipoDocumento
  /** null mientras se descarga */
  archivo: File | null
  /** Dirección local (blob:) del archivo, para el visor y el botón «Descargar» */
  url: string | null
  error: boolean
}

let actual: DocumentoVisor | null = null
let turno = 0
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((o) => o())

export function tipoDocumento(nombre: string): TipoDocumento {
  const ext = nombre.split('?')[0].split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'pdf') return 'pdf'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'svg'].includes(ext)) return 'imagen'
  return 'otro'
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  svg: 'image/svg+xml',
  csv: 'text/csv',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

function liberar() {
  if (actual?.url) URL.revokeObjectURL(actual.url)
}

/** Abre el visor ya (con «Cargando») y enseña el archivo cuando `cargar` lo trae */
export function verDocumento(nombre: string, tipo: TipoDocumento, cargar: () => Promise<Blob | null>) {
  liberar()
  const mio = ++turno
  actual = { nombre, tipo, archivo: null, url: null, error: false }
  avisar()
  cargar()
    .catch(() => null)
    .then((blob) => {
      if (mio !== turno) return // se cerró o se abrió otro mientras se descargaba
      if (!blob) {
        actual = { nombre, tipo, archivo: null, url: null, error: true }
      } else {
        const ext = nombre.split('.').pop()?.toLowerCase() ?? ''
        const archivo = new File([blob], nombre, { type: MIME[ext] || blob.type || 'application/octet-stream' })
        actual = { nombre, tipo, archivo, url: URL.createObjectURL(archivo), error: false }
      }
      avisar()
    })
}

export function cerrarVisor() {
  turno++
  liberar()
  actual = null
  avisar()
}

export const visor = {
  suscribir(cb: () => void) {
    oyentes.add(cb)
    return () => {
      oyentes.delete(cb)
    }
  },
  leer: () => actual,
}
