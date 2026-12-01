/** Informe en PDF de la Vista de socio: para descargar o reenviar a los socios */
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { eur, fecha } from './format'
import { variacion, type LineaComparada, type VistaSocio } from './vistaSocio'
import type { LineaInforme } from './contabilidad'
import { localeApp, t as tr } from './i18n.ts'

const INK: [number, number, number] = [17, 17, 16]
const LIMA: [number, number, number] = [205, 245, 100]
const MUTED: [number, number, number] = [107, 107, 101]
const PAPER: [number, number, number] = [247, 247, 245]

export function informeSocio(v: VistaSocio, empresa: string): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const M = 16

  // Cabecera
  doc.setFillColor(...INK)
  doc.rect(0, 0, W, 30, 'F')
  doc.setFillColor(...LIMA)
  doc.rect(0, 30, W, 1.6, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.text(empresa, M, 14)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(...LIMA)
  doc.text(tr('INFORME PARA SOCIOS · DEL {v1} AL {v2}', { v1: fecha(v.desde), v2: fecha(v.hasta) }), M, 22)

  let y = 42
  const titulo = (t: string) => {
    if (y > 260) {
      doc.addPage()
      y = 20
    }
    doc.setTextColor(...INK)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11.5)
    doc.text(t, M, y)
    y += 3
  }
  const tabla = (head: string[], body: (string | { content: string; styles?: object })[][], derecha: number[], negrita: number[] = []) => {
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [head],
      body,
      theme: 'plain',
      styles: { fontSize: 8.8, cellPadding: { top: 1.6, bottom: 1.6, left: 2, right: 2 }, textColor: INK },
      headStyles: { fillColor: PAPER, textColor: MUTED, fontStyle: 'bold' },
      columnStyles: Object.fromEntries(derecha.map((i) => [i, { halign: 'right' }])),
      didParseCell: (d) => {
        if (d.section === 'body' && negrita.includes(d.row.index)) d.cell.styles.fontStyle = 'bold'
      },
    })
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 9
  }

  const c = v.cifras
  titulo(tr('Cifras clave'))
  tabla(
    ['', tr('Periodo'), tr('Mismo periodo {v1}', { v1: v.anterior.desde.slice(0, 4) }), tr('Variación')],
    [
      [tr('Ventas'), eur(c.ventas), eur(c.ventasAnt), variacion(c.ventas, c.ventasAnt)],
      [tr('Gastos'), eur(c.gastos), eur(c.gastosAnt), variacion(c.gastos, c.gastosAnt)],
      [tr('Resultado'), eur(c.resultado), eur(c.resultadoAnt), variacion(c.resultado, c.resultadoAnt)],
      [tr('Margen'), c.margen === null ? '—' : `${(c.margen * 100).toLocaleString(localeApp(), { maximumFractionDigits: 1 })}%`, '', ''],
      [tr('Coste de personal'), eur(v.plantilla.costePersonal), eur(v.plantilla.costePersonalAnt), variacion(v.plantilla.costePersonal, v.plantilla.costePersonalAnt)],
    ],
    [1, 2, 3],
    [2],
  )

  titulo(tr('Liquidez a {fecha}', { fecha: fecha(v.hasta) }))
  tabla(
    ['', tr('Importe')],
    [
      [tr('Dinero en bancos'), eur(v.liquidez.tesoreria)],
      [tr('Pendiente de cobrar a clientes'), eur(v.liquidez.pendienteCobro)],
      [tr('Pendiente de pagar a proveedores'), eur(v.liquidez.pendientePago)],
      [tr('Hacienda, Seguridad Social y nóminas pendientes'), eur(v.liquidez.administraciones)],
      [tr('Plantilla (trabajadores de alta)'), String(v.plantilla.trabajadores)],
    ],
    [1],
  )

  titulo(tr('Cuenta de pérdidas y ganancias (modelo PYMES)'))
  tabla(
    ['', tr('Periodo'), tr('Mismo periodo {v1}', { v1: v.anterior.desde.slice(0, 4) })],
    v.pyg.map((l: LineaComparada) => [tr(l.nombre), eur(l.importe), eur(l.anterior)]),
    [1, 2],
    v.pyg.map((l, i) => (l.total ? i : -1)).filter((i) => i >= 0),
  )

  doc.addPage()
  y = 20
  const filas = (ls: LineaInforme[]) => ls.map((l) => [l.nivel === 0 ? tr(l.nombre) : `   ${tr(l.nombre)}`, eur(l.importe)])
  const totales = (ls: LineaInforme[]) => ls.map((l, i) => (l.total ? i : -1)).filter((i) => i >= 0)
  titulo(tr('Balance de situación a {v1} · Activo', { v1: fecha(v.hasta) }))
  tabla(['', tr('Importe')], [...filas(v.balance.activo), [tr('TOTAL ACTIVO'), eur(v.balance.totalActivo)]], [1], [...totales(v.balance.activo), v.balance.activo.length])
  titulo(tr('Patrimonio neto y pasivo'))
  tabla(['', tr('Importe')], [...filas(v.balance.pasivo), [tr('TOTAL PATRIMONIO NETO Y PASIVO'), eur(v.balance.totalPasivo)]], [1], [...totales(v.balance.pasivo), v.balance.pasivo.length])

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...MUTED)
  const nota = doc.splitTextToSize(
    'Cifras calculadas con la contabilidad de NomoTax Business Hub (facturas, gastos revisados, nóminas, asientos e inmovilizado registrados hasta la fecha). ' +
      'Son orientativas hasta el cierre del ejercicio.' +
      (v.balance.cuadra ? '' : tr(' El balance aún no cuadra: falta el asiento de apertura del ejercicio.')),
    W - 2 * M,
  )
  doc.text(nota, M, Math.min(y, 275))
  return doc.output('blob')
}
