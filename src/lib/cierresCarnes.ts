/**
 * DISTRIBUCIÓN DE CARNES — LA IMPORTACIÓN CON SU BANDA
 * ----------------------------------------------------
 * El punto sale de UN `.xlsx` con DOS hojas:
 *
 *  · `porcentaje`  → SEGMENTO | PTOS. | SUGERIDO: cuánto paga cada
 *    segmento y cuánto debería valer (8 % para PARRILLERO).
 *  · `distribucion` → SUCURSAL | un columna por segmento | … | MES | AÑO:
 *    el % real de cada tienda en cada segmento (9,17 % para Acacias).
 *
 * LA REGLA: cada celda se juzga contra la banda del SU sugerido con
 * TOLERANCIA puntos porcentuales para arriba y para abajo —8 % admite
 * de 6,5 % a 9,5 %—. Si cayó dentro, la tienda SE GANA los PTOS de ese
 * segmento (PARRILLERO paga 1). El % de la TIENDA es
 * `ptos ganados / ptos en juego × 100` y el del PUNTO es el PROMEDIO
 * simple de las tiendas del archivo —cada tienda pesa lo misma—.
 *
 * Sólo entran las sucursales que trae el archivo: una del catálogo que
 * no venga no se evalúa ni hunde el promedio (decisión del equipo).
 *
 * Los porcentajes llegan como DECIMALES (0,08 = 8 %), como los escribe
 * Excel; `aPorcentaje` los pasa a puntos.
 */

/** Los puntos porcentuales de tolerancia, iguales para todos los segmentos. */
export const TOLERANCIA_CARNES = 1.5

/** Las doce primeras letras del mes, como las escribe la hoja. */
const MESES = [
  'ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN',
  'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'
] as const

/** Un segmento con lo que paga y su banda. */
export interface SegmentoCarnes {
  nombre: string
  /** Los puntos que otorga esa columna si la tienda cae en la banda. */
  ptos: number
  /** El % sugerido (8 para PARRILLERO). */
  sugerido: number
  bandaMin: number
  bandaMax: number
}

/** Lo que hizo una tienda en UN segmento. */
export interface CeldaCarnes {
  segmento: string
  /** El % real de la tienda en ese segmento. */
  real: number
  /** ¿Cayó dentro de la banda? Es lo que gana los puntos. */
  ok: boolean
}

/** Una tienda del archivo: sus puntos y su %. */
export interface SucursalCarnes {
  /** El nombre tal cual del archivo; el cruce con el catálogo es de la tabla. */
  sucursal: string
  /** Los puntos que se ganó (de los `totalPtos` en juego). */
  ptos: number
  /** `ptos / totalPtos × 100`. */
  porcentaje: number
  celdas: CeldaCarnes[]
}

/** El resultado del punto, con todo lo que muestra el detalle. */
export interface ResultadoCarnes {
  /** El PROMEDIO de las tiendas del archivo; null si no hay con qué. */
  porcentaje: number | null
  resumen: string
  segmentos: SegmentoCarnes[]
  sucursales: SucursalCarnes[]
  /** La suma de los PTOS de la hoja `porcentaje` (10 en la partida actual). */
  totalPtos: number
}

/**
 * Un número de la hoja a %: Excel guarda 0,08 para el 8 %. Un valor ya
 * en puntos (8) se queda como está, así un archivo reescrito a mano con
 * números enteros también se lee.
 *
 * Se REDONDEA a dos decimales —9,17 %— antes de juzgar la banda: es el
 * número que el equipo lee en el archivo, y contra ese se compara.
 */
function aPorcentaje(valor: number): number {
  const puntos = Math.abs(valor) <= 1 ? valor * 100 : valor
  return Math.round(puntos * 100) / 100
}

/** Para cruzar la hoja `porcentaje` con las columnas de `distribucion`. */
function llave(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

/** El número de una celda, o null si no lo es (una celda vacía no juega). */
function numero(celda: unknown): number | null {
  if (typeof celda === 'number' && Number.isFinite(celda)) return celda
  if (typeof celda === 'string' && celda.trim() !== '') {
    const n = Number(celda.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n)) return n
  }
  return null
}

/** `2026-11` → `NOV`, que es como la hoja escribe el mes. */
function mesDe(periodo: string): string {
  const mes = Number(periodo.split('-')[1])
  return MESES[mes - 1] ?? ''
}

/**
 * LA LECTURA DEL ARCHIVO, con la regla de arriba.
 *
 * Lanza con un mensaje claro si el archivo no tiene las dos hojas, si la
 * hoja no es de ESTE período o si no trae nada que puntuar — el `catch`
 * de la pantalla lo muestra tal cual.
 */
