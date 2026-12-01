import { t } from './i18n.ts'
export const CATEGORIAS: { id: string; nombre: string }[] = [
  { id: 'compras', nombre: t('Compras y mercaderías') },
  { id: 'suministros', nombre: t('Suministros') },
  { id: 'alquiler', nombre: t('Alquiler') },
  { id: 'software', nombre: t('Software y suscripciones') },
  { id: 'material', nombre: t('Material y equipos') },
  { id: 'profesionales', nombre: t('Servicios profesionales') },
  { id: 'publicidad', nombre: t('Publicidad y marketing') },
  { id: 'viajes', nombre: t('Viajes y dietas') },
  { id: 'vehiculo', nombre: t('Vehículo y combustible') },
  { id: 'formacion', nombre: t('Formación') },
  { id: 'seguros', nombre: t('Seguros') },
  { id: 'bancos', nombre: t('Bancos y comisiones') },
  { id: 'tributos', nombre: t('Tributos y tasas') },
  { id: 'otros', nombre: t('Otros') },
]

export const nombreCategoria = (id: string) =>
  id === 'personal' ? t('Personal (nóminas)') : CATEGORIAS.find((c) => c.id === id)?.nombre ?? t('Otros')
