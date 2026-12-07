/**
 * IMPORTACIONES DEL CIERRE DE KPI DE COMPRAS
 * -------------------------------------------
 * Los parsers PUROS de los nueve indicadores de Compras: rentabilidad con
 * bandas por departamento, objetivos de ventas (crecimiento intermensual +
 * alcance de metas), devoluciones del Centro acotadas a su departamento,
 * frecuencia de despacho de proveedores y las dos reglas de órdenes de
 * compra que cruzan el Excel de OC con el reporte de despachos/recepciones.
 *
 * Los puntos MANUALES (Falla de mercancía y Pagos según factura) no traen
 * parser: se declaran a mano desde la pantalla. Comparativa de precios
 * ANTES era uno de ellos; hoy se importa del CSV del cuadro semanal del
 * Dpto. de Precios (ver `comparativaPreciosDelCsv`).
 *
 * Todo puro, con el período como parámetro y mensajes de error que dicen
 * QUÉ columna falta y QUÉ reporte hay que exportar — el mismo contrato que
 * `cierresCsv.ts`.
 */

import { finDePeriodo, isoDe, numeroDe } from './cierresCsv'
import { canonica, nucleoSucursal } from './sucursalesNombres'

/* --- RENTABILIDAD ---------------------------------------------------------- */

/**
 * La banda de utilidad aceptada para un departamento, en %. Los dos extremos
 * pueden venir en null por separado: el Líder define la banda de a pocos y
 * SÓLO se evalúa cuando están los dos — una banda a medias no es banda.
 */
export interface BandaRentabilidad {
  /** Utilidad mínima (inclusive); null = todavía sin cargar. */
  min: number | null
  /** Utilidad máxima (inclusive); null = todavía sin cargar. */
  max: number | null
}

/** Una fila del CSV de rentabilidad: departamento y su utilidad del mes. */
export interface FilaRentabilidad {
  /** El texto tal cual de la columna «Departamento». */
  departamento: string
  /** La utilidad en % (null si la celda no es número). */
  utilidad: number | null
  /** La banda cargada para ESTE departamento (null = todavía sin banda). */
  banda: BandaRentabilidad | null
  /** ¿La utilidad cae dentro de la banda? false si no hay banda. */
  cumple: boolean
}

/** Lo que se calcula del CSV de rentabilidad con sus bandas. */
export interface ResultadoRentabilidad {
  /** Una fila por departamento del archivo, en su orden. */
  filas: FilaRentabilidad[]
  /** Departamentos del archivo QUE ENTRAN AL CÁLCULO (sin los excluidos). */
  departamentos: number
  /**
   * Filas descartadas por estar fuera del cálculo — PRODUCCIÓN, SERVICIOS
   * GENERALes e IMPORTADOS: el resultado de IMPORTADOS se usa en SU cierre.
   */
  excluidos: number
  /** De esos, con banda definida y utilidad numérica: los únicos evaluables. */
  evaluables: number
  /** Los que caen dentro de su banda. */
  cumplen: number
  /**
   * % de departamentos DENTRO DE SU BANDA (×100). null si falta alguna banda
   * o alguna utilidad: sin banda no se puede juzgar al departamento, y
   * declarar un número con datos incompletos inventaría un resultado.
   */
  porcentaje: number | null
  /** El aviso para `avisar()`, con la cuenta de faltantes. */
  resumen: string
}

/**
 * La llave normalizada con la que se cruzan departamentos entre archivos.
 *
 * además de minúsculas y sin acentos, se quita la NUMERACIÓN del reporte
 * de ventas (`6 - CRESTA BASICA` → `cesta basica`): el archivo de metas
 * viene sin número (`CESTA BASICA`), y sin este paso los dos archivos no
 * cruzan y todas las filas quedan «Sin meta».
 */
function llaveDe(departamento: string): string {
  return departamento
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\d+\s*[-.)]?\s*/, '')
}

/**
 * Los departamentos FUERA del cálculo de rentabilidad de COMPRAS:
 * PRODUCCIÓN, SERVICIOS GENERALes, IMPORTADOS y MERCADEO. Sus filas no
 * entran ni al denominador ni al numerador —el resultado de IMPORTADOS, en
 * cambio, se usa en el cierre de KPI de Importados (su punto de Rentabilidad
 * es MANUAL, con su banda)—. Se comparan con `llaveDe`: «PRODUCCIÓN» y
 * «produccion» cuentan igual.
 */
const FUERA_DE_LA_RENTABILIDAD = new Set(
  ['PRODUCCION', 'SERVICIOS GENERALes', 'IMPORTADOS', 'MERCADEO'].map((d) => llaveDe(d))
)
// Nota: `llaveDe` pasa todo a minúsculas, así que las variantes con
// acentos o mayúsculas del reporte («PRODUCCIÓN», «Servicios Generales»)
// caen en la misma llave.

/** El listado, para los mensajes de error y el desglose. */
export const DEPARTAMENTOS_FUERA_DE_LA_RENTABILIDAD =
  'PRODUCCIÓN, SERVICIOS GENERALes, IMPORTADOS y MERCADEO'

/**
 * ¿Este departamento está fuera del cálculo de rentabilidad de Compras?
 * Se llama en el parseo Y en la evaluación. El reporte NUMERA los
 * departamentos («24 - PRODUCCION», «5 - CARNICERIA»), así que se quita
 * la numeración antes de comparar — y de paso una variante escrita
 * distinta («PRODUCCIÓN», «produccion») cae en la misma llave.
 */
function fueraDeLaRentabilidad(departamento: string): boolean {
  // `llaveDe` ya quita la numeración del reporte (`24 - PRODUCCION`).
  return FUERA_DE_LA_RENTABILIDAD.has(llaveDe(departamento))
}

/**
 * TODAS las filas del CSV de rentabilidad por departamento, en el orden del
 * archivo. Es el parseo COMÚN de los dos puntos que leen este mismo reporte:
 * Compras (todas, menos las de fuera) e Importados (SÓLO la suya) — cada
 * uno con su criterio, sobre el mismo archivo.
 *
 * Columnas: «Departamento» y «% Utilidad» — el reporte suele traer TAMBIÉN
 * la Utilidad en $, y la que se usa es la PORCENTAJE (si hay las dos, gana
 * la que trae el %). El valor puede venir con el símbolo pegado (`8,5%`).
 *
 * Se saltean los renglones incompletos (una línea partida por un campo
 * multilínea no es un departamento) y los sin departamento.
 */
/**
 * El ÍNDICE de la columna que TRAE uno de los textos — comparando todo en
 * MINÚSCULAS. Devuelve -1 si ninguna la trae.
 *
 * POR QUÉ NO UN `includes` A SECAS: los reportes del sistema salen unas
 * veces en Title Case («Departamento») y otras TODO EN MAYÚSCULAS
 * («DEPARTAMENTO;META;ALCANCE;…;SUCURSAL»), según quién los exporte — con
 * el nombre fijo, el segundo caía en «no tiene la columna «Departamento»»
 * aunque estuviera ahí.
 */
function indiceColumna(cabecera: readonly string[], ...buscados: string[]): number {
  const limpio = cabecera.map((h) => String(h ?? '').trim().toLowerCase())
  return limpio.findIndex((h) => buscados.some((b) => h.includes(b.toLowerCase())))
}

function filasDeRentabilidad(texto: string): {
  filas: { departamento: string; utilidad: number | null }[]
} {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error('El archivo está vacío: exportá el reporte de rentabilidad por departamento.')
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colDepto = indiceColumna(cabecera, 'Departamento')
  const normalizada = cabecera.map((h) => h.toLowerCase().replace(/\s+/g, ''))
  const colPct = normalizada.findIndex((h) => h.includes('%utilidad') || h.includes('utilidad%'))
  const colUtilidad = colPct !== -1 ? colPct : normalizada.findIndex((h) => h.includes('utilidad'))
  if (colDepto === -1 || colUtilidad === -1) {
    const falta = colDepto === -1 ? 'Departamento' : '% Utilidad'
    throw new Error(
      `El archivo no tiene la columna «${falta}»: usá el reporte de rentabilidad por departamento.`
    )
  }

  const filas: { departamento: string; utilidad: number | null }[] = []
  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    const departamento = (c[colDepto] ?? '').trim()
    if (!departamento) continue
    const utilidad = numeroDe((c[colUtilidad] ?? '').replace(/%/g, ''))
    filas.push({ departamento, utilidad: Number.isFinite(utilidad) ? utilidad : null })
  }
  if (filas.length === 0) {
    throw new Error('El archivo no trae departamentos: exportá el reporte de rentabilidad por departamento.')
  }
  return { filas }
}

/**
 * EL PUNTO, del CSV de rentabilidad por departamento (`;`, coma decimal).
 *
 * LA REGLA: cada departamento tiene una BANDA de utilidad (mín–máx) que se
 * define en la pantalla del cierre y se guarda en `cierre_indicador.config`;
 * el % es la FRACCIÓN de departamentos que cae dentro de SU banda.
 *
 * SIN BANDA COMPLETA no hay número: si a algún departamento le falta la
 * banda —o la utilidad no es número—, `porcentaje` sale en null y el
 * resumen dice cuántos faltan. Un % calculado sobre una parte de la lista
 * diría «100 %» con tres departamentos evaluados de quince.
 */
