/**
 * TALENTO HUMANO — LOS PUNTOS QUE SE IMPORTAN DE UN ARCHIVO
 * ---------------------------------------------------------
 * El departamento trae siete indicadores; cuatro se importan de un archivo
 * (tres Excel de ag-grid y un CSV de AppSheet), uno sale de una API y dos
 * se calculan solos. Este módulo tiene LOS PARSERS de los cuatro archivos:
 * son funciones puras —reciben la matriz o el texto y devuelven el %—
 * para poder probarlas sin un archivo en mano.
 *
 * LA REGLA COMÚN: los cuatro son BINARIOS. Se mira la condición completa
 * (todas las sucursales bajo el umbral, el % de cobertura, cada área dentro
 * de su presupuesto, ningún permiso vencido) y el punto declara **100 % si
 * se cumple entera y 0 % si falla una sola fila**. No hay punto parcial:
 * una sucursal fuera de umbral hunde el punto entero, que es justamente lo
 * que hace visible el problema.
 */

/** El % que declara un punto importado, con su cuenta para el aviso. */
export interface ResultadoTH {
  /** 100 si la condición se cumple entera, 0 si falla; null si no hay datos. */
  porcentaje: number | null
  /** Cuántas filas (sucursales, áreas o permisos) se miraron. */
  total: number
  /** Cuántas cumplieron la condición. */
  cumplen: number
  /** Una línea para el aviso de la importación. */
  resumen: string
  /** El desglose por fila, para la tabla del detalle. */
  filas: FilaTH[]
}

/** Una fila del desglose: el nombre, el valor que se miró y si pasó. */
export interface FilaTH {
  nombre: string
  /** El número contra el que se juzga (%, $…). null si la fila no lo trae. */
  valor: number | null
  ok: boolean
}

/** La tolerancia POR DEFECTO de ROTACIÓN: menos de 5 % en TODAS las sucursales. El punto puede traer la suya en `config.tolerancia`. */
const UMBRAL_ROTACION = 5
/** La tolerancia POR DEFECTO de AUSENTISMO: por debajo de 2 % en TODAS las sucursales. Igual: `config.tolerancia` la cambia. */
const UMBRAL_AUSENTISMO = 2
/** COBERTURA: la sucursal está bien desde 95 %. */
const UMBRAL_COBERTURA = 95

/**
 * La TOLERANCIA de un punto con umbral editable — Rotación y Ausentismo:
 * el % por debajo del cual cada sucursal está bien—. Sale del
 * `config.tolerancia` del punto (lo que se edita en «Pesos y objetivos»)
 * y, si no trae, de la semilla (5 % y 2 %). Los demás puntos no tienen
 * tolerancia: `null`.
 *
 * EVALUACIÓN EN SUCURSAL es la excepción sin semilla: su tolerancia es
 * el MÍNIMO desde el que prorratean sus puntos en la cara «Por sucursal»
 * (ahí se reparten los 25 de «Control del presupuesto»), así que sólo
 * tiene la que se le cargue — sin configurar, `null` y no hay mínimo.
 */
export function toleranciaDe(clave: string, config: unknown): number | null {
  if (clave === 'evaluacion_sucursal') {
    const t = config && typeof config === 'object' ? (config as Record<string, unknown>).tolerancia : null
    return typeof t === 'number' && Number.isFinite(t) && t >= 0 && t <= 100 ? t : null
  }
  const porDefecto =
    clave === 'rotacion_personal' ? UMBRAL_ROTACION : clave === 'ausentismo' ? UMBRAL_AUSENTISMO : null
  if (porDefecto === null) return null
  const t = config && typeof config === 'object' ? (config as Record<string, unknown>).tolerancia : null
  return typeof t === 'number' && Number.isFinite(t) && t >= 0 && t <= 100 ? t : porDefecto
}

/** El texto de una celda, sin espacios ni `null`. */
function texto(c: unknown): string {
  return String(c ?? '').trim()
}

/**
 * Un número de ESTOS archivos: acepta el formato venezolano de AppSheet
 * (`528.480,15 $`), el con coma decimal de ag-grid (`4.89`) y el entero.
 * Los símbolos (`$`, `%`) se tiran antes de convertir.
 */
export function numeroTH(c: unknown): number | null {
  const t = texto(c).replace(/[^\d,.-]/g, '')
  if (!t || t === '-' || t === '.' || t === ',') return null
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t)
  return Number.isFinite(n) ? n : null
}

/**
 * La lista de sucursales de la respuesta de la API, con el campo del %
 * que mira cada punto.
 *
 * `staff_rotation` envuelve los datos en `{ params, result: [...] }` y los
 * otros dos vienen como array directo, por eso `desdeResultado`.
 */
