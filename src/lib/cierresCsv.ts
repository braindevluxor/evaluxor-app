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
export function isoDe(fecha: string): string | null {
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
export function numeroDe(texto: string): number {
  const t = texto.trim().replace(/^"|"$/g, '')
  if (!t) return Number.NaN
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
}

/** Suma días a una fecha ISO (`YYYY-MM-DD`), en horario local. */
function sumarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number)
  const f = new Date(a, (m ?? 1) - 1, (d ?? 1) + dias)
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

/** Resta días a una fecha ISO (`YYYY-MM-DD`), en horario local. */
function restarDias(iso: string, dias: number): string {
  return sumarDias(iso, -dias)
}

/**
 * El TEXTO de un CSV recién subido o bajado: los reportes del sistema
 * salen en ANSI (Latin-1) y `File.text()` / `Blob.text()` los decodifican
 * como UTF-8, dejando los acentos rotos («Localizaci�n») y rompiendo la
 * búsqueda por nombre de columna. Primero se intenta UTF-8 estricto —los
 * archivos buenos pasan tal cual— y si falla se cae a Windows-1252.
 */
export function textoDeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/**
 * Une VARIAS PARTES del MISMO reporte en UN solo texto.
 *
 * El *Reporte de disponibilidad de inventario* es tan grande que a veces
 * sale del sistema en VARIOS archivos —la misma exportación, partida—, y
 * acá se arman en uno: cada parte trae SU cabecera, que queda UNA sola
 * arriba con TODAS las filas de todas las partes, en el orden en que se
 * eligieron.
 *
 * Si una parte trae otra cabecera no es del mismo reporte: se corta acá
 * (mezclar columnas daría un % que parece bien y no lo es).
 */
export function unirPartes(textos: readonly string[]): string {
  if (textos.length === 0) return ''
  if (textos.length === 1) return textos[0]

  const llave = (cabecera: string) => cabecera.toLowerCase().replace(/\s+/g, '')
  let general = ''
  const filas: string[] = []
  for (const [i, texto] of textos.entries()) {
    const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
    if (lineas.length === 0) continue
    const cabecera = lineas[0]
    if (!general) {
      general = cabecera
    } else if (llave(cabecera) !== llave(general)) {
      throw new Error(
        `Los archivos no son partes del mismo reporte: la parte ${i + 1} trae «${cabecera}» y la primera «${general}».`
      )
    }
    filas.push(...lineas.slice(1))
  }
  if (!general) throw new Error('Los archivos elegidos están vacíos.')
  return [general, ...filas].join('\n')
}

/** `2026-11` → `2026-11-30`: el ÚLTIMO DÍA del período del cierre. */
export function finDePeriodo(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number)
  if (!a || !m || m < 1 || m > 12) throw new Error('Período inválido: se espera como 2026-11.')
  return `${a}-${String(m).padStart(2, '0')}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`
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

/* --- DEVOLUCIONES CON MÁS DE 25 DÍAS SIN ENTREGAR ------------------------- */

/** Lo que se calcula del reporte de devoluciones. */
export interface ResultadoDevoluciones25 {
  /** Devoluciones del reporte (agrupadas por su N°, no por renglón). */
  devoluciones: number
  /** Con 25 días o menos hasta el corte. */
  aTiempo: number
  /** Con MÁS de 25 días hasta el corte: las que no cumplen. */
  vencidas: number
  /** Unidades devueltas en total (suma de «Cantidad devuelta»). */
  unidades: number
  /** 100 si no hay vencidas, 0 si hay al menos una; null = sin datos. */
  porcentaje: number | null
  /** El MISMO conteo partido por sucursal, de la que más vencidas tiene. */
  sucursales: SucursalDevoluciones[]
}

/** Las devoluciones de una sucursal del reporte. */
export interface SucursalDevoluciones {
  /** El texto tal cual de la columna «Localización». */
  sucursal: string
  /** Devoluciones (N°) de esa sucursal. */
  devoluciones: number
  /** Unidades devueltas. */
  unidades: number
  /** Con MÁS de 25 días hasta el corte. */
  vencidas: number
  /** % de devoluciones a tiempo (25 días o menos), redondeado a 2. */
  pctATiempo: number | null
}

/** Días calendario entre dos fechas ISO (negativo si `desde` es posterior). */
function diasEntre(desdeISO: string, hastaISO: string): number {
  const [a1, m1, d1] = desdeISO.split('-').map(Number)
  const [a2, m2, d2] = hastaISO.split('-').map(Number)
  // UTC por debajo: así las horas de verano no descuadran el conteo.
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000)
}

/**
 * Lo que puede acotar las devoluciones: sólo el FILTRO de localización
 * (Almacén y logística juzga sólo el Centro de Distribución; la regla de
 * 25 días es la misma).
 */
