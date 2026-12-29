/**
 * CIERRE DE KPI DE MERCADEO
 * -------------------------
 * Los parsers PUROS de los diez indicadores de Mercadeo. NUEVE se
 * declaran con un FORMULARIO en la pantalla (mes anterior contra mes
 * actual, los SKU de marca propia, las capturas de Diseño y publicidad)
 * y de ahí sale el %; el décimo —SERVICIO DE DELIVERY— se IMPORTA de un
 * Excel con una fila por sucursal (su meta y lo entregado del mes).
 *
 * LAS REGLAS
 * ----------
 *  · CRECIMIENTO (Redes sociales ×5 y Acuerdos comerciales ×2): el % que
 *    se declara es `crecimiento ÷ crecimiento_min × 100`, con tope en 100.
 *    Con objetivo de crecimiento 5, un 2,5 % de crecimiento declara 50; un
 *    7 % declara 100 y aprueba. `crecimiento_min = 0` es «que no baje»
 *    (Recaudación): aprueba cualquier crecimiento que no sea negativo.
 *  · MARCA PROPIA: cada mes toca incorporar 1 SKU, el atraso se acumula y
 *    cada producto que DEJE DE EXHIBIRSE suma 3. El % es
 *    `incorporados ÷ (1 + deuda anterior) × 100`, sin pasar de 100.
 *  · DISEÑO Y PUBLICIDAD: con CERO capturas subidas el punto pasa; con al
 *    menos una no. Subir una captura es reportar una falla.
 *  · DELIVERY: una sucursal está OK cuando su ALCANCE (entregado ÷ meta)
 *    llega al 100 %; el % es `OK ÷ total × 100` y el peso se paga
 *    PROPORCIONAL —12 de 15 OK = 80 % → con peso 15, aporta 12—.
 *
 * Todo puro, con el período (o la matriz) como parámetro, con mensajes que
 * dicen QUÉ falta — el mismo contrato que `cierresCsv.ts` y
 * `cierresTalento.ts`.
 */

import type { ResultadoTH } from './cierresTalento'

/* --- LOS GRUPOS DE FORMULARIO --------------------------------------------- */

/** Qué formulario pide un grupo y qué indicadores declara junto. */
export interface GrupoFormulario {
  /** El TIPO de formulario: qué campos pide y cómo se calcula el %. */
  tipo: 'crecimiento' | 'marca_propia' | 'imagenes'
  /** Las claves de SUS indicadores, en el orden en que se listan. */
  claves: string[]
}

/**
 * Los cuatro formularios de Mercadeo, por grupo.
 *
 * Un grupo se declara de UNA vez: la pantalla abre un panel con los campos
 * y al guardar declara TODOS sus indicadores — Redes sociales son cinco
 * indicadores con cinco métricas, no uno con cinco.
 *
 * Delivery no está porque NO es un formulario: se importa de un Excel con
 * una fila por sucursal (ver `deliveryDelMatriz`).
 */
export const GRUPOS_FORMULARIO: Record<string, GrupoFormulario> = {
  redes: {
    tipo: 'crecimiento',
    claves: ['redes_cuentas', 'redes_interacciones', 'redes_likes', 'redes_seguidores', 'redes_juega_gana']
  },
  acuerdos: {
    tipo: 'crecimiento',
    claves: ['acuerdos_negociacion', 'acuerdos_recaudacion']
  },
  marca_propia: { tipo: 'marca_propia', claves: ['marca_propia'] },
  diseno: { tipo: 'imagenes', claves: ['diseno_publicidad'] }
}

/** La clave del indicador → el grupo de formulario que la declara. */
export const GRUPO_DE_CLAVE: Record<string, string> = Object.fromEntries(
  Object.entries(GRUPOS_FORMULARIO).flatMap(([grupo, g]) => g.claves.map((clave) => [clave, grupo]))
)

/** ¿Esta clave se declara con un formulario? */
export function esClaveDeFormulario(clave: string): boolean {
  return clave in GRUPO_DE_CLAVE
}

/* --- LOS NÚMEROS DE LOS CAMPOS -------------------------------------------- */

/** Redondea a 2 decimales, que es lo que admite `cierre_valor.porcentaje`. */
export function redondear2(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * El número como se escribe en pantalla: `1.234,56` (es-VE). Los avisos son
 * copy del producto y van en el formato del país, igual que `nUnidades`.
 */
export function numeroEs(n: number): string {
  return new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 }).format(n)
}