export function rentabilidadDelCsv(
  texto: string,
  bandas: Record<string, BandaRentabilidad>
): ResultadoRentabilidad {
  const todas = filasDeRentabilidad(texto).filas
  // FUERA DEL CÁLCULO: PRODUCCIÓN, SERVICIOS GENERALes, IMPORTADOS y
  // MERCADEO tampoco se muestran — la fila de IMPORTADOS, en cambio, es
  // justo la que usa SU cierre (ver `rentabilidadDeImportadosDelCsv`).
  const filas = todas.filter((f) => !fueraDeLaRentabilidad(f.departamento))
  const excluidos = todas.length - filas.length
  if (filas.length === 0) {
    throw new Error(
      excluidos > 0
        ? `El archivo sólo trae departamentos fuera del cálculo (${DEPARTAMENTOS_FUERA_DE_LA_RENTABILIDAD}): no hay de dónde calcular el punto.`
        : 'El archivo no trae departamentos: exportá el reporte de rentabilidad por departamento.'
    )
  }
  return evaluarRentabilidad(filas, bandas, excluidos)
}

/**
 * IMPORTADOS · el MISMO reporte de rentabilidad, con SU criterio: se juzga
 * SÓLO la fila de IMPORTADOS contra LA BANDA DEL PUNTO (`banda_min` /
 * `banda_max` del indicador, 31–34 en la semilla).
 *
 * EL % QUE DECLARA ES LA UTILIDAD DE ESA FILA (no una fracción): es
 * exactamente el número que se tecleaba a mano — el punto aprueba cuando
 * cae dentro de su banda (`alcanzaElPunto`), igual que antes.
 *
 * SIN BANDA COMPLETA no hay número (`porcentaje` en null): con la banda a
 * medias el punto se compararía contra el objetivo y aprobaría cualquier
 * utilidad, así que el archivo se guarda igual para poder definirla en la
 * tabla — el mismo patrón que Rentabilidad de Compras.
 */
export function rentabilidadDeImportadosDelCsv(
  texto: string,
  banda: BandaRentabilidad
): ResultadoRentabilidad {
  const todas = filasDeRentabilidad(texto).filas
  const fila = todas.find((f) => llaveDe(f.departamento) === 'importados')
  if (!fila) {
    throw new Error(
      `El archivo no trae la fila IMPORTADOS: usá el reporte de rentabilidad por departamento.`
    )
  }
  const utilidad = fila.utilidad
  const completa = banda.min !== null && banda.max !== null
  const evaluable = completa && utilidad !== null
  const cumple = evaluable && utilidad! >= banda.min! && utilidad! <= banda.max!
  const resumen = !completa
    ? 'CSV de rentabilidad: falta la banda del punto (mín–máx en «Pesos y objetivos»): el archivo queda guardado y el % se declara al completarla.'
    : utilidad === null
      ? 'CSV de rentabilidad: la fila IMPORTADOS no trae utilidad numérica: no hay de dónde calcular el punto.'
      : `CSV de rentabilidad: IMPORTADOS ${utilidad} % · banda ${banda.min}–${banda.max} → ${
          cumple ? 'dentro de su banda' : 'FUERA de su banda'
        }.`
  return {
    filas: [{ departamento: fila.departamento, utilidad, banda: completa ? banda : null, cumple }],
    departamentos: 1,
    excluidos: 0,
    evaluables: evaluable ? 1 : 0,
    cumplen: cumple ? 1 : 0,
    // LA UTILIDAD, no la fracción: es el % que declara el punto.
    porcentaje: evaluable ? utilidad : null,
    resumen
  }
}

/**
 * APLICA LAS BANDAS a las filas ya parseadas — la MISMA cuenta que hace la
 * pantalla al importar y al EDITAR una banda, así el número no se mueve
 * entre el importar y el guardar. Se puede volver a llamar con las bandas
 * nuevas sobre las mismas filas crudas (el desglose las conserva).
 *
 * `excluidos` es el conteo de PRODUCCIÓN/SERVICIOS GENERALes/IMPORTADOS
 * que ya se descartó en el parseo: sólo lo repite en el resumen (y si
 * alguna vez llegara una fila de esos departamentos, la salta igual — la
 * exclusión está en las DOS capas a propósito).
 */
export function evaluarRentabilidad(
  filas: readonly { departamento: string; utilidad: number | null }[],
  bandas: Record<string, BandaRentabilidad> = {},
  excluidos = 0
): ResultadoRentabilidad {
  // Las bandas llegan con su llave NORMALIZADA (las escribe `guardarBanda`
  // con `llaveDeDepartamento`); normalizar de nuevo es inocuo y salva una
  // config escrita a mano con mayúsculas.
  const porLlave = new Map(Object.entries(bandas).map(([k, v]) => [llaveDe(k), v]))
  let evaluables = 0
  let cumplen = 0
  let sinBanda = 0
  let sinUtilidad = 0
  const detalle: FilaRentabilidad[] = []
  for (const f of filas) {
    // DEFENSA: una fila de fuera del cálculo no entra ni al numerador ni
    // al denominador, aunque llegue desde otro camino que el parseo.
    if (fueraDeLaRentabilidad(f.departamento)) {
      excluidos++
      continue
    }
    const banda = porLlave.get(llaveDe(f.departamento)) ?? null
    const utilidad = f.utilidad
    if (!banda || banda.min === null || banda.max === null) sinBanda++
    if (utilidad === null) sinUtilidad++
    // Sólo se juzga con LOS TRES datos: banda COMPLETA y utilidad numérica.
    const completa = banda !== null && banda.min !== null && banda.max !== null
    const evaluable = completa && utilidad !== null
    const cumple = evaluable && utilidad >= (banda?.min ?? 0) && utilidad <= (banda?.max ?? 0)
    if (evaluable) {
      evaluables++
      if (cumple) cumplen++
    }
    detalle.push({ departamento: f.departamento, utilidad, banda, cumple })
  }

  const faltan = sinBanda + sinUtilidad
  const porcentaje =
    detalle.length === 0 ? null : faltan === 0 ? Math.round((cumplen / detalle.length) * 10000) / 100 : null
  const fuera = excluidos > 0 ? ` · ${excluidos} fuera del cálculo` : ''
  const resumen =
    porcentaje === null
      ? `Falta definir la banda de utilidad de ${sinBanda} departamento${sinBanda === 1 ? '' : 's'}${
          sinUtilidad ? ` y ${sinUtilidad} sin utilidad numérica` : ''
        }: el punto no se calcula hasta completarlo.${fuera}`
      : `CSV de rentabilidad: ${evaluables} departamentos evaluados · ${cumplen} dentro de su banda → ${porcentaje} %${fuera}.`

  return {
    filas: detalle,
    departamentos: detalle.length,
    excluidos,
    evaluables,
    cumplen,
    porcentaje,
    resumen
  }
}

/* --- OBJETIVOS EN LAS VENTAS ----------------------------------------------- */

/** Cuánto pesa cada sub-regla en el % final (suman 100). */
export interface PonderacionVentas {
  /** Peso del crecimiento intermensual. */
  crecimiento: number
  /** Peso del alcance de metas. */
  metas: number
}

/** La ponderación de partida mientras el Líder no defina otra. */
export const PONDERACION_POR_DEFECTO: PonderacionVentas = { crecimiento: 50, metas: 50 }

/** Una fila por departamento del MES ACTUAL, con lo que se comparó. */
export interface FilaObjetivos {
  departamento: string
  /** Ventas del mes anterior (null = el departamento no estaba). */
  anterior: number | null
  /** Ventas del mes actual. */
  actual: number | null
  /** La meta del archivo de metas (null = sin meta cargada). */
  meta: number | null
  /** ¿Actual > anterior? null = sin mes anterior que comparar. */
  crece: boolean | null
  /** ¿Actual >= meta? null = sin meta cargada. */
  alcanza: boolean | null
}

/** El resultado de UNA sub-regla: cuántos se evaluaron y cuántos cumplen. */
export interface SubReglaObjetivos {
  /** Filas con dato para comparar (las demás quedan afuera). */
  evaluados: number
  /** Las que cumplen la sub-regla. */
  cumplen: number
  /** cumplen / evaluados × 100; null = sin nada que comparar. */
  porcentaje: number | null
}

/** Lo que se calcula de los tres archivos de ventas. */
export interface ResultadoObjetivos {
  /** Una fila por departamento del mes ACTUAL. */
  filas: FilaObjetivos[]
  /**
   * Departamentos del mes actual DESCARTADOS por estar fuera del cálculo —
   * MERCADEO, SERVICIOS GENERALes e IMPORTADOS.
   */
  excluidos: number
  /** Crecimiento intermensual: actual > anterior, fila por fila. */
  crecimiento: SubReglaObjetivos
  /** Alcance de metas: actual >= meta. */
  metas: SubReglaObjetivos
  /** La ponderación con la que se combinó. */
  ponderacion: PonderacionVentas
  /**
   * Promedio PONDERADO de las dos sub-reglas. null si ninguna tiene dato;
   * si sólo una tiene, es esa (con el resumen diciéndolo).
   */
  porcentaje: number | null
  /** El aviso para `avisar()`. */
  resumen: string
}

/**
 * Un mapa departamento → número de un CSV de ventas o de metas (`;`,
 * coma decimal). La columna de valor se busca por su nombre para que el
 * mismo parser sirva con «Ventas», «Unidades vendidas» o «Monto».
 *
 * El reporte de VENTAS es de DETALLE —una fila por artículo y
 * localización— así que con `sumar` las filas del MISMO departamento se
 * SUMAN («5 - CARNICERIA» con tres renglones da la suma de los tres);
 * sin `sumar` (metas) gana el último renglón. El agrupamiento es por
 * `llaveDe`, así variantes de mayúsculas o acentos del mismo
 * departamento no abren dos filas.
 */
