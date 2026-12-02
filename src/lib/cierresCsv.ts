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
 * EL PUNTO, del *Devoluciones al proveedor* (`;`, ANSI, primera columna
 * con la fecha). La regla: **por DEVOLUCIÓN** —el N° agrupa sus renglones,
 * con la fecha más vieja del documento— y **BINARIO**: 100 % sólo si
 * NINGUNA pasó de **25 días hasta `corte`** (el último día del período);
 * si hay al menos una → 0 %.
 *
 * Sólo se leen renglones COMPLETOS con fecha válida en la primera
 * columna: el reporte trae líneas de continuación de campos multilínea
 * (327 en el archivo real) que no son devoluciones.
 */
export function devoluciones25DelCsv(texto: string, corte: string): ResultadoDevoluciones25 {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lineas.length === 0) {
    throw new Error('El archivo está vacío: exportá el reporte de Devoluciones al proveedor.')
  }
  const cabecera = lineas[0].split(';').map((c) => c.trim().replace(/^"|"$/g, ''))
  if (!(cabecera[0] ?? '').startsWith('Fecha')) {
    throw new Error('El archivo no empieza con la columna «Fecha»: usá el reporte de Devoluciones al proveedor.')
  }
  const colNumero = cabecera.findIndex((h) => h.includes('Devolución'))
  const colSucursal = cabecera.findIndex((h) => h.includes('Localización'))
  const colUnidades = cabecera.findIndex((h) => h.includes('Cantidad devuelta'))
  if (colNumero === -1 || colSucursal === -1 || colUnidades === -1) {
    const falta =
      colNumero === -1 ? 'N° Devolución' : colSucursal === -1 ? 'Localización' : 'Cantidad devuelta'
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
    const sucursal = (c[colSucursal] ?? '').trim() || 'Sin sucursal'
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

/* --- TRANSFERENCIAS ABIERTAS ---------------------------------------------- */

/** Lo que se calcula del reporte de transferencias. */
export interface ResultadoTransferencias {
  /** Filas (renglones) del reporte. */
  filas: number
  /** Con «Fecha Recepción»: la transferencia ya llegó. */
  recibidas: number
  /** Sin «Fecha Recepción»: ABIERTAS — las faltas. */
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
  /** Filas de esa sucursal. */
  filas: number
  /** Con «Fecha Recepción». */
  recibidas: number
  /** Sin «Fecha Recepción»: las faltas. */
  faltas: number
}

/**
 * EL PUNTO, del *Transferencias y devoluciones sucursales* (`;`, ANSI). La
 * regla es la que pidió el usuario: **TODA fila con «Fecha Recepción»
 * vacía cuenta como FALTA** —si hay al menos una, el punto da 0 %; sólo
 * sin ninguna falta da 100 % (el mismo molde binario de los otros dos
 * puntos CSV). Sin filas no hay de dónde calcular: `porcentaje` en null.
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

  let filas = 0
  let recibidas = 0
  let faltas = 0
  const porOrigen = new Map<string, { filas: number; recibidas: number; faltas: number }>()
  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].split(';')
    if (c.length !== cabecera.length) continue
    filas++
    const sucursal = (c[colOrigen] ?? '').trim() || 'Sin sucursal'
    const grupo = porOrigen.get(sucursal) ?? { filas: 0, recibidas: 0, faltas: 0 }
    grupo.filas++
    if ((c[colRecepcion] ?? '').trim() === '') {
      faltas++
      grupo.faltas++
    } else {
      recibidas++
      grupo.recibidas++
    }
    porOrigen.set(sucursal, grupo)
  }

  const sucursales = [...porOrigen.entries()]
    .map(([sucursal, g]) => ({ sucursal, ...g }))
    .sort((a, b) => b.faltas - a.faltas || b.filas - a.filas)

  return {
    filas,
    recibidas,
    faltas,
    porcentaje: filas === 0 ? null : faltas === 0 ? 100 : 0,
    sucursales
  }
}