/**
 * El número escrito en un campo del formulario.
 *
 * Acepta el formato que se escribe en Venezuela —`12.504` con punto de miles
 * y `3,5` con coma decimal— y también el plano `12504.5`: el separador que
 * va ÚLTIMO es el decimal. Vacío o ilegible → null, que es «todavía no se
 * escribió nada» y no un cero.
 */
export function numeroDeCampo(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, '')
  if (t === '') return null
  const coma = t.lastIndexOf(',')
  const punto = t.lastIndexOf('.')
  let limpio = t
  if (coma > -1 && punto > -1) {
    limpio = coma > punto ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  } else if (coma > -1) {
    limpio = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.')
  } else if (punto > -1) {
    limpio = /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
  }
  const n = Number(limpio)
  return Number.isFinite(n) ? n : null
}

/* --- EL CRECIMIENTO (Redes sociales y Acuerdos comerciales) --------------- */

/**
 * El crecimiento porcentual de `actual` contra `anterior`.
 *
 * `null` cuando no hay de dónde calcularlo: el mes anterior en 0 no sirve
 * de base (0 → 500 no es un crecimiento del … %, es infinito). Sí devuelve
 * 0 si los dos meses valen lo mismo, que es «no creció» y no «sin datos».
 */
export function crecimiento(anterior: number, actual: number): number | null {
  if (!Number.isFinite(anterior) || !Number.isFinite(actual)) return null
  if (anterior < 0 || actual < 0) return null
  if (anterior === 0) return actual === 0 ? 0 : null
  return ((actual - anterior) / anterior) * 100
}

/** Lo que devuelve el cálculo de un punto de crecimiento. */
export interface ResultadoCrecimiento {
  /** El crecimiento mes actual contra mes anterior; null = sin base. */
  crecimiento: number | null
  /** El % que se declara, de 0 a 100; null = no se pudo calcular. */
  porcentaje: number | null
  /** El mensaje que se avisa al guardar o al fallar. */
  resumen: string
}

/**
 * El % de un punto de crecimiento.
 *
 * `crecimiento_min` es el objetivo del punto (5, 3…) y sale de la columna
 * `crecimiento_min` de `cierre_indicador`:
 *
 *  - `> 0` → `crecimiento ÷ crecimiento_min × 100`, con tope en 100 y piso
 *    en 0: un crecimiento NEGATIVO declara 0 y no un número negativo (que
 *    `cierre_valor` no acepta).
 *  - `= 0` → «que no baje»: aprueba con 100 todo lo que no sea negativo.
 */
export function porcentajeDeCrecimiento(
  anterior: number,
  actual: number,
  crecimientoMin: number
): ResultadoCrecimiento {
  const crec = crecimiento(anterior, actual)
  if (crec === null) {
    const razon =
      anterior === 0 && actual !== 0
        ? 'el mes anterior está en 0, así que no hay base para el crecimiento'
        : 'los dos meses tienen que ser números'
    return { crecimiento: null, porcentaje: null, resumen: `No se pudo calcular el crecimiento: ${razon}.` }
  }
  const pct =
    crecimientoMin <= 0
      ? crec >= 0
        ? 100
        : 0
      : Math.min(100, Math.max(0, (crec / crecimientoMin) * 100))
  const porcentaje = redondear2(pct)
  const signo = crec > 0 ? '+' : ''
  const meta = crecimientoMin > 0 ? `${numeroEs(redondear2(crecimientoMin))} %` : 'que no baje'
  const resumen =
    crecimientoMin <= 0
      ? `Crecimiento ${signo}${numeroEs(redondear2(crec))} % (meta: ${meta}) → ${numeroEs(porcentaje)} %.`
      : `Crecimiento ${signo}${numeroEs(redondear2(crec))} % sobre una meta de ${meta} → ${numeroEs(porcentaje)} %.`
  return { crecimiento: redondear2(crec), porcentaje, resumen }
}

/* --- MARCA PROPIA --------------------------------------------------------- */

/** Lo que sale del cálculo de Marca propia. */
export interface ResultadoMarcaPropia {
  /** La deuda que venía del mes anterior (0 = ninguna). */
  deudaAnterior: number
  /** Lo que había que incorporar este mes: 1 del mes + la deuda. */
  debido: number
  /** Los SKU que sí se incorporaron. */
  incorporados: number
  /** Los productos que DEJARON DE EXHIBIRSE: cada uno suma 3. */
  ausentes: number
  /** `incorporados ÷ debido × 100`, sin pasar de 100. */
  porcentaje: number
  /** Lo que queda para el mes siguiente. */
  deudaSiguiente: number
  /** El mensaje que se avisa al guardar. */
  resumen: string
}