function mapaDelCsv(
  texto: string,
  columnasValor: readonly string[],
  etiqueta: string,
  reporte: string,
  sumar = false
): Map<string, number> {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error(`El archivo está vacío: exportá ${reporte}.`)
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colDepto = indiceColumna(cabecera, 'Departamento')
  const colValor = indiceColumna(cabecera, ...columnasValor)
  if (colDepto === -1 || colValor === -1) {
    if (colDepto === -1) {
      throw new Error(`El archivo no tiene la columna «Departamento»: usá ${reporte}.`)
    }
    const nombres = `«${columnasValor.join('», «')}»`
    throw new Error(`El archivo no tiene ninguna columna de valores (${nombres}): usá ${reporte}.`)
  }

  const acumulado = new Map<string, { nombre: string; valor: number }>()
  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    const departamento = (c[colDepto] ?? '').trim()
    if (!departamento) continue
    const valor = numeroDe(c[colValor] ?? '')
    if (!Number.isFinite(valor)) continue
    // AGRUPADO POR LLAVE NORMALIZADA: la llave devuelta es el nombre
    // ORIGINAL (para mostrarlo en la tabla); el CRUCE entre archivos lo
    // re-normaliza `filasDeObjetivos`.
    const llave = llaveDe(departamento)
    const previo = acumulado.get(llave)
    if (!previo) {
      acumulado.set(llave, { nombre: departamento, valor })
    } else if (sumar) {
      previo.valor += valor
    } else {
      previo.valor = valor
    }
  }
  if (acumulado.size === 0) {
    throw new Error(`El archivo no trae departamentos con ${etiqueta.toLowerCase()}: usá ${reporte}.`)
  }
  const mapa = new Map<string, number>()
  for (const { nombre, valor } of acumulado.values()) {
    // Se redondea al final: sumar decimales acumula ruido de punto
    // flotante (78700,000000001) que haría mal el «mayor que» entre meses.
    mapa.set(nombre, Math.round(valor * 10000) / 10000)
  }
  return mapa
}

/**
 * Las ventas por departamento del reporte de ventas: agrupa por
 * `Departamento` y SUMA su columna de unidades —el archivo es de detalle
 * por artículo y localización—.
 */
export function ventasDelCsv(texto: string): Map<string, number> {
  return mapaDelCsv(
    texto,
    ['Ventas', 'Unidades', 'Monto'],
    'Ventas',
    'el reporte de ventas por departamento',
    true
  )
}

/**
 * Las metas por departamento del archivo de metas («Meta», «Objetivo»…).
 *
 * El archivo real trae UNA FILA POR SUCURSAL con meta distinta en cada
 * una: la meta del departamento es la SUMA de sus sucursales —igual que
 * las ventas, que también vienen por sucursal—.
 */
export function metasDelCsv(texto: string): Map<string, number> {
  return mapaDelCsv(texto, ['Meta', 'Objetivo'], 'Meta', 'el archivo de metas por departamento', true)
}

/**
 * Los departamentos FUERA del cálculo de objetivos de ventas de COMPRAS:
 * MERCADEO, SERVICIOS GENERALes e IMPORTADOS —los mismos que Rentabilidad
 * deja afuera, salvo PRODUCCION, que acá sí se evalúa—. Sus filas no
 * entran ni al crecimiento ni al alcance de metas. La numeración del
 * reporte (`23 - MERCADEO`) la quita `llaveDe`.
 */
const FUERA_DE_OBJETIVOS = new Set(
  ['MERCADEO', 'SERVICIOS GENERALes', 'IMPORTADOS'].map((d) => llaveDe(d))
)

/**
 * UNA FILA POR DEPARTAMENTO DEL MES ACTUAL: es el archivo actual el que
 * define la lista — un departamento que no vende este mes no se evalúa, y
 * uno NUEVO (sin mes anterior) queda con `crece` en null en vez de contar
 * como que creció desde la nada. Los tres mapas vienen con el nombre
 * ORIGINAL del departamento como llave; el cruce entre archivos se hace
 * por la llave normalizada (`llaveDe`), que tolera mayúsculas, acentos y
 * la numeración del reporte.
 */
export function filasDeObjetivos(
  actual: ReadonlyMap<string, number>,
  anterior: ReadonlyMap<string, number>,
  metas: ReadonlyMap<string, number>
): FilaObjetivos[] {
  const porLlave = (m: ReadonlyMap<string, number>) => {
    const salida = new Map<string, { nombre: string; valor: number }>()
    for (const [nombre, valor] of m) salida.set(llaveDe(nombre), { nombre: nombre.trim(), valor })
    return salida
  }
  const act = porLlave(actual)
  const ant = porLlave(anterior)
  const met = porLlave(metas)

  const filas: FilaObjetivos[] = []
  for (const [llave, { nombre, valor: ventasActual }] of act) {
    // FUERA DEL CÁLCULO: ni crecimiento ni metas.
    if (FUERA_DE_OBJETIVOS.has(llave)) continue
    const ventasAnterior = ant.get(llave)?.valor ?? null
    const meta = met.get(llave)?.valor ?? null
    filas.push({
      departamento: nombre,
      anterior: ventasAnterior,
      actual: ventasActual,
      meta,
      // «Más ventas que el mes pasado»: MÁS, aunque sea por 1 unidad.
      crece: ventasAnterior === null ? null : ventasActual > ventasAnterior,
      // «Alcanza la meta»: llega a ella o la supera.
      alcanza: meta === null ? null : ventasActual >= meta
    })
  }
  return filas
}

/** La sub-regla: % de los EVALUADOS que cumplen (los sin dato no cuentan). */
function subRegla(filas: readonly FilaObjetivos[], campo: 'crece' | 'alcanza'): SubReglaObjetivos {
  let evaluados = 0
  let cumplen = 0
  for (const f of filas) {
    const v = f[campo]
    if (v === null) continue
    evaluados++
    if (v) cumplen++
  }
  return {
    evaluados,
    cumplen,
    porcentaje: evaluados === 0 ? null : Math.round((cumplen / evaluados) * 10000) / 100
  }
}

/**
 * EL PUNTO DE OBJETIVOS EN LAS VENTAS: DOS sub-reglas combinadas con una
 * PONDERACIÓN configurable —el Líder la define en el desplegable—.
 *
 *  - CRECIMIENTO INTERMENSUAL: fila por fila, las ventas del mes actual
 *    tienen que ser MAYORES que las del mes anterior (aunque sea por 1
 *    unidad). Un departamento sin mes anterior queda afuera del conteo.
 *  - ALCANCE DE METAS: las ventas actuales llegan a la meta del archivo de
 *    metas. Sin meta cargada, la fila queda afuera.
 *
 * El % final es el PROMEDIO PONDERADO de las dos. Si una sub-regla no
 * tiene nada que comparar, manda la otra —con el resumen diciéndolo—; si no
 * hay dato en ninguna, null.
 */
export function evaluarObjetivos(
  filas: readonly FilaObjetivos[],
  ponderacion: PonderacionVentas = PONDERACION_POR_DEFECTO,
  excluidos = 0
): ResultadoObjetivos {
  const crecimiento = subRegla(filas, 'crece')
  const metas = subRegla(filas, 'alcanza')

  // LA PONDERACIÓN: los dos pesos sobre100 (o el que venga solo, si el
  // otro no tiene dato) — nunca se promedia contra un peso de0.
  const wc = crecimiento.porcentaje === null ? 0 : Math.max(0, ponderacion.crecimiento)
  const wm = metas.porcentaje === null ? 0 : Math.max(0, ponderacion.metas)
  const total = wc + wm
  let porcentaje: number | null = null
  if (total > 0 && crecimiento.porcentaje !== null && metas.porcentaje !== null) {
    porcentaje = Math.round(((crecimiento.porcentaje * wc + metas.porcentaje * wm) / total) * 100) / 100
  } else if (crecimiento.porcentaje !== null) {
    porcentaje = crecimiento.porcentaje
  } else if (metas.porcentaje !== null) {
    porcentaje = metas.porcentaje
  }

  const fuera = excluidos > 0 ? ` · ${excluidos} fuera del cálculo` : ''
  const resumen =
    porcentaje === null
      ? 'Los tres archivos no traen departamentos comparables: no hay de dónde calcular el punto.'
      : `Crecimiento intermensual: ${crecimiento.cumplen} de ${crecimiento.evaluados} · Alcance de metas: ${metas.cumplen} de ${metas.evaluados} · ponderación ${ponderacion.crecimiento}/${ponderacion.metas} → ${porcentaje} %${fuera}.`

  return { filas: [...filas], excluidos, crecimiento, metas, ponderacion: { ...ponderacion }, porcentaje, resumen }
}

/**
 * El PUNTO entero de Objetivos en las ventas: une los tres mapas en filas
 * por departamento y las evalúa con la ponderación dada.
 */
export function objetivosDeVentas(
  actual: ReadonlyMap<string, number>,
  anterior: ReadonlyMap<string, number>,
  metas: ReadonlyMap<string, number>,
  ponderacion: PonderacionVentas = PONDERACION_POR_DEFECTO
): ResultadoObjetivos {
  const excluidos = [...actual.keys()].filter((k) => FUERA_DE_OBJETIVOS.has(llaveDe(k))).length
  return evaluarObjetivos(filasDeObjetivos(actual, anterior, metas), ponderacion, excluidos)
}

/* --- METAS POR VENTAS (RED DE SUCURSALES) ---------------------------------- */

/**
 * El UMBRAL por tienda: una SUCURSAL CUMPLE si ≥70 % de sus departamentos
 * llegó a su meta (regla del cierre de Red de sucursales).
 */
export const UMBRAL_DEPARTAMENTOS_POR_SUCURSAL = 70

/** Un departamento de una tienda, con su venta del mes y su meta. */
export interface DeptoDeTienda {
  departamento: string
  ventas: number
  meta: number
  /** ¿Las ventas llegaron (o pasaron) la meta? */
  cumple: boolean
}

