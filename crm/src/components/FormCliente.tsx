import { useState } from 'react'
import * as db from '../lib/datos'
import { useStore } from '../lib/store'
import type { Cliente } from '../lib/tipos'
import { Boton, Campo, entrada, Modal } from './ui'

/** Cliente nuevo (externo; `nombre` = lo que ya se había escrito al buscarlo) o editar uno */
export default function FormCliente({ cliente, nombre: inicial, onClose, onCreado }: { cliente?: Cliente; nombre?: string; onClose: () => void; onCreado?: (c: Cliente) => void }) {
  const { recargar } = useStore()
  const [c, setC] = useState<Partial<Cliente>>(cliente ?? { nombre: inicial })
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (x: Partial<Cliente>) => setC((v) => ({ ...v, ...x }))
  async function guardar() {
    const { nombre, tipo, pais, nif, email, telefono, notas } = c
    const datos = { nombre: nombre?.trim(), tipo, pais, nif, email, telefono, notas }
    setGuardando(true); setError(null)
    try {
      const creado = cliente ? await db.guardarCliente(cliente, datos) : await db.crearCliente(datos)
      await recargar()
      if (creado) onCreado?.(creado)
      onClose()
    } catch (e) { setError((e as Error).message ?? 'No se ha podido guardar'); setGuardando(false) }
  }
  const t = (k: keyof Cliente, etiqueta: string, ph = '') => (
    <Campo etiqueta={etiqueta}><input className={entrada} placeholder={ph} value={(c[k] as string) ?? ''} onChange={(e) => set({ [k]: e.target.value })} /></Campo>
  )
  return (
    <Modal titulo={cliente ? 'Editar cliente' : 'Nuevo cliente externo'} onClose={onClose}>
      <div className="space-y-4">
        {t('nombre', 'Nombre o razón social')}
        <div className="grid grid-cols-2 gap-4">{t('tipo', 'Tipo', 'LLC, SL, autónomo…')}{t('pais', 'País')}</div>
        <div className="grid grid-cols-2 gap-4">{t('nif', 'NIF / EIN')}{t('telefono', 'Teléfono')}</div>
        {t('email', 'Email')}
        <Campo etiqueta="Notas"><textarea rows={3} className={entrada} value={c.notas ?? ''} onChange={(e) => set({ notas: e.target.value })} /></Campo>
        {error && <p className="text-sm text-rojo">{error}</p>}
        <div className="flex justify-end border-t border-line pt-4"><Boton onClick={guardar} disabled={guardando || !c.nombre?.trim()}>Guardar</Boton></div>
      </div>
    </Modal>
  )
}