export interface OpcionesDevoluciones {
  /** Sólo localizaciones que contengan este texto (p. ej. «Centro de Distribución»). */
  soloLocalizacion?: string
  /**
   * AGRUPACIÓN DEL DESGLOSE: por «Localización» (el default, el que usan
   * Inventario y Almacén) o por la columna «Departamento» del reporte —
   * que es como juzga Compras. El filtro por localización sigue mandando:
   * cambiar la agrupación no amplía ni acota las filas que entran.
   */
  agruparPor?: 'localizacion' | 'departamento'
}

/**
 * EL PUNTO, del *Devoluciones al proveedor* (`;`, ANSI, primera columna
 * con la fecha). La regla: **por DEVOLUCIÓN** —el N° agrupa sus renglones,
 * con la fecha más vieja del documento— y **BINARIO**: 100 % sólo si
 * NINGUNA pasó de **25 días hasta `corte`** (el último día del período);
 * si hay al menos una → 0 %.
 *
 * Sólo se leen renglones COMPLETOS con fecha válida en la primera
 * columna: el reporte trae líneas de continuación de campos multilínea
 * (327 en el archivo real) que no son devoluciones.
 *
 * CON OPCIONES (`soloLocalizacion`) sólo entran las devoluciones de
 * localizaciones que la contengan.
 */
export function devoluciones25DelCsv(
  texto: string,
  corte: string,
  opciones: OpcionesDevoluciones = {}
): ResultadoDevoluciones25 {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error('El archivo está vacío: exportá el reporte de Devoluciones al proveedor.')
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  if (!(cabecera[0] ?? '').startsWith('Fecha')) {
    throw new Error('El archivo no empieza con la columna «Fecha»: usá el reporte de Devoluciones al proveedor.')
  }
  const colNumero = cabecera.findIndex((h) => h.includes('Devolución'))
  const agrupaDepto = opciones.agruparPor === 'departamento'
  // LA LOCALIZACIÓN se lee SIEMPRE: es la que aplica el filtro del Centro
  // aunque el desglose se agrupe por departamento.
  const colLocalizacion = cabecera.findIndex((h) => h.includes('Localización'))
  const colAgrupa = cabecera.findIndex((h) =>
    agrupaDepto ? h.includes('Departamento') : h.includes('Localización')
  )
  const colUnidades = cabecera.findIndex((h) => h.includes('Cantidad devuelta'))
  if (colNumero === -1 || colAgrupa === -1 || colUnidades === -1 || (opciones.soloLocalizacion && colLocalizacion === -1)) {
    const falta =
      colNumero === -1
        ? 'N° Devolución'
        : colAgrupa === -1
          ? agrupaDepto
            ? 'Departamento'
            : 'Localización'
          : colUnidades === -1
            ? 'Cantidad devuelta'
            : 'Localización'
    throw new Error(`El archivo no tiene la columna «${falta}»: usá el reporte de Devoluciones al proveedor.`)
  }

  // UNA DEVOLUCIÓN = un N°, con su fecha más vieja (la conservadora) y sus
  // unidades sumadas entre renglones. Las líneas de continuación (sin fecha
  // válida o incompletas) no son devoluciones y no entran.
  const porNumero = new Map<string, { fecha: string; sucursal: string; unidades: number }>()
  let unidadesTotales = 0
  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    const iso = isoDe(c[0])
    if (!iso) continue
    const numero = (c[colNumero] ?? '').trim() || `fila-${i}`
    const localizacion = (c[colLocalizacion] ?? '').trim()
    // FILTRO (Almacén y logística y Compras): sólo entran las devoluciones
    // del Centro de Distribución; el resto ni se cuenta ni se juzga.
    if (opciones.soloLocalizacion && !localizacion.includes(opciones.soloLocalizacion)) continue
    // EL GRUPO del desglose: la localización (default) o el departamento.
    const sucursal = (c[colAgrupa] ?? '').trim() || (agrupaDepto ? 'Sin departamento' : 'Sin sucursal')
    const unidades = numeroDe(c[colUnidades] ?? '')
    unidadesTotales += Number.isFinite(unidades) ? unidades : 0
    const doc = porNumero.get(numero)
    if (!doc) {
      porNumero.set(numero, { fecha: iso, sucursal, unidades: Number.isFinite(unidades) ? unidades : 0 })
    } else {
      if (iso < doc.fecha) doc.fecha = iso
      if (Number.isFinite(unidades)) doc.unidades += unidades
    }
  }

  let devoluciones = 0
  let aTiempo = 0
  let vencidas = 0
  const porSucursal = new Map<string, { devoluciones: number; unidades: number; vencidas: number }>()
  for (const doc of porNumero.values()) {
    devoluciones++
    const dias = diasEntre(doc.fecha, corte)
    const vencida = dias > 25
    if (vencida) vencidas++
    else aTiempo++
    const grupo = porSucursal.get(doc.sucursal) ?? { devoluciones: 0, unidades: 0, vencidas: 0 }
    grupo.devoluciones++
    grupo.unidades += doc.unidades
    if (vencida) grupo.vencidas++
    porSucursal.set(doc.sucursal, grupo)
  }

  const sucursales = [...porSucursal.entries()]
    .map(([sucursal, g]) => ({
      sucursal,
      devoluciones: g.devoluciones,
      unidades: Math.round(g.unidades * 100) / 100,
      vencidas: g.vencidas,
      pctATiempo:
        g.devoluciones === 0 ? null : Math.round(((g.devoluciones - g.vencidas) / g.devoluciones) * 10000) / 100
    }))
    .sort((a, b) => b.vencidas - a.vencidas || b.devoluciones - a.devoluciones)

  return {
    devoluciones,
    aTiempo,
    vencidas,
    unidades: Math.round(unidadesTotales * 100) / 100,
    porcentaje: devoluciones === 0 ? null : vencidas === 0 ? 100 : 0,
    sucursales
  }
}