/** La regla por tienda, fila por fila: qué tan cerca está cada sucursal. */
export interface TiendaMetas {
  sucursal: string
  /** Departamentos de la tienda con meta > 0 (los evaluables). */
  departamentos: number
  /** De esos, los que llegaron a su meta. */
  cumple: number
  /** ¿Junta el umbral (≥70 % de sus departamentos)? */
  cumpleUmbral: boolean
  /** El DESGLOSE de la tienda: sus departamentos con venta y meta. */
  detalle: DeptoDeTienda[]
  /**
   * VENDIÓ pero el archivo de metas NO la trae: se muestra aparte en el
   * desglose con «Sin meta», y NO entra ni al numerador ni al
   * denominador del % — sin meta no hay de qué juzgarla.
   */
  sinMeta?: boolean
}

export interface ResultadoMetasSucursales {
  /** % de SUCURSALES que llegaron al umbral; null = sin datos. */
  porcentaje: number | null
  /** Sucursales con al menos un departamento con meta. */
  sucursales: number
  /** De esas, las que cumplen el umbral. */
  cumplen: number
  /** Pares (sucursal, departamento) con meta > 0: los evaluables. */
  departamentos: number
  /** De esos, los que llegaron a su meta. */
  departamentosCumplen: number
  /** Tiendas que VENDIERON pero el archivo de metas no trae (fuera del %). */
  sinMeta: number
  /** Una fila por tienda: las que cumplen primero y después por % desc. */
  tiendas: TiendaMetas[]
  /** El aviso para `avisar()` y el pie del desglose. */
  resumen: string
}

/**
 * Un archivo de VENTAS o de METAS reducido a sus pares (sucursal,
 * departamento) SUMADOS: la misma forma de `mapaDelCsv` con la columna de
 * TIENDA además — el reporte de ventas es de detalle (artículo ×
 * localización) y el de metas trae una fila por sucursal y departamento,
 * así que en los DOS se busca «Sucursal» o «Localización».
 */
function mapaSucursalDepartamento(
  texto: string,
  columnasValor: readonly string[],
  reporte: string
): { sucursal: string; departamento: string; valor: number }[] {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) throw new Error(`El archivo está vacío: exportá ${reporte}.`)
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colDepto = indiceColumna(cabecera, 'Departamento')
  const colSucursal = indiceColumna(cabecera, 'Sucursal', 'Localizaci')
  const colValor = indiceColumna(cabecera, ...columnasValor)
  if (colDepto === -1) throw new Error(`El archivo no tiene la columna «Departamento»: usá ${reporte}.`)
  if (colSucursal === -1) {
    throw new Error(
      `El archivo no tiene la columna «Sucursal» ni «Localización»: sin la tienda no se puede calcular por sucursal (${reporte}).`
    )
  }
  if (colValor === -1) {
    const nombres = `«${columnasValor.join('», «')}»`
    throw new Error(`El archivo no trae ninguna columna de valores (${nombres}): usá ${reporte}.`)
  }
  const acumulado = new Map<string, { sucursal: string; departamento: string; valor: number }>()
  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    const sucursal = (c[colSucursal] ?? '').trim()
    const departamento = (c[colDepto] ?? '').trim()
    if (!sucursal || !departamento) continue
    const valor = numeroDe(c[colValor] ?? '')
    if (!Number.isFinite(valor)) continue
    const llave = `${llaveDe(sucursal)}|${llaveDe(departamento)}`
    const previo = acumulado.get(llave)
    if (previo) previo.valor += valor
    else acumulado.set(llave, { sucursal, departamento, valor })
  }
  return [...acumulado.values()]
}

/**
 * METAS POR VENTAS (Red de sucursales) — LA REGLA POR TIENDA:
 *
 * 1. Un DEPARTAMENTO de una tienda cumple si sus ventas del mes llegan a
 *    su meta (los pares sin meta > 0 no se evalúan).
 * 2. Una SUCURSAL cumple si ≥70 % de sus departamentos cumplió.
 * 3. El % del punto es el % de SUCURSALES que cumplen — y el punto es
 *    PROPORCIONAL (aporta peso × %/100), así que 80 % aporta 80 % de 20.
 *
 * El CRUCE ENTRE ARCHIVOS tolera la escritura distinta de la tienda
 * (`001 Supermercados… (Acacias)` contra `ACACIAS`): primero el par exacto
 * con la llave normalizada y después CONTENIDO MUTUO —el mismo criterio que
 * `parDeOc` de las órdenes de compra—, ganando el nombre más largo.
 *
 * Los DOS archivos son los que YA subió Compras en «Objetivos en las
 * ventas» (ventas-actual.csv y metas.csv): no se vuelve a subir nada.
 * Sin tienda en el archivo o sin metas → `porcentaje` null con el resumen
 * diciendo qué falta (el punto no se declara con datos incompletos).
 */
export function metasSucursalesDelCsv(
  ventasTexto: string,
  metasTexto: string,
  umbral: number = UMBRAL_DEPARTAMENTOS_POR_SUCURSAL
): ResultadoMetasSucursales {
  const ventas = mapaSucursalDepartamento(
    ventasTexto,
    ['Ventas', 'Unidades', 'Monto'],
    'el reporte de ventas por departamento'
  )
  const metas = mapaSucursalDepartamento(metasTexto, ['Meta', 'Objetivo'], 'el archivo de metas por departamento')

  // LOS OFICIALES SON LOS DEL ARCHIVO DE METAS: contra ellos se canoniza
  // cada nombre de VENTAS, que viene con el rótulo del sistema
  // (`003 Supermercados Luxor, C.A. (Sta. Rita)` → `sta. rita` →
  // alias → `santa rita`; `(Mora)` → `mora` → contenido → `la mora`).
  // Sin esto, tiendas que sí vendieron entraban al cálculo con venta 0.
  const oficiales = [...new Set(metas.map((m) => nucleoSucursal(m.sucursal)))]
  const canon = (nombre: string) => canonica(nucleoSucursal(nombre), oficiales)

  // Índices de ventas: el par exacto y, por departamento, las tiendas para
  // el cruce por contenido.
  const ventasPorPar = new Map<string, number>()
  const ventasPorDep = new Map<string, { suc: string; valor: number }[]>()
  for (const f of ventas) {
    const suc = canon(f.sucursal)
    ventasPorPar.set(`${suc}|${llaveDe(f.departamento)}`, f.valor)
    const lista = ventasPorDep.get(llaveDe(f.departamento)) ?? []
    lista.push({ suc, valor: f.valor })
    ventasPorDep.set(llaveDe(f.departamento), lista)
  }
  /** Las ventas de un par; 0 = no llegó (o la tienda no figura). */
  const ventasDe = (f: { sucursal: string; departamento: string }): number => {
    const suc = canon(f.sucursal)
    const dep = llaveDe(f.departamento)
    const exacto = ventasPorPar.get(`${suc}|${dep}`)
    if (exacto !== undefined) return exacto
    const candidatos = (ventasPorDep.get(dep) ?? [])
      .filter((v) => v.suc.includes(suc) || suc.includes(v.suc))
      .sort((a, b) => b.suc.length - a.suc.length)
    return candidatos[0]?.valor ?? 0
  }

  const porSucursal = new Map<string, { total: number; cumple: number }>()
  const deptosPorTienda = new Map<string, DeptoDeTienda[]>()
  let departamentos = 0
  let departamentosCumplen = 0
  for (const meta of metas) {
    // Sin meta > 0 no hay de dónde juzgar al departamento: queda fuera.
    if (!(meta.valor > 0)) continue
    const tienda = porSucursal.get(meta.sucursal) ?? { total: 0, cumple: 0 }
    tienda.total++
    departamentos++
    const ventasPar = ventasDe(meta)
    const cumple = ventasPar >= meta.valor
    if (cumple) {
      tienda.cumple++
      departamentosCumplen++
    }
    porSucursal.set(meta.sucursal, tienda)
    // El DESGLOSE de la tienda: cada departamento con su venta y su meta,
    // para que el panel lo abra en un desplegable.
    const filas = deptosPorTienda.get(meta.sucursal) ?? []
    filas.push({ departamento: meta.departamento, ventas: ventasPar, meta: meta.valor, cumple })
    deptosPorTienda.set(meta.sucursal, filas)
  }

  const sucursales = porSucursal.size
  const tiendas: TiendaMetas[] = [...porSucursal.entries()].map(([sucursal, t]) => ({
    sucursal,
    departamentos: t.total,
    cumple: t.cumple,
    cumpleUmbral: (t.cumple / t.total) * 100 >= umbral,
    detalle: deptosPorTienda.get(sucursal) ?? []
  }))
  // Las que cumplen primero y, dentro de cada grupo, de la que más llegó a
  // la que menos — el mismo orden «de la peor» de los otros desgloses.
  tiendas.sort(
    (a, b) =>
      Number(b.cumpleUmbral) - Number(a.cumpleUmbral) ||
      b.cumple / b.departamentos - a.cumple / a.departamentos ||
      a.sucursal.localeCompare(b.sucursal, 'es')
  )

  // LAS QUE VENDIERON PERO NO TIENEN META: se muestran DESPUÉS de las
  // evaluables y marcadas, sin entrar al cálculo — una tienda sin meta no
  // se puede juzgar, pero tampoco tiene que desaparecer del panel.
  const conMeta = new Set(
    metas.filter((m) => m.valor > 0).map((m) => canon(m.sucursal))
  )
  const sinMeta = new Map<string, string>()
  for (const f of ventas) {
    const suc = canon(f.sucursal)
    if (!suc || !(f.valor > 0) || conMeta.has(suc) || sinMeta.has(suc)) continue
    sinMeta.set(suc, f.sucursal)
  }
  for (const nombre of sinMeta.values()) {
    tiendas.push({
      sucursal: nombre,
      departamentos: 0,
      cumple: 0,
      cumpleUmbral: false,
      detalle: [],
      sinMeta: true
    })
  }

  const cumplen = tiendas.filter((t) => t.cumpleUmbral).length
  const porcentaje = sucursales === 0 ? null : Math.round((cumplen / sucursales) * 10000) / 100
  const notaSinMeta = sinMeta.size
    ? ` · ${sinMeta.size} con ventas y sin meta en el archivo, fuera del cálculo`
    : ''
  const resumen =
    porcentaje === null
      ? 'Los archivos de Compras no traen metas por tienda: importá ventas y metas en «Objetivos en las ventas» de Compras y volvé a cargar este cierre.'
      : `Metas por tienda: ${cumplen} de ${sucursales} sucursales cumplen (≥${umbral} % de sus departamentos) · ${departamentosCumplen} de ${departamentos} pares tienda-departamento llegaron a su meta${notaSinMeta} → ${porcentaje} %.`

  return {
    porcentaje,
    sucursales,
    cumplen,
    departamentos,
    departamentosCumplen,
    sinMeta: sinMeta.size,
    tiendas,
    resumen
  }
}