/**
 * MARCA PROPIA: cada mes se incorpora 1 SKU y el atraso se acumula.
 *
 *  - `debido = 1 + deuda anterior` —el SKU del mes más lo que se debía—.
 *  - `porcentaje = incorporados ÷ debido × 100`, tope 100: incorporar de
 *    más no premia más allá de cubrir la deuda.
 *  - `deudaSiguiente = max(0, debido − incorporados) + ausentes × 3` —el
 *    producto que dejó de exhibirse es una FALTA y atrasa 3 SKUs.
 *
 * Los tres números se reciben ya parseados; lo negativo se trata como 0,
 * porque no se puede incorporar menos de lo que no había.
 */
export function marcaPropia(
  deudaAnterior: number,
  incorporados: number,
  ausentes: number
): ResultadoMarcaPropia {
  const deuda = Math.max(0, Number.isFinite(deudaAnterior) ? deudaAnterior : 0)
  const inc = Math.max(0, Number.isFinite(incorporados) ? incorporados : 0)
  const aus = Math.max(0, Number.isFinite(ausentes) ? ausentes : 0)
  const debido = 1 + deuda
  const porcentaje = redondear2(Math.min(100, (inc / debido) * 100))
  const deudaSiguiente = Math.max(0, debido - inc) + aus * 3
  const faltan = Math.max(0, debido - inc)
  const resumen =
    `Debido ${debido} SKU (1 del mes + ${deuda} de deuda) · incorporados ${inc} → ${numeroEs(porcentaje)} %. ` +
    `Deuda para el mes siguiente: ${deudaSiguiente}` +
    (faltan > 0 ? ` (${faltan} sin incorporar).` : '.') +
    (aus > 0 ? ` ${aus} producto(s) dejó de exhibirse: +${aus * 3}.` : '')
  return { deudaAnterior: deuda, debido, incorporados: inc, ausentes: aus, porcentaje, deudaSiguiente, resumen }
}

/* --- DISEÑO Y PUBLICIDAD -------------------------------------------------- */

/**
 * El % de Diseño y publicidad: el objetivo es que NO haya imágenes
 * subidas. Cero capturas = 100 %; con al menos una = 0 % — subir una es
 * reportar una falla de diseño o de publicidad.
 */
export function porcentajeDeImagenes(cantidad: number): number {
  return cantidad > 0 ? 0 : 100
}

/** El mensaje que se avisa al subir o quitar capturas. */
export function resumenDeImagenes(cantidad: number): string {
  return cantidad === 0
    ? 'Sin capturas subidas: el punto pasa (100 %).'
    : `${cantidad} captura(s) subida(s): el punto no pasa (0 %).`
}

/* --- JUEGA Y GANA (un concurso por día) ----------------------------------- */

/** La clave de «Juega y gana»: su meta NO es un crecimiento, son los días del mes. */
export const CLAVE_JUEGA_GANA = 'redes_juega_gana'

/**
 * Los DÍAS del mes de un período `AAAA-MM` —la meta de «Juega y gana»—.
 *
 * `2026-02` → 28 (29 en bisiesto), `2026-12` → 31. `null` si el período no
 * es un mes legible: ahí no hay meta que calcular y quien llama avisa, en
 * vez de inventar un número.
 */
export function diasDelPeriodo(periodo: string): number | null {
  const m = /^(\d{4})-(\d{2})$/.exec(periodo.trim())
  if (!m) return null
  const anio = Number(m[1])
  const mes = Number(m[2])
  if (mes < 1 || mes > 12) return null
  // `new Date(año, mes, 0)` es el ÚLTIMO día del mes: 0 llega al de antes.
  return new Date(anio, mes, 0).getDate()
}

/** Lo que sale del cálculo de Juega y gana. */
export interface ResultadoJuegaGana {
  /** Los concursos del mes, tal como se teclearon (lo negativo cuenta 0). */
  concursos: number
  /** La meta: los días del mes evaluado. */
  dias: number
  /** BINARIO: 100 con un concurso por día, 0 si falta aunque sea uno. */
  porcentaje: number
  /** El mensaje que se avisa al guardar. */
  resumen: string
}

