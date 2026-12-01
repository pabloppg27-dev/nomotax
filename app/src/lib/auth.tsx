import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Miembro, Permiso, Profile, RolEnCuenta } from './types'
import { puedeRol } from './permisos'
import { t as tr } from './i18n.ts'

const OWNER_KEY = 'nt-cuenta-activa'

/** Empresa a la que alguien tiene acceso como miembro (admin, socio, comercial o empleado) */
export interface Acceso extends Miembro {
  empresa: Pick<Profile, 'id' | 'nombre' | 'email'> & { nombre_comercial?: string | null }
}

/** Otra cuenta del mismo titular (supabase/cuentas-titular.sql): su SL, su actividad de autónomo… Entra con su email y es titular */
export type CuentaPropia = Pick<Profile, 'id' | 'nombre' | 'email' | 'nif'> & { nombre_comercial?: string | null }

interface AuthState {
  session: Session | null
  loading: boolean
  /** Perfil de quien ha iniciado sesión */
  me: Profile | null
  isAdvisor: boolean
  /** Cuenta que se está viendo (la propia, la de un cliente si eres asesor, o una empresa de la que eres miembro) */
  owner: Profile | null
  ownerId: string | null
  /** El asesor está viendo la cuenta de un cliente */
  viewingOther: boolean
  /** Empresas en las que eres miembro */
  accesos: Acceso[]
  /** Tus otras cuentas (vinculadas a ti como titular): autónomo + SL, varias SL… */
  propias: CuentaPropia[]
  /** Tu acceso en la empresa que estás viendo (si entras como miembro) */
  miembro: Acceso | null
  /** Qué eres en la empresa que estás viendo */
  rol: RolEnCuenta | null
  /** ¿Puedes usar ese módulo en la empresa que estás viendo? */
  puede: (p: Permiso) => boolean
  /** Usuario «member» al que ya no le queda ninguna empresa */
  sinAcceso: boolean
  /** El trabajador cuya vista se está enseñando («Ver lo que ve X»): en la cuenta demo, o el asesor en cualquier empresa */
  viendoComo: VerComo | null
  /** «Ver lo que ve X» en una empresa real (asesor): solo mirar, no se guarda nada en su nombre */
  soloMirar: boolean
  /** Entrar o salir de la vista de un trabajador (en una cuenta demo o siendo asesor) */
  verComoTrabajador: (t: VerComo | null) => void
  /** Comercial: solo ve las facturas, presupuestos y clientes que ha hecho él (id de su usuario); null = todo */
  soloDe: string | null
  setOwner: (id: string | null) => Promise<void>
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

async function loadProfile(id: string): Promise<Profile | null> {
  const { data } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle()
  return (data as Profile) ?? null
}

/** Accesos activos del usuario. Si la tabla aún no existe (falta supabase/usuarios.sql), ninguno. */
async function loadAccesos(userId: string): Promise<Acceso[]> {
  const { data, error } = await supabase.from('miembros').select('*').eq('user_id', userId).eq('activo', true)
  if (error || !data?.length) return []
  const ids = (data as Miembro[]).map((m) => m.cuenta_id)
  const { data: empresas } = await supabase.from('profiles').select('id, nombre, nombre_comercial, email').in('id', ids)
  const porId = new Map(((empresas as Acceso['empresa'][]) ?? []).map((e) => [e.id, e]))
  return (data as Miembro[])
    .map((m) => ({ ...m, empresa: porId.get(m.cuenta_id) ?? { id: m.cuenta_id, nombre: null, email: null } }))
    .sort((a, b) => (a.empresa.nombre ?? '').localeCompare(b.empresa.nombre ?? ''))
}

/** Cuentas vinculadas de las que eres titular. Si aún no existe la columna (falta cuentas-titular.sql), ninguna. */
async function loadPropias(userId: string): Promise<CuentaPropia[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, nombre, nombre_comercial, email, nif')
    .eq('titular_id', userId)
    .order('nombre')
  if (error || !data) return []
  return data as CuentaPropia[]
}

function readStoredOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY)
  } catch {
    return null
  }
}

function storeOwner(id: string | null) {
  try {
    if (id) localStorage.setItem(OWNER_KEY, id)
    else localStorage.removeItem(OWNER_KEY)
  } catch {
    /* almacenamiento no disponible */
  }
}