/* --- FRECUENCIA DE DESPACHO ------------------------------------------------ */

/** Mínimo de despachos por proveedor y sucursal en el mes. */
export const MINIMO_DESPACHOS = 4

/** Un par proveedor × sucursal con su conteo del mes. */
export interface ParDespacho {
  proveedor: string
  sucursal: string
  /** Filas del par con fecha de despacho dentro del período. */
  despachos: number
  /** ¿Recibió algo la sucursal de este proveedor? false = recepción 0. */
  recibio: boolean
  /** Despachó al menos `MINIMO_DESPACHOS` veces (sólo si `recibio`). */
  cumple: boolean
  /**
   * Los DEPARTAMENTOS que pasaron por este par (el reporte es por
   * recepción de artículos, así que un par trae varios). Es lo que la
   * tabla por COMPRADOR usa para atribuirlo a quien lleva ese
   * departamento — la regla del punto no se toca.
   */
  departamentos: string[]
}

/** Lo que se calcula del reporte de despachos/recepciones de proveedores. */
export interface ResultadoFrecuencia {
  /** Todos los pares del archivo en el período. */
  pares: ParDespacho[]
  /** Pares con recepción: los ÚNICOS que se evalúan. */
  evaluados: number
  /** Pares con recepción 0: fuera del cálculo, no son contemplados. */
  excluidos: number
  /** De los evaluados, los que despacharon al menos 4 veces. */
  cumplen: number
  /** 100 si TODOS los evaluados cumplen, 0 si falta alguno; null sin datos. */
  porcentaje: number | null
  /** El aviso para `avisar()`. */
  resumen: string
}

/**
 * EL PUNTO, del reporte de despachos/recepciones de proveedores (`;`).
 *
 * LA REGLA: por cada par PROVEEDOR × SUCURSAL, el proveedor tiene que haber
 * despachado al menos **4 veces en el mes**. Las sucursales con RECEPCIÓN 0
 * del proveedor —nunca le recibieron nada— no son contempladas: quedan
 * fuera del denominador, ni cumplen ni fallan.
 *
 * Una FILA es un despacho (así sale el reporte). El punto es BINARIO: 100 %
 * sólo si todos los pares evaluados llegan al mínimo; con uno solo que
 * falte, 0 %.
 *
 * Columnas esperadas: «Proveedor», «Sucursal» (o «Localización»), la fecha
 * de despacho («Fecha Despacho» / «Fecha de Envío») y, para detectar la
 * recepción 0, «Fecha Recepción» o «Cantidad Recibida».
 */
export function frecuenciaDespachoDelCsv(texto: string, periodo: string): ResultadoFrecuencia {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error('El archivo está vacío: exportá el reporte de despachos de proveedores.')
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colProveedor = indiceColumna(cabecera, 'Proveedor')
  const colSucursal = indiceColumna(cabecera, 'Sucursal', 'Localizaci')
  // Opcional: para la tabla POR COMPRADOR (si el reporte no lo trae, los
  // pares quedan sin departamento y esa columna sale en «—»).
  const colDepartamento = indiceColumna(cabecera, 'Departamento')
  const colDespacho = cabecera.findIndex(
    (h) => /fecha.*(despacho|env[ií]o)/i.test(h) || (h.startsWith('Fecha') && !/recepci|recibid|solicitud/i.test(h))
  )
  const colRecepcion = cabecera.findIndex(
    (h) => /^fecha/i.test(h.trim()) && h.toLowerCase().includes('recepción')
  )
  const colCantidad = indiceColumna(cabecera, 'Cantidad', 'Recib')
  if (colProveedor === -1 || colSucursal === -1 || colDespacho === -1) {
    const falta =
      colProveedor === -1 ? 'Proveedor' : colSucursal === -1 ? 'Sucursal' : 'Fecha Despacho'
    throw new Error(
      `El archivo no tiene la columna «${falta}»: usá el reporte de despachos de proveedores.`
    )
  }
  if (colRecepcion === -1 && colCantidad === -1) {
    throw new Error(
      'El archivo no trae «Fecha Recepción» ni «Cantidad Recibida»: sin eso no se pueden excluir las sucursales con recepción 0.'
    )
  }

  const desde = `${periodo}-01`
  const hasta = finDePeriodo(periodo)
  const porPar = new Map<
    string,
    {
      proveedor: string
      sucursal: string
      despachos: number
      recibio: boolean
      departamentos: Set<string>
    }
  >()

  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    const proveedor = (c[colProveedor] ?? '').trim()
    const sucursal = (c[colSucursal] ?? '').trim()
    if (!proveedor || !sucursal) continue
    const fecha = isoDe(c[colDespacho] ?? '')
    // Sólo los despachos DEL MES: el reporte suele traer el historial.
    if (!fecha || fecha < desde || fecha > hasta) continue

    const llave = `${llaveDe(proveedor)}|${llaveDe(sucursal)}`
    let par = porPar.get(llave)
    if (!par) {
      par = { proveedor, sucursal, despachos: 0, recibio: false, departamentos: new Set() }
      porPar.set(llave, par)
    }
    par.despachos++
    // EL DEPARTAMENTO de esta recepción: es el que la tabla por
    // comprador usa para atribuir el par (si el reporte lo trae).
    if (colDepartamento !== -1) {
      const departamento = (c[colDepartamento] ?? '').trim()
      if (departamento) par.departamentos.add(departamento)
    }
    // RECEPCIÓN: la fecha cargada o una cantidad recibida > 0.
    if (colRecepcion !== -1 && (c[colRecepcion] ?? '').trim() !== '') par.recibio = true
    if (colCantidad !== -1 && numeroDe(c[colCantidad] ?? '') > 0) par.recibio = true
  }

  if (porPar.size === 0) {
    return {
      pares: [],
      evaluados: 0,
      excluidos: 0,
      cumplen: 0,
      porcentaje: null,
      resumen: `El archivo no trae despachos en ${periodo}: no hay de dónde calcular el punto.`
    }
  }

  const pares: ParDespacho[] = [...porPar.values()]
    .map((p) => ({
      proveedor: p.proveedor,
      sucursal: p.sucursal,
      despachos: p.despachos,
      recibio: p.recibio,
      // La recepción 0 no se contempla: sólo evalúa al que recibió algo.
      cumple: p.recibio && p.despachos >= MINIMO_DESPACHOS,
      departamentos: [...p.departamentos]
    }))
    .sort((a, b) => Number(b.recibio) - Number(a.recibio) || a.despachos - b.despachos || a.proveedor.localeCompare(b.proveedor))

  const evaluados = pares.filter((p) => p.recibio).length
  const excluidos = pares.length - evaluados
  const cumplen = pares.filter((p) => p.cumple).length
  const faltan = evaluados - cumplen
  const porcentaje = evaluados === 0 ? null : faltan === 0 ? 100 : 0

  const resumen =
    porcentaje === null
      ? 'Ninguna sucursal recibió mercancía de un proveedor en el período: no hay de dónde calcular el punto.'
      : `Despachos de proveedores: ${evaluados} pares proveedor × sucursal${
          excluidos ? ` (${excluidos} con recepción 0, fuera del cálculo)` : ''
        } · ${cumplen} con al menos ${MINIMO_DESPACHOS} despachos${faltan ? `, ${faltan} por debajo` : ''} → ${porcentaje} %.`

  return { pares, evaluados, excluidos, cumplen, porcentaje, resumen }
}

/* --- COMPARATIVA DE PRECIOS ------------------------------------------------ */

/**
 * UNA SEMANA del cuadro comparativo: lo que se investigó ese período.
 * Los porcentajes van ya en ESCALA 0–100 (el archivo los trae como
 * fracción: `0,387` = `38,7 %`).
 */
export interface SemanaComparativa {
  /** `TOTAL COMP`: productos comparados esa semana. */
  total: number
  /** `SKU POR DEBAJO`: los que estuvieron más baratos que el competidor. */
  debajo: number
  /** `SEM n %`: la fracción de la semana; null = esa columna vino vacía. */
  porcentaje: number | null
}

/** Un departamento del cuadro, con SUS semanas y su % final. */
export interface FilaComparativa {
  departamento: string
  /** Hasta CUATRO semanas, en el orden en que vienen del archivo. */
  semanas: SemanaComparativa[]
  /** `TOTAL PORCENTUAL`: la ÚLTIMA columna, en % (null = no la trae). */
  totalPorcentual: number | null
}

export interface ResultadoComparativa {
  /**
   * EL % DEL PUNTO: el PROMEDIO de la ÚLTIMA columna (`TOTAL PORCENTUAL`)
   * entre los departamentos del mes del cierre. Las semanas no se
   * recalculan acá —el cuadro del Dpto. de Precios ya promedió las que
   * cargó—, que es exactamente lo que se firma.
   */
  porcentaje: number | null
  /** Departamentos del mes que trajo el archivo. */
  departamentos: number
  /** De esos, sin `TOTAL PORCENTUAL`: quedan fuera del promedio. */
  sinTotal: number
  /** El mes evaluado, como se escribe en el archivo (`NOV-2026`). */
  mes: string
  /** Las filas DEL MES, para el desglose por departamento. */
  filas: FilaComparativa[]
  /** Una línea para el aviso de la importación y para «sin datos». */
  resumen: string
}

