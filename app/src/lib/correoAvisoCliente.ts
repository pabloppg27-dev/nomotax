/**
 * Aviso al cliente cuando el asesor sube algo en Impuestos (Edge Function «avisar-cliente»):
 * un impuesto presentado (o preparado) o un documento en el Archivo.
 * Sale de NomoTax (info@nomotax.io), con el mismo diseño que los correos de jornada. Sin adjunto:
 * el documento se abre en el área de clientes, con su sesión.
 */
import { boton, cabecera, envoltorio, esc } from './correoJornada'
import { eur, fecha } from './format'
import { RESULTADOS, TIPOS_ARCHIVO, nombreModelo, nombrePeriodo, type DocArchivo, type Impuesto } from './impuestos'

export const URL_IMPUESTOS = 'https://clientes.nomotax.io/impuestos'
const F = 'Helvetica,Arial,sans-serif'
const GRIS = '#6b6b66'
const LINEA = '#e7e7e2'

export type DatosAvisoCliente =
  | { tipo: 'impuesto'; empresa: string; nombre: string | null; impuesto: Pick<Impuesto, 'modelo' | 'anio' | 'periodo' | 'resultado' | 'importe' | 'fecha_presentacion' | 'notas' | 'file_path'>; prueba?: boolean }
  | { tipo: 'documento'; empresa: string; nombre: string | null; doc: Pick<DocArchivo, 'titulo' | 'tipo' | 'organismo' | 'fecha' | 'fecha_limite' | 'notas'>; prueba?: boolean }

const pila = (n: string | null) => (n ?? '').trim().split(/\s+/)[0] ?? ''
const modelo = (m: string) => (m === 'otro' || m === 'CCAA' ? nombreModelo(m) : `modelo ${m}`)
const periodo = (i: { periodo: string; anio: number }) => `${nombrePeriodo(i.periodo)} de ${i.anio}`.replace(/^Anual de/, 'Año')

interface Contenido {
  etiqueta: string
  asunto: string
  titulo: string
  parrafo: string
  detalle: [string, string][]
  destacar?: string
}

function contenido(d: DatosAvisoCliente): Contenido {
  if (d.tipo === 'impuesto') {
    const i = d.impuesto
    const presentado = Boolean(i.fecha_presentacion)
    const res = RESULTADOS[i.resultado]?.label ?? i.resultado
    const conImporte = ['ingresar', 'devolver', 'compensar'].includes(i.resultado)
    const detalle: [string, string][] = [
      ['Impuesto', i.modelo === 'otro' || i.modelo === 'CCAA' ? nombreModelo(i.modelo) : `${i.modelo} · ${nombreModelo(i.modelo)}`],
      ['Periodo', `${nombrePeriodo(i.periodo)} ${i.anio}`],
      ['Resultado', conImporte ? `${res}: ${eur(i.importe)}` : res],
    ]
    if (presentado) detalle.push(['Presentado el', fecha(i.fecha_presentacion)])
    if (i.notas) detalle.push(['Nota', i.notas])
    return {
      etiqueta: 'IMPUESTOS',
      asunto: presentado
        ? `Presentado tu ${modelo(i.modelo)} · ${periodo(i)}`
        : `Preparado tu ${modelo(i.modelo)} · ${periodo(i)}`,
      titulo: presentado ? `Hemos presentado tu ${modelo(i.modelo)}` : `Tu ${modelo(i.modelo)} está preparado`,
      parrafo: presentado
        ? `Ya lo tienes en tu área de clientes${i.file_path ? ', con el justificante de presentación' : ''}.`
        : 'Está pendiente de presentar. Lo tienes en tu área de clientes; si ves algo raro, dínoslo antes del plazo.',
      detalle,
    }
  }
  const x = d.doc
  const tipo = TIPOS_ARCHIVO[x.tipo] ?? 'Documento'
  const detalle: [string, string][] = [['Documento', x.titulo], ['Tipo', tipo]]
  if (x.organismo) detalle.push(['Organismo', x.organismo])
  detalle.push(['Fecha', fecha(x.fecha)])
  if (x.fecha_limite) detalle.push(['Plazo para contestar', fecha(x.fecha_limite)])
  if (x.notas) detalle.push(['Nota', x.notas])
  return {
    etiqueta: 'DOCUMENTOS',
    asunto: `Nuevo documento en tu área de clientes: ${x.titulo}`,
    titulo: x.fecha_limite ? `Tienes un${x.tipo === 'notificacion' ? 'a' : ''} ${tipo.toLowerCase()} con plazo` : 'Hemos subido un documento',
    parrafo: x.fecha_limite
      ? `Lo tienes en tu área de clientes. Hay que contestar antes del <strong>${esc(fecha(x.fecha_limite))}</strong>: nosotros nos encargamos, pero échale un vistazo.`
      : 'Lo tienes en tu área de clientes, en Impuestos → Archivo.',
    detalle,
    destacar: x.fecha_limite ? 'Plazo para contestar' : undefined,
  }
}