/**
 * DEVOLUCIONES EN EL CENTRO DE DISTRIBUCIÓN — Almacén y logística: las
 * mismas 25 días, pero juzgando SÓLO las devoluciones cuya localización
 * es un Centro de Distribución.
 */
export function devolucionesCentroDelCsv(texto: string, corte: string): ResultadoDevoluciones25 {
  return devoluciones25DelCsv(texto, corte, { soloLocalizacion: LOCALIZACION_DE_CENTRO })
}

/**
 * DEVOLUCIONES DEL CENTRO POR DEPARTAMENTO — Compras: el mismo filtro de
 * Centro y los mismos 25 días, pero el desglose agrupa por la columna
 * «Departamento» del reporte en vez de por sucursal: Compras juzga por
 * departamento de mercancía.
 */
export function devolucionesCentroDelDepartamentoCsv(
  texto: string,
  corte: string
): ResultadoDevoluciones25 {
  return devoluciones25DelCsv(texto, corte, {
    soloLocalizacion: LOCALIZACION_DE_CENTRO,
    agruparPor: 'departamento'
  })
}

/* --- TRANSFERENCIAS ABIERTAS ---------------------------------------------- */

/** Lo que se calcula del reporte de transferencias. */
export interface ResultadoTransferencias {
  /** Renglones del reporte (uno por artículo): lo que trae el archivo. */
  filas: number
  /**
   * TRANSFERENCIAS distintas: los renglones que comparten «N° Transferencia»
   * son la MISMA transferencia (uno por artículo) y se cuentan una sola vez.
   */
  transferencias: number
  /** Con «Fecha Recepción» en algún renglón: la transferencia ya llegó. */
  recibidas: number
  /** Sin «Fecha Recepción» en ningún renglón: ABIERTAS — las faltas. */
  faltas: number
  /** 100 si no hay faltas, 0 si hay al menos una; null = sin datos. */
  porcentaje: number | null
  /** El MISMO conteo partido por «Localizacion Origen», de la que más falta. */
  sucursales: SucursalTransferencias[]
}

/** Las transferencias de una sucursal de origen. */
export interface SucursalTransferencias {
  /** El texto tal cual de la columna «Localizacion Origen». */
  sucursal: string
  /** Renglones de esa sucursal (lo que trae el archivo). */
  filas: number
  /** Transferencias distintas de esa sucursal. */
  transferencias: number
  /** Con «Fecha Recepción». */
  recibidas: number
  /** Sin «Fecha Recepción»: las faltas. */
  faltas: number
}

/**
 * EL PUNTO, del *Transferencias y devoluciones sucursales* (`;`, ANSI).
 *
 * DOS REGLAS:
 *
 *  1. **UNA TRANSFERENCIA = un «N° Transferencia»**: los renglones que
 *     comparten número son la misma transferencia (cada fila es un artículo),
 *     así que se cuentan UNA sola vez. Es el mismo criterio que ya usa el
 *     punto de devoluciones con su N°.
 *  2. **Binaria**: 100 % sólo si ninguna transferencia está abierta; si hay
 *     al menos una, 0 %. Una transferencia está RECIBIDA si ALGÚN renglón
 *     trae «Fecha Recepción» —la fecha se carga una vez por transferencia y
 *     no siempre en todos sus renglones—; si ningún renglón la trae, está
 *     ABIERTA (falta).
 *
 * Sin transferencias no hay de dónde calcular: `porcentaje` en null.
 *
 * Sólo se leen renglones completos (24 columnas): una línea partida por
 * un campo multilínea no es una transferencia.
 */