/** Vista previa de un rol, solo con el servidor de desarrollo (en producción no existe) */
export function verComoDev(): RolEnCuenta | null {
  if (!import.meta.env.DEV) return null
  try {
    const q = new URLSearchParams(location.search).get('verComo')
    if (q) sessionStorage.setItem('nt-ver-como', q)
    const v = sessionStorage.getItem('nt-ver-como')
    return v && ['titular', 'admin', 'socio', 'comercial', 'empleado'].includes(v) ? (v as RolEnCuenta) : null
  } catch {
    return null
  }
}

export function verFichaDev(): boolean {
  if (!import.meta.env.DEV) return false
  try {
    const q = new URLSearchParams(location.search).get('ficha')
    if (q) sessionStorage.setItem('nt-ver-ficha', q)
    const v = sessionStorage.getItem('nt-ver-ficha')
    return v === '1' || /^[0-9a-f-]{36}$/.test(v ?? '')
  } catch {
    return false
  }
}

const VER_COMO_KEY = 'nt-ver-trabajador'

/** Lo que sale si el asesor intenta hacer algo mientras ve lo que ve un trabajador */
export const AVISO_SOLO_MIRAR = tr('Estás viendo lo que ve el trabajador: desde aquí no se guarda nada.')

/** Trabajador cuya vista se enseña, con el rol con el que entraría (empleado o comercial).
 *  cuenta: la empresa en la que se pidió (al cambiar de empresa deja de valer); fichaje: si la empresa se lo tiene activado */
export type VerComo = { id: string; nombre: string; rol: 'empleado' | 'comercial'; userId?: string | null; cuenta?: string | null; fichaje?: boolean }