/**
 * JUEGA Y GANA: la meta es UN CONCURSO POR DÍA del mes evaluado —un mes de
 * 30 días pide 30 o más concursos—.
 *
 * BINARIO: `concursos ≥ días` → 100; con uno menos → 0. No hay punto
 * intermedio: el indicador no es proporcional, así que paga todo o nada.
 *
 * `dias < 1` lanza: no hay mes que evaluar (período mal formado), y mejor
 * que se avise que declarar un % inventado.
 */
export function juegaGana(concursos: number, dias: number): ResultadoJuegaGana {
  if (!Number.isFinite(dias) || dias < 1) {
    throw new Error('No se pudieron calcular los días del mes del período: revisá el período del cierre.')
  }
  const d = Math.round(dias)
  const n = Number.isFinite(concursos) ? Math.max(0, Math.round(concursos)) : 0
  const porcentaje = n >= d ? 100 : 0
  const resumen =
    porcentaje === 100
      ? `Juega y gana: ${n} concursos sobre ${d} días del mes → 100 % (un concurso por día).`
      : `Juega y gana: ${n} concursos sobre ${d} días del mes → 0 % (faltan ${d - n} para un concurso por día).`
  return { concursos: n, dias: d, porcentaje, resumen }
}

/* --- DELIVERY (se importa de un Excel) ------------------------------------ */

/**
 * DELIVERY — el reporte mensual del servicio (p. ej.
 * `Delivery_Noviembre_2026.xlsx`): un título arriba, la cabecera
 * `SUCURSAL · META · <mes> · ALCANCE`, una fila por sucursal y un `TOTAL`
 * al pie que NO se cuenta.
 *
 * UNA SUCURSAL ESTÁ OK cuando su ALCANCE (entregado ÷ meta) llega al 100 %
 * —con meta 0 no hay nada que incumplir pero tampoco qué medir, así que la
 * fila se saltea—. El punto es PROMEDIADO: el % que se declara es
 * `OK ÷ total × 100` y, siendo el punto proporcional, el peso se paga
 * como `peso × %` —12 de 15 sucursales OK = 80 %, con peso 15 aporta 12—.
 *
 * La columna de la entrega se llama como el MES («NOVIEMBRE»,
 * «DICIEMBRE»…), así que las columnas se buscan por SU NOMBRE. Un archivo
 * sin la cabecera «SUCURSAL» lanza error, como el resto de los parsers.
 */
export function deliveryDelMatriz(matriz: readonly unknown[][]): ResultadoTH {
  const celda = (c: unknown): string => String(c ?? '').trim()
  const enc = matriz.findIndex((f) => celda(f?.[0]).toUpperCase() === 'SUCURSAL')
  if (enc === -1) {
    throw new Error('El archivo no trae la cabecera «SUCURSAL»: usá el reporte de Delivery del mes.')
  }
  const cabecera = matriz[enc].map(celda)
  const iMeta = cabecera.findIndex((h) => h.toUpperCase() === 'META')
  if (iMeta === -1) {
    throw new Error('El archivo no trae la columna «META»: usá el reporte de Delivery del mes.')
  }
  const iAlcance = cabecera.findIndex((h) => h.toUpperCase() === 'ALCANCE')
  // La de la entrega es la que queda entre META y ALCANCE: su nombre es el
  // del mes y cambia con cada archivo.
  const iEntrega = cabecera.findIndex((h, i) => i > 0 && i !== iMeta && i !== iAlcance && h !== '')
  /** El número de una celda del Excel; vacío o texto → null. */
  const numero = (c: unknown): number | null => {
    if (typeof c === 'number') return Number.isFinite(c) ? c : null
    if (typeof c === 'string' && c.trim() !== '') {
      const n = Number(c.trim().replace(/\s/g, ''))
      return Number.isFinite(n) ? n : null
    }
    return null
  }

  const filas: { nombre: string; valor: number | null; ok: boolean }[] = []
  for (let i = enc + 1; i < matriz.length; i++) {
    const f = matriz[i] ?? []
    const nombre = celda(f[0])
    if (!nombre || nombre.toUpperCase() === 'TOTAL') continue
    const meta = numero(f[iMeta])
    const entrega = iEntrega !== -1 ? numero(f[iEntrega]) : null
    const delArchivo = iAlcance !== -1 ? numero(f[iAlcance]) : null
    // CALCULADO contra la meta (los números crudos del archivo); si no se
    // puede, se usa el ALCANCE que ya trae el reporte.
    const alcance = meta !== null && meta > 0 && entrega !== null ? entrega / meta : delArchivo
    if (alcance === null) continue // sin meta no hay nada que medir
    filas.push({ nombre, valor: redondear2(alcance * 100), ok: alcance >= 1 })
  }

  const total = filas.length
  const cumplen = filas.filter((f) => f.ok).length
  if (!total) {
    return {
      porcentaje: null,
      total: 0,
      cumplen: 0,
      resumen:
        'El archivo no trae sucursales para evaluar: tiene que tener la cabecera «SUCURSAL» y una fila por tienda, sin la de TOTAL.',
      filas: []
    }
  }
  const porcentaje = redondear2((cumplen / total) * 100)
  const faltan = total - cumplen
  return {
    porcentaje,
    total,
    cumplen,
    resumen:
      `Archivo de Delivery · ${total} sucursales · ${cumplen} con alcance del 100 % o más` +
      (faltan > 0 ? ` y ${faltan} por debajo de su meta` : '') +
      ` → ${numeroEs(porcentaje)} %.`,
    filas
  }
}

