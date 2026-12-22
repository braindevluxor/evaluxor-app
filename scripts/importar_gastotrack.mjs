/**
 * IMPORTADOR DEL HISTÓRICO DE APPSHEET → GASTOTRACK
 * --------------------------------------------------
 * Carga el CSV que exportó AppSheet (`AppSheet.ViewData.*.csv`, separado
 * por `;`, UTF-8 con BOM, números a la venezolana) en `gastotrack_gasto`.
 *
 *   SUPABASE_ACCESS_TOKEN=<personal access token> \
 *   SUPABASE_PROJECT_REF=<ref del proyecto> \
 *   node scripts/importar_gastotrack.mjs "C:/Users/.../AppSheet.ViewData.2026-12-13.csv"
 *
 * - Corre por la Management API como dueño de la tabla: no necesita token
 *   de GastoTrack ni sesión de EvaLuxor.
 * - IDEMPOTENTE: cada fila lleva su `ID` de AppSheet en `codigo_appsheet`
 *   (único), así que volver a correr el mismo archivo no duplica nada
 *   (`on conflict do nothing`).
 * - Lo que NO se migra: DIA, MES, Año y Meses (derivados de la fecha) y la
 *   última columna vacía del export.
 */
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

const token = process.env.SUPABASE_ACCESS_TOKEN
const ref = process.env.SUPABASE_PROJECT_REF
const ruta = process.argv[2]

if (!token || !ref || !ruta) {
  console.error('Uso: SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… node scripts/importar_gastotrack.mjs <csv>')
  process.exit(1)
}

/** `1.234,56` → 1234.35; vacío → null. El punto es de miles, la coma decimal. */
function numero(texto) {
  const t = (texto ?? '').trim()
  if (!t) return null
  const n = Number(t.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** `dd/mm/aaaa` → `aaaa-mm-dd`; vacío → null. */
function fecha(texto) {
  const t = (texto ?? '').trim()
  if (!t) return null
  const [d, m, a] = t.split('/')
  if (!d || !m || !a) return null
  return `${a.padStart(4, '0')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}

/** Texto a literal SQL: se duplican las comillas simples. Las columnas de
 *  texto son `not null default ''`, así que el vacío va como cadena vacía
 *  y nunca como NULL (los defaults los pone la tabla). */
function texto(t) {
  const v = (t ?? '').trim()
  return `'${v.replace(/'/g, "''")}'`
}

/** Los numéricos son `not null default 0`: vacío = 0, nunca NULL. */
function literalNumero(n) {
  return n === null ? '0' : String(n)
}

function literalFecha(iso) {
  return iso === null ? 'null' : `'${iso}'`
}

const COLUMNAS = [
  'codigo_appsheet', 'fecha', 'sucursal', 'razon_social', 'concepto', 'numero_factura',
  'fecha_factura', 'metodo_pago', 'monto_bs', 'tasa_cambio', 'conversion', 'divisa',
  'total', 'fecha_registro', 'observaciones', 'departamento', 'documento_adjunto',
  'creado_por', 'actualizado_por',
]

const POR_LOTE = 500

async function consultar(sql) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  })
  if (!r.ok) {
    const detalle = await r.text()
    throw new Error(`${r.status}: ${detalle.slice(0, 600)}`)
  }
  return r.json()
}

// --- lectura del CSV -------------------------------------------------------
//
// OJO: el export trae campos MULTILÍNEA (observaciones con salto de línea,
// tipo «IDA SABADO… \n REGRESO SABADO…»). Se acumula la línea hasta que las
// comillas quedan balanceadas: leer línea por línea parte esas filas en dos
// y termina metiendo renglones basura con el ID roto.

const rl = createInterface({ input: createReadStream(ruta, { encoding: 'utf8' }), crlfDelay: Infinity })

/** Devuelve los campos y si la línea cerró todas sus comillas. */
function parsear(linea) {
  const campos = []
  let actual = ''
  let dentro = false
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i]
    if (dentro) {
      if (c === '"') {
        if (linea[i + 1] === '"') { actual += '"'; i++ } else { dentro = false }
      } else actual += c
    } else if (c === '"') dentro = true
    else if (c === ';') { campos.push(actual); actual = '' }
    else actual += c
  }
  campos.push(actual)
  return { campos, completo: !dentro }
}

