import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useConfig } from '../components/Configuracion'
import { AtSign, ImageUp, KeyRound, Landmark, Palette, Trash2 } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { BUCKET, errorMessage, signedUrl, supabase } from '../lib/supabase'
import { limpiarNif } from '../lib/format'
import type { Profile } from '../lib/types'
import type { IdSeccion } from '../lib/configuracion'
import { cuentasDe, resumenCuenta } from '../lib/cuentasBancarias'
import { NOMBRE_ROL } from '../lib/permisos'
import { Button, Card, Field, Input, Loading, Textarea, notify } from '../components/ui'
import CamposDireccion from '../components/CamposDireccion'
import { t } from '../lib/i18n'

type Editable = Pick<
  Profile,
  | 'nombre'
  | 'nombre_comercial'
  | 'nif'
  | 'direccion'
  | 'cp'
  | 'ciudad'
  | 'provincia'
  | 'pais'
  | 'telefono'
  | 'iban'
  | 'serie_factura'
  | 'serie_presupuesto'
  | 'serie_rectificativa'
  | 'pie_factura'
  | 'email_facturacion'
>

export default function Perfil({ irA }: { irA?: (s: IdSeccion) => void }) {
  const { rol, puede } = useAuth()
  // Admin sin «empresa», socio, comercial o empleado: solo su usuario (nombre, contraseña, accesos)
  const esMiembro = rol !== null && rol !== 'titular' && rol !== 'asesor'
  if (esMiembro && !puede('empresa')) return <MiCuenta />
  return <PerfilEmpresa esMiembro={esMiembro} irA={irA} />
}

