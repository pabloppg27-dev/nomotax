import type { Cliente } from './tipos'

/** Sin tildes ni mayúsculas */
const n = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Busca por nombre, NIF o email. Con dos letras basta: primero los que empiezan así, luego los que tienen una palabra que empieza así. */
export function buscarClientes(lista: Cliente[], q: string): Cliente[] {
  const b = n(q).trim()
  if (!b) return lista
  const palabras = b.split(/\s+/)
  const orden = (c: Cliente) => { const x = n(c.nombre); return x.startsWith(b) ? 0 : x.split(/[^\p{L}\p{N}]+/u).some((p) => p.startsWith(palabras[0])) ? 1 : x.includes(b) ? 2 : 3 }
  return lista.filter((c) => { const x = n(`${c.nombre} ${c.nif ?? ''} ${c.email ?? ''}`); return palabras.every((p) => x.includes(p)) })
    .sort((a, z) => orden(a) - orden(z))
}