/** Los meses del cuadro, en el mismo orden que los escribe el Excel. */
const MESES_CORTOS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']

/** Una celda numérica del cuadro: null si vino vacía o ilegible. */
function celdaNumero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const limpio = typeof v === 'number' ? String(v) : String(v).replace(/%/g, '').trim()
  if (!limpio) return null
  const n = numeroDe(limpio)
  return Number.isFinite(n) ? n : null
}

/**
 * El número del cuadro en ESCALA 0–100: el archivo guarda fracciones
 * (`0,5`), pero un archivo ya en porcentaje (`50`) también sirve — sólo
 * se escala lo que no pasa de 1.
 */
function aPorcentaje(v: unknown): number | null {
  const n = celdaNumero(v)
  if (n === null) return null
  return Math.round((Math.abs(n) <= 1 ? n * 100 : n) * 100) / 100
}

/**
 * EL PUNTO, del **CSV** del cuadro comparativo del Dpto. de Precios
 * (separador `;`, la misma hoja que el Excel, exportada a texto).
 *
 * UNA FILA POR DEPARTAMENTO con cuatro bloques de semana (TOTAL COMP,
 * SKU POR DEBAJO, SEM n %) y, al final, `MES`, `AÑO` y
 * `TOTAL PORCENTUAL`. Se toman SÓLO las filas del MES DEL CIERRE y el % es
 * el promedio de esa última columna — la que ya viene calculada con las
 * semanas que el Dpto. de Precios cargó (si una semana no se cargó, su
 * % sale vacío y no cuenta).
 *
 * El desglose imprime TODAS las columnas de esas filas, como vienen.
 */
export function comparativaPreciosDelCsv(texto: string, periodo: string): ResultadoComparativa {
  const matriz = texto
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => l.split(';').map((c) => c.trim().replace(/^"|"$/g, '')))
  const [anioTxt, mesTxt] = periodo.split('-')
  const anio = Number(anioTxt)
  const mes = MESES_CORTOS[Number(mesTxt) - 1] ?? ''
  if (!mes || !anio || Number.isNaN(anio)) {
    throw new Error('Período inválido: se espera como 2026-11.')
  }
  const etiquetaMes = `${mes} ${anio}`
  if (matriz.length < 2) {
    throw new Error('El archivo está vacío: exportá el cuadro comparativo de precios a CSV.')
  }

  const cabecera = (matriz[0] ?? []).map((c) => String(c ?? '').trim().toLowerCase())
  const colDepto = indiceColumna(cabecera, 'departamento')
  const colMes = indiceColumna(cabecera, 'mes')
  const colAnio = indiceColumna(cabecera, 'año', 'ano')
  const colTotal = indiceColumna(cabecera, 'total porcentual')
  const colsSemana = [1, 2, 3, 4].map((n) => indiceColumna(cabecera, `sem ${n} %`))
  if (colDepto === -1) {
    throw new Error('El archivo no tiene la columna «Departamento»: usá el cuadro comparativo de precios.')
  }
  if (colMes === -1 || colAnio === -1) {
    throw new Error(
      'El archivo no tiene las columnas «MES» y «AÑO»: no se sabe de qué mes es cada fila.'
    )
  }
  if (colsSemana.every((c) => c === -1)) {
    throw new Error('El archivo no tiene ninguna columna «SEM n %»: usá el cuadro comparativo de precios.')
  }

  const filas: FilaComparativa[] = []
  let otrasFilas = 0
  for (let i = 1; i < matriz.length; i++) {
    const f = matriz[i] ?? []
    const mesFila = String(f[colMes] ?? '').trim().toUpperCase()
    const anioFila = Number(f[colAnio])
    if (mesFila !== mes || anioFila !== anio) {
      otrasFilas++
      continue
    }
    const departamento = String(f[colDepto] ?? '').trim()
    if (!departamento) continue

    // Las semanas son las columnas que el archivo TRAE (puede venir con
    // menos de cuatro); el TOTAL COMP y el SKU POR DEBAJO de cada una
    // son las dos que están justo antes de su «SEM n %».
    const semanas: SemanaComparativa[] = []
    for (const col of colsSemana) {
      if (col === -1) continue
      semanas.push({
        total: (col >= 2 ? celdaNumero(f[col - 2]) : null) ?? 0,
        debajo: (col >= 1 ? celdaNumero(f[col - 1]) : null) ?? 0,
        porcentaje: aPorcentaje(f[col])
      })
    }
    filas.push({
      departamento,
      semanas,
      totalPorcentual: colTotal === -1 ? null : aPorcentaje(f[colTotal])
    })
  }

  if (filas.length === 0) {
    throw new Error(
      `El archivo no trae filas de ${etiquetaMes}${
        otrasFilas ? ` (trae ${otrasFilas} de otro mes)` : ''
      }: exportá el cuadro comparativo de precios de ese mes.`
    )
  }

  const conTotal = filas.filter((f) => f.totalPorcentual !== null)
  const promedio =
    conTotal.length === 0
      ? null
      : Math.round(
          (conTotal.reduce((s, f) => s + (f.totalPorcentual ?? 0), 0) / conTotal.length) * 100
        ) / 100
  const sinTotal = filas.length - conTotal.length
  const resumen =
    promedio === null
      ? `El cuadro de ${etiquetaMes} trae ${filas.length} departamentos pero ninguno con «TOTAL PORCENTUAL»: no hay de dónde calcular el punto.`
      : `Excel importado: ${filas.length} departamentos de ${etiquetaMes}${
          sinTotal ? ` (${sinTotal} sin % total, fuera del promedio)` : ''
        } · promedio de la última columna → ${promedio} %.`

  return {
    porcentaje: promedio,
    departamentos: filas.length,
    sinTotal,
    mes: `${mes}-${anio}`,
    filas,
    resumen
  }
}

/* --- LA CONFIG GUARDADA DEL PUNTO (columna `config`) ----------------------- */

/**
 * Lee las BANDAS por departamento de un `config` jsonb de Rentabilidad:
 * `{"bandas": {"CARNICERIA": {"min": 5, "max": 12}}}`. Se conservan bandas
 * A MEDIAS (un sólo extremo cargado): sirven para mostrar en la tabla lo
 * que ya se definió; la evaluación exige los dos.
 */
export function bandasDeConfig(config: Record<string, unknown> | null): Record<string, BandaRentabilidad> {
  const bruto = config?.bandas
  if (!bruto || typeof bruto !== 'object') return {}
  const salida: Record<string, BandaRentabilidad> = {}
  const extremo = (v: unknown): number | null => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null
  }
  for (const [depto, v] of Object.entries(bruto as Record<string, unknown>)) {
    const b = v as { min?: unknown; max?: unknown }
    const min = extremo(b?.min)
    const max = extremo(b?.max)
    if (min === null && max === null) continue
    if (min !== null && max !== null && min > max) continue
    // LA LLAVE SE NORMALIZA como al evaluar: así una config escrita a mano
    // con mayúsculas o acentos igual crusa con las filas del reporte.
    salida[llaveDe(depto)] = { min, max }
  }
  return salida
}

/**
 * El COMPRADOR que lleva cada departamento, leído del MISMO `config` de
 * Rentabilidad que las bandas: `{"compradores": {"CARNICERIA": "Ana Pérez"}}`.
 *
 * Es la identificación de QUIÉN responde por cada departamento del cierre
 * de Compras. La llave se normaliza con `llaveDe` igual que las bandas
 * —una config escrita a mano con mayúsculas o acentos crusa con las filas
 * del reporte— y el valor es el nombre tal cual (el de la nómina o el que
 * el Líder escriba). Vacío o no-texto: el departamento queda sin asignar.
 */
export function compradoresDeConfig(config: Record<string, unknown> | null): Record<string, string> {
  const bruto = config?.compradores
  if (!bruto || typeof bruto !== 'object') return {}
  const salida: Record<string, string> = {}
  for (const [depto, v] of Object.entries(bruto as Record<string, unknown>)) {
    const nombre = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''
    if (nombre) salida[llaveDe(depto)] = nombre
  }
  return salida
}

/**
 * Une las listas de departamentos de los desgloses (Rentabilidad, Objetivos
 * y Devoluciones) SIN REPETIR: el mismo departamento aparece con distinto
 * formato entre archivos (`5 - CARNICERIA` en uno, `CARNICERIA` en otro),
 * así que la deduplicación es por `llaveDe` y se conserva el primer nombre.
 * Lo que ya está asignado en `guardados` también entra: un comprador no
 * puede desaparecer de la pantalla sólo porque ese mes no se importó el
 * archivo de un punto.
 */
export function unirDepartamentos(
  guardados: Readonly<Record<string, string>>,
  ...listas: ReadonlyArray<readonly string[]>
): string[] {
  const vistos = new Set<string>(Object.keys(guardados))
  const salida = Object.keys(guardados)
  for (const lista of listas) {
    for (const dep of lista) {
      const llave = llaveDe(dep)
      if (!llave || vistos.has(llave)) continue
      vistos.add(llave)
      salida.push(dep)
    }
  }
  return salida
}

/** Un comprador y los departamentos que lleva (o los sin asignar). */
export interface GrupoComprador {
  /** El nombre del comprador; '' = departamentos todavía sin asignar. */
  comprador: string
  departamentos: string[]
}

/**
 * La DISTRIBUCIÓN: agrupa los departamentos por su comprador, con los
 * asignados primero (alfabético) y «Sin asignar» al final —lo que falta se
 * ve de un vistazo antes de que el cierre se cierre—.
 */