function PerfilEmpresa({ esMiembro, irA }: { esMiembro: boolean; irA?: (s: IdSeccion) => void }) {
  const { owner, me, viewingOther, refresh } = useAuth()
  const { nuevaClave } = useConfig()
  const [form, setForm] = useState<Editable | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [subiendoLogo, setSubiendoLogo] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // Lo que había al cargar o al guardar por última vez (para saber si hay cambios sin guardar)
  const [inicial, setInicial] = useState('')

  // El formulario solo se rellena al abrir la cuenta (o al cambiar de cliente). Antes se rellenaba
  // cada vez que se refrescaba el perfil, y al subir el logo se borraba lo que aún no estaba guardado.
  useEffect(() => {
    if (!owner) return
    const datos: Editable = {
      nombre: owner.nombre,
      // Solo si la columna ya existe en Supabase (supabase/marca.sql); si no, no se envía al guardar
      ...('nombre_comercial' in owner ? { nombre_comercial: owner.nombre_comercial ?? '' } : {}),
      nif: owner.nif,
      direccion: owner.direccion,
      cp: owner.cp,
      ciudad: owner.ciudad,
      provincia: owner.provincia,
      pais: owner.pais ?? 'España',
      telefono: owner.telefono,
      iban: owner.iban,
      serie_factura: owner.serie_factura,
      serie_presupuesto: owner.serie_presupuesto,
      serie_rectificativa: owner.serie_rectificativa ?? 'R',
      pie_factura: owner.pie_factura,
      // Solo si la columna ya existe (supabase/facturacion-automatica.sql)
      ...('email_facturacion' in owner ? { email_facturacion: owner.email_facturacion ?? '' } : {}),
    }
    setForm(datos)
    setInicial(JSON.stringify(datos))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner?.id])

  useEffect(() => {
    if (owner?.logo_path) signedUrl(owner.logo_path, 3600).then(setLogoUrl)
    else setLogoUrl(null)
  }, [owner?.logo_path])

  const sinGuardar = form !== null && inicial !== '' && JSON.stringify(form) !== inicial

  // Si cierras o recargas la página con cambios sin guardar, el navegador te avisa
  useEffect(() => {
    if (!sinGuardar) return
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [sinGuardar])

  if (!owner || !form) return <Loading />

  const conCuentas = 'cuentas_bancarias' in owner
  const cuentas = cuentasDe(owner)

  const set = (k: keyof Editable) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    const { nombre_comercial, email_facturacion, iban, ...resto } = form
    const { error } = await supabase
      .from('profiles')
      .update({
        ...resto,
        // Con cuentas en varias monedas (supabase/cuentas-bancarias.sql) el IBAN se gestiona en «Cuentas bancarias»
        ...(conCuentas ? {} : { iban: iban ? iban.toUpperCase().replace(/\s+/g, ' ').trim() : null }),
        ...(nombre_comercial !== undefined ? { nombre_comercial: nombre_comercial?.trim() || null } : {}),
        ...(email_facturacion !== undefined ? { email_facturacion: email_facturacion?.trim().toLowerCase() || null } : {}),
        nif: limpiarNif(form.nif),
        serie_factura: (form.serie_factura || 'F').toUpperCase().trim(),
        serie_presupuesto: (form.serie_presupuesto || 'P').toUpperCase().trim(),
        serie_rectificativa: (form.serie_rectificativa || 'R').toUpperCase().trim(),
      })
      .eq('id', owner.id)
    setGuardando(false)
    if (error) return notify(await errorMessage(error), 'error')
    setInicial(JSON.stringify(form))
    await refresh()
    notify(t('Datos guardados'))
  }

  const subirLogo = async (file: File) => {
    if (!file.type.startsWith('image/')) return notify(t('El logo tiene que ser una imagen (PNG o JPG)'), 'error')
    setSubiendoLogo(true)
    // Siempre PNG de 600 px como máximo: los logos enormes hacían lentos los PDF (y agotaban la CPU del servidor)
    const png = await normalizarLogo(file)
    if (!png) {
      setSubiendoLogo(false)
      return notify(t('No se ha podido leer la imagen. Prueba con un PNG o JPG.'), 'error')
    }
    const path = `${owner.id}/logo/logo-${Date.now()}.png`
    const { error } = await supabase.storage.from(BUCKET).upload(path, png, { contentType: 'image/png' })
    if (error) {
      setSubiendoLogo(false)
      return notify(await errorMessage(error), 'error')
    }
    if (owner.logo_path) await supabase.storage.from(BUCKET).remove([owner.logo_path])
    await supabase.from('profiles').update({ logo_path: path }).eq('id', owner.id)
    await refresh()
    setSubiendoLogo(false)
    notify(sinGuardar ? t('Logo actualizado. Recuerda pulsar «Guardar cambios» para los datos que has cambiado.') : t('Logo actualizado'))
  }

  const quitarLogo = async () => {
    if (!owner.logo_path) return
    await supabase.storage.from(BUCKET).remove([owner.logo_path])
    await supabase.from('profiles').update({ logo_path: null }).eq('id', owner.id)
    await refresh()
  }

  return (
    <>
      <p className="mb-5 text-[15px] text-muted">
        {viewingOther
          ? t('Datos del cliente: aparecen en las facturas y presupuestos.')
          : esMiembro
            ? t('Datos de la empresa: aparecen en las facturas y presupuestos.')
            : t('Tus datos aparecen en las facturas y presupuestos.')}
      </p>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <form onSubmit={guardar}>
          <Card className="p-5 sm:p-6">
            <h2 className="mb-4 font-semibold">{t('Datos fiscales')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('Nombre o razón social')} className="sm:col-span-2">
                <Input value={form.nombre ?? ''} onChange={set('nombre')} required />
              </Field>
              {form.nombre_comercial !== undefined && (
                <Field
                  label={t('Nombre comercial (opcional)')}
                  className="sm:col-span-2"
                  hint={t('Para autónomos que facturan con una marca: sale arriba en la factura y tu nombre y apellidos debajo.')}
                >
                  <Input value={form.nombre_comercial ?? ''} onChange={set('nombre_comercial')} placeholder="NomoTax" />
                </Field>
              )}
              <Field label={t('NIF / CIF')}>
                <Input value={form.nif ?? ''} onChange={set('nif')} />
              </Field>
              <Field label={t('Teléfono')}>
                <Input value={form.telefono ?? ''} onChange={set('telefono')} />
              </Field>
              <CamposDireccion valor={form} onChange={(c) => setForm((f) => (f ? { ...f, ...c } : f))} />
            </div>

            <h2 className="mb-4 mt-8 font-semibold">{t('Facturación')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {conCuentas ? (
                <div className="flex flex-col gap-3 rounded-xl border border-line p-4 sm:col-span-2 sm:flex-row sm:items-center">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink text-lima">
                    <Landmark className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-ink/80">{t('Cuentas para cobrar')}</p>
                    <p className="truncate text-sm text-muted">
                      {cuentas.length
                        ? cuentas.map((c) => `${c.moneda} · ${resumenCuenta(c)}`).join('  ·  ')
                        : t('Ninguna todavía: añade tu cuenta en euros y, si cobras fuera, en dólares o libras.')}
                    </p>
                  </div>
                  {irA && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => irA('bancos')}>
                      {cuentas.length ? t('Gestionar cuentas') : t('Añadir cuenta')}
                    </Button>
                  )}
                </div>
              ) : (
                <Field label={t('IBAN para cobros')} className="sm:col-span-2" hint={t('Aparece en el pie de tus facturas.')}>
                  <Input value={form.iban ?? ''} onChange={set('iban')} placeholder={t('ES00 0000 0000 0000 0000 0000')} />
                </Field>
              )}
              <Field label={t('Serie de facturas')} hint={t('Ej.: F → F2026-0001')}>
                <Input value={form.serie_factura} onChange={set('serie_factura')} maxLength={6} />
              </Field>
              <Field label={t('Serie de presupuestos')} hint={t('Ej.: P → P2026-001')}>
                <Input value={form.serie_presupuesto} onChange={set('serie_presupuesto')} maxLength={6} />
              </Field>
              <Field label={t('Serie de rectificativas')} hint={t('Obligatoria y distinta: R → R2026-0001')}>
                <Input value={form.serie_rectificativa} onChange={set('serie_rectificativa')} maxLength={6} />
              </Field>
              <Field label={t('Texto al pie de la factura')} className="sm:col-span-2" hint={t('Opcional: condiciones de pago, registro mercantil…')}>
                <Textarea value={form.pie_factura ?? ''} onChange={set('pie_factura')} />
              </Field>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
              {sinGuardar && <span className="text-sm font-medium text-ambar">{t('Tienes cambios sin guardar')}</span>}
              <Button type="submit" loading={guardando}>
                {t('Guardar cambios')}
              </Button>
            </div>
          </Card>
        </form>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="mb-1 font-semibold">{t('Logo')}</h2>
            <p className="mb-4 text-sm text-muted">{t('Se usa en la cabecera de tus facturas y presupuestos.')}</p>
            <div className="grid h-32 place-items-center rounded-xl border border-dashed border-line bg-paper">
              {logoUrl ? (
                <img src={logoUrl} alt={t('Logo')} className="max-h-24 max-w-[80%] object-contain" />
              ) : (
                <span className="text-sm text-muted">{t('Sin logo')}</span>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) subirLogo(f)
                e.target.value = ''
              }}
            />
            <div className="mt-3 flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={<ImageUp className="size-4" />}
                loading={subiendoLogo}
                onClick={() => fileRef.current?.click()}
              >
                {logoUrl ? t('Cambiar') : t('Subir logo')}
              </Button>
              {logoUrl && (
                <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" />} onClick={quitarLogo}>
                  {t('Quitar')}
                </Button>
              )}
            </div>
          </Card>

          <ColorMarca ownerId={owner.id} actual={owner.color_marca ?? null} onGuardado={refresh} />

          {esMiembro && <TuUsuario />}
          {!viewingOther && <EmailAcceso />}
          {!viewingOther && <CambiarClave destacar={nuevaClave} email={me?.email ?? ''} />}
        </div>
      </div>
    </>
  )
}

