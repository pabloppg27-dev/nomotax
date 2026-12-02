import { useAuth } from './auth'
import { TARJETAS_ACTIVAS, TARJETAS_PARA_CLIENTES } from './config'

/**
 * ¿Se enseña algo de tarjetas en la empresa que se está viendo? Es el único interruptor: menú,
 * rutas /tarjetas y /mi-tarjeta, botón «Tarjeta» y permiso «Tarjetas» en Usuarios.
 * Sin aprobar (web publicada): ninguna empresa de cliente lo ve, solo el asesor en su propia cuenta.
 * En local (npm run dev) o con VITE_TARJETAS_CLIENTES=1, todas. (Gestionarlas pide además el permiso «tarjetas».)
 */
export function useTarjetasDisponibles(): boolean {
  const { isAdvisor, viewingOther } = useAuth()
  return TARJETAS_ACTIVAS && (TARJETAS_PARA_CLIENTES || (isAdvisor && !viewingOther))
}