function listaDe(
  datos: unknown,
  campo: string,
  desdeResultado = false
): { nombre: string; valor: number | null }[] | null {
  let crudo: unknown = datos
  if (desdeResultado) {
    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return null
    crudo = (datos as Record<string, unknown>).result
  }
  if (!Array.isArray(crudo)) return null
  return crudo.map((f) => {
    const o = (f ?? {}) as Record<string, unknown>
    const v = o[campo]
    return {
      nombre: texto(o.branch_name),
      valor: typeof v === 'number' && Number.isFinite(v) ? v : null
    }
  })
}

/**
 * Arma el resultado de una regla «cuántas sucursales pasan»: la UNIDAD que
 * declara el punto es la **PROPORCIÓN** de sucursales que pasan —8 de 16 =
 * 50—, no el 100/0 binario de antes.
 *
 * Con esa proporción el peso se PRORRATEA (peso × %/100) y el MÍNIMO para
 * aprobar lo pone el OBJETIVO del indicador: cambiar la meta no obliga a
 * tocar éste, y una sucursal de más o de menos ya no tumba el punto entero.
 *
 * `origen` es de dónde salió el dato, para que el aviso lo diga. `ok` es lo
 * que mide cada punto: para Rotación y Ausentismo, estar POR DEBAJO de su
 * tolerancia.
 */
function proporcionPasan(
  filas: { nombre: string; valor: number | null; ok: boolean }[],
  origen: string,
  umbral: number
): ResultadoTH {
  const total = filas.length
  const cumplen = filas.filter((f) => f.ok).length
  if (!total) {
    return {
      porcentaje: null,
      total: 0,
      cumplen: 0,
      resumen: `${origen} no trae sucursales para evaluar.`,
      filas: []
    }
  }
  // La PROPORCIÓN, en % con dos decimales (8/16 = 50, 1/3 = 33,33).
  const porcentaje = Math.round((cumplen / total) * 10000) / 100
  const falta = total - cumplen
  return {
    porcentaje,
    total,
    cumplen,
    resumen:
      falta === 0
        ? `${origen}: ${total} sucursales · todas por debajo de ${umbral} % → ${porcentaje} %.`
        : `${origen}: ${total} sucursales · ${cumplen} por debajo de ${umbral} % → ${porcentaje} %.`,
    filas
  }
}

/**
 * ROTACIÓN DE PERSONAL — la API `staff_rotation`.
 *
 * La API manda `{ params, result: [...] }` con un renglón por sucursal y su
 * `rotation` del mes que se pide (el mismo número que traía el Excel). Cada
 * sucursal está bien si queda por debajo de la TOLERANCIA —5 % por defecto;
 * el punto puede traer la suya en `config.tolerancia` (3,5 %, por ejemplo),
 * que es la que se edita en «Pesos y objetivos»—, y el % que declara el
 * punto es la PROPORCIÓN de sucursales que lo logran.
 */
export function rotacionDeLaApi(datos: unknown, tolerancia?: number | null): ResultadoTH {
  const umbral = tolerancia ?? UMBRAL_ROTACION
  const lista = listaDe(datos, 'rotation', true)
  if (!lista) {
    return {
      porcentaje: null,
      total: 0,
      cumplen: 0,
      resumen: 'La API no devolvió la rotación por sucursal.',
      filas: []
    }
  }
  const filas = lista.map((f) => ({ ...f, ok: f.valor !== null && f.valor < umbral }))
  return proporcionPasan(filas, 'API consultada', umbral)
}

/**
 * AUSENTISMO — la API `monthly_absences`.
 *
 * Array directo con `absence_index` por sucursal. Cada sucursal está bien si
 * queda POR DEBAJO de la TOLERANCIA de horas no laboradas —2 % por defecto;
 * la suya va en `config.tolerancia`, igual que en Rotación— y el % que
 * declara el punto es la PROPORCIÓN de sucursales que lo logran.
 */
export function ausentismoDeLaApi(datos: unknown, tolerancia?: number | null): ResultadoTH {
  const umbral = tolerancia ?? UMBRAL_AUSENTISMO
  const lista = listaDe(datos, 'absence_index')
  if (!lista) {
    return {
      porcentaje: null,
      total: 0,
      cumplen: 0,
      resumen: 'La API no devolvió el ausentismo por sucursal.',
      filas: []
    }
  }
  const filas = lista.map((f) => ({ ...f, ok: f.valor !== null && f.valor < umbral }))
  return proporcionPasan(filas, 'API consultada', umbral)
}

