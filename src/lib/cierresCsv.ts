/**
 * IMPORTACIÓN DEL CSV DE «SALDOS NEGATIVOS»
 * ------------------------------------------
 * Lee el *Reporte de disponibilidad de inventario* que exporta el sistema
 * de inventario —separador `;`, coma decimal— y resuelve el punto del
 * corte, para declararlo sin tipear.
 *
 * LA REGLA: el punto es BINARIO. **100 % sólo si NO hay NINGÚN negativo**
 * con la última recepción de hace **MÁS de 3 días** —la fecha está en la
 * columna «Ult. Cant. Recibida»—; si hay al menos uno, **0 %**.
 *
 * FUERA DEL CÁLCULO: los negativos SIN FECHA no entran ni al numerador ni
 * al denominador —no tienen cuándo se recibió por última vez, así que no
 * se pueden juzgar—. Si nadie trae fecha, no hay de dónde calcular y el
 * porcentaje sale en `null` (la pantalla no declara nada).
 *
 * Todo puro y con `hoy` como parámetro, para probarlo con fechas fijas.
 */

/** Lo que se calcula del archivo, con sus conteos (para el aviso en pantalla). */
export interface ResultadoSaldosNegativos {
  /** Filas con `Cantidad en Mano` negativa: los que interesan. */
  negativos: number
  /** De esos, con fecha de última recepción: los únicos que entran al %. */
  conFecha: number
  /** Sin fecha (o ilegible): fuera del cálculo. */
  sinFecha: number
  /** Con fecha de hace MÁS de 3 días. */
  rezagados: number
  /** 100 si no hay rezagados, 0 si hay al menos uno; null = sin datos. */
  porcentaje: number | null
  /**
   * EL DESGLOSE POR LOCALIZACIÓN de los negativos —SKU (renglones) y la
   * suma de sus unidades en valor absoluto—, de la que más debe a la que
   * menos. Incluye los que no tienen fecha: la deuda es la misma, aunque
   * no entre al cálculo del %.
   */
  localizaciones: LocalizacionSaldos[]
}

/** Los negativos de una localización del reporte. */
export interface LocalizacionSaldos {
  /** El texto tal cual de la columna «Localización». */
  localizacion: string
  /** Cuántos SKU de esa localización están en negativo. */
  skus: number
  /** Unidades en negativo, en valor absoluto (redondeada a 2 decimales). */
  unidades: number
  /** Con fecha de última recepción: los que entran al cálculo del %. */
  conFecha: number
  /** Sin fecha (o ilegible): fuera del cálculo. */
  sinFecha: number
  /** Con fecha de hace MÁS de 3 días: los que NO cumplen. */
  rezagados: number
}

/** `8/12/2025` o `08/12/2025` → `2025-12-08`; null si no es una fecha. */
function isoDe(fecha: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(fecha.trim().replace(/^"|"$/g, ''))
  if (!m) return null
  const dia = Number(m[1])
  const mes = Number(m[2])
  if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return null
  return `${m[3]}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

/**
 * Una cantidad del reporte: coma decimal (`-2349,407`) o punto decimal
 * (`-40.3`), con miles con punto (`1.234,56`). NaN si no es número.
 */
function numeroDe(texto: string): number {
  const t = texto.trim().replace(/^"|"$/g, '')
  if (!t) return Number.NaN
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
}

/** Resta días a una fecha ISO (`YYYY-MM-DD`), en horario local. */
function restarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number)
  const f = new Date(a, (m ?? 1) - 1, (d ?? 1) - dias)
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

/**
 * EL PUNTO, de un CSV. Lanza con mensaje claro si el archivo no es el
 * esperado (falta una columna o está vacío): un error que se avisa en
 * pantalla es mejor que un 0 % inventado.
 */
export function saldosNegativosDelCsv(texto: string, hoy: string): ResultadoSaldosNegativos {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length < 2) {
    throw new Error('El archivo está vacío: exportá el Reporte de disponibilidad de inventario.')
  }

  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colCantidad = cabecera.indexOf('Cantidad en Mano')
  const colFecha = cabecera.indexOf('Ult. Cant. Recibida')
  if (colCantidad === -1 || colFecha === -1) {
    const falta = colCantidad === -1 ? 'Cantidad en Mano' : 'Ult. Cant. Recibida'
    throw new Error(`El archivo no tiene la columna «${falta}»: usá el Reporte de disponibilidad de inventario.`)
  }
  // El desglose es por ESTA columna; si el reporte no la trae, todo va a un
  // solo grupo genérico en vez de romper la importación.
  const colLocalizacion = cabecera.indexOf('Localización')

  // «Más de 3 días»: el corte es hoy MENOS 3 — el día exacto del corte
  // todavía cuenta como procesado a tiempo, el anterior ya no.
  const corte = restarDias(hoy, 3)
  let negativos = 0
  let conFecha = 0
  let sinFecha = 0
  let rezagados = 0
  const porLocalizacion = new Map<string, { skus: number; unidades: number; conFecha: number; sinFecha: number; rezagados: number }>()

  for (const linea of lineas.slice(1)) {
    const c = linea.split(';')
    // El reporte ya viene con negativos, pero el filtro es la regla: sólo
    // un saldo NEGATIVO puede ser «saldo negativo sin procesar».
    const cantidad = numeroDe(c[colCantidad] ?? '')
    if (!(cantidad < 0)) continue
    negativos++
    // EL DESGLOSE: cada negativo suma a su localización (aunque no tenga
    // fecha — la deuda es la misma, aunque no entre al cálculo del %).
    const nombre =
      (colLocalizacion === -1 ? '' : c[colLocalizacion] ?? '').trim().replace(/^"|"$/g, '') || 'Sin localización'
    const grupo = porLocalizacion.get(nombre) ?? { skus: 0, unidades: 0, conFecha: 0, sinFecha: 0, rezagados: 0 }
    grupo.skus += 1
    grupo.unidades += Math.abs(cantidad)
    porLocalizacion.set(nombre, grupo)

    const iso = isoDe(c[colFecha] ?? '')
    if (!iso) {
      sinFecha++
      grupo.sinFecha++
      continue
    }
    conFecha++
    grupo.conFecha++
    if (iso < corte) {
      rezagados++
      grupo.rezagados++
    }
  }

  const localizaciones = [...porLocalizacion.entries()]
    .map(([localizacion, g]) => ({
      localizacion,
      skus: g.skus,
      // Redondeado acá para que el número que se pinta sea exacto.
      unidades: Math.round(g.unidades * 100) / 100,
      conFecha: g.conFecha,
      sinFecha: g.sinFecha,
      rezagados: g.rezagados
    }))
    .sort((a, b) => b.unidades - a.unidades)

  return {
    negativos,
    conFecha,
    sinFecha,
    rezagados,
    porcentaje: conFecha === 0 ? null : rezagados === 0 ? 100 : 0,
    localizaciones
  }
}
