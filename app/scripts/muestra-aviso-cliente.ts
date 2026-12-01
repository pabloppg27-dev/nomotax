// Correos de ejemplo del aviso al cliente (impuesto presentado y documento con plazo) con el código real
// (src/lib/correoAvisoCliente.ts):   node scripts/empaquetar-facturar.mjs avisar-cliente --muestra
import { writeFileSync } from 'node:fs'
import { asuntoAvisoCliente, htmlAvisoCliente, type DatosAvisoCliente } from '../src/lib/correoAvisoCliente'

const impuesto: DatosAvisoCliente = {
  tipo: 'impuesto',
  empresa: 'Nova Hiring',
  nombre: null,
  impuesto: { modelo: '303', anio: 2026, periodo: '3T', resultado: 'ingresar', importe: 2341.18, fecha_presentacion: '2026-10-20', notas: 'Domiciliado: se cargará el 20/10', file_path: 'x.pdf' },
}
const documento: DatosAvisoCliente = {
  tipo: 'documento',
  empresa: 'Nova Hiring',
  nombre: null,
  doc: { titulo: 'Requerimiento IVA 2T 2026', tipo: 'requerimiento', organismo: 'AEAT', fecha: '2026-11-27', fecha_limite: '2026-12-11', notas: null },
}
const sinPlazo: DatosAvisoCliente = {
  tipo: 'documento',
  empresa: 'Nova Hiring',
  nombre: null,
  doc: { titulo: 'Certificado de estar al corriente con Hacienda', tipo: 'certificado', organismo: 'AEAT', fecha: '2026-11-30', fecha_limite: null, notas: null },
}
writeFileSync('test-data/Muestra correo aviso cliente - documento.html', htmlAvisoCliente(sinPlazo))
writeFileSync('test-data/Muestra correo aviso cliente - impuesto presentado.html', htmlAvisoCliente(impuesto))
writeFileSync('test-data/Muestra correo aviso cliente - documento con plazo.html', htmlAvisoCliente(documento))
console.log(`✓ test-data/Muestra correo aviso cliente - … (3 correos)\n  «${asuntoAvisoCliente(impuesto)}»\n  «${asuntoAvisoCliente(documento)}»\n  «${asuntoAvisoCliente(sinPlazo)}»`)