export const asuntoAvisoCliente = (d: DatosAvisoCliente) => `${d.prueba ? '[PRUEBA] ' : ''}${contenido(d).asunto}`

export function htmlAvisoCliente(d: DatosAvisoCliente): string {
  const c = contenido(d)
  const hola = pila(d.nombre)
  const filas = c.detalle
    .map(([k, v], i) => {
      const borde = i ? `border-top:1px solid ${LINEA};` : ''
      const valor = k === c.destacar ? `<span style="background:#CDF564;padding:1px 6px;border-radius:6px;font-weight:600">${esc(v)}</span>` : esc(v)
      return `<tr><td style="padding:8px 0;${borde}font:13px/1.5 ${F};color:${GRIS};white-space:nowrap;vertical-align:top">${esc(k)}</td>
          <td align="right" style="padding:8px 0 8px 12px;${borde}font:14px/1.5 ${F};color:#111110">${valor}</td></tr>`
    })
    .join('')
  return envoltorio(
    `${cabecera('NomoTax', c.etiqueta)}
  <tr><td style="padding:28px 28px 24px 28px;font:15px/1.6 ${F};color:#111110">
    ${hola ? `<p style="margin:0 0 14px 0">Hola, ${esc(hola)}:</p>` : ''}
    <h1 style="margin:0 0 10px 0;font:600 22px/1.25 ${F}">${esc(c.titulo)}</h1>
    <p style="margin:0 0 18px 0;color:#3a3a36">${c.parrafo}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;border-radius:14px"><tr><td style="padding:8px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${filas}</table>
    </td></tr></table>
    ${boton(URL_IMPUESTOS, 'Verlo en el área de clientes')}
  </td></tr>
  <tr><td style="padding:14px 28px 26px 28px;font:13px/1.6 ${F};color:#111110;border-top:1px solid #efefea">
    <p style="margin:12px 0 4px 0">¿Alguna duda? Contesta a este correo o escríbenos:</p>
    <a href="https://wa.me/34642757633" style="color:#111110;font-weight:600">WhatsApp</a> &nbsp;·&nbsp;
    <a href="tel:+34642757633" style="color:#111110;font-weight:600">+34 642 75 76 33</a>
  </td></tr>`,
    `Te escribimos porque tu asesor ha subido esto a la cuenta de ${esc(d.empresa)} en NomoTax.`,
    d.prueba,
  )
}

export function textoAvisoCliente(d: DatosAvisoCliente): string {
  const c = contenido(d)
  const hola = pila(d.nombre)
  return [
    ...(hola ? [`Hola, ${hola}:`, ''] : []),
    c.titulo,
    '',
    c.parrafo.replace(/<[^>]+>/g, ''),
    '',
    ...c.detalle.map(([k, v]) => `${k}: ${v}`),
    '',
    `Verlo en el área de clientes: ${URL_IMPUESTOS}`,
    '',
    '¿Alguna duda? Contesta a este correo o escríbenos por WhatsApp al +34 642 75 76 33.',
  ].join('\n')
}