export function distribucionCarnesDelXlsx(
  hojas: { porcentaje: readonly unknown[][]; distribucion: readonly unknown[][] },
  periodo: string
): ResultadoCarnes {
  const segmentos = segmentosDe(hojas.porcentaje)
  if (segmentos.length === 0) {
    throw new Error(
      'La hoja «porcentaje» no trae segmentos con sus PTOS: revisá que sea el archivo de Distribución de carnes.'
    )
  }
  validarPeriodo(hojas.distribucion, periodo)

  const totalPtos = segmentos.reduce((s, x) => s + x.ptos, 0)
  const porColumna = new Map(segmentos.map((x) => [llave(x.nombre), x]))
  const cabecera = hojas.distribucion[0] ?? []
  const columnas = cabecera.map((c, i) => ({ i, seg: porColumna.get(llave(String(c ?? ''))) }))
  const conSegmento = columnas.filter((c): c is { i: number; seg: SegmentoCarnes } => !!c.seg)
  if (conSegmento.length === 0) {
    throw new Error(
      'La hoja «distribucion» no trae ninguna columna de las de la hoja «porcentaje»: revisá que el archivo esté completo.'
    )
  }

  const sucursales: SucursalCarnes[] = []
  for (const fila of hojas.distribucion.slice(1)) {
    const nombre = String(fila[0] ?? '').trim()
    if (!nombre) continue
    const celdas: CeldaCarnes[] = []
    let ptos = 0
    for (const { i, seg } of conSegmento) {
      const crudo = numero(fila[i])
      // Sin número en esa celda no se evalúa el segmento: tampoco se le
      // restan los puntos a la tienda (no hay dato, no hay falta).
      if (crudo === null) continue
      const real = aPorcentaje(crudo)
      const ok = real >= seg.bandaMin && real <= seg.bandaMax
      if (ok) ptos += seg.ptos
      celdas.push({ segmento: seg.nombre, real, ok })
    }
    if (celdas.length === 0) continue
    sucursales.push({
      sucursal: nombre,
      ptos,
      porcentaje: totalPtos > 0 ? Math.round((ptos / totalPtos) * 10000) / 100 : 0,
      celdas
    })
  }

  if (sucursales.length === 0) {
    throw new Error(
      'La hoja «distribucion» no trae ninguna sucursal con datos: revisá que el archivo esté completo.'
    )
  }

  const promedio =
    Math.round(
      (sucursales.reduce((s, x) => s + x.porcentaje, 0) / sucursales.length) * 100
    ) / 100
  const ganan = sucursales.filter((s) => s.celdas.some((c) => c.ok)).length

  return {
    porcentaje: promedio,
    resumen: `${sucursales.length} ${sucursales.length === 1 ? 'sucursal' : 'sucursales'} · ${
      segmentos.length
    } segmentos (${totalPtos} puntos en juego) · promedio ${promedio} % · ${ganan} con al menos un segmento en banda`,
    segmentos,
    sucursales,
    totalPtos
  }
}

/** Los segmentos de la hoja `porcentaje`, con su banda ya armada. */
function segmentosDe(hoja: readonly unknown[][]): SegmentoCarnes[] {
  const salida: SegmentoCarnes[] = []
  for (const fila of hoja.slice(1)) {
    const nombre = String(fila[0] ?? '').trim()
    const ptos = numero(fila[1])
    const sugeridoCrudo = numero(fila[2])
    if (!nombre || ptos === null || sugeridoCrudo === null) continue
    const sugerido = aPorcentaje(sugeridoCrudo)
    salida.push({
      nombre,
      ptos,
      sugerido,
      // La banda es SIMÉTRICA: el mismo número de puntos para arriba y
      // para abajo, igual para todos los segmentos.
      bandaMin: Math.round((sugerido - TOLERANCIA_CARNES) * 100) / 100,
      bandaMax: Math.round((sugerido + TOLERANCIA_CARNES) * 100) / 100
    })
  }
  return salida
}

/**
 * LA HOJA ES DEL PERÍODO QUE SE ESTÁ CERRANDO: la traen las columnas MES
 * y AÑO. Un archivo de otro mes no sirve para este corte y se corta acá
 * antes de declarar un número que no corresponde.
 */
function validarPeriodo(distribucion: readonly unknown[][], periodo: string): void {
  const cabecera = (distribucion[0] ?? []).map((c) => llave(String(c ?? '')))
  const iMes = cabecera.indexOf('MES')
  // `llave` deja «AÑO» como «ANO» (se quita la tilde al normalizar).
  const iAno = cabecera.indexOf('ANO')
  if (iMes < 0 || iAno < 0) return // la hoja no trae la fecha: no se valida
  const fila = distribucion[1] ?? []
  const mes = llave(String(fila[iMes] ?? ''))
  const ano = String(fila[iAno] ?? '').trim()
  if (!mes || !ano) return
  const [anoPeriodo] = periodo.split('-')
  if (mes !== mesDe(periodo) || ano !== anoPeriodo) {
    throw new Error(
      `El archivo es de ${mes}/${ano} y el cierre es de ${mesDe(periodo)}/${anoPeriodo}: importá el reporte de ESTE período.`
    )
  }
}
