/**
 * Correo «Nóminas de {mes} · pendientes de pago» al propietario y a quien lleva Laboral (Edge Function enviar-nominas):
 * qué hay que transferir a cada trabajador (IBAN y neto), el total y, aparte, lo que no se paga ahora
 * (Seguridad Social y IRPF retenido). Lleva adjunto un PDF con todas las nóminas.
 * Mismo diseño que los correos de las plantillas (cabecera con la marca de la empresa).
 * HTML de correo: tablas y estilos en línea. Sin navegador: lo usan la función y scripts/muestra-nominas.ts.
 */
import { NEGRO_CORREO, acentoSobre, colorValido, esc, textoSobre } from './correoFactura'
import { eur } from './format'
import type { DisenoPlantilla } from './plantillasCorreo'
import type { Nomina } from './types'

const FONT = 'Helvetica,Arial,sans-serif'
const MONO = 'Menlo,Consolas,monospace'
const GRIS = '#6b6b66'
const LINEA = '#efefea'
export const APP_URL = 'https://clientes.nomotax.io'

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const textoMes = (anio: number, mes: number) => `${MESES[mes - 1] ?? ''} de ${anio}`

const TIPO: Record<Nomina['tipo'], string> = { mensual: '', extra: 'Paga extra', finiquito: 'Finiquito', atrasos: 'Atrasos', otro: 'Otra' }

export interface LineaPago {
  nombre: string
  iban: string | null
  neto: number
  tipo: Nomina['tipo']
}

export interface DatosPagoNominas {
  empresa: string
  anio: number
  mes: number
  lineas: LineaPago[]
  bruto: number
  ssEmpresa: number
  ssTrabajador: number
  irpf: number
  /** Nombre del PDF adjunto con todas */
  archivo: string
  prueba?: boolean
}

