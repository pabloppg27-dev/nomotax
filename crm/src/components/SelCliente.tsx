import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search, UserPlus } from 'lucide-react'
import { buscarClientes } from '../lib/buscar'
import { useStore } from '../lib/store'
import type { Cliente } from '../lib/tipos'
import FormCliente from './FormCliente'
import { entrada } from './ui'

type Opcion = { tipo: 'vacio' } | { tipo: 'cliente'; c: Cliente } | { tipo: 'nuevo' }

/** Elegir cliente: se abre con un buscador (sin tildes; nombre, NIF o email) y «Nuevo cliente» siempre a mano.
 *  Al crear uno desde aquí queda elegido. `onChange` recibe también el cliente (el recién creado aún no está en el store de quien llama). */
export default function SelCliente({ value, onChange, opciones, vacio = '— Sin cliente —', crear = true, className = '' }: {
  value?: string | null
  onChange: (v: string | null, c?: Cliente) => void
  /** por defecto, todos */
  opciones?: Cliente[]
  vacio?: string
  crear?: boolean
  className?: string
}) {
  const { clientes, cliente } = useStore()
  const [abierto, setAbierto] = useState(false)
  const [q, setQ] = useState('')
  const [activa, setActiva] = useState(0)
  const [nuevo, setNuevo] = useState<string | null>(null) // nombre con el que se abre la ficha nueva
  const [pos, setPos] = useState<React.CSSProperties | null>(null)
  const caja = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const lista = useRef<HTMLUListElement>(null)

  const elegido = cliente(value)
  const encontrados = buscarClientes(opciones ?? clientes, q)
  const filas: Opcion[] = [
    ...(q.trim() ? [] : [{ tipo: 'vacio' } as const]),
    ...encontrados.map((c) => ({ tipo: 'cliente', c }) as const),
    ...(crear ? [{ tipo: 'nuevo' } as const] : []),
  ]

  // Fijo a la ventana (para que no lo corte el modal), debajo del campo o encima si no cabe; cuenta con el teclado del móvil
  useLayoutEffect(() => {
    if (!abierto) return
    const vv = window.visualViewport
    const colocar = () => {
      const r = boton.current?.getBoundingClientRect(); if (!r) return
      const { clientWidth, clientHeight } = document.documentElement
      const techo = vv?.offsetTop ?? 0
      const abajo = techo + (vv?.height ?? window.innerHeight) - r.bottom - 12
      const arriba = r.top - techo - 12
      const width = Math.min(Math.max(r.width, 280), clientWidth - 16)
      const left = Math.max(8, Math.min(r.left, clientWidth - width - 8))
      setPos(abajo >= 240 || abajo >= arriba
        ? { left, width, top: r.bottom + 4, maxHeight: Math.min(340, abajo) }
        : { left, width, bottom: clientHeight - r.top + 4, maxHeight: Math.min(340, arriba) })
    }
    colocar()
    window.addEventListener('resize', colocar)
    window.addEventListener('scroll', colocar, true)
    vv?.addEventListener('resize', colocar)
    vv?.addEventListener('scroll', colocar)
    const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false) }
    document.addEventListener('pointerdown', fuera)
    return () => {
      window.removeEventListener('resize', colocar)
      window.removeEventListener('scroll', colocar, true)
      vv?.removeEventListener('resize', colocar)
      vv?.removeEventListener('scroll', colocar)
      document.removeEventListener('pointerdown', fuera)
    }
  }, [abierto])
  useEffect(() => {
    if (abierto) lista.current?.querySelector(`[data-i="${activa}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activa, abierto])

  function abrir(texto = '') { setQ(texto); setActiva(0); setAbierto(true) }
  function cerrar() { setAbierto(false); boton.current?.focus() }
  function elegir(o?: Opcion) {
    if (!o) return
    if (o.tipo === 'nuevo') { setAbierto(false); setNuevo(q.trim()); return }
    if (o.tipo === 'vacio') onChange(null); else onChange(o.c.id, o.c)
    cerrar()
  }
  function teclas(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiva((i) => Math.min(i + 1, filas.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiva((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); elegir(filas[activa]) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar() }
    else if (e.key === 'Tab') setAbierto(false)
  }
  const propsFila = (i: number) => ({
    type: 'button' as const, tabIndex: -1, 'data-i': i,
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(), onMouseMove: () => setActiva(i), onClick: () => elegir(filas[i]),
  })
  const clase = (i: number) => `flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm ${i === activa ? 'bg-paper' : ''}`

  return (
    <div ref={caja} className={`min-w-0 ${className}`}>
      <button ref={boton} type="button" aria-haspopup="listbox" aria-expanded={abierto} onClick={() => (abierto ? cerrar() : abrir())}
        onKeyDown={(e) => {
          if (abierto) return
          if (e.key === 'ArrowDown') { e.preventDefault(); abrir() }
          else if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); abrir(e.key) }
        }}
        className={`${entrada} flex items-center gap-2 text-left ${abierto ? 'border-ink' : ''}`}>
        <span className={`min-w-0 flex-1 truncate ${elegido ? '' : 'text-muted'}`}>{elegido?.nombre ?? vacio}</span>
        <ChevronDown size={16} className="shrink-0 text-muted" />
      </button>
      {abierto && pos && (
        // preventDefault: dentro de un <label> (Campo), un clic aquí no debe volver a pulsar el botón
        <div className="fixed z-[60] flex flex-col overflow-hidden rounded-xl border border-line bg-white text-ink shadow-lg" style={pos} onClick={(e) => e.preventDefault()}>
          <div className="relative shrink-0 border-b border-line p-2">
            <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setActiva(0) }} onKeyDown={teclas} placeholder="Buscar cliente"
              aria-label="Buscar cliente" autoComplete="off" autoCorrect="off" spellCheck={false} className="w-full rounded-lg bg-paper py-2 pl-8 pr-2 outline-none" />
          </div>
          <ul ref={lista} className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
            {filas.map((o, i) => o.tipo === 'nuevo' ? null : (
              <li key={o.tipo === 'cliente' ? o.c.id : ''}>
                <button {...propsFila(i)} className={clase(i)}>
                  <span className={`min-w-0 flex-1 truncate ${o.tipo === 'vacio' ? 'text-muted' : ''}`}>{o.tipo === 'vacio' ? vacio : o.c.nombre}</span>
                  {o.tipo === 'cliente' && o.c.origen === 'externo' && <span className="shrink-0 text-xs text-muted">externo</span>}
                  {o.tipo === 'cliente' && o.c.id === value && <Check size={16} className="shrink-0" />}
                </button>
              </li>
            ))}
            {encontrados.length === 0 && <li className="px-3 py-2.5 text-sm text-muted">No hay ningún cliente así</li>}
          </ul>
          {crear && (
            <button {...propsFila(filas.length - 1)} className={`${clase(filas.length - 1)} shrink-0 border-t border-line font-medium`}>
              <UserPlus size={16} className="shrink-0" /> <span className="min-w-0 truncate">{q.trim() ? `Nuevo cliente «${q.trim()}»` : 'Nuevo cliente'}</span>
            </button>
          )}
        </div>
      )}
      {nuevo !== null && createPortal(<FormCliente nombre={nuevo} onClose={() => setNuevo(null)} onCreado={(c) => onChange(c.id, c)} />, document.body)}
    </div>
  )
}
