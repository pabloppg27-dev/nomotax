// Correos de ejemplo del envío de nóminas con el código real (src/lib/correoNominas.ts y plantillasCorreo.ts):
//   node scripts/empaquetar-facturar.mjs enviar-nominas --muestra
// Datos inventados (nóminas de noviembre de 2026 de una empresa de ejemplo).
import { writeFileSync } from 'node:fs'
import { htmlPagoNominas, textoMes, type DatosPagoNominas } from '../src/lib/correoNominas'
import { correoDePlantilla, htmlCorreoPlantilla, type DisenoPlantilla } from '../src/lib/plantillasCorreo'

const diseno: DisenoPlantilla = { empresa: 'Nova Hiring', color: '#CDF564', cabecera: null, logo: null, respuesta: 'hola@novahiring.example', telefono: '+34 600 000 000' }

const pago: DatosPagoNominas = {
  empresa: diseno.empresa,
  anio: 2026,
  mes: 11,
  lineas: [
    { nombre: 'Adrià Puig Soler', iban: 'ES9121000418450200051332', neto: 1834.27, tipo: 'mensual' },
    { nombre: 'Laura García Martín', iban: 'ES7620770024003102575766', neto: 2105.6, tipo: 'mensual' },
    { nombre: 'Nicolás Ferrer Vidal', iban: null, neto: 1499.12, tipo: 'mensual' },
    { nombre: 'Pau Raset Costa', iban: 'ES1000492352082414205416', neto: 1712.4, tipo: 'mensual' },
  ],
  bruto: 9120,
  ssEmpresa: 2900.16,
  ssTrabajador: 593.86,
  irpf: 1374.75,
  archivo: 'Nominas-2026-11-Nova-Hiring.pdf',
}
writeFileSync('test-data/Muestra correo nóminas - pendientes de pago (propietario).html', htmlPagoNominas(pago, diseno))

const vars = { trabajador: 'Laura García Martín', mes: textoMes(2026, 11), empresa: diseno.empresa, archivo: 'Nomina-2026-11-Laura-Garcia-Martin.pdf' }
const c = correoDePlantilla('nomina', {}, vars)
writeFileSync('test-data/Muestra correo nóminas - trabajador.html', htmlCorreoPlantilla('nomina', c.mensaje, vars, diseno))
console.log(`✓ test-data/Muestra correo nóminas - … (2 correos) · asunto trabajador: «${c.asunto}»`)