const LIMA_NOMOTAX = '#CDF564'

function ColorMarca({ ownerId, actual, onGuardado }: { ownerId: string; actual: string | null; onGuardado: () => Promise<void> | void }) {
  const [hex, setHex] = useState(actual ?? '')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => setHex(actual ?? ''), [actual])

  const normal = hex.trim() ? (hex.trim().startsWith('#') ? hex.trim() : `#${hex.trim()}`).toUpperCase() : ''
  const valido = normal === '' || /^#[0-9A-F]{6}$/.test(normal)
  const muestra = valido && normal ? normal : LIMA_NOMOTAX
  const cambiado = (actual ?? '').toUpperCase() !== normal

  const guardar = async (valor: string | null) => {
    setGuardando(true)
    const { error } = await supabase.from('profiles').update({ color_marca: valor }).eq('id', ownerId)
    setGuardando(false)
    if (error) return notify(await errorMessage(error), 'error')
    await onGuardado()
    notify(valor ? t('Color de marca guardado') : t('Vuelve el lima de NomoTax'))
  }

  return (
    <Card className="p-5">
      <h2 className="mb-1 flex items-center gap-2 font-semibold">
        <Palette className="size-4" /> {t('Color de marca')}
      </h2>
      <p className="mb-4 text-sm text-muted">{t('Franja superior y caja del total en facturas y presupuestos. Vacío: lima de NomoTax.')}</p>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={t('Elegir color')}
          value={muestra.toLowerCase()}
          onChange={(e) => setHex(e.target.value.toUpperCase())}
          className="size-11 shrink-0 cursor-pointer rounded-lg border border-line bg-white p-1"
        />
        <Input
          value={hex}
          onChange={(e) => setHex(e.target.value)}
          placeholder={LIMA_NOMOTAX}
          maxLength={7}
          className="min-w-0 font-mono uppercase"
        />
      </div>
      <div className="mt-3 flex h-9 items-center justify-between rounded-lg px-3 text-sm font-bold" style={{ background: muestra, color: textoSobre(muestra) }}>
        <span>{t('TOTAL')}</span>
        <span>1.234,56€</span>
      </div>
      {!valido && <p className="mt-2 text-sm text-red-600">{t('Usa el formato #RRGGBB, por ejemplo #1D4FD7.')}</p>}
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="secondary" loading={guardando} disabled={!valido || !cambiado} onClick={() => guardar(normal || null)}>
          {t('Guardar color')}
        </Button>
        {actual && (
          <Button size="sm" variant="ghost" onClick={() => guardar(null)}>
            {t('Volver al lima')}
          </Button>
        )}
      </div>
    </Card>
  )
}