const filas = []
let idx = null
let ignoradas = 0
let pendiente = false
let acumulado = ''

for await (const linea of rl) {
  acumulado = pendiente ? `${acumulado}\n${linea}` : linea
  const { campos, completo } = parsear(acumulado)
  if (!completo) {
    pendiente = true
    continue
  }
  pendiente = false

  if (idx === null) {
    const cabecera = campos.map((c) => c.replace(/^\uFEFF/, '').trim())
    idx = Object.fromEntries(cabecera.map((nombre, i) => [nombre, i]))
    for (const requerida of ['ID', 'Fecha', 'Departamento', 'TOTAL']) {
      if (!(requerida in idx)) throw new Error(`El CSV no trae la columna «${requerida}»`)
    }
    continue
  }
  if (!acumulado.trim()) continue
  const c = campos
  const g = (nombre) => (idx[nombre] === undefined ? '' : (c[idx[nombre]] ?? '').trim())
  const id = g('ID')
  if (!id) { ignoradas++; continue }
  filas.push([
    texto(id),
    literalFecha(fecha(g('Fecha'))),
    texto(g('Sucursal')),
    texto(g('Razón Social')),
    texto(g('Concepto')),
    texto(g('Número de factura')),
    literalFecha(fecha(g('Fecha de factura'))),
    texto(g('Metodo de pago')),
    literalNumero(numero(g('MONTO BS.'))),
    literalNumero(numero(g('Tasa de cambio'))),
    literalNumero(numero(g('Conversión'))),
    texto(g('DIVISAS')),
    literalNumero(numero(g('TOTAL'))),
    literalFecha(fecha(g('Fecha de registro'))),
    texto(g('Observaciones')),
    texto(g('Departamento')),
    texto(g('Documento Adjunto')),
    "'appsheet'", // creado_por: quién trajo la fila (la app vieja)
    "'appsheet'",
  ])
}

console.log(`Filas leídas: ${filas.length}${ignoradas ? ` (sin ID, ignoradas: ${ignoradas})` : ''}`)

// --- carga por lotes -------------------------------------------------------

// Sólo para rehacer una importación mal hecha: borra TODO el registro.
// Uso consciente, con la variable explícita — el modo normal es idempotente.
if (process.env.GASTOTRACK_LIMPIAR === '1') {
  console.log('GASTOTRACK_LIMPIAR=1 → se borra todo el contenido de gastotrack_gasto…')
  await consultar('delete from public.gastotrack_gasto;')
}

const [antes] = await consultar(`select count(*)::int as n from public.gastotrack_gasto`)

let insertadas = 0
for (let i = 0; i < filas.length; i += POR_LOTE) {
  const lote = filas.slice(i, i + POR_LOTE)
  const values = lote.map((f) => `(${f.join(', ')})`).join(',\n    ')
  const sql = `
    insert into public.gastotrack_gasto (${COLUMNAS.join(', ')})
    values
    ${values}
    on conflict (codigo_appsheet) do nothing;`
  await consultar(sql)
  insertadas += lote.length
  process.stdout.write(`\r  … ${Math.min(i + POR_LOTE, filas.length)}/${filas.length} procesadas`)
}
console.log()

// --- verificación ------------------------------------------------------------

const [luego] = await consultar(`select count(*)::int as n from public.gastotrack_gasto`)
const [{ n: conFecha }] = await consultar(
  `select count(*)::int as n from public.gastotrack_gasto where fecha is not null`
)
const [{ n: deptos }] = await consultar(
  `select count(distinct departamento)::int as n from public.gastotrack_gasto where departamento <> ''`
)

const nuevas = luego.n - antes.n
console.log('Listo.')
console.log('  procesadas:        ' + insertadas)
console.log('  nuevas en la base: ' + nuevas + ' — repetidas del archivo (ya importadas): ' + (insertadas - nuevas))
console.log('  total en la base:  ' + luego.n + ' gastos (' + conFecha + ' con fecha, ' + deptos + ' departamentos)')
