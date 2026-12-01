/**
 * Configuración → Correo: la empresa conecta el servidor SMTP de su dominio (Google Workspace, Microsoft 365,
 * su hosting…) y TODOS sus correos (facturas, accesos, nóminas, presupuestos) salen desde su propio email.
 * Si no lo conecta, salen desde info@nomotax.io con su nombre. Aquí también: a dónde llegan las respuestas.
 * La contraseña la cifra y la guarda la función smtp-config; esta pantalla nunca la vuelve a ver.
 */
import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Plug, Power, Save, Trash2, TriangleAlert } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { errorMessage, invocar, supabase } from '../lib/supabase'
import { PROVEEDORES_SMTP, proveedorSmtp } from '../lib/smtp'
import { Badge, Button, Card, Field, Input, Select, confirmar, notify } from './ui'
import { REMITENTE_FACTURAS, nombreEmpresa, useSmtpEmpresa } from './CorreoComun'
import { localeApp, t } from '../lib/i18n'

const fechaHora = (iso: string) => new Date(iso).toLocaleString(localeApp(), { dateStyle: 'short', timeStyle: 'short' })
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function CorreoEnvio() {
  const { owner, refresh } = useAuth()
  const { config, cargando, sinTabla, recargar } = useSmtpEmpresa()

  // ---- Formulario del servidor
  const [proveedor, setProveedor] = useState('otro')
  const [host, setHost] = useState('')
  const [puerto, setPuerto] = useState(465)
  const [seguridad, setSeguridad] = useState<'ssl' | 'starttls'>('ssl')
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [remitente, setRemitente] = useState('')
  const [nombre, setNombre] = useState('')
  const [trabajando, setTrabajando] = useState<'guardar' | 'probar' | 'desactivar' | 'borrar' | null>(null)

  // ---- Respuestas y copia (van en el perfil)
  const [respuesta, setRespuesta] = useState('')
  const [copia, setCopia] = useState(false)
  const [guardandoResp, setGuardandoResp] = useState(false)

  useEffect(() => {
    if (!config) return
    setProveedor(config.proveedor)
    setHost(config.host)
    setPuerto(config.puerto)
    setSeguridad(config.seguridad)
    setUsuario(config.usuario)
    setRemitente(config.remitente_email)
    setNombre(config.remitente_nombre ?? '')
    setPassword('')
  }, [config])

  const respInicial = owner?.email_respuesta ?? ''
  const copiaInicial = Boolean(owner?.correo_copia)
  useEffect(() => {
    setRespuesta(respInicial)
    setCopia(copiaInicial)
  }, [respInicial, copiaInicial])

  const prov = proveedorSmtp(proveedor)
  const empresa = nombreEmpresa(owner)
  const cuenta = owner?.id

  const elegirProveedor = (id: string) => {
    const p = proveedorSmtp(id)
    setProveedor(id)
    if (id !== 'otro') {
      setHost(p.host)
      setPuerto(p.puerto)
      setSeguridad(p.seguridad)
    }
  }

  const cambiado = useMemo(() => {
    if (!config) return Boolean(host || usuario || remitente || password)
    return (
      proveedor !== config.proveedor ||
      host.trim().toLowerCase() !== config.host ||
      puerto !== config.puerto ||
      seguridad !== config.seguridad ||
      usuario.trim() !== config.usuario ||
      remitente.trim().toLowerCase() !== config.remitente_email ||
      nombre.trim() !== (config.remitente_nombre ?? '') ||
      password !== ''
    )
  }, [config, proveedor, host, puerto, seguridad, usuario, remitente, nombre, password])

  const llamar = async (accion: 'guardar' | 'probar' | 'desactivar' | 'borrar') => {
    if (!cuenta) return
    if (accion === 'guardar') {
      if (!host.trim()) return notify(t('Falta el servidor de correo'), 'error')
      if (!EMAIL.test(remitente.trim())) return notify(t('Pon el email desde el que se enviará (por ejemplo, facturas@tuempresa.com)'), 'error')
      if (!usuario.trim()) return notify(t('Falta el usuario'), 'error')
      if (!password && !config) return notify(t('Falta la contraseña'), 'error')
    }
    setTrabajando(accion)
    try {
      const r = await invocar<{ ok?: boolean; activo?: boolean; error?: string; enviado_a?: string | null }>('smtp-config', {
        accion,
        cuenta_id: cuenta,
        ...(accion === 'guardar'
          ? {
              proveedor,
              host: host.trim(),
              puerto,
              seguridad,
              usuario: usuario.trim(),
              password: password || undefined,
              remitente_email: remitente.trim(),
              remitente_nombre: nombre.trim() || undefined,
            }
          : {}),
      })
      await recargar()
      if (accion === 'borrar') {
        setPassword('')
        notify(t('Correo desconectado: los envíos vuelven a salir con NomoTax'))
      } else if (accion === 'desactivar') {
        notify(t('Correo desactivado: los envíos salen con NomoTax'))
      } else if (r.ok) {
        notify(r.enviado_a ? t('Conectado. Te hemos enviado un correo de prueba a {enviado_a}', { enviado_a: r.enviado_a }) : t('Conectado'))
      } else {
        notify(r.error ?? t('No se ha podido conectar'), 'error')
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setTrabajando(null)
    }
  }

  const quitar = async () => {
    const ok = await confirmar({
      titulo: t('Quitar tu correo'),
      texto: t('Se borra la configuración y la contraseña. Desde ahora tus correos saldrán desde {REMITENTE_FACTURAS} con tu nombre.', { REMITENTE_FACTURAS }),
      accion: t('Quitar'),
      peligro: true,
    })
    if (ok) await llamar('borrar')
  }

  const guardarRespuestas = async () => {
    if (!owner) return
    const r = respuesta.trim().toLowerCase()
    if (r && !EMAIL.test(r)) return notify(t('Pon un email válido para las respuestas'), 'error')
    setGuardandoResp(true)
    const { error } = await supabase.from('profiles').update({ email_respuesta: r || null, correo_copia: copia }).eq('id', owner.id)
    setGuardandoResp(false)
    if (error) return notify(await errorMessage(error), 'error')
    await refresh()
    notify(t('Guardado'))
  }

  if (!owner) return null
  const respCambiada = respuesta.trim().toLowerCase() !== respInicial || copia !== copiaInicial
  const activo = Boolean(config?.activo)

  return (
    <div className="max-w-3xl space-y-6">
      {sinTabla && (
        <div className="rounded-xl bg-ambar/10 px-4 py-3 text-sm text-ambar">
          {t('Falta activar el correo propio en la base de datos (supabase/correo-empresa.sql). Hasta entonces no se puede conectar.')}
        </div>
      )}

      {/* Estado */}
      <Card className="p-5">
        <div className="flex items-start gap-3">
          <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${activo ? 'bg-verde/10 text-verde' : 'bg-ink/5 text-ink/60'}`}>
            {activo ? <CheckCircle2 className="size-5" /> : <Plug className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold">{activo ? t('Tus correos salen desde tu dominio') : t('Tus correos salen con NomoTax')}</h4>
              <Badge tono={activo ? 'verde' : 'gris'}>{activo ? t('Conectado') : t('Sin conectar')}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">
              {activo ? (
                <>
                  {t('Facturas, accesos y el resto de correos salen desde')} <strong className="text-ink">{config?.remitente_email}</strong>
                  {config?.verificado_at ? t('. Última prueba correcta: {v1}.', { v1: fechaHora(config.verificado_at) }) : '.'}
                </>
              ) : (
                <>
                  {t('Ahora salen desde')} <strong className="text-ink">{REMITENTE_FACTURAS}</strong> {t('con tu nombre («')}{empresa} {t('vía NomoTax»). Conecta el correo de tu dominio para que lleguen desde tu propio email.')}
                </>
              )}
            </p>
            {config?.ultimo_error && !activo && (
              <p className="mt-2 flex items-start gap-2 rounded-lg bg-rojo/10 px-3 py-2 text-sm text-rojo">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{config.ultimo_error}</span>
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* Servidor */}
      <Card className="space-y-4 p-5">
        <div>
          <h4 className="font-semibold">{t('Tu servidor de correo (SMTP)')}</h4>
          <p className="mt-1 text-sm text-muted">
            {t('Usa el buzón de tu dominio (por ejemplo,')} <span className="font-mono text-xs">facturas@tuempresa.com</span>{t('). Al guardar, te enviamos un correo de prueba y, si sale bien, queda activo.')}
          </p>
        </div>

        <Field label={t('Proveedor de tu correo')}>
          <Select value={proveedor} onChange={(e) => elegirProveedor(e.target.value)}>
            {PROVEEDORES_SMTP.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </Select>
        </Field>
        {prov.ayuda && <p className="-mt-2 rounded-lg bg-paper px-3 py-2 text-sm text-ink/80">{prov.ayuda}</p>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Email desde el que se envía')} hint={t('El que verán tus clientes y trabajadores.')}>
            <Input
              type="email"
              value={remitente}
              onChange={(e) => {
                const v = e.target.value
                // Casi siempre el usuario es el mismo email: se rellena solo mientras no lo hayas cambiado
                if (!usuario || usuario === remitente) setUsuario(v)
                setRemitente(v)
              }}
              placeholder="facturas@tuempresa.com"
              autoComplete="off"
            />
          </Field>
          <Field label={t('Nombre del remitente')} hint={t('Si lo dejas vacío, «{empresa}».', { empresa })}>
            <Input value={nombre} maxLength={120} onChange={(e) => setNombre(e.target.value)} placeholder={empresa} />
          </Field>
          <Field label={t('Servidor SMTP')}>
            <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="smtp.tuempresa.com" autoCapitalize="none" autoComplete="off" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Puerto')}>
              <Select value={puerto} onChange={(e) => setPuerto(Number(e.target.value))}>
                {[465, 587, 25, 2525].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Seguridad')}>
              <Select value={seguridad} onChange={(e) => setSeguridad(e.target.value as 'ssl' | 'starttls')}>
                <option value="ssl">{t('SSL/TLS')}</option>
                <option value="starttls">{t('STARTTLS')}</option>
              </Select>
            </Field>
          </div>
          <Field label={t('Usuario')}>
            <Input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="facturas@tuempresa.com" autoCapitalize="none" autoComplete="off" />
          </Field>
          <Field label={t('Contraseña')} hint={config ? t('Guardada y cifrada. Déjala vacía para no cambiarla.') : t('Se guarda cifrada: nadie puede volver a verla.')}>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={config ? '••••••••••' : ''}
              autoComplete="new-password"
            />
          </Field>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-2">
            {config && (
              <Button variant="danger" size="sm" icon={<Trash2 className="size-3.5" />} onClick={quitar} loading={trabajando === 'borrar'} disabled={Boolean(trabajando)}>
                {t('Quitar')}
              </Button>
            )}
            {config && activo && (
              <Button variant="secondary" size="sm" icon={<Power className="size-3.5" />} onClick={() => llamar('desactivar')} loading={trabajando === 'desactivar'} disabled={Boolean(trabajando)}>
                {t('Desactivar')}
              </Button>
            )}
            {config && !activo && !cambiado && (
              <Button variant="secondary" size="sm" icon={<Plug className="size-3.5" />} onClick={() => llamar('probar')} loading={trabajando === 'probar'} disabled={Boolean(trabajando)}>
                {t('Probar otra vez')}
              </Button>
            )}
          </div>
          <Button
            variant="accent"
            icon={<Plug className="size-4" />}
            onClick={() => llamar('guardar')}
            loading={trabajando === 'guardar'}
            disabled={Boolean(trabajando) || sinTabla || (Boolean(config) && !cambiado)}
          >
            {t('Guardar y probar')}
          </Button>
        </div>
      </Card>

      {/* Respuestas */}
      <Card className="space-y-4 p-5">
        <div>
          <h4 className="font-semibold">{t('Respuestas')}</h4>
          <p className="mt-1 text-sm text-muted">
            {t('Cuando alguien responda a uno de tus correos, la respuesta te llega a ti')}{activo ? '' : t(', no a NomoTax')}.
          </p>
        </div>
        <Field label={t('Las respuestas llegan a')} hint={t('Si lo dejas vacío, al {v1} ({v2}).', { v1: activo ? t('email del remitente') : t('email de la cuenta'), v2: (activo ? config?.remitente_email : owner.email) ?? '—' })}>
          <Input type="email" value={respuesta} onChange={(e) => setRespuesta(e.target.value)} placeholder={owner.email ?? 'facturacion@tuempresa.com'} />
        </Field>
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-ink" checked={copia} onChange={(e) => setCopia(e.target.checked)} />
          <span>
            {t('Recibir una copia oculta de cada factura que envíe')}
            <span className="block text-xs text-muted">{t('Llega al email de respuestas.')}</span>
          </span>
        </label>
        <div className="flex justify-end">
          <Button variant="secondary" icon={<Save className="size-4" />} onClick={guardarRespuestas} loading={guardandoResp} disabled={!respCambiada}>
            {t('Guardar')}
          </Button>
        </div>
      </Card>

      {cargando && <p className="text-sm text-muted">{t('Cargando…')}</p>}
    </div>
  )
}