/**
 * COBERTURA DE LA PLANTILLA — la API `staff_coverage`.
 *
 * Array directo con `coverage` por sucursal (personal actual sobre el
 * aprobado). La UNIDAD que declara el punto es la **PROPORCIÓN** de
 * sucursales que llegan al 95 %: 14 de 16 = 87,5. Ese número es el que
 * prorratea el peso —25 × 87,5 % = 21,88— en vez de aprobar el punto
 * entero con una tienda de más o de menos, como hacía la regla binaria
 * anterior (100 o 0).
 *
 * El MÍNIMO para aprobar (70 %) lo pone el OBJETIVO del indicador, no
 * éste: cambiar la meta no obliga a tocar el parser, y el punto sigue
 * cayendo a cero por debajo del mínimo.
 */
export function plantillaDeLaApi(datos: unknown): ResultadoTH {
  const lista = listaDe(datos, 'coverage')
  if (!lista) {
    return {
      porcentaje: null,
      total: 0,
      cumplen: 0,
      resumen: 'La API no devolvió la cobertura de plantilla.',
      filas: []
    }
  }
  const filas = lista.map((f) => ({ ...f, ok: f.valor !== null && f.valor >= UMBRAL_COBERTURA }))
  const total = filas.length
  const cumplen = filas.filter((f) => f.ok).length
  if (!total) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'La API no devolvió sucursales para evaluar.', filas: [] }
  }
  // La PROPORCIÓN, en % con dos decimales (14/16 = 87,5).
  const porcentaje = Math.round((cumplen / total) * 10000) / 100
  return {
    porcentaje,
    total,
    cumplen,
    resumen: `API consultada: ${total} sucursales · ${cumplen} en ${UMBRAL_COBERTURA} % o más → ${porcentaje} %.`,
    filas
  }
}

/**
 * El ÚNICO área que cuenta en Control del presupuesto: RRHH. Se comparan
 * variantes —el reporte escribe «RRHH», pero podría venir «RR. HH.» o
 * «RECURSOS HUMANOS»— sin acentos ni mayúsculas.
 */
const AREAS_DE_RRHH = new Set(['rrhh', 'rr hh', 'recursos humanos'])

/** ¿Esta fila es del área de RRHH? */
function esAreaDeRrhh(nombre: string): boolean {
  const llave = nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.\s]+/g, ' ')
    .trim()
  return AREAS_DE_RRHH.has(llave)
}

/**
 * CONTROL DEL PRESUPUESTO — `AppSheet.ViewData.<fecha>.csv`.
 *
 * Un renglón por ÁREA, con PRESUPUESTO, GASTO y PAGADO en `$` con el
 * formato venezolano (`528.480,15 $`). **SÓLO SE EVALÚA EL ÁREA DE
 * RRHH**: las demás (ADMINSTRACION, COMPRAS, MERCADEO…) ni se cuentan ni
 * se juzgan — cada área es un cierre distinto. La regla es **por fila**:
 * el gasto tiene que estar POR DEBAJO del presupuesto Y también el
 * pagado —si se pasan en cualquiera de los dos, 0 %.
 */
export function presupuestoDelCsv(contenido: string): ResultadoTH {
  const lineas = contenido
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lineas.length < 2) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'El archivo no trae renglones de áreas.', filas: [] }
  }
  const leer = (linea: string) => linea.split(';').map((c) => c.replace(/^"|"$/g, ''))
  const enc = leer(lineas[0]).map((c) => c.trim().toLowerCase())
  const iArea = enc.findIndex((c) => c === 'area')
  const iPres = enc.findIndex((c) => c === 'presupuesto')
  const iGasto = enc.findIndex((c) => c === 'gasto')
  const iPaga = enc.findIndex((c) => c === 'pagado')
  if (iArea < 0 || iPres < 0 || iGasto < 0 || iPaga < 0) {
    return {
      porcentaje: null,
      total: 0,
      cumplen: 0,
      resumen: 'El archivo no trae las columnas AREA, PRESUPUESTO, GASTO y PAGADO.',
      filas: []
    }
  }
  const filas: { nombre: string; valor: number | null; ok: boolean }[] = []
  for (const linea of lineas.slice(1)) {
    const c = leer(linea)
    const nombre = texto(c[iArea])
    if (!nombre) continue
    // SÓLO RRHH: el resto de las áreas no entra ni al numerador ni al
    // denominador (cada área es un cierre distinto).
    if (!esAreaDeRrhh(nombre)) continue
    const presupuesto = numeroTH(c[iPres])
    const gasto = numeroTH(c[iGasto])
    const pagado = numeroTH(c[iPaga])
    const ok =
      presupuesto !== null &&
      gasto !== null &&
      pagado !== null &&
      gasto < presupuesto &&
      pagado < presupuesto
    // El valor que se mira: el % de lo gastado sobre lo presupuestado.
    const valor = presupuesto !== null && presupuesto > 0 && gasto !== null ? Math.round((gasto / presupuesto) * 10000) / 100 : null
    filas.push({ nombre, valor, ok })
  }
  const total = filas.length
  const cumplen = filas.filter((f) => f.ok).length
  if (!total) {
    return {
      porcentaje: null,
      total: 0,
      cumplen: 0,
      resumen: 'El archivo no trae el área de RRHH: sólo se evalúa esa (las demás áreas no cuentan).',
      filas: []
    }
  }
  const malas = filas.filter((f) => !f.ok).map((f) => f.nombre)
  return {
    porcentaje: cumplen === total ? 100 : 0,
    total,
    cumplen,
    resumen:
      cumplen === total
        ? `CSV importado: el área de RRHH · gasto y pagado dentro del presupuesto → 100 %.`
        : `CSV importado: el área de RRHH · ${malas.join(', ')} se pasa del presupuesto → 0 %.`,
    filas
  }
}