/* --- EL PERÍODO ANTERIOR -------------------------------------------------- */

/**
 * `2026-12` → `2026-11` y `2026-01` → `2025-12`. Es la pieza que hace que
 * el «mes anterior» de Acuerdos comerciales y la deuda de Marca propia se
 * arrastren solos: el mes ACTUAL declarado en un período es el mes
 * ANTERIOR del siguiente.
 *
 * Un período mal formado devuelve el mismo, para no inventar fechas.
 */
export function periodoAnterior(periodo: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(periodo.trim())
  if (!m) return periodo
  const anio = Number(m[1])
  const mes = Number(m[2])
  if (mes < 1 || mes > 12) return periodo
  return mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, '0')}`
}

/* --- LA EVIDENCIA (lo que se guarda al declarar) --------------------------- */

/** Lo que se guarda de UNA métrica de crecimiento. */
export interface EvidenciaFila {
  anterior: number
  actual: number
  crecimiento: number | null
  porcentaje: number | null
  /**
   * JUEGA Y GANA guarda SU dato en vez del crecimiento: los concursos del
   * mes y los días contra los que se midieron, para reabrir el campo y
   * volver a ver de dónde salió el %.
   */
  concursos?: number
  dias?: number
}

/** Lo que se guarda de Marca propia. */
export interface EvidenciaMarca {
  deudaAnterior: number
  debido: number
  incorporados: number
  ausentes: number
  porcentaje: number
  deudaSiguiente: number
}

/**
 * Lo que se sube como `consulta.json` al declarar un formulario.
 *
 * Es la MISMA evidencia que los puntos de API: sostiene el % que se
 * declaró, permite volver a llenar el formulario al recargar y —lo que
 * importa en Acuerdos y Marca propia— guarda el mes ACTUAL y la deuda, que
 * son los que arrastran al período siguiente.
 */
export interface EvidenciaFormulario {
  /** Qué formulario la guardó: decide qué campos trae. */
  tipo: 'crecimiento' | 'marca_propia'
  periodo: string
  /** Los de crecimiento: una fila por indicador del grupo. */
  filas?: Record<string, EvidenciaFila>
  /** El de Marca propia. */
  marca?: EvidenciaMarca
}

/**
 * Lee la evidencia guardada. Devuelve null si el archivo no lo es —un
 * JSON de otra cosa, o un archivo a medias—, para que quien restaura lo
 * salte en vez de romper la pantalla.
 */
export function parsearEvidencia(texto: string): EvidenciaFormulario | null {
  let crudo: unknown
  try {
    crudo = JSON.parse(texto)
  } catch {
    return null
  }
  if (typeof crudo !== 'object' || crudo === null) return null
  const e = crudo as Record<string, unknown>
  if (e.tipo !== 'crecimiento' && e.tipo !== 'marca_propia') return null
  if (typeof e.periodo !== 'string') return null
  if (e.tipo === 'crecimiento') {
    if (typeof e.filas !== 'object' || e.filas === null) return null
    return { tipo: 'crecimiento', periodo: e.periodo, filas: e.filas as Record<string, EvidenciaFila> }
  }
  if (typeof e.marca !== 'object' || e.marca === null) return null
  return { tipo: 'marca_propia', periodo: e.periodo, marca: e.marca as EvidenciaMarca }
}