export function transferenciasAbiertasDelCsv(texto: string): ResultadoTransferencias {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error('El archivo está vacío: exportá el reporte de Transferencias y devoluciones sucursales.')
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colRecepcion = cabecera.findIndex((h) => h.includes('Fecha Recepción'))
  if (colRecepcion === -1) {
    throw new Error(
      'El archivo no tiene la columna «Fecha Recepción»: usá el reporte de Transferencias y devoluciones sucursales.'
    )
  }
  const colOrigen = cabecera.findIndex((h) => h.includes('Localizacion Origen'))
  if (colOrigen === -1) {
    throw new Error(
      'El archivo no tiene la columna «Localizacion Origen»: usá el reporte de Transferencias y devoluciones sucursales.'
    )
  }
  const colNumero = cabecera.findIndex((h) => h.includes('N° Transferencia'))
  if (colNumero === -1) {
    throw new Error(
      'El archivo no tiene la columna «N° Transferencia»: sin el número no se pueden agrupar los renglones de la misma transferencia.'
    )
  }

  let filas = 0
  // N° → la transferencia. Se queda con el PRIMER renglón (su sucursal) y
  // con la fecha si la trae en cualquiera de los suyos.
  const porNumero = new Map<string, { sucursal: string; recibida: boolean }>()
  const filasPorSucursal = new Map<string, number>()

  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    filas++
    const sucursal = (c[colOrigen] ?? '').trim() || 'Sin sucursal'
    filasPorSucursal.set(sucursal, (filasPorSucursal.get(sucursal) ?? 0) + 1)
    // Sin número no se puede agrupar: cada renglón queda como una suya.
    const numero = (c[colNumero] ?? '').trim() || `fila-${i}`
    const conFecha = (c[colRecepcion] ?? '').trim() !== ''
    const actual = porNumero.get(numero)
    if (actual) actual.recibida = actual.recibida || conFecha
    else porNumero.set(numero, { sucursal, recibida: conFecha })
  }

  let recibidas = 0
  let faltas = 0
  const porOrigen = new Map<string, { transferencias: number; recibidas: number; faltas: number }>()
  for (const t of porNumero.values()) {
    if (t.recibida) recibidas++
    else faltas++
    const grupo = porOrigen.get(t.sucursal) ?? { transferencias: 0, recibidas: 0, faltas: 0 }
    grupo.transferencias++
    if (t.recibida) grupo.recibidas++
    else grupo.faltas++
    porOrigen.set(t.sucursal, grupo)
  }

  const transferencias = porNumero.size
  const sucursales = [...porOrigen.entries()]
    .map(([sucursal, g]) => ({ sucursal, filas: filasPorSucursal.get(sucursal) ?? 0, ...g }))
    .sort((a, b) => b.faltas - a.faltas || b.transferencias - a.transferencias)

  return {
    filas,
    transferencias,
    recibidas,
    faltas,
    porcentaje: transferencias === 0 ? null : faltas === 0 ? 100 : 0,
    sucursales
  }
}

/* --- ROTACIÓN DEL INVENTARIO ---------------------------------------------- */

/** Lo que se calcula del reporte de disponibilidad para Rotación. */
export interface ResultadoRotacion {
  /** Renglones completos del reporte. */
  filas: number
  /** Con `Cantidad en Mano` > 0: los que tienen stock. */
  conStock: number
  /** De esos, con fecha de última recepción: los únicos que entran al %. */
  conFecha: number
  /** Con stock y SIN fecha: la migración no les cargó la recepción y el
   *  stock está desde antes del 08/12/2025, así que se cuentan como
   *  FUERA DE TOPE (es un subconjunto de `vencidos`). */
  sinFecha: number
  /** Con stock pasada del TOPE de su localización —incluidos los sin fecha:
   *  no se puede probar que estén al día—. Los que NO cumplen. */
  vencidos: number
  /** 100 si no hay vencidos, 0 si hay al menos uno; null = sin datos. */
  porcentaje: number | null
  /**
   * POR QUÉ no hay datos (`porcentaje` en null): la causa concreta de
   * ESTE archivo — filas sin las columnas, ninguna localización del
   * punto, o sin stock > 0—. Vacío cuando el punto sí se calculó.
   */
  aviso: string
  /** El MISMO conteo partido por localización, de la que más stock viejo. */
  localizaciones: LocalizacionRotacion[]
}

/** El stock de una localización del reporte. */
export interface LocalizacionRotacion {
  localizacion: string
  conStock: number
  conFecha: number
  sinFecha: number
  vencidos: number
}

