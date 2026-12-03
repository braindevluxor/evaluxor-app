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

/** El índice de la columna con ese encabezado, en la fila dada. */
function indiceDe(matriz: unknown[][], fila: number, nombre: string, ultima = false): number {
  const f = matriz[fila] ?? []
  const buscado = nombre.toLowerCase()
  let idx = -1
  for (let c = 0; c < f.length; c++) {
    if (texto(f[c]).toLowerCase() !== buscado) continue
    if (!ultima) return c
    idx = c
  }
  return idx
}

/**
 * Las filas de datos de debajo de la fila de encabezado, descartando las
 * que no traen nombre (el ruido de abajo de una planilla de Excel).
 */
function datosDebajo(matriz: unknown[][], filaEncabezado: number): unknown[][] {
  return matriz.slice(filaEncabezado + 1).filter((f) => texto(f?.[0]))
}

/** Arma el resultado de una regla «todas deben…»: 100 si no falta ninguna. */
function todasPasan(
  filas: { nombre: string; valor: number | null; ok: boolean }[],
  condicion: string,
  cuenta: (total: number, cumplen: number) => string
): ResultadoTH {
  const total = filas.length
  const cumplen = filas.filter((f) => f.ok).length
  if (!total) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'El archivo no trae filas para evaluar.', filas: [] }
  }
  const falta = total - cumplen
  return {
    porcentaje: falta === 0 ? 100 : 0,
    total,
    cumplen,
    resumen:
      falta === 0
        ? `Excel importado: ${total} sucursales · todas ${condicion} → 100 %.`
        : cuenta(total, falta),
    filas
  }
}

/**
 * ROTACIÓN DE PERSONAL — `rotacion.xlsx`.
 *
 * La planilla de ag-grid trae DOS meses lado a lado («Mes anterior» y
 * «Mes solicitado»), cada uno con su columna «Rotación»; se mira la
 * ÚLTIMA, que es la del mes que se está cerrando. La regla: **todas las
 * sucursales por debajo de 5 %**.
 */
export function rotacionDelExcel(matriz: unknown[][]): ResultadoTH {
  // El encabezado doble: «Sucursal» en la fila 0 y los títulos de columna
  // en la 1 (ahí están las DOS «Rotación»).
  const filaRot = 1
  const colNombre = 0
  const colRot = indiceDe(matriz, filaRot, 'Rotación', true)
  if (colRot < 0) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'El archivo no trae la columna «Rotación».', filas: [] }
  }
  const filas = datosDebajo(matriz, filaRot).map((f) => {
    const valor = numeroTH(f[colRot])
    return { nombre: texto(f[colNombre]), valor, ok: valor !== null && valor < UMBRAL_ROTACION }
  })
  return todasPasan(
    filas,
    `por debajo de ${UMBRAL_ROTACION} %`,
    (total, falta) =>
      `Excel importado: ${total} sucursales · ${falta} llegan o pasan de ${UMBRAL_ROTACION} % → 0 %.`
  )
}

/**
 * AUSENTISMO — `ausentismo.xlsx`.
 *
 * Una sola fila de encabezado. La regla: **todas las sucursales por
 * debajo de 3 %** de horas no laboradas.
 */
export function ausentismoDelExcel(matriz: unknown[][]): ResultadoTH {
  const filaEnc = 0
  const colAus = indiceDe(matriz, filaEnc, 'Ausentismo')
  if (colAus < 0) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'El archivo no trae la columna «Ausentismo».', filas: [] }
  }
  const filas = datosDebajo(matriz, filaEnc).map((f) => {
    const valor = numeroTH(f[colAus])
    return { nombre: texto(f[0]), valor, ok: valor !== null && valor < UMBRAL_AUSENTISMO }
  })
  return todasPasan(
    filas,
    `por debajo de ${UMBRAL_AUSENTISMO} %`,
    (total, falta) =>
      `Excel importado: ${total} sucursales · ${falta} llegan o pasan de ${UMBRAL_AUSENTISMO} % → 0 %.`
  )
}

/**
 * COBERTURA DE LA PLANTILLA — `COBERTURA DE PLANTILLA.xlsx`.
 *
 * Ésta NO es «todas»: la regla es que **MÁS DEL 70 % de las sucursales
 * lleguen al 95 %** de cobertura (personal actual sobre el aprobado).
 * Con las 16 del archivo hacen falta 12 —justo las que están en 95 o más.
 */
export function coberturaDelExcel(matriz: unknown[][]): ResultadoTH {
  const filaEnc = 0
  const colCob = indiceDe(matriz, filaEnc, 'Cobertura (%)')
  if (colCob < 0) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'El archivo no trae la columna «Cobertura (%)».', filas: [] }
  }
  const filas = datosDebajo(matriz, filaEnc).map((f) => {
    const valor = numeroTH(f[colCob])
    return { nombre: texto(f[0]), valor, ok: valor !== null && valor >= UMBRAL_COBERTURA }
  })
  const total = filas.length
  const cumplen = filas.filter((f) => f.ok).length
  if (!total) {
    return { porcentaje: null, total: 0, cumplen: 0, resumen: 'El archivo no trae filas para evaluar.', filas: [] }
  }
  const proporcion = cumplen / total
  const pide = Math.floor(total * PROPORCION_COBERTURA) + 1 // el mínimo para ser «más del 70 %»
  return {
    porcentaje: proporcion > PROPORCION_COBERTURA ? 100 : 0,
    total,
    cumplen,
    resumen:
      proporcion > PROPORCION_COBERTURA
        ? `Excel importado: ${total} sucursales · ${cumplen} en ${UMBRAL_COBERTURA} % o más (hacían falta ${pide}) → 100 %.`
        : `Excel importado: ${total} sucursales · sólo ${cumplen} en ${UMBRAL_COBERTURA} % o más (hacían falta ${pide}) → 0 %.`,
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
