import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import FormCliente from '../components/FormCliente'
import { Boton, entrada, Vacio } from '../components/ui'
import { buscarClientes } from '../lib/buscar'
import { useStore } from '../lib/store'

export default function Clientes() {
  const { clientes, tareas, proyectos } = useStore()
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState<'todos' | 'nomotax' | 'externo'>('todos')
  const [nuevo, setNuevo] = useState(false)
  const lista = buscarClientes(clientes.filter((c) => filtro === 'todos' || c.origen === filtro), q)

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-semibold">Clientes</h1>
        <Boton onClick={() => setNuevo(true)}><Plus size={16} /> Cliente externo</Boton>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={16} className="absolute left-3 top-3 text-muted" />
          <input className={entrada + ' pl-9'} placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex rounded-lg border border-line bg-white p-0.5 text-sm">
          {(['todos', 'nomotax', 'externo'] as const).map((f) => (
            <button key={f} onClick={() => setFiltro(f)} className={`rounded-md px-3 py-1.5 ${filtro === f ? 'bg-ink text-white' : ''}`}>
              {{ todos: 'Todos', nomotax: 'NomoTax', externo: 'Externos' }[f]}
            </button>
          ))}
        </div>
      </div>
      {lista.length === 0 ? <Vacio>No hay clientes.</Vacio> : (
        <ul className="overflow-hidden rounded-xl border border-line bg-white">
          {lista.map((c) => {
            const pend = tareas.filter((t) => t.cliente_id === c.id && !t.hecha).length
            const proy = proyectos.filter((p) => p.cliente_id === c.id && p.estado === 'activo').length
            return (
              <li key={c.id} className="border-b border-line last:border-0">
                <Link to={`/clientes/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-paper">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{c.nombre}</p>
                    <p className="truncate text-xs text-muted">{[c.tipo, c.pais, c.nif, c.email].filter(Boolean).join(' · ') || '—'}</p>
                  </div>
                  {c.origen === 'externo' && <span className="shrink-0 rounded-full bg-paper px-2 py-0.5 text-[11px] text-muted">Externo</span>}
                  <span className="shrink-0 text-right text-xs text-muted">{pend} tareas{proy ? ` · ${proy} proy.` : ''}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {nuevo && <FormCliente onClose={() => setNuevo(false)} />}
    </>
  )
}