/**
 * EL DÍA DE TOPE por localización: todas las sucursales son **30**, salvo el
 * Centro de Distribución —es almacén, no góndola, así que su stock puede
 * estar más—, que tiene **90**. Se reconoce por el nombre de la localización
 * y no por un código, porque el reporte no trae ninguno.
 */
const UMBRAL_DIAS = 30
const UMBRAL_DIAS_CENTRO = 90
const LOCALIZACION_DE_CENTRO = 'Centro de Distribución'

/**
 * Los departamentos FUERA DEL CÁLCULO de los dos puntos de Almacén y
 * logística: IMPORTADOS, SERVICIOS GENERALES y MERCADEO.
 *
 * Los usa el CRONOGRAMA DE DESPACHOS (no son ni perecederos ni no
 * perecederos) y la ROTACIÓN DEL CENTRO (no se miden ahí). La lista vive
 * acá y no junto al cronograma porque la comparten los dos.
 */
const FUERA_DEL_CALCULO = ['IMPORTADOS', 'SERVICIOS GENERALES', 'MERCADEO']

/**
 * Lo que puede acotar la rotación: el FILTRO de localización, el TOPE y los
 * departamentos que quedan FUERA. Los tres juntos cubren el punto de
 * Almacén y logística (sólo Centro de Distribución, con tope de 14 días y
 * sin Importados, Servicios Generales ni Mercadeo); sin opciones se
 * comporta como siempre.
 */
export interface OpcionesRotacion {
  /** Sólo localizaciones que contengan este texto (p. ej. «Centro de Distribución»). */
  soloLocalizacion?: string
  /** Tope de días para TODAS las localizaciones evaluadas (ignora el tope por localización). */
  umbralDias?: number
  /**
   * Departamentos que NO entran al cálculo: sus renglones ni se cuentan ni
   * se juzgan. Se comparan sin distinguir mayúsculas ni acentos, porque el
   * reporte los trae en mayúsculas y el texto de la lista puede venir
   * distinto.
   */
  excluirDepartamentos?: string[]
}

