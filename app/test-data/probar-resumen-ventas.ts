/**
 * Prueba del resumen de ventas (cierres de caja, ticketeras, Stripe), sin Supabase.
 *   node test-data/probar-resumen-ventas.ts
 */
import assert from 'node:assert/strict'
import { calcularResumen, conceptoResumen, descuadre, siguienteNumero, ventasNetas, type LecturaResumen } from '../src/lib/resumenVentas.ts'
import { modelosDelTrimestre, type DatosEmpresa, type FacturaT } from '../src/lib/trimestre.ts'

const lectura = (o: Partial<LecturaResumen>): LecturaResumen => ({
  es_resumen: true, tipo_documento: 'otro', plataforma: null, descripcion: null, fecha: '2026-11-14', periodo_desde: null, periodo_hasta: null,
  moneda: 'EUR', iva_incluido: true, ventas_brutas: null, devoluciones: null, otros_ingresos: null, comisiones: null, neto_liquidado: null,
  efectivo: null, tarjeta: null, desglose_iva: [], partidas: [], notas: null, ...o,
})

// 1) Liquidación de la ticketera (UNPARDE Edició Tardor): 6.111 + 388 − 1.384 = 5.115, comisión 454,93, liquida 4.660,07
{
  const l = lectura({
    tipo_documento: 'liquidacion_ticketera', descripcion: 'UNPARDE Edició Tardor',
    ventas_brutas: 6111, devoluciones: 1384, otros_ingresos: 388, comisiones: 454.93, neto_liquidado: 4660.07,
    partidas: [{ canal: '', importe: 5115 }],
  })
  assert.equal(ventasNetas(l), 5115)
  assert.equal(descuadre(l), 0)
  const r = calcularResumen(l, { iva: 10, incluido: true })
  assert.deepEqual(r.partidas, [{ concepto: 'Ventas', iva: 10, base: 4650, cuota: 465, total: 5115 }])
  assert.equal(r.base, 4650)
  assert.equal(r.cuota_iva, 465)
  assert.equal(r.total, 5115)
  assert.equal(r.avisos.length, 0)
  assert.equal(conceptoResumen(l), 'Liquidación UNPARDE Edició Tardor')

  // Sin tipo fijado: 21% y aviso
  const s = calcularResumen(l, null)
  assert.equal(s.partidas[0].iva, 21)
  assert.equal(s.base, 4227.27)
  assert.equal(s.total, 5115)
  assert.match(s.avisos[0], /Sin tipo de IVA fijado/)

  // Neto que no cuadra
  const m = calcularResumen({ ...l, neto_liquidado: 4600 }, { iva: 10, incluido: true })
  assert.ok(m.avisos.some((a) => /60,07€ de diferencia/.test(a)))
}

// 2) Cierre Z de restaurante con desglose de IVA (10% comida, 21% alcohol) → se usa el del documento
{
  const l = lectura({
    tipo_documento: 'cierre_caja', ventas_brutas: 1331, devoluciones: 0,
    desglose_iva: [{ tipo: 10, base: 1000, cuota: 100 }, { tipo: 21, base: 190.91, cuota: 40.09 }],
    efectivo: 331, tarjeta: 1000, partidas: [{ canal: '', importe: 1331 }],
  })
  assert.equal(descuadre(l), null) // un cierre no trae neto liquidado
  const r = calcularResumen(l, { iva: 10, incluido: true })
  assert.equal(r.iva_del_documento, true)
  assert.equal(r.partidas.length, 2)
  assert.equal(r.base, 1190.91)
  assert.equal(r.cuota_iva, 140.09)
  assert.equal(r.total, 1331)
  assert.ok(r.avisos.some((a) => /21%, distinto del fijado/.test(a)))
  // Con los dos tipos fijados (canal Barra al 21%), sin aviso
  const ok = calcularResumen(l, { iva: 10, incluido: true, canales: [{ nombre: 'Barra', iva: 21 }] })
  assert.equal(ok.avisos.length, 0)
}