export function resumenDeCompradores(
  departamentos: readonly string[],
  compradores: Record<string, string>
): GrupoComprador[] {
  const grupos = new Map<string, string[]>()
  for (const dep of departamentos) {
    const quien = compradores[llaveDe(dep)] ?? ''
    const lista = grupos.get(quien)
    if (lista) lista.push(dep)
    else grupos.set(quien, [dep])
  }
  return [...grupos.entries()]
    .map(([comprador, deps]) => ({ comprador, departamentos: deps }))
    .sort((a, b) => {
      if (a.comprador === '') return 1
      if (b.comprador === '') return -1
      return a.comprador.localeCompare(b.comprador, 'es')
    })
}

/**
 * Lee la PONDERACIÓN de Objetivos en las ventas de un `config` jsonb:
 * `{"crecimiento": 60, "metas": 40}`. Fuera de 0..100 o incompleta → la
 * de partida (50/50).
 */
export function ponderacionDeConfig(config: Record<string, unknown> | null): PonderacionVentas {
  const crecimiento = Number(config?.crecimiento)
  const metas = Number(config?.metas)
  const valido = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100
  if (config && valido(crecimiento) && valido(metas)) return { crecimiento, metas }
  return { ...PONDERACION_POR_DEFECTO }
}

/**
 * El PERÍODO ANTERIOR: `2026-01` → `2025-12`. Lo usa «Objetivos en las
 * ventas» para tomar la ventas del mes pasado del cierre previo cuando en
 * éste no se volvió a cargar.
 */