/** ¿Este departamento está en la lista de excluidos? (sin mayúsculas ni acentos) */
function departamentoExcluido(departamento: string, excluidos: readonly string[] | undefined): boolean {
  if (!excluidos?.length) return false
  const normalizar = (t: string) =>
    t
      // El reporte trae los campos entre comillas, como el resto de columnas.
      .trim()
      .replace(/^"|"$/g, '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  const yo = normalizar(departamento)
  return excluidos.some((e) => normalizar(e) === yo)
}

/**
 * EL PUNTO, del *Reporte de disponibilidad de inventario* (`;`, el mismo
 * archivo que Saldos Negativos pero con OTRA regla).
 *
 * LA REGLA: sólo se miran los renglones con **`Cantidad en Mano` > 0** —si no
 * hay stock no hay rotación que medir— y su **`Ult. Cant. Recibida`**, la
 * fecha de la última recepción, **no puede pasarse del TOPE de su
 * localización** hasta el corte: 30 días en las sucursales y 90 en el Centro
 * de Distribución. Si la pasa, ese SKU no cumple. El punto es **BINARIO**:
 * 100 % sólo si NINGUNO se pasa; si hay al menos uno, 0 %.
 *
 * CON OPCIONES (`soloLocalizacion`) sólo entran las localizaciones que la
 * contengan y `umbralDias` fija el tope para todas ellas —así Almacén y
 * logística juzga SÓLO el Centro de Distribución con tope de 14 días—.
 * `excluirDepartamentos` tira los renglones de esos departamentos antes de
 * contarlos (Almacén y logística deja afuera IMPORTADOS, SERVICIOS
 * GENERALES y MERCADEO, los mismos que el cronograma).
 *
 * LOS QUE NO TRAEN FECHA también cuentan: la migración no les cargó la
 * `Ult. Cant. Recibida` y el stock está desde antes del 08/12/2025, así que
 * no se puede probar que esté al día — se cuentan como FUERA DE TOPE (y se
 * apartan en `sinFecha` para que se vean cuántas son).
 *
 * El corte es el ÚLTIMO DÍA DEL PERÍODO: el KPI mide el período y no el día
 * en que se importa (idem Devoluciones con más de 25 días).
 *
 * Sólo se leen renglones completos (30 columnas): una línea partida por un
 * campo multilínea no es un SKU.
 */
export function rotacionDelCsv(
  texto: string,
  corte: string,
  opciones: OpcionesRotacion = {}
): ResultadoRotacion {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error('El archivo está vacío: exportá el Reporte de disponibilidad de inventario.')
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colStock = cabecera.findIndex((h) => h.includes('Cantidad en Mano'))
  const colFecha = cabecera.findIndex((h) => h.includes('Ult. Cant. Recibida'))
  if (colStock === -1 || colFecha === -1) {
    const falta = colStock === -1 ? 'Cantidad en Mano' : 'Ult. Cant. Recibida'
    throw new Error(`El archivo no tiene la columna «${falta}»: usá el Reporte de disponibilidad de inventario.`)
  }
  // Los departamentos excluidos (Almacén y logística no mide IMPORTADOS,
  // SERVICIOS GENERALES ni MERCADEO): si el reporte no trae la columna,
  // no hay nada que excluir y se sigue adelante — avisar y frenar por eso
  // sería peor que medir de más.
  const colDepartamento = opciones.excluirDepartamentos?.length
    ? cabecera.findIndex((h) => h.includes('Departamento'))
    : -1
  // El desglose es por ESTA columna; si el reporte no la trae, todo va a un
  // solo grupo genérico en vez de romper la importación. Con FILTRO no hay
  // nada que acotar: se avisa en vez de devolver «sin datos» engañoso.
  const colLocalizacion = cabecera.indexOf('Localización')
  if (opciones.soloLocalizacion && colLocalizacion === -1) {
    throw new Error('El archivo no tiene la columna «Localización»: no se puede acotar al Centro de Distribución.')
  }

  let filas = 0
  /** Filas descartadas por no tener las columnas de la cabecera. */
  let fueraDeLargo = 0
  /** Filas que PASARON el filtro de localización (si hay). */
  let localizadas = 0
  /** De esas, descartadas por departamento fuera del cálculo. */
  let excluidasDepto = 0
  let conStock = 0
  let conFecha = 0
  let sinFecha = 0
  let vencidos = 0
  const porLocalizacion = new Map<string, { conStock: number; conFecha: number; sinFecha: number; vencidos: number }>()

  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) {
      fueraDeLargo++
      continue
    }
    filas++
    const nombre =
      (colLocalizacion === -1 ? '' : c[colLocalizacion] ?? '').trim().replace(/^"|"$/g, '') || 'Sin localización'
    // FILTRO (Almacén y logística): sólo entran las localizaciones que la
    // contengan; el resto ni se cuenta ni se juzga.
    if (opciones.soloLocalizacion && !nombre.includes(opciones.soloLocalizacion)) continue
    localizadas++
    // FILTRO DE DEPARTAMENTO (Almacén y logística): IMPORTADOS, SERVICIOS
    // GENERALES y MERCADEO no se miden en la Rotación del Centro —tampoco
    // en el cronograma—, así que su renglón ni se cuenta ni se juzga.
    if (
      colDepartamento !== -1 &&
      departamentoExcluido(c[colDepartamento] ?? '', opciones.excluirDepartamentos)
    ) {
      excluidasDepto++
      continue
    }
    // Sin stock no hay rotación que medir.
    if (!(numeroDe(c[colStock] ?? '') > 0)) continue
    conStock++
    const grupo = porLocalizacion.get(nombre) ?? { conStock: 0, conFecha: 0, sinFecha: 0, vencidos: 0 }
    grupo.conStock++
    porLocalizacion.set(nombre, grupo)

    const iso = isoDe(c[colFecha] ?? '')
    if (!iso) {
      // SIN FECHA: la migración no les cargó la recepción y el stock está
      // desde antes del 08/12/2025 — no se puede probar que esté al día,
      // así que cuenta como FUERA DE TOPE (y se aparta en `sinFecha` para
      // que se vea cuántas son).
      sinFecha++
      grupo.sinFecha++
      vencidos++
      grupo.vencidos++
      continue
    }
    conFecha++
    grupo.conFecha++
    // El tope: si las opciones lo fijan, manda ése (Almacén y logística
    // usa 14 para su CD); si no, el de siempre —30 en las sucursales y 90
    // en el Centro de Distribución (es almacén, no góndola).
    const umbral =
      opciones.umbralDias ?? (nombre.includes(LOCALIZACION_DE_CENTRO) ? UMBRAL_DIAS_CENTRO : UMBRAL_DIAS)
    if (diasEntre(iso, corte) > umbral) {
      vencidos++
      grupo.vencidos++
    }
  }

  const localizaciones = [...porLocalizacion.entries()]
    .map(([localizacion, g]) => ({ localizacion, ...g }))
    .sort((a, b) => b.vencidos - a.vencidos || b.conStock - a.conStock)

  // POR QUÉ NO HAY DATOS: la causa de ESTE archivo, en el orden en que se
  // descarta — sin esto el aviso decía «no trae stock con fecha» aunque
  // el motivo fuera otro (sin filas del CD, filas rotas, sin stock…).
  const aviso =
    conStock > 0
      ? ''
      : filas === 0 && fueraDeLargo > 0
        ? `De las ${fueraDeLargo} filas, ninguna tiene las ${cabecera.length} columnas de la cabecera: revisá que el separador sea «;» y que ningún campo venga con «;» adentro.`
        : filas === 0
          ? 'El archivo no tiene filas: exportá el Reporte de disponibilidad de inventario.'
          : opciones.soloLocalizacion && localizadas === 0
            ? `De las ${filas} filas, ninguna trae «${opciones.soloLocalizacion}» en la columna Localización: el punto sólo juzga esas localizaciones.`
            : localizadas === 0
              ? 'Ninguna fila pasó los filtros del punto: revisá que sea el reporte completo.'
              : conStock === 0 && excluidasDepto === localizadas
                ? `Las ${localizadas} filas del punto son de departamentos fuera del cálculo (IMPORTADOS, SERVICIOS GENERALES, MERCADEO).`
                : `El archivo trae ${localizadas} filas válidas, pero ninguna con stock > 0 en «Cantidad en Mano».`

  return {
    filas,
    conStock,
    conFecha,
    sinFecha,
    vencidos,
    // Sin stock no hay nada que juzgar; con stock, los sin fecha ya
    // cuentan como fuera de tope, así que el corte es `vencidos`.
    porcentaje: conStock === 0 ? null : vencidos === 0 ? 100 : 0,
    aviso,
    localizaciones
  }
}