// 3) Evento con canales a tipos distintos (Entradas 10%, Barra 21%), sin desglose en el documento
{
  const l = lectura({
    ventas_brutas: 2210, devoluciones: 0,
    partidas: [{ canal: 'Entradas', importe: 1100 }, { canal: 'barra', importe: 1210 }, { canal: '', importe: -100 }],
  })
  // Las partidas suman 2.210 = ventas netas
  const r = calcularResumen(l, { iva: 10, incluido: true, canales: [{ nombre: 'Entradas', iva: 10 }, { nombre: 'Barra', iva: 21 }] })
  assert.equal(r.partidas.length, 2)
  const p21 = r.partidas.find((p) => p.iva === 21)!
  assert.deepEqual(p21, { concepto: 'Ventas barra', iva: 21, base: 1000, cuota: 210, total: 1210 })
  const p10 = r.partidas.find((p) => p.iva === 10)!
  assert.equal(p10.total, 1000) // Entradas 1.100 − 100 sin canal (al tipo por defecto)
  assert.equal(r.total, 2210)

  // Partidas que no suman las ventas netas: todo al tipo por defecto, con aviso
  const mal = calcularResumen({ ...l, partidas: [{ canal: 'Barra', importe: 50 }] }, { iva: 10, incluido: true, canales: [{ nombre: 'Barra', iva: 21 }] })
  assert.equal(mal.partidas.length, 1)
  assert.equal(mal.partidas[0].iva, 10)
  assert.equal(mal.total, 2210)
  assert.ok(mal.avisos.some((a) => /no suman/.test(a)))
}

// 4) Informe de Stripe: bruto 2.000, reembolsos 100, comisiones 30,25, neto 1.869,75; IVA no incluido según la ficha
{
  const l = lectura({ tipo_documento: 'informe_pasarela', plataforma: 'Stripe', ventas_brutas: 2000, devoluciones: 100, comisiones: 30.25, neto_liquidado: 1869.75 })
  assert.equal(descuadre(l), 0)
  const r = calcularResumen(l, { iva: 21, incluido: false })
  assert.equal(r.base, 1900)
  assert.equal(r.cuota_iva, 399)
  assert.equal(r.total, 2299)
}

// 5) Sin ventas leídas
{
  const r = calcularResumen(lectura({}), { iva: 10, incluido: true })
  assert.equal(r.partidas.length, 0)
  assert.ok(r.avisos.some((a) => /No se han encontrado las ventas/.test(a)))
}

// 6) Numeración R-AAAA-NNNN
assert.equal(siguienteNumero([], 2026), 'R-2026-0001')
assert.equal(siguienteNumero(['R-2026-0001', 'R-2026-0007', 'R-2025-0040', 'F2026-0003', null], 2026), 'R-2026-0008')
assert.equal(siguienteNumero(['R-2025-0040'], 2026), 'R-2026-0001')

// 7) El 347 no cuenta las ventas al público de los resúmenes
{
  const fac = (base: number, o: Partial<FacturaT> = {}): FacturaT => ({
    fecha: '2026-11-14', estado: 'cobrada', base, cuota_iva: base * 0.1, cuota_irpf: 0, total: base * 1.1, cliente: { nombre: 'Ventas al público · Fever', nif: null }, fecha_cobro: null, resumen: null, ...o,
  } as FacturaT)
  const d: DatosEmpresa = {
    perfil: { id: 'e', nombre: 'Eventos SL', nif: 'B12345678', fiscal: { forma: 'sociedad', is: 'general', iva: [] } },
    facturas: [fac(4650), fac(10000, { cliente: { nombre: 'Ventas al público', nif: null } as FacturaT['cliente'] }), fac(5000, { cliente: { nombre: 'Sala SL', nif: 'B99999999', pais: 'España' } as FacturaT['cliente'] })],
    gastos: [], nominas: [], presentados: [], trabajadores: 0,
  }
  const r = modelosDelTrimestre(d, 2026, 4)
  const m347 = r.modelos.find((x) => x.modelo === '347')!
  assert.ok(m347, 'hay 347 por Sala SL')
  assert.equal(m347.desglose.length, 1)
  assert.match(m347.desglose[0].texto, /Sala SL/)
  // Y el 303 sí cuenta las ventas de los resúmenes
  const m303 = r.modelos.find((x) => x.modelo === '303')!
  assert.ok(m303.importe > 1900)
}

console.log('Resumen de ventas: todas las pruebas pasan')