/** «ES9121000418450200051332» → «ES91 2100 0418 4502 0005 1332» */
export const ibanBonito = (iban: string | null | undefined) =>
  (iban ?? '').replace(/\s+/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ')

const suma = (xs: number[]) => Math.round(xs.reduce((a, b) => a + (Number(b) || 0), 0) * 100) / 100

export function totalesPago(d: Pick<DatosPagoNominas, 'lineas' | 'bruto' | 'ssEmpresa' | 'ssTrabajador' | 'irpf'>) {
  const neto = suma(d.lineas.map((l) => l.neto))
  return {
    neto,
    sinIban: d.lineas.filter((l) => !l.iban?.trim()).length,
    seguridadSocial: suma([d.ssEmpresa, d.ssTrabajador]),
    coste: suma([d.bruto, d.ssEmpresa]),
  }
}

export const asuntoPagoNominas = (d: Pick<DatosPagoNominas, 'empresa' | 'anio' | 'mes' | 'prueba'>) =>
  `${d.prueba ? '[PRUEBA] ' : ''}Nóminas de ${textoMes(d.anio, d.mes)} · pendientes de pago · ${d.empresa}`

const n = (k: number) => `${k} nómina${k === 1 ? '' : 's'}`

export function htmlPagoNominas(d: DatosPagoNominas, diseno: DisenoPlantilla): string {
  const color = colorValido(diseno.color)
  const cabecera = colorValido(diseno.cabecera, NEGRO_CORREO)
  const acento = acentoSobre(color, cabecera)
  const t = totalesPago(d)
  const mes = textoMes(d.anio, d.mes)

  const filas = d.lineas
    .map((l, i) => {
      const borde = i ? `border-top:1px solid ${LINEA};` : ''
      const iban = l.iban?.trim()
        ? `<span style="font:12px/1.5 ${MONO};color:${GRIS};white-space:nowrap">${esc(ibanBonito(l.iban))}</span>`
        : `<span style="display:inline-block;padding:1px 8px;border-radius:999px;background:#fff1d6;color:#8a5a00;font:600 11px/1.6 ${FONT}">Falta el IBAN</span>`
      const tipo = TIPO[l.tipo] ? ` <span style="color:${GRIS};font-weight:400">· ${esc(TIPO[l.tipo])}</span>` : ''
      return `<tr>
        <td style="padding:11px 0;${borde}font:15px/1.4 ${FONT};color:#111110;vertical-align:top"><strong style="font-weight:600">${esc(l.nombre)}</strong>${tipo}<br>${iban}</td>
        <td align="right" style="padding:11px 0 11px 12px;${borde}font:600 15px/1.4 ${MONO};color:#111110;white-space:nowrap;vertical-align:top">${esc(eur(l.neto))}</td>
      </tr>`
    })
    .join('')

  const dato = (k: string, v: string, nota = '') => `<tr>
      <td style="padding:7px 0;font:14px/1.5 ${FONT};color:${GRIS};vertical-align:top">${k}${nota ? `<br><span style="font-size:12px">${nota}</span>` : ''}</td>
      <td align="right" style="padding:7px 0 7px 12px;font:14px/1.5 ${MONO};color:#111110;white-space:nowrap;vertical-align:top">${esc(v)}</td>
    </tr>`

  const logo = diseno.logo
    ? `<td style="padding-right:14px" valign="middle"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#ffffff;border-radius:10px;padding:6px 8px"><img src="${esc(diseno.logo)}" alt="" height="32" style="display:block;height:32px;width:auto;max-width:150px;border:0"></td></tr></table></td>`
    : ''

  const avisoIban = t.sinIban
    ? `<p style="margin:14px 0 0 0;font-size:14px;color:#8a5a00">${t.sinIban === 1 ? 'Falta el IBAN de 1 trabajador' : `Faltan los IBAN de ${t.sinIban} trabajadores`}: añádelo en su ficha (Laboral → Trabajadores) o pídeselo antes de pagar.</p>`
    : ''

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#f7f7f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e7e7e2">
  <tr><td style="background:${cabecera};padding:24px 28px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      ${logo}
      <td valign="middle" style="font:600 18px/1.3 ${FONT};color:${textoSobre(cabecera)}">${esc(d.empresa)}<br>
        <span style="font:500 11px ${FONT};letter-spacing:2px;color:${acento}">NÓMINAS</span></td>
    </tr></table>
  </td></tr>
  <tr><td style="height:4px;line-height:4px;font-size:0;background:${color}">&nbsp;</td></tr>
  <tr><td style="padding:28px 28px 8px 28px;font:15px/1.6 ${FONT};color:#111110">
    ${d.prueba ? `<p style="margin:0 0 14px 0;padding:8px 12px;border-radius:10px;background:#fff1d6;color:#8a5a00;font-size:13px"><strong>Prueba.</strong> Este correo solo te llega a ti; no se ha enviado a la empresa.</p>` : ''}
    <h1 style="margin:0 0 10px 0;font:600 24px/1.25 ${FONT}">Nóminas de ${esc(mes)}, listas para pagar</h1>
    <p style="margin:0 0 18px 0;color:#3a3a36">Ya están publicadas las ${esc(n(d.lineas.length))} de ${esc(mes)}: cada trabajador ve la suya en NomoTax. Estas son las transferencias que hay que hacer; te adjuntamos un PDF con todas.</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f5;border-radius:14px"><tr><td style="padding:6px 18px 4px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="padding:8px 0 4px 0;font:12px ${FONT};letter-spacing:1px;color:${GRIS}">TRABAJADOR · IBAN</td>
          <td align="right" style="padding:8px 0 4px 12px;font:12px ${FONT};letter-spacing:1px;color:${GRIS}">NETO</td>
        </tr>
        ${filas}
      </table>
    </td></tr></table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${color};border-radius:14px;margin-top:10px"><tr>
      <td style="padding:16px 18px;font:600 15px/1.4 ${FONT};color:${textoSobre(color)}">Total a transferir</td>
      <td align="right" style="padding:16px 18px;font:700 20px/1.4 ${MONO};color:${textoSobre(color)};white-space:nowrap">${esc(eur(t.neto))}</td>
    </tr></table>
    ${avisoIban}

    <p style="margin:24px 0 4px 0;font:12px ${FONT};letter-spacing:1px;color:${GRIS}">NO SE PAGA AHORA</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${LINEA}">
      ${dato('Seguridad Social', eur(t.seguridadSocial), `Empresa ${eur(d.ssEmpresa)} + trabajadores ${eur(d.ssTrabajador)}. Se paga en el mes siguiente (si está domiciliada, el último día hábil).`)}
      ${dato('IRPF retenido', eur(d.irpf), 'Se ingresa con el modelo 111.')}
      ${dato('Coste total de empresa', eur(t.coste), `Bruto ${eur(d.bruto)} + Seguridad Social de empresa.`)}
    </table>

    <p style="margin:18px 0 0 0;font-size:14px;color:${GRIS}">📎 ${esc(d.archivo)}</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px 0"><tr><td style="background:${NEGRO_CORREO};border-radius:999px"><a href="${APP_URL}/laboral/nominas" style="display:inline-block;padding:13px 26px;font:600 15px ${FONT};color:#ffffff;text-decoration:none">Ver las nóminas en NomoTax</a></td></tr></table>
    <p style="margin:0 0 22px 0"></p>
  </td></tr>
  <tr><td style="padding:8px 28px 26px 28px;font:13px/1.6 ${FONT};color:${GRIS};border-top:1px solid ${LINEA}">
    <p style="margin:16px 0 0 0">Te llega porque llevas la empresa o su área Laboral en NomoTax. Si ves algún importe que no cuadra, responde a este correo.</p>
  </td></tr>
</table>
<p style="font:12px ${FONT};color:#9a9a94;margin:16px 0 0 0">Enviado con NomoTax · <a href="https://nomotax.io" style="color:#9a9a94">nomotax.io</a></p>
</td></tr></table></body></html>`
}

export function textoPagoNominas(d: DatosPagoNominas): string {
  const t = totalesPago(d)
  const mes = textoMes(d.anio, d.mes)
  return [
    `Nóminas de ${mes}, listas para pagar`,
    '',
    `Ya están publicadas las ${n(d.lineas.length)} de ${mes}. Transferencias que hay que hacer:`,
    '',
    ...d.lineas.map((l) => `· ${l.nombre}${TIPO[l.tipo] ? ` (${TIPO[l.tipo]})` : ''}: ${eur(l.neto)} → ${l.iban?.trim() ? ibanBonito(l.iban) : 'FALTA EL IBAN'}`),
    '',
    `Total a transferir: ${eur(t.neto)}`,
    '',
    'No se paga ahora:',
    `· Seguridad Social: ${eur(t.seguridadSocial)} (empresa ${eur(d.ssEmpresa)} + trabajadores ${eur(d.ssTrabajador)}), se paga en el mes siguiente (si está domiciliada, el último día hábil).`,
    `· IRPF retenido: ${eur(d.irpf)}, se ingresa con el modelo 111.`,
    `· Coste total de empresa: ${eur(t.coste)}.`,
    '',
    `Adjunto: ${d.archivo}`,
    `Ver las nóminas: ${APP_URL}/laboral/nominas`,
    '',
    `— ${d.empresa} · Enviado con NomoTax · nomotax.io`,
  ].join('\n')
}