/**
 * ROTACIÓN EN EL CENTRO DE DISTRIBUCIÓN — Almacén y logística: el MISMO
 * reporte, pero juzgando SÓLO las localizaciones de Centro de Distribución,
 * con tope de **14 días** desde la última recepción (no 30/90), y SIN los
 * departamentos de IMPORTADOS, SERVICIOS GENERALES y MERCADEO —los mismos
 * que deja afuera el cronograma (`FUERA_DEL_CALCULO`).
 */
export function rotacionCentroDelCsv(texto: string, corte: string): ResultadoRotacion {
  return rotacionDelCsv(texto, corte, {
    soloLocalizacion: LOCALIZACION_DE_CENTRO,
    umbralDias: 14,
    excluirDepartamentos: FUERA_DEL_CALCULO
  })
}

/* --- CUMPLIMIENTO DEL CRONOGRAMA DE DESPACHOS ------------------------------ */

/** Los departamentos PERECEDEROS: sus despachos cuentan para esa mitad. */
const PERECEDEROS = ['CARNICERIA', 'FRUTAS VERDURAS Y HORTALIZAS', 'PESCADERIA', 'CHARCUTERIA']
/** Mínimo de despachos de cada tipo por sucursal y semana. */
const MINIMO_DESPACHOS = 2

/** Una semana COMPLETA evaluada, con su rango para el encabezado. */
export interface SemanaCronograma {
  /** Inicio de la semana (ISO), siempre el día 1 del período. */
  desde: string
  /** Fin de la semana (ISO), el día 7 del bloque. */
  hasta: string
}

/** Los despachos de una sucursal en una semana (alineada con `semanas`). */
export interface DespachosSemana {
  /** Transferencias distintas con al menos un artículo perecedero. */
  pere: number
  /** Transferencias distintas con al menos un artículo no perecedero. */
  noPere: number
  /** ¿Alcanza el mínimo de 2 y 2? */
  ok: boolean
}

/** El desglose por sucursal, con sus semanas en el orden de `semanas`. */
export interface DetalleCronograma {
  sucursal: string
  semanas: DespachosSemana[]
  /** ¿Cumple en TODAS sus semanas? */
  ok: boolean
}

/** Lo que se calcula del reporte de Pedidos y despachos desde almacén. */
export interface ResultadoCronograma {
  /** Renglones (uno por artículo) del archivo dentro del período. */
  filas: number
  /** Transferencias distintas evaluadas (los despachos del período). */
  despachos: number
  /** Las semanas COMPLETAS del período, con su rango. */
  semanas: SemanaCronograma[]
  /** Una fila por sucursal destino, con el conteo de cada semana. */
  detalle: DetalleCronograma[]
  /** sucursales × semanas: las combinaciones que deben cumplir. */
  combinaciones: number
  /** Las combinaciones que cumplen (≥2 pere y ≥2 no pere). */
  cumplen: number
  /** 100 si todas cumplen, 0 si falta alguna; null = sin datos. */
  porcentaje: number | null
}