/** Negro o blanco según la luminancia del fondo (igual que en el PDF). */
function textoSobre(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return L > 0.179 ? '#111110' : '#FFFFFF'
}

function CambiarClave({ destacar, email }: { destacar: boolean; email: string }) {
  const [clave, setClave] = useState('')
  const [repetir, setRepetir] = useState('')
  const [guardando, setGuardando] = useState(false)

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    if (clave.length < 8) return notify(t('La contraseña debe tener al menos 8 caracteres'), 'error')
    if (clave !== repetir) return notify(t('Las contraseñas no coinciden'), 'error')
    setGuardando(true)
    const { error } = await supabase.auth.updateUser({ password: clave })
    setGuardando(false)
    if (error) return notify(await errorMessage(error), 'error')
    setClave('')
    setRepetir('')
    notify(t('Contraseña cambiada'))
  }

  return (
    <Card className={destacar ? 'p-5 ring-2 ring-lima' : 'p-5'}>
      <h2 className="mb-1 flex items-center gap-2 font-semibold">
        <KeyRound className="size-4" /> {t('Contraseña')}
      </h2>
      <p className="mb-4 text-sm text-muted">
        {destacar ? t('Crea tu contraseña nueva.') : t('Cambia la contraseña de {email}.', { email })}
      </p>
      <form onSubmit={guardar} className="space-y-3">
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <Field label={t('Nueva contraseña')}>
          <Input type="password" autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} />
        </Field>
        <Field label={t('Repítela')}>
          <Input type="password" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary" size="sm" loading={guardando}>
          {t('Cambiar contraseña')}
        </Button>
      </form>
    </Card>
  )
}

/** Cambiar el email con el que se entra: pide la contraseña actual y avisa al email antiguo y al nuevo
 *  (función invitar-cliente con { mi_email }). */
