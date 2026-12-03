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

/** La columna de umbral de ROTACIÓN: menos de 5 % en TODAS las sucursales. */
const UMBRAL_ROTACION = 5
/** La columna de AUSENTISMO: por debajo de 3 % en TODAS las sucursales. */
const UMBRAL_AUSENTISMO = 3
/** COBERTURA: la sucursal está bien desde 95 %. */
const UMBRAL_COBERTURA = 95
/** …y hace falta que MÁS DEL 70 % de las sucursales lleguen ahí. */
const PROPORCION_COBERTURA = 0.7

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
 * Arma el resultado de una regla «todas deben…»: 100 si no falta ninguna.
 * `origen` es de dónde salió el dato, para que el aviso lo diga.
 */
function todasPasan(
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
  const falta = total - cumplen
  return {
    porcentaje: falta === 0 ? 100 : 0,
    total,
    cumplen,
    resumen:
      falta === 0
        ? `${origen}: ${total} sucursales · todas por debajo de ${umbral} % → 100 %.`
        : `${origen}: ${total} sucursales · ${falta} llegan o pasan de ${umbral} % → 0 %.`,
    filas
  }
}

/**
 * ROTACIÓN DE PERSONAL — la API `staff_rotation`.
 *
 * La API manda `{ params, result: [...] }` con un renglón por sucursal y su
 * `rotation` del mes que se pide (el mismo número que traía el Excel). La
 * regla: **todas las sucursales por debajo de 5 %**.
 */
export function rotacionDeLaApi(datos: unknown): ResultadoTH {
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
  const filas = lista.map((f) => ({ ...f, ok: f.valor !== null && f.valor < UMBRAL_ROTACION }))
  return todasPasan(filas, 'API consultada', UMBRAL_ROTACION)
}

/**
 * AUSENTISMO — la API `monthly_absences`.
 *
 * Array directo con `absence_index` por sucursal. La regla: **todas las
 * sucursales por debajo de 3 %** de horas no laboradas.
 */
export function ausentismoDeLaApi(datos: unknown): ResultadoTH {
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
  const filas = lista.map((f) => ({ ...f, ok: f.valor !== null && f.valor < UMBRAL_AUSENTISMO }))
  return todasPasan(filas, 'API consultada', UMBRAL_AUSENTISMO)
}

/**
 * COBERTURA DE LA PLANTILLA — la API `staff_coverage`.
 *
 * Array directo con `coverage` por sucursal (personal actual sobre el
 * aprobado). Ésta NO es «todas»: la regla es que **MÁS DEL 70 % de las
 * sucursales lleguen al 95 %**. Con las 16 del archivo hacen falta 12.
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
  const proporcion = cumplen / total
  const pide = Math.floor(total * PROPORCION_COBERTURA) + 1 // el mínimo para ser «más del 70 %»
  return {
    porcentaje: proporcion > PROPORCION_COBERTURA ? 100 : 0,
    total,
    cumplen,
    resumen:
      proporcion > PROPORCION_COBERTURA
        ? `API consultada: ${total} sucursales · ${cumplen} en ${UMBRAL_COBERTURA} % o más (hacían falta ${pide}) → 100 %.`
        : `API consultada: ${total} sucursales · sólo ${cumplen} en ${UMBRAL_COBERTURA} % o más (hacían falta ${pide}) → 0 %.`,
    filas
  }
}

/**
 * CONTROL DEL PRESUPUESTO — `AppSheet.ViewData.<fecha>.csv`.
 *
 * Un renglón por ÁREA, con PRESUPUESTO, GASTO y PAGADO en `$` con el
 * formato venezolano (`528.480,15 $`). La regla es **por fila**: cada
 * área tiene que tener el gasto POR DEBAJO de su presupuesto Y también el
 * pagado —si una sola área se pasa en cualquiera de los dos, 0 %.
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
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'El archivo no trae renglones de áreas.', filas: [] }
  }
  const malas = filas.filter((f) => !f.ok).map((f) => f.nombre)
  return {
    porcentaje: cumplen === total ? 100 : 0,
    total,
    cumplen,
    resumen:
      cumplen === total
        ? `CSV importado: ${total} áreas · todas con gasto y pagado dentro del presupuesto → 100 %.`
        : `CSV importado: ${total} áreas · ${malas.join(', ')} se pasan del presupuesto → 0 %.`,
    filas
  }
}

/**
 * VIGENCIA DE LOS PERMISOS — la API de Talento Humano.
 *
 * La regla: **ningún permiso con estado «Vencido»**. Los «Vigente» y los
 * «Inhabilitado» no son vencidos, así que no cuentan en contra — sólo
 * importa que no haya nada vencido.
 */
export function permisosDeLaApi(datos: unknown): ResultadoTH {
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
  return {
    porcentaje: vencidos === 0 ? 100 : 0,
    total,
    cumplen,
    resumen:
      vencidos === 0
        ? `API consultada: ${total} permisos · ninguno vencido → 100 %.`
        : `API consultada: ${total} permisos · ${vencidos} vencidos → 0 %.`,
    filas
  }
}
