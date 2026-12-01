/** Secciones de la ventana de Configuración (menú a la izquierda, contenido a la derecha). Se irán añadiendo más. */
import { CreditCard, FileText, Landmark, Languages, Mail, PieChart, Receipt, UserRound, UsersRound, type LucideIcon } from 'lucide-react'
import { t } from './i18n'
import type { Permiso, RolEnCuenta } from './types'

export type IdSeccion = 'perfil' | 'idioma' | 'bancos' | 'correo' | 'plantillas' | 'plan' | 'facturacion' | 'usuarios' | 'socio'

/** Bloques del menú izquierdo, en este orden (en pantalla, con t()) */
export const GRUPOS_CONFIG = ['Tu cuenta', 'Equipo', 'Comunicación', 'Suscripción'] as const
export type GrupoConfig = (typeof GRUPOS_CONFIG)[number]

export interface SeccionConfig {
  id: IdSeccion
  to: string
  icon: LucideIcon
  /** Bloque del menú izquierdo de la ventana */
  grupo: GrupoConfig
  /** null = la ve todo el mundo */
  permiso: Permiso | null
  label: (o: { viewingOther: boolean; rol: RolEnCuenta | null; puede: (p: Permiso) => boolean }) => string
  detalle: (o: { viewingOther: boolean; rol: RolEnCuenta | null; puede: (p: Permiso) => boolean }) => string
}

const esMiembroSinEmpresa = (rol: RolEnCuenta | null, puede: (p: Permiso) => boolean) =>
  rol !== null && rol !== 'titular' && rol !== 'asesor' && !puede('empresa')

export const SECCIONES_CONFIG: SeccionConfig[] = [
  {
    id: 'perfil',
    // La dirección de siempre: la usan los correos de bienvenida y el de «He olvidado la contraseña»
    to: '/perfil',
    icon: UserRound,
    grupo: 'Tu cuenta',
    permiso: null,
    label: ({ viewingOther, rol, puede }) => (viewingOther ? t('Perfil del cliente') : esMiembroSinEmpresa(rol, puede) ? t('Mi perfil') : t('Perfil')),
    detalle: ({ rol, puede }) =>
      esMiembroSinEmpresa(rol, puede) ? t('Tu nombre, tu email, tu contraseña y tus accesos') : t('Datos fiscales, logo, facturación, email y contraseña'),
  },
  {
    id: 'idioma',
    to: '/configuracion/idioma',
    icon: Languages,
    grupo: 'Tu cuenta',
    permiso: null,
    label: ({ viewingOther }) => (viewingOther ? t('Idioma del cliente') : t('Idioma')),
    detalle: ({ viewingOther }) =>
      viewingOther ? t('En qué idioma ve la app y recibe los correos de NomoTax') : t('La app y los correos de NomoTax en español o en inglés'),
  },
  {
    id: 'bancos',
    to: '/configuracion/bancos',
    icon: Landmark,
    grupo: 'Tu cuenta',
    permiso: 'empresa',
    label: () => t('Cuentas bancarias'),
    detalle: () => t('Tus cuentas en euros, dólares, libras… para cobrar las facturas'),
  },
  {
    id: 'usuarios',
    to: '/configuracion/usuarios',
    icon: UsersRound,
    grupo: 'Equipo',
    permiso: 'usuarios',
    label: () => t('Usuarios'),
    detalle: () => t('Quién entra en la cuenta y qué ve cada uno'),
  },
  {
    id: 'socio',
    to: '/configuracion/socio',
    icon: PieChart,
    grupo: 'Equipo',
    permiso: 'socio',
    label: () => t('Vista de socio'),
    detalle: () => t('Así ven tus socios la empresa'),
  },
  {
    id: 'correo',
    to: '/configuracion/correo',
    icon: Mail,
    grupo: 'Comunicación',
    permiso: 'empresa',
    label: () => t('Correo'),
    detalle: () => t('Conecta el correo de tu dominio para enviar facturas, accesos, nóminas y presupuestos desde él'),
  },
  {
    id: 'plantillas',
    to: '/configuracion/plantillas',
    icon: FileText,
    grupo: 'Comunicación',
    permiso: 'empresa',
    label: () => t('Plantillas'),
    detalle: () => t('El texto de los correos: facturas, accesos, nóminas y presupuestos'),
  },
  {
    id: 'plan',
    to: '/configuracion/plan',
    icon: CreditCard,
    grupo: 'Suscripción',
    permiso: 'empresa',
    label: () => t('Plan'),
    detalle: ({ viewingOther }) => (viewingOther ? t('Plan del cliente, cobro y todos los planes') : t('Tu plan de NomoTax y todos los planes')),
  },
  {
    id: 'facturacion',
    to: '/configuracion/facturacion',
    icon: Receipt,
    grupo: 'Suscripción',
    permiso: 'empresa',
    label: () => t('Facturación'),
    detalle: ({ viewingOther }) =>
      viewingOther ? t('Las facturas de NomoTax a este cliente y a qué email le llegan') : t('Las facturas de NomoTax y a qué email te llegan'),
  },
]

/** Las secciones que puede ver cada uno (el socio ya tiene su vista como página principal) */
export function seccionesVisibles(rol: RolEnCuenta | null, puede: (p: Permiso) => boolean): SeccionConfig[] {
  return SECCIONES_CONFIG.filter((s) => (s.permiso === null || puede(s.permiso)) && !(s.id === 'socio' && rol === 'socio'))
}