function EmailAcceso() {
  const { me, refresh } = useAuth()
  const [abierto, setAbierto] = useState(false)
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [guardando, setGuardando] = useState(false)
  if (!me?.email || me.email.endsWith('@sin-acceso.nomotax.io')) return null

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    const { data, error } = await supabase.functions.invoke('invitar-cliente', {
      body: { mi_email: true, email: email.trim().toLowerCase(), clave },
    })
    setGuardando(false)
    if (error) return notify(await errorMessage(error), 'error')
    if (!data?.email) return notify(t('No se ha podido cambiar el email. Inténtalo más tarde.'), 'error')
    await supabase.auth.refreshSession()
    await refresh()
    setAbierto(false)
    setEmail('')
    setClave('')
    notify(t('Email cambiado. A partir de ahora entras con {email}', { email: data.email }))
  }

  return (
    <Card className="p-5">
      <h2 className="mb-1 flex items-center gap-2 font-semibold">
        <AtSign className="size-4" /> {t('Email de acceso')}
      </h2>
      <p className="mb-4 break-all text-sm text-muted">{t('Entras con {email}', { email: me.email })}</p>
      {abierto ? (
        <form onSubmit={guardar} className="space-y-3">
          <Field label={t('Email nuevo')}>
            <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Field label={t('Tu contraseña actual')}>
            <Input type="password" required autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} />
          </Field>
          <p className="text-sm text-muted">{t('Te avisamos en los dos emails. La contraseña no cambia.')}</p>
          <div className="flex gap-2">
            <Button type="submit" variant="secondary" size="sm" loading={guardando} disabled={!email.trim() || !clave}>
              {t('Cambiar email')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAbierto(false)}>
              {t('Cancelar')}
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setAbierto(true)}>
          {t('Cambiar email')}
        </Button>
      )}
    </Card>
  )
}

/** Perfil de quien entra como miembro de una empresa sin poder tocar sus datos */
function MiCuenta() {
  const { me, accesos } = useAuth()
  const { nuevaClave } = useConfig()
  return (
    <>
      <p className="mb-5 text-[15px] text-muted">{t('Tu usuario y las empresas a las que tienes acceso.')}</p>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <TuUsuario />
          <Card className="p-5 sm:p-6">
            <h2 className="mb-1 font-semibold">{t('Tus accesos')}</h2>
            <p className="mb-4 text-sm text-muted">{t('Te los da cada empresa. Para cambiarlos, habla con ella.')}</p>
            <div className="divide-y divide-line">
              {accesos.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="truncate">{a.empresa.nombre_comercial || a.empresa.nombre || a.empresa.email}</span>
                  <span className="shrink-0 text-sm text-muted">{t(NOMBRE_ROL[a.rol])}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
        <div className="space-y-6">
          <EmailAcceso />
          <CambiarClave destacar={nuevaClave} email={me?.email ?? ''} />
        </div>
      </div>
    </>
  )
}

/** Nombre de la persona (no de la empresa) */
function TuUsuario() {
  const { me, refresh } = useAuth()
  const [nombre, setNombre] = useState(me?.nombre ?? '')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => setNombre(me?.nombre ?? ''), [me?.nombre])
  if (!me) return null
  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    const { error } = await supabase.from('profiles').update({ nombre: nombre.trim() || null }).eq('id', me.id)
    setGuardando(false)
    if (error) return notify(await errorMessage(error), 'error')
    await refresh()
    notify(t('Nombre guardado'))
  }
  return (
    <Card className="p-5">
      <form onSubmit={guardar}>
        <h2 className="mb-1 font-semibold">{t('Tu usuario')}</h2>
        <p className="mb-4 text-sm text-muted">{me.email}</p>
        <Field label={t('Tu nombre')}>
          <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={t('Nombre y apellidos')} />
        </Field>
        <Button type="submit" variant="secondary" className="mt-3" loading={guardando} disabled={nombre === (me.nombre ?? '')}>
          {t('Guardar')}
        </Button>
      </form>
    </Card>
  )
}

/** Logo listo para guardar: PNG (con su transparencia) de 600 px como máximo por el lado largo */
async function normalizarLogo(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file)
  try {
    const img: HTMLImageElement = await new Promise((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = rej
      i.src = url
    })
    const lado = Math.max(img.naturalWidth, img.naturalHeight) || 600
    const escala = Math.min(1, 600 / lado)
    const w = Math.max(1, Math.round((img.naturalWidth || 600) * escala))
    const h = Math.max(1, Math.round((img.naturalHeight || 600) * escala))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')?.drawImage(img, 0, 0, w, h)
    return await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