export function periodoAnterior(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number)
  if (!a || !m || m < 1 || m > 12) return periodo
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`
}

/**
 * El ORDEN de carga en una tanda masiva: «Frecuencia de despacho» ANTES
 * que las dos de Órdenes de compra —el cruce de OC lee ese archivo del
 * bucket—. Todo lo demás es indiferente (1), y Array.sort es estable.
 */
export function ordenDeImportacion(clave: string): number {
  return clave === 'frecuencia_despacho' ? 0 : 1
}

/** La llave normalizada con la que se guardan las bandas en el `config`. */
export { llaveDe as llaveDeDepartamento }

/* --- ÓRDENES DE COMPRA ----------------------------------------------------- */

/**
 * El reporte de despachos/recepciones ya leído, indexado para cruzarlo
 * contra las OC. El cruce ES POR N° DE OC (`porOc`): una orden con su
 * recepción registrada ya no está abierta, y «no programadas» se juzga
 * contra la recepción DE ESA OC — no contra la de cualquier otra del
 * mismo proveedor. `porProveedor` queda como respaldo para las OC que no
 * aparecen en el reporte (no tienen recepción propia).
 */
export interface DespachosProveedor {
  /**
   * N° de OC normalizado → sus recepciones: la ÚLTIMA fecha y TODAS las
   * fechas con recepción de ESA orden.
   */
  porOc: Map<string, { ultimaRecepcion: string; recepciones: Set<string> }>
  /**
   * Proveedor normalizado → sus localizaciones, para no recorrer todo el
   * reporte por cada OC (son miles).
   */
  porProveedor: Map<
    string,
    { llave: string; ultimaRecepcion: string; recepciones: Set<string> }[]
  >
  /** Pares proveedor × localización con recepción: lo que permite cruzar. */
  pares: number
  /** Si el reporte no trae recepciones, se usan las fechas de despacho. */
  usaDespachos: boolean
}

/** El N° de OC, sólo dígitos — así `98613` (número) y `'98613'` cruzan. */
function llaveOc(valor: unknown): string {
  return String(valor ?? '').replace(/\D/g, '')
}

/** El texto normalizado para cruzar: sin acentos, sin código inicial. */
function llaveCruce(texto: string): string {
  return llaveDe(texto).replace(/^\d+\s*/, '')
}

/**
 * Lee el reporte de despachos/recepciones y lo indexa por proveedor y
 * localización. Sólo cuentan las filas CON RECEPCIÓN: es lo que la regla
 * de OC llama «última fecha efectiva». Si el reporte no trae ninguna fecha
 * de recepción, se cae a la fecha de despacho (con `usaDespachos` para que
 * el desglose diga de dónde salió el número).
 */
export function leerDespachosDelCsv(texto: string, periodo: string): DespachosProveedor {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error('El archivo de despachos está vacío.')
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colProveedor = indiceColumna(cabecera, 'Proveedor')
  const colSucursal = indiceColumna(cabecera, 'Sucursal', 'Localizaci')
  const colDespacho = cabecera.findIndex(
    (h) => /fecha.*(despacho|env[ií]o)/i.test(h) || (h.startsWith('Fecha') && !/recepci|recibid|solicitud/i.test(h))
  )
  // LA FECHA DE RECEPCIÓN: sólo el campo que empiece por «Fecha» y diga
  // «recepción» SIN importar mayúsculas — el reporte trae TAMBIÉN
  // «N° Recepción» (un número), que con sólo buscar «Recepción» se colaba
  // y anulaba todas las filas.
  const colRecepcion = cabecera.findIndex(
    (h) => /^fecha/i.test(h.trim()) && h.toLowerCase().includes('recepción')
  )
  if (colProveedor === -1 || colSucursal === -1 || colDespacho === -1) {
    const falta =
      colProveedor === -1 ? 'Proveedor' : colSucursal === -1 ? 'Sucursal' : 'Fecha Despacho'
    throw new Error(
      `El archivo no tiene la columna «${falta}»: usá el reporte de despachos de proveedores.`
    )
  }

  const desde = `${periodo}-01`
  const hasta = finDePeriodo(periodo)
  // EL N° DE OC del reporte: es la llave del cruce. Sin esa columna
  // (`porOc` vacío) «no programadas» no se puede juzgar.
  const colOc = cabecera.findIndex((h) => h.toLowerCase().includes('orden de compra'))
  const porOc = new Map<string, { ultimaRecepcion: string; recepciones: Set<string> }>()
  const porProveedor = new Map<
    string,
    { llave: string; ultimaRecepcion: string; recepciones: Set<string> }[]
  >()
  let recepciones = 0

  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    const proveedor = (c[colProveedor] ?? '').trim()
    const sucursal = (c[colSucursal] ?? '').trim()
    if (!proveedor || !sucursal) continue
    const despacho = isoDe(c[colDespacho] ?? '')
    if (!despacho || despacho < desde || despacho > hasta) continue
    // EL CRUCE DE OC SE HACE CONTRA LA RECEPCIÓN: si el reporte la trae,
    // sólo las filas CON recepción aportan fecha (un despacho sin recibir
    // no es «fecha efectiva»); si no la trae, manda el despacho y
    // `usaDespachos` lo dice en el desglose.
    const recepcion = colRecepcion !== -1 ? isoDe(c[colRecepcion] ?? '') : null
    const fecha = colRecepcion === -1 ? despacho : recepcion
    if (!fecha) continue

    // POR N° DE OC: la recepción de ESA orden es la que juzga «no
    // programadas» y la que marca a la OC como recibida en «abiertas».
    if (colOc !== -1) {
      const num = llaveOc(c[colOc])
      if (num) {
        let propia = porOc.get(num)
        if (!propia) {
          propia = { ultimaRecepcion: '', recepciones: new Set() }
          porOc.set(num, propia)
        }
        propia.recepciones.add(fecha)
        if (fecha > propia.ultimaRecepcion) propia.ultimaRecepcion = fecha
      }
    }

    const llaveProv = llaveDe(proveedor)
    const llave = `${llaveProv}|${llaveCruce(sucursal)}`
    let lista = porProveedor.get(llaveProv)
    if (!lista) {
      lista = []
      porProveedor.set(llaveProv, lista)
    }
    let par = lista.find((p) => p.llave === llave)
    if (!par) {
      par = { llave, ultimaRecepcion: '', recepciones: new Set() }
      lista.push(par)
    }
    par.recepciones.add(fecha)
    if (fecha > par.ultimaRecepcion) par.ultimaRecepcion = fecha
    if (recepcion) recepciones++
  }

  let pares = 0
  for (const lista of porProveedor.values()) pares += lista.length
  return { porOc, porProveedor, pares, usaDespachos: recepciones === 0 }
}

/**
 * Busca el par proveedor × localización de UNA OC: primero igualdad exacta
 * y después contenido —el reporte puede decir «Acacias» donde el Excel dice
 * «001 Supermercados Luxor C.A. (Acacias)». null = el proveedor nunca
 * despachó a esa localización: no hay con qué juzgar la OC.
 */
function parDeOc(
  despachos: DespachosProveedor,
  proveedor: string,
  localizacion: string
): { ultimaRecepcion: string; recepciones: Set<string> } | null {
  const lista = despachos.porProveedor.get(llaveDe(proveedor))
  if (!lista || lista.length === 0) return null
  const objetivo = llaveCruce(localizacion)
  const locDe = (llave: string) => llave.slice(llave.indexOf('|') + 1)
  const exacto = lista.find((p) => locDe(p.llave) === objetivo)
  if (exacto) return exacto
  // CONTENIDO mutuo: «acacias» está dentro de «supermercados luxor (acacias)»
  // y al revés — el reporte y el Excel rara vez escriben la localización igual.
  const contenido = lista.filter((p) => {
    const loc = locDe(p.llave)
    return loc.includes(objetivo) || objetivo.includes(loc)
  })
  if (contenido.length === 0) return null
  // Varios candidatos: gana el más específico (la localización más larga).
  return contenido.sort((a, b) => locDe(b.llave).length - locDe(a.llave).length)[0]
}

/** Una OC del Excel, con lo que se miró para juzgarla. */
export interface FilaOc {
  /** El N° de la «Orden de Compra». */
  orden: string
  proveedor: string
  localizacion: string
  /** Fecha de creación (ISO, sólo el día); null si no se pudo leer. */
  fecha: string | null
  /** La última recepción del proveedor en esa localización (si había). */
  ultimaRecepcion: string | null
  /** Por qué incumple (vacío = cumple o no se pudo juzgar). */
  motivo: string
  /** false = sin datos para juzgar (no entra al conteo de incumplidas). */
  evaluable: boolean
}

/** Lo que se calcula de un Excel de Órdenes de compra cruzado con despachos. */
export interface ResultadoOc {
  /** OCs leídas del Excel. */
  oc: number
  /** De esas, con datos para juzgarlas. */
  evaluable: number
  /**
   * TODAS las filas juzgables: las que CUMPLEN, las que NO y las que
   * quedaron sin datos — el desglose las muestra todas (el usuario necesita
   * ver tanto los logrados como los no logrados, no sólo el fallo).
   */
  filas: FilaOc[]
  /** Las que INCUMPLEN la regla (la cuenta del resumen y del %). */
  incumplidas: FilaOc[]
  /** 100 si ninguna incumple, 0 si hay alguna; null sin datos. */
  porcentaje: number | null
  /** El aviso para `avisar()`. */
  resumen: string
}

/** La fecha de una celda del Excel: Date, ISO con hora o `dd/mm/aaaa`. */
function fechaDeCelda(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)
  const t = String(v).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10)
  return isoDe(t)
}

/**
 * Encuentra las columnas del Excel de OC: «Orden de Compra», «Proveedor»,
 * «Localización», «Estatus» y «Fecha creación». Lanza con el nombre de la
 * que falte, como el resto de los parsers.
 */
function columnasOc(cabecera: unknown[]): {
  orden: number
  proveedor: number
  localizacion: number
  estatus: number
  fecha: number
} {
  const limpio = cabecera.map((i) => String(i ?? '').trim())
  const orden = indiceColumna(limpio, 'Orden de Compra')
  const proveedor = indiceColumna(limpio, 'Proveedor')
  const localizacion = indiceColumna(limpio, 'Localizaci')
  const estatus = indiceColumna(limpio, 'Estatus')
  const fecha = indiceColumna(limpio, 'Fecha')
  if (orden === -1 || proveedor === -1 || localizacion === -1 || estatus === -1 || fecha === -1) {
    const falta =
      orden === -1
        ? 'Orden de Compra'
        : proveedor === -1
          ? 'Proveedor'
          : localizacion === -1
            ? 'Localización'
            : estatus === -1
              ? 'Estatus'
              : 'Fecha creación'
    throw new Error(`El Excel no tiene la columna «${falta}»: exportá el reporte de Órdenes de compra.`)
  }
  return { orden, proveedor, localizacion, estatus, fecha }
}

/**
 * OC ABIERTAS — «No se permite la existencia de órdenes de compra (OC)
 * abiertas con fecha de emisión anterior a la última fecha efectiva de
 * despacho realizada por el proveedor».
 *
 * UNA OC ESTÁ ABIERTA cuando su Estatus es «Aprobada» Y **NO TIENE
 * RECEPCIÓN PROPIA** —si aparece en el reporte de recepciones por su N°,
 * ya no está abierta, aunque el estatus siga diciendo «Aprobada»—. La
 * comparación es contra la ÚLTIMA RECEPCIÓN del mismo proveedor en la
 * MISMA localización de la OC —si el proveedor nunca despachó ahí, no hay
 * con qué juzgar y la OC queda como «sin datos», fuera del conteo.
 *
 * El punto es BINARIO: 100 % sólo si ninguna abierta incumple.
 */
export function ocAbiertasDelMatriz(matriz: readonly unknown[][], despachos: DespachosProveedor): ResultadoOc {
  if (matriz.length === 0) {
    throw new Error('El Excel está vacío: exportá el reporte de Órdenes de compra.')
  }
  const cols = columnasOc(matriz[0])
  const abiertas: FilaOc[] = []
  let oc = 0
  let recibidas = 0

  for (let i = 1; i < matriz.length; i++) {
    const f = matriz[i] ?? []
    const orden = String(f[cols.orden] ?? '').trim()
    if (!orden) continue
    oc++
    const estatus = String(f[cols.estatus] ?? '').trim().toLowerCase()
    // ABIERTA = «Aprobada»: los demás estatus (cerrada, anulada…) no cuentan.
    if (estatus !== 'aprobada') continue
    // RECIBIDA = NO está abierta: si el reporte trae su recepción por N°,
    // la OC ya se entregó y la regla de abiertas no le aplica.
    if (despachos.porOc.size > 0 && despachos.porOc.has(llaveOc(orden))) {
      recibidas++
      continue
    }

    const proveedor = String(f[cols.proveedor] ?? '').trim()
    const localizacion = String(f[cols.localizacion] ?? '').trim()
    const fecha = fechaDeCelda(f[cols.fecha])
    const par = parDeOc(despachos, proveedor, localizacion)
    const ultima = par?.ultimaRecepcion || null

    let motivo = ''
    let evaluable = false
    if (!ultima) {
      motivo = 'sin recepción del proveedor en esa localización'
    } else if (fecha && fecha < ultima) {
      evaluable = true
      motivo = `abierta desde ${fecha} y el proveedor recibió el ${ultima}`
    } else if (fecha) {
      evaluable = true
      motivo = ''
    } else {
      motivo = 'sin fecha de creación'
    }

    abiertas.push({
      orden,
      proveedor,
      localizacion,
      fecha,
      ultimaRecepcion: ultima,
      motivo,
      evaluable
    })
  }

  const incumplidas = abiertas.filter((a) => a.evaluable && a.motivo)
  const evaluables = abiertas.filter((a) => a.evaluable).length
  const sinDatos = abiertas.length - evaluables
  const porcentaje =
    evaluables === 0 ? null : incumplidas.length === 0 ? 100 : 0
  const recibidasNota = recibidas > 0 ? `, ${recibidas} ya recibidas (no abiertas)` : ''
  const resumen =
    porcentaje === null
      ? 'No se pudo cruzar ninguna OC abierta con una recepción del proveedor: revisá que el reporte de despachos traiga esos proveedores y localizaciones.'
      : `Órdenes de compra: ${oc} en el archivo · ${abiertas.length} abiertas (${evaluables} evaluables${
          sinDatos ? `, ${sinDatos} sin recepción que comparar` : ''
        }${recibidasNota}) · ${incumplidas.length} emitidas antes de la última recepción → ${porcentaje} %.`

  return { oc, evaluable: evaluables, filas: abiertas, incumplidas, porcentaje, resumen }
}

/**
 * OC NO PROGRAMADAS — «Queda prohibida la emisión de órdenes de compra con
 * la misma fecha de la recepción de la mercancía».
 *
 * EL CRUCE ES POR N° DE OC: se compara la fecha de emisión de CADA OC con
 * la recepción DE ESA MISMA orden (el reporte trae «N° Orden de compra»).
 * Una OC que no tiene recepción propia no se puede juzgar —no hay fecha
 * de recepción con la que comparar— y queda fuera del conteo.
 *
 * BINARIO: 100 % sólo si ninguna incumple.
 */
export function ocNoProgramadasDelMatriz(
  matriz: readonly unknown[][],
  despachos: DespachosProveedor
): ResultadoOc {
  if (matriz.length === 0) {
    throw new Error('El Excel está vacío: exportá el reporte de Órdenes de compra.')
  }
  const cols = columnasOc(matriz[0])
  const filas: FilaOc[] = []
  let oc = 0
  let sinRecepcion = 0

  for (let i = 1; i < matriz.length; i++) {
    const f = matriz[i] ?? []
    const orden = String(f[cols.orden] ?? '').trim()
    if (!orden) continue
    oc++
    const proveedor = String(f[cols.proveedor] ?? '').trim()
    const localizacion = String(f[cols.localizacion] ?? '').trim()
    const fecha = fechaDeCelda(f[cols.fecha])
    // LA RECEPCIÓN DE ESA OC: es la única que puede desmentir la
    // programación — la de otra orden del mismo proveedor no dice nada.
    const propia = despachos.porOc.get(llaveOc(orden))
    if (!propia) {
      // Sin recepción propia no hay fecha con qué comparar.
      sinRecepcion++
      continue
    }
    const recepcionEseDia = !!fecha && propia.recepciones.has(fecha)

    filas.push({
      orden,
      proveedor,
      localizacion,
      fecha,
      ultimaRecepcion: propia.ultimaRecepcion || null,
      motivo: recepcionEseDia ? `emitida el ${fecha}, mismo día que la recepción` : '',
      evaluable: fecha !== null
    })
  }

  const incumplidas = filas.filter((f) => f.motivo)
  const evaluables = filas.filter((f) => f.evaluable).length
  const sinDatos = filas.length - evaluables
  const porcentaje = evaluables === 0 ? null : incumplidas.length === 0 ? 100 : 0
  const resumen =
    porcentaje === null
      ? despachos.porOc.size === 0
        ? 'El reporte de despachos no trae la columna «N° Orden de compra»: sin el número no se puede cruzar qué recepción le corresponde a cada OC.'
        : sinRecepcion > 0
          ? `Todas las OC quedaron sin recepción propia en el reporte (${oc} en el archivo): no hay con qué juzgar si fueron programadas.`
          : 'No se pudo cruzar ninguna OC con una recepción del proveedor: revisá que el reporte de despachos traiga esos proveedores y localizaciones.'
      : `Órdenes de compra: ${oc} en el archivo · ${evaluables} evaluables${
          sinRecepcion > 0 ? `, ${sinRecepcion} sin recepción propia` : ''
        }${sinDatos ? `, ${sinDatos} sin fecha de emisión` : ''} · ${incumplidas.length} emitidas el mismo día que su recepción → ${porcentaje} %.`

  return { oc, evaluable: evaluables, filas, incumplidas, porcentaje, resumen }
}