/**
 * EL PUNTO, del *Pedidos y despachos desde almacén* (`;`, ANSI).
 *
 * LA REGLA: por SUCURSAL y por SEMANA, la tienda tiene que recibir al menos
 * **2 despachos de perecederos Y 2 de no perecederos**. Un despacho es un
 * «N° Transferencia» distinto —los renglones que comparten número son el
 * mismo despacho (uno por artículo)— y una transferencia MIXTA (que lleva de
 * los dos tipos) cuenta en los dos. Los departamentos FUERA_DEL_CALCULO
 * (IMPORTADOS, SERVICIOS GENERALES, MERCADEO) no cuentan ni para un lado ni
 * para el otro.
 *
 * EL PERÍODO es `periodo` (`2026-11`): sólo entran los despachos con
 * «Fecha envío» dentro de él. LAS SEMANAS son bloques de 7 días desde el
 * día 1 del período; los días sobrantes que no completan una semana no se
 * evalúan (un mes no es múltiplo de 7).
 *
 * El punto es **BINARIO**: 100 % sólo si TODAS las combinaciones sucursal ×
 * semana cumplen; si falta una, 0 %. Sin despachos en el período no hay de
 * dónde calcular: `porcentaje` en null.
 *
 * Sólo se leen renglones completos (22 columnas): una línea partida por un
 * campo multilínea no es un despacho.
 */
export function cronogramaDespachosDelCsv(texto: string, periodo: string): ResultadoCronograma {
  const hasta = finDePeriodo(periodo)
  const desde = `${periodo}-01`
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error('El archivo está vacío: exportá Pedidos y despachos desde almacén.')
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  const colDestino = cabecera.findIndex((h) => h.includes('Destino'))
  const colFecha = cabecera.findIndex((h) => h.startsWith('Fecha env'))
  const colTransferencia = cabecera.findIndex((h) => h.includes('Transferencia'))
  const colDep = cabecera.findIndex((h) => h.includes('Departamento'))
  if (colDestino === -1 || colFecha === -1 || colTransferencia === -1 || colDep === -1) {
    const falta =
      colDestino === -1
        ? 'Localización Destino'
        : colFecha === -1
          ? 'Fecha envío'
          : colTransferencia === -1
            ? 'N° Transferencia'
            : 'Departamento'
    throw new Error(`El archivo no tiene la columna «${falta}»: usá el reporte Pedidos y despachos desde almacén.`)
  }

  // LAS SEMANAS COMPLETAS desde el día 1 del período.
  const semanas: SemanaCronograma[] = []
  for (let d = desde; ; ) {
    const fin = sumarDias(d, 6)
    if (fin > hasta) break
    semanas.push({ desde: d, hasta: fin })
    d = sumarDias(d, 7)
  }

  // Por sucursal y semana, los N° de transferencia de cada TIPO.
  const porClave = new Map<string, { pere: Set<string>; noPere: Set<string> }>()
  const destinos = new Set<string>()
  const despachos = new Set<string>()
  let filas = 0

  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    const destino = (c[colDestino] ?? '').trim().replace(/^"|"$/g, '')
    if (!destino) continue
    const iso = isoDe(c[colFecha] ?? '')
    if (!iso || iso < desde || iso > hasta) continue
    filas++
    destinos.add(destino)
    const dep = (c[colDep] ?? '').trim().replace(/^"|"$/g, '').toUpperCase()
    if (FUERA_DEL_CALCULO.includes(dep)) continue
    const trans = (c[colTransferencia] ?? '').trim().replace(/^"|"$/g, '') || `fila-${i}`
    const semana = semanas.findIndex((s) => iso >= s.desde && iso <= s.hasta)
    if (semana < 0) continue // la cola del período no completa semana
    despachos.add(`${destino}|${trans}`)
    const grupo = porClave.get(`${destino}|${semana}`) ?? { pere: new Set<string>(), noPere: new Set<string>() }
    if (PERECEDEROS.includes(dep)) grupo.pere.add(trans)
    else grupo.noPere.add(trans)
    porClave.set(`${destino}|${semana}`, grupo)
  }

  // El resultado: cada sucursal, semana a semana.
  let combinaciones = 0
  let cumplen = 0
  const detalle: DetalleCronograma[] = []
  for (const sucursal of destinos) {
    const filasSemana = semanas.map((_, idx) => {
      const g = porClave.get(`${sucursal}|${idx}`) ?? { pere: new Set<string>(), noPere: new Set<string>() }
      const ok = g.pere.size >= MINIMO_DESPACHOS && g.noPere.size >= MINIMO_DESPACHOS
      combinaciones++
      if (ok) cumplen++
      return { pere: g.pere.size, noPere: g.noPere.size, ok }
    })
    detalle.push({ sucursal, semanas: filasSemana, ok: filasSemana.every((f) => f.ok) })
  }
  // Las que fallan, primero; y de ahí, alfabético.
  detalle.sort((a, b) => Number(a.ok) - Number(b.ok) || a.sucursal.localeCompare(b.sucursal))

  return {
    filas,
    despachos: despachos.size,
    semanas,
    detalle,
    combinaciones,
    cumplen,
    porcentaje: combinaciones === 0 || despachos.size === 0 ? null : cumplen === combinaciones ? 100 : 0
  }
}
