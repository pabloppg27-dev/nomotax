/**
 * Prueba del preaviso de 48 horas laborables de los llamamientos de fijos discontinuos.
 *   TZ=Europe/Madrid node test-data/probar-llamamientos.ts
 */
import assert from 'node:assert/strict'
import { comunidadDe, festivosDe } from '../src/lib/festivos.ts'
import { conPreaviso, horasDelDia, horasLaborablesEntre, horasTotales, ordenarDias, primerDiaConPreaviso } from '../src/lib/llamamientos.ts'

let n = 0
const ok = (cond: unknown, msg: string) => {
  assert.ok(cond, msg)
  n++
  console.log(`✓ ${msg}`)
}
const sin = new Map<string, string>()
const cat = festivosDe(comunidadDe('Barcelona'))

ok(horasDelDia({ desde: '18:00', hasta: '21:00' }) === 3, '18:00–21:00 son 3 h')
ok(horasDelDia({ desde: '22:00', hasta: '02:00' }) === 4, '22:00–02:00 (cruza medianoche) son 4 h')
ok(horasTotales([{ fecha: '2026-12-11', desde: '18:00', hasta: '21:00' }, { fecha: '2026-12-12', desde: '17:30', hasta: '21:00' }]) === 6.5, 'dos servicios suman 6,5 h')

// Miércoles 2/12/2026 a las 10:00
const mie = new Date('2026-12-02T10:00:00')
ok(horasLaborablesEntre(mie, new Date('2026-12-04T10:00:00'), sin) === 48, 'de miércoles a viernes a la misma hora: 48 h')
ok(horasLaborablesEntre(new Date('2026-12-04T10:00:00'), new Date('2026-12-07T10:00:00'), sin) === 24, 'de viernes a lunes: el fin de semana no cuenta (24 h)')
ok(conPreaviso([{ fecha: '2026-12-04', desde: '10:00', hasta: '13:00' }], sin, mie), 'viernes 10:00 pedido el miércoles 10:00: en plazo')
ok(!conPreaviso([{ fecha: '2026-12-04', desde: '09:00', hasta: '12:00' }], sin, mie), 'viernes 09:00: fuera de plazo')
ok(!conPreaviso([{ fecha: '2026-12-12', desde: '18:00', hasta: '21:00' }, { fecha: '2026-12-03', desde: '18:00', hasta: '21:00' }], sin, mie), 'manda el primer día aunque esté al final de la lista')

// Viernes 4/12 a las 12:00 para el martes 8/12 (Inmaculada, festivo en Cataluña)
const vie = new Date('2026-12-04T12:00:00')
ok(cat.has('2026-12-08'), 'el 8 de diciembre es festivo en Cataluña')
ok(horasLaborablesEntre(vie, new Date('2026-12-09T12:00:00'), cat) === 48, 'viernes 12:00 → miércoles 12:00 con el 8 festivo: 48 h (sin festivo serían 72)')
ok(horasLaborablesEntre(vie, new Date('2026-12-09T12:00:00'), sin) === 72, 'mismo tramo sin festivos: 72 h')
ok(!conPreaviso([{ fecha: '2026-12-09', desde: '11:00', hasta: '14:00' }], cat, vie), 'por el festivo, el miércoles 9 a las 11:00 ya no llega')
ok(primerDiaConPreaviso('18:00', cat, vie) === '2026-12-09', 'primer día a las 18:00 pidiendo el viernes 12:00: miércoles 9')
ok(primerDiaConPreaviso('18:00', sin, mie) === '2026-12-04', 'sin festivos, el miércoles 10:00 → viernes 4 a las 18:00')

const ord = ordenarDias([
  { fecha: '2026-12-12', desde: '18:00', hasta: '21:00' },
  { fecha: '2026-12-11', desde: '18:00', hasta: '21:00' },
  { fecha: '2026-12-11', desde: '18:00', hasta: '22:00' },
  { fecha: '', desde: '18:00', hasta: '21:00' },
])
ok(ord.length === 2 && ord[0].fecha === '2026-12-11', 'ordena, quita repetidos y vacíos')

console.log(`\n${n} comprobaciones correctas`)