/**
 * El mínimo de % de PERMISOS VIGENTES que exige el punto: la BANDA si
 * tiene sus dos extremos (el mismo criterio que `alcanzaElPunto`), si no
 * el OBJETIVO. Sin umbral (catálogo todavía sin cargar) se exige el
 * 100 %, o sea la regla de siempre: ninguno vencido.
 */
export interface UmbralPermisos {
  objetivo: number
  banda_min: number | null
  banda_max: number | null
}

/**
 * VIGENCIA DE LOS PERMISOS — la API de Talento Humano.
 *
 * Los permisos con estado «Vencido» sólo hunden el punto cuando pasan
 * de la TOLERANCIA que fija el objetivo (o la banda): con 126 permisos
 * y objetivo 95 % hacen falta **119 vigentes** —el 95 % de 126 es
 * 119,7 y 119 completos bastan, el mínimo redondea HACIA ABAJO a favor
 * de aprobar—, o sea que hasta 7 vencidos pasan. Con el objetivo 100 %
 * (el de la semilla) sigue exigiendo ninguno vencido.
 *
 * Sigue siendo BINARIO: declara 100 % si los vigentes llegan al mínimo
 * y 0 % si no — la tolerancia mueve el mínimo, no el tipo de punto.
 * Los «Vigente» y los «Inhabilitado» no son vencidos, así que no
 * cuentan en contra.
 */
export function permisosDeLaApi(datos: unknown, umbral?: UmbralPermisos | null): ResultadoTH {
  if (!Array.isArray(datos)) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'La API no devolvió una lista de permisos.', filas: [] }
  }
  const filas = datos.map((p) => {
    const f = p as {
      branch_name?: unknown
      type_name?: unknown
      category_name?: unknown
      status_name?: unknown
    }
    const estado = texto(f.status_name)
    // SUCURSAL · TIPO · CATEGORÍA · ESTADO: con el tipo y la categoría el
    // renglón dice QUÉ permiso es (Permiso Sanitario · INSOPESCA), no sólo
    // de dónde salió — los campos vacíos se saltean para no dejar « · · ».
    const partes = [texto(f.branch_name), texto(f.type_name), texto(f.category_name), estado].filter(Boolean)
    return {
      nombre: partes.join(' · '),
      valor: null,
      ok: estado.toLowerCase() !== 'vencido'
    }
  })
  const total = filas.length
  const cumplen = filas.filter((f) => f.ok).length
  if (!total) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'La API no devolvió permisos.', filas: [] }
  }
  const vencidos = total - cumplen
  // EL MÍNIMO DE VIGENTES: la banda si tiene los dos extremos, si no el
  // objetivo — el MISMO criterio que `alcanzaElPunto` para aprobar.
  const minimo = umbral
    ? umbral.banda_min !== null && umbral.banda_max !== null
      ? umbral.banda_min
      : umbral.objetivo
    : 100
  // REDONDEO HACIA ABAJO: 126 × 95 % = 119,7 y 119 completos bastan.
  const requeridos = Math.floor((total * minimo) / 100)
  const aprueba = cumplen >= requeridos
  return {
    porcentaje: aprueba ? 100 : 0,
    total,
    cumplen,
    resumen:
      vencidos === 0
        ? `API consultada: ${total} permisos · ninguno vencido → 100 %.`
        : `API consultada: ${total} permisos · ${vencidos} vencidos (${cumplen} vigentes, mínimo ${requeridos}) → ${aprueba ? 100 : 0} %.`,
    filas
  }
}
