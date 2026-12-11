import { useAuth } from './auth'
import { TARJETAS_ACTIVAS, TARJETAS_PARA_CLIENTES } from './config'
import { usarCuentaDemo } from './tarjetas'

/**
 * ¿Se enseña algo de tarjetas en la empresa que se está viendo? Es el único interruptor: menú,
 * rutas /tarjetas y /mi-tarjeta, botón «Tarjeta» y permiso «Tarjetas» en Usuarios.
 * Sin aprobar (web publicada): ninguna empresa de cliente lo ve, solo el asesor en su propia cuenta.
 * En local (npm run dev) o con VITE_TARJETAS_CLIENTES=1, todas. (Gestionarlas pide además el permiso «tarjetas».)
 * Excepción: la cuenta demo «NomoTax Demo, S.L.» (es_demo) las ve siempre, simuladas (sin Stripe), para enseñarlas.
 */
export function useTarjetasDisponibles(): boolean {
  const { isAdvisor, viewingOther, owner } = useAuth()
  const demo = Boolean(owner?.es_demo)
  usarCuentaDemo(demo)
  return TARJETAS_ACTIVAS && (TARJETAS_PARA_CLIENTES || demo || (isAdvisor && !viewingOther))
}
