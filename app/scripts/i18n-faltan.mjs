// Frases de t('…') que aún no tienen traducción al inglés en src/lib/en.ts (y las del diccionario que ya no se usan).
// Uso (en app/): node scripts/i18n-faltan.mjs            → lista lo que falta
//                node scripts/i18n-faltan.mjs --plantilla → además, líneas listas para pegar en en.ts
//                node scripts/i18n-faltan.mjs --sobran    → además, las del diccionario que no se encuentran
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { EN } from '../src/lib/en.ts'

const archivos = []
const recorrer = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f)
    if (statSync(p).isDirectory()) recorrer(p)
    else if (/\.(tsx?|mjs)$/.test(f) && !p.endsWith('en.ts')) archivos.push(p)
  }
}
recorrer('src')

// t('…'), t("…") o t(`…`) sin ${}: la frase en español es la clave
const re = /(?<![\w$.])(?:t|tr|tx)\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g
const usadas = new Map()
for (const f of archivos) {
  const s = readFileSync(f, 'utf8')
  for (const m of s.matchAll(re)) {
    const k = (m[1] ?? m[2] ?? m[3]).replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n')
    if (!usadas.has(k)) usadas.set(k, f)
  }
}
const faltan = [...usadas].filter(([k]) => !(k in EN))
const sobran = Object.keys(EN).filter((k) => !usadas.has(k))
console.log(`${usadas.size} frases · ${faltan.length} sin traducir · ${sobran.length} en el diccionario sin usar`)
for (const [k, f] of faltan) console.log(`  falta  ${JSON.stringify(k)}  (${f})`)
// Ojo: algunas se usan con una variable (t(NOMBRE_ROL[rol]), t(g.titulo)…) y aquí salen como «sin usar»
if (process.argv.includes('--sobran')) for (const k of sobran) console.log(`  sobra  ${JSON.stringify(k)}`)
if (process.argv.includes('--plantilla')) for (const [k] of faltan) console.log(`  ${JSON.stringify(k)}: ${JSON.stringify(k)},`)
process.exitCode = faltan.length ? 1 : 0