function leerVerComo(): VerComo | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(VER_COMO_KEY) ?? 'null')
    return v && typeof v.id === 'string'
      ? {
          id: v.id,
          nombre: String(v.nombre ?? ''),
          rol: v.rol === 'comercial' ? 'comercial' : 'empleado',
          userId: typeof v.userId === 'string' ? v.userId : null,
          cuenta: typeof v.cuenta === 'string' ? v.cuenta : null,
          fichaje: v.fichaje !== false,
        }
      : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [verComo, setVerComo] = useState(leerVerComo)
  const verComoTrabajador = useCallback((t: VerComo | null) => {
    try {
      if (t) sessionStorage.setItem(VER_COMO_KEY, JSON.stringify(t))
      else sessionStorage.removeItem(VER_COMO_KEY)
    } catch {
      /* almacenamiento no disponible */
    }
    setVerComo(t)
  }, [])
  const [me, setMe] = useState<Profile | null>(null)
  const [other, setOther] = useState<Profile | null>(null)
  const [accesos, setAccesos] = useState<Acceso[]>([])
  const [propias, setPropias] = useState<CuentaPropia[]>([])
  const [loading, setLoading] = useState(true)

  const hydrate = useCallback(async (s: Session | null) => {
    setSession(s)
    if (!s) {
      setMe(null)
      setOther(null)
      setAccesos([])
      setPropias([])
      setLoading(false)
      return
    }
    const profile = await loadProfile(s.user.id)
    setMe(profile)
    const lista = profile && profile.role !== 'advisor' ? await loadAccesos(profile.id) : []
    const mias = profile?.role === 'client' ? await loadPropias(profile.id) : []
    setAccesos(lista)
    setPropias(mias)
    const stored = readStoredOwner()
    if (profile?.role === 'advisor' && stored && stored !== profile.id) {
      setOther(await loadProfile(stored))
    } else if (stored && (lista.some((a) => a.cuenta_id === stored) || mias.some((c) => c.id === stored))) {
      setOther(await loadProfile(stored))
    } else if (profile?.role === 'member' && lista.length) {
      // Quien no tiene empresa propia entra directamente en la primera a la que tiene acceso
      storeOwner(lista[0].cuenta_id)
      setOther(await loadProfile(lista[0].cuenta_id))
    } else {
      setOther(null)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => hydrate(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Fuera del callback para no bloquear el cliente de auth
        setTimeout(() => hydrate(s), 0)
      } else if (event === 'TOKEN_REFRESHED') {
        setSession(s)
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [hydrate])

  const setOwner = useCallback(
    async (id: string | null) => {
      if (!me) return
      // Al cambiar de empresa (o salir al panel) se deja de ver lo que ve un trabajador
      if (id !== other?.id) verComoTrabajador(null)
      const propia = !id || id === me.id
      if (propia) {
        // Un «member» no tiene empresa propia: se queda en la primera a la que tiene acceso
        if (me.role === 'member' && accesos.length) {
          storeOwner(accesos[0].cuenta_id)
          setOther(await loadProfile(accesos[0].cuenta_id))
          return
        }
        storeOwner(null)
        setOther(null)
        return
      }
      if (me.role !== 'advisor' && !accesos.some((a) => a.cuenta_id === id) && !propias.some((c) => c.id === id)) return
      storeOwner(id)
      setOther(await loadProfile(id))
    },
    [me, accesos, propias, other, verComoTrabajador],
  )

  const refresh = useCallback(async () => {
    if (!session) return
    const profile = await loadProfile(session.user.id)
    setMe(profile)
    if (profile && profile.role !== 'advisor') setAccesos(await loadAccesos(profile.id))
    if (profile?.role === 'client') setPropias(await loadPropias(profile.id))
    if (other) setOther(await loadProfile(other.id))
  }, [session, other])

  const signOut = useCallback(async () => {
    storeOwner(null)
    // Solo este dispositivo: no cerrar la sesión del móvil o de otras pestañas
    await supabase.auth.signOut({ scope: 'local' })
  }, [])

  const value = useMemo<AuthState>(() => {
    const owner = other ?? me
    const isAdvisor = me?.role === 'advisor'
    // Una cuenta vinculada tuya: eres su titular, como en la tuya (aunque además tengas un acceso de miembro)
    const esPropia = Boolean(other && !isAdvisor && propias.some((c) => c.id === other.id))
    let miembro = other && !isAdvisor && !esPropia ? accesos.find((a) => a.cuenta_id === other.id) ?? null : null
    let rol: RolEnCuenta | null = null
    if (owner && me) {
      if (owner.id === me.id) rol = me.role === 'member' ? null : 'titular'
      else if (esPropia) rol = 'titular'
      else if (isAdvisor) rol = 'asesor'
      else rol = miembro?.rol ?? null
    }
    // Solo en local (npm run dev): http://localhost:5173/?verComo=empleado | comercial | socio | admin | titular  (+ &ficha=1: además es trabajador)
    // «Ver lo que ve X»: lo que ve un trabajador con su rol (empleado: su espacio; comercial: ventas y su espacio), sin entrar con su usuario.
    // En la cuenta demo (para enseñarlo) o el asesor en cualquier empresa (para revisar que tiene bien sus nóminas, documentos…)
    const deEstaCuenta = verComo && (verComo.cuenta ? verComo.cuenta === owner?.id : owner?.es_demo)
    const viendoComo = owner && rol && deEstaCuenta && (owner.es_demo || (isAdvisor && other)) ? verComo : null
    if (viendoComo && owner) {
      rol = viendoComo.rol
      miembro = {
        id: 'demo', cuenta_id: owner.id, user_id: me?.id ?? '', email: '', nombre: viendoComo.nombre, rol: viendoComo.rol,
        permisos: {}, trabajador_id: viendoComo.id, fichaje: viendoComo.fichaje !== false, activo: true, invitado_por: null, created_at: '', updated_at: '',
        empresa: { id: owner.id, nombre: owner.nombre, email: owner.email, nombre_comercial: owner.nombre_comercial },
      }
    }
    const simulado = viendoComo ? null : verComoDev()
    if (simulado && rol) {
      rol = simulado
      // &ficha=1 simula que además tiene ficha de trabajador (comercial o admin que también es trabajador)
      // &ficha=<id del trabajador>: ver la ficha real de ese trabajador como lo vería él
      if (verFichaDev()) {
        const f = sessionStorage.getItem('nt-ver-ficha')
        miembro = { ...(miembro ?? {}), trabajador_id: f && f !== '1' ? f : 'demo' } as unknown as Acceso
      }
    }
    return {
      session,
      loading,
      me,
      isAdvisor,
      owner,
      ownerId: owner?.id ?? null,
      viewingOther: isAdvisor && Boolean(other),
      accesos,
      propias,
      miembro,
      rol,
      puede: (p: Permiso) => puedeRol(rol, miembro?.permisos, p),
      sinAcceso: me?.role === 'member' && !other,
      viendoComo,
      soloMirar: Boolean(viendoComo && !owner?.es_demo),
      verComoTrabajador,
      // En la vista demo, el usuario del trabajador; si no se sabe, ninguno (no enseñar lo de todo el equipo)
      soloDe: rol === 'comercial' ? (viendoComo ? viendoComo.userId || '00000000-0000-0000-0000-000000000000' : me?.id ?? null) : null,
      setOwner,
      refresh,
      signOut,
    }
  }, [session, loading, me, other, accesos, propias, verComo, verComoTrabajador, setOwner, refresh, signOut])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth fuera de AuthProvider')
  return ctx
}
