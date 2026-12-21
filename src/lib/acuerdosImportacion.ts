/**
 * ACUERDOS COMERCIALES: LA IMPORTACIÓN DEL ARCHIVO DE ESPACIOS Y POSICIONES
 * -----------------------------------------------------------------------
 * El sistema origen exporta un `.xlsx` con DOS hojas que se cruzan:
 *
 *  - `espacios` (el catálogo): ID, Nombre («IP1 Línea de Caja»), Descripción
 *    («IP1»), Clase (FÍSICO o DIGITAL) y Tipo (CABEZAL, CHECKOUT, Vallas…);
 *  - `posiciones` (lo que importa): Localización (el nombre largo de la
 *    tienda, con un PREFIJO de tres dígitos que es su `shop_id`), Espacio
 *    (el Nombre del catálogo), Nombre (la etiqueta, «Cabezal IP1»),
 *    Categoría (SILVER o GOLD) y «Posición», que sólo dice `xy`/`xd` —
 *    **no trae coordenadas**, por eso la posición en el plano la calcula
 *    acá, repartiendo los espacios en una grilla.
 *
 * Todo lo de este módulo es PURO: lee el archivo y devuelve las filas ya
 * casadas (sucursal y tipo resueltos) más el resumen que muestra la
 * pantalla antes de escribir. La escritura es `importarEspaciosDelXlsx` en
 * `lib/data/acuerdos.ts`, que manda todo de una a la RPC del mismo nombre.
 */
import { leerHojasXlsx } from './xlsxLectura'

/** Lo que se manda a la base por cada espacio. */
export interface EspacioImportado {
  sucursal_id: string
  tipo_id: string
  /** El «Espacio» de posiciones: único por sucursal (la tabla lo exige). */
  codigo: string
  /** La etiqueta del archivo («Cabezal IP1»), o la descripción corta. */
  detalle: string
  categoria: 'SILVER' | 'GOLD' | null
  clase: 'FÍSICO' | 'DIGITAL' | null
  /**
   * % sobre el plano: el CENTRO de la forma (así lo dibuja el visor, con
   * el `-translate-1/2`). Para el archivo, la grilla la calcula acá; si el
   * espacio ya existía, la base ignora la posición.
   */
  x: number
  y: number
  /**
   * La FORMA sobre el plano y su tamaño en % — sólo la trae la extracción
   * del PDF (el archivo del sistema origen no la tiene). Con forma, la
   * base sí le toca la geometria al espacio que ya existía: es lo que hace
   * que un re-importar del plano corrija los que nacieron como puntos.
   */
  forma?: 'punto' | 'rectangulo' | 'circulo'
  ancho?: number
  alto?: number
}

/** Las filas que YA están en la base: a ellas sólo se les actualizan los datos. */
export interface EspacioExistente {
  sucursal_id: string
  codigo: string
}

export interface ResumenImportacion {
  /** Filas de la hoja «posiciones» (antes de descartar nada). */
  posiciones: number
  /** Sin sucursal en la app: la Localización no casó con ningún `shop_id`. */
  sinSucursal: number
  /** La fila venía sin «Espacio»: no hay con qué identificarla. */
  sinEspacio: number
  /** Mismo sucursal + código repetido en el archivo: se conserva la primera. */
  duplicadas: number
  /** Espacio que la hoja «espacios» no conoce: entra con el tipo «Otro». */
  sinCatalogo: number
  /** Tipos del archivo que no están ni en el mapa ni en el catálogo de la app. */
  tiposSinMapear: string[]
  nuevas: number
  existentes: number
  /** Cuántos entran a cada tienda, para el resumen por sucursal. */
  porSucursal: { nombre: string; shopId: string; espacios: number }[]
}

export interface PreparacionImportacion {
  filas: EspacioImportado[]
  resumen: ResumenImportacion
}

/** Lo mínimo que se necesita de cada tabla para casar (estructural: la capa de datos pasa sus tipos). */
export interface SucursalParaImportar {
  id: string
  nombre: string
  shop_id: string | null
}
export interface TipoParaImportar {
  id: string
  nombre: string
}

/** Las cabeceras que se exigen: si cambian, el archivo NO es ése y se corta. */
const COLUMNAS_ESPACIOS = ['ID', 'Nombre', 'Descripción', 'Clase', 'Tipo']
const COLUMNAS_POSICIONES = ['ID', 'Localización', 'Espacio', 'Nombre', 'Categoria', 'Posición']

/**
 * El TIPO del archivo → el nombre del catálogo de la app. El origen escribe
 * en mayúsculas y en plural («EXHIBIDORES») y acá los tipos son como los
 * nombró la pantalla («Exhibidor»): sin este mapa la importación duplicaría
 * el catálogo con dos nombres para lo mismo.
 */
const TIPOS_DEL_ORIGEN: Record<string, string> = {
  cabezal: 'Cabezal',
  checkout: 'Checkout',
  exhibidores: 'Exhibidor',
  vallas: 'Valla publicitaria',
  'redes sociales': 'Redes sociales',
  'espacios adicionales': 'Espacios adicionales',
  encarte: 'Encarte'
}

/** Minúsculas y sin acentos, para comparar lo que viene del archivo con lo de la app. */
function normalizar(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

function texto(valor: unknown): string {
  return String(valor ?? '').trim()
}

/** La cabecera tiene que ser LA esperada: cargar otro archivo a ciegas es peor que no cargar. */
function exigirColumnas(hoja: string, filas: unknown[][], esperadas: string[]): void {
  const cabecera = (filas[0] ?? []).slice(0, esperadas.length).map(texto)
  const falta = esperadas.find((c, i) => cabecera[i] !== c)
  if (falta) {
    throw new Error(
      `El archivo no es el de Acuerdos comerciales: en la hoja «${hoja}» la columna ${esperadas.indexOf(falta) + 1} debería ser «${falta}» y es «${cabecera[esperadas.indexOf(falta)] || '—'}».`
    )
  }
}

/** El catálogo de espacios, indexado por Nombre normalizado (primera aparición). */
interface EspacioCatalogo {
  tipo: string
  clase: string
  descripcion: string
}

function leerCatalogo(filas: unknown[][]): Map<string, EspacioCatalogo> {
  exigirColumnas('espacios', filas, COLUMNAS_ESPACIOS)
  const catalogo = new Map<string, EspacioCatalogo>()
  for (const fila of filas.slice(1)) {
    const nombre = texto(fila[1])
    if (!nombre) continue
    const clave = normalizar(nombre)
    if (catalogo.has(clave)) continue // nombres repetidos en el archivo: gana el primero
    catalogo.set(clave, {
      tipo: texto(fila[4]),
      clase: texto(fila[3]),
      descripcion: texto(fila[2])
    })
  }
  return catalogo
}

/** Las sucursales indexadas por su NÚMERO de tienda: «009» y «9» son la misma. */
function indiceSucursales(sucursales: SucursalParaImportar[]): Map<number, SucursalParaImportar> {
  const indice = new Map<number, SucursalParaImportar>()
  for (const sucursal of sucursales) {
    const numero = Number(sucursal.shop_id)
    if (sucursal.shop_id != null && Number.isFinite(numero) && !indice.has(numero)) {
      indice.set(numero, sucursal)
    }
  }
  return indice
}

/** El número de tienda que trae la Localización («012 Supermercados…» → 12). */
function numeroDeLocalizacion(localizacion: string): number | null {
  const prefijo = /^(\d{3})/.exec(localizacion)?.[1]
  if (!prefijo) return null
  const numero = Number(prefijo)
  return Number.isFinite(numero) ? numero : null
}

/**
 * LA GRILLA: los espacios de una tienda repartidos en filas y columnas
 * dentro del plano, con un margen del 5 % en los cuatro lados.
 *
 * El archivo no trae coordenadas, y sin esto todos nacerían apilados en el
 * mismo punto (imposibles de ver y de agarrar). No es una posición REAL —
 * es el punto de partida para acomodarlos arrastrando sobre la imagen.
 * El orden es el del código, así dos importaciones del mismo archivo
 * reparten igual.
 */
function repartirEnGrilla(codigos: string[]): Map<string, { x: number; y: number }> {
  const grilla = new Map<string, { x: number; y: number }>()
  const total = codigos.length
  if (!total) return grilla
  const columnas = Math.ceil(Math.sqrt(total))
  const filas = Math.ceil(total / columnas)
  const ancho = 90 / columnas
  const alto = 90 / filas
  codigos.forEach((codigo, i) => {
    const col = i % columnas
    const fila = Math.floor(i / columnas)
    grilla.set(codigo, {
      x: Math.round((5 + (col + 0.5) * ancho) * 100) / 100,
      y: Math.round((5 + (fila + 0.5) * alto) * 100) / 100
    })
  })
  return grilla
}

/**
 * LEE EL ARCHIVO Y DEVUELVE LAS FILAS CASADAS, sin tocar la base.
 *
 * Descarta lo que no se pueda importar (sin sucursal, sin espacio,
 * repetido) y lo cuenta todo en el resumen: la pantalla lo muestra antes
 * de escribir, para que se vea qué entra y qué se queda afuera.
 */
export async function prepararImportacion(
  archivo: Blob,
  entrada: {
    sucursales: SucursalParaImportar[]
    tipos: TipoParaImportar[]
    /** Los (sucursal, código) que ya están en la base. */
    existentes: EspacioExistente[]
  }
): Promise<PreparacionImportacion> {
  const hojas = await leerHojasXlsx(archivo)
  const filasEspacios = hojas['espacios']
  const filasPosiciones = hojas['posiciones']
  if (!filasEspacios?.length || !filasPosiciones?.length) {
    throw new Error('El archivo no tiene las hojas «espacios» y «posiciones».')
  }

  const catalogo = leerCatalogo(filasEspacios)
  exigirColumnas('posiciones', filasPosiciones, COLUMNAS_POSICIONES)

  const sucursales = indiceSucursales(entrada.sucursales)
  const tipos = new Map(entrada.tipos.map((t) => [normalizar(t.nombre), t.id]))
  const tipoOtro = tipos.get(normalizar('Otro'))
  if (!tipoOtro) throw new Error('Falta el tipo «Otro» en el catálogo de la app.')

  const yaEstan = new Set(entrada.existentes.map((e) => `${e.sucursal_id}|${e.codigo}`))
  const resumen: ResumenImportacion = {
    posiciones: 0,
    sinSucursal: 0,
    sinEspacio: 0,
    duplicadas: 0,
    sinCatalogo: 0,
    tiposSinMapear: [],
    nuevas: 0,
    existentes: 0,
    porSucursal: []
  }

  // Primero se arma TODO lo que se puede importar, deduplicado, y recién
  // después se reparte la grilla (por sucursal, sobre la lista completa).
  const pendientes: { sucursal_id: string; codigo: string; detalle: string; tipo_id: string; categoria: 'SILVER' | 'GOLD' | null; clase: 'FÍSICO' | 'DIGITAL' | null }[] = []
  const vistos = new Set<string>()
  const porSucursal = new Map<string, { nombre: string; shopId: string; espacios: number }>()

  for (const fila of filasPosiciones.slice(1)) {
    if (!fila.some((c) => texto(c))) continue // la fila de datos vacía
    resumen.posiciones++
    const localizacion = texto(fila[1])
    const codigo = texto(fila[2])
    if (!codigo) {
      resumen.sinEspacio++
      continue
    }
    const sucursal = sucursales.get(numeroDeLocalizacion(localizacion) ?? -1)
    if (!sucursal) {
      resumen.sinSucursal++
      continue
    }
    const clave = `${sucursal.id}|${codigo}`
    if (vistos.has(clave)) {
      resumen.duplicadas++
      continue
    }
    vistos.add(clave)

    const espacioDeCatalogo = catalogo.get(normalizar(codigo))
    if (!espacioDeCatalogo) resumen.sinCatalogo++

    // El tipo: primero el mapa del origen y después, si no, el mismo nombre
    // en el catálogo de la app. Lo que no esté en ninguna de las dos cae en
    // «Otro» y se reporta, en vez de quedarse sin tipo (la tabla lo exige).
    const tipoOrigen = espacioDeCatalogo ? TIPOS_DEL_ORIGEN[normalizar(espacioDeCatalogo.tipo)] : undefined
    let tipoId = tipoOrigen ? tipos.get(normalizar(tipoOrigen)) : undefined
    if (!tipoId && espacioDeCatalogo) {
      tipoId = tipos.get(normalizar(espacioDeCatalogo.tipo))
      if (!tipoId && !resumen.tiposSinMapear.includes(espacioDeCatalogo.tipo)) {
        resumen.tiposSinMapear.push(espacioDeCatalogo.tipo)
      }
    }
    if (!tipoId) tipoId = tipoOtro

    const categoria = normalizar(fila[4]) === 'silver' ? 'SILVER' : normalizar(fila[4]) === 'gold' ? 'GOLD' : null
    const claseCruda = normalizar(espacioDeCatalogo?.clase)
    const clase = claseCruda === 'fisico' ? 'FÍSICO' : claseCruda === 'digital' ? 'DIGITAL' : null

    pendientes.push({
      sucursal_id: sucursal.id,
      codigo,
      detalle: texto(fila[3]) || espacioDeCatalogo?.descripcion || '',
      tipo_id: tipoId,
      categoria,
      clase
    })
    const cuenta = porSucursal.get(sucursal.id) ?? { nombre: sucursal.nombre, shopId: texto(sucursal.shop_id), espacios: 0 }
    cuenta.espacios++
    porSucursal.set(sucursal.id, cuenta)
  }

  // La grilla se reparte sobre TODA la sucursal (los que ya estaban y los
  // nuevos): así los nuevos no caen encima de los que ya tienen su lugar.
  const porSucursalFilas = new Map<string, typeof pendientes>()
  for (const p of pendientes) {
    const grupo = porSucursalFilas.get(p.sucursal_id) ?? []
    grupo.push(p)
    porSucursalFilas.set(p.sucursal_id, grupo)
  }

  const filas: EspacioImportado[] = []
  for (const [sucursalId, grupo] of porSucursalFilas) {
    grupo.sort((a, b) => a.codigo.localeCompare(b.codigo, 'es'))
    const posiciones = repartirEnGrilla(grupo.map((p) => p.codigo))
    for (const p of grupo) {
      const punto = posiciones.get(p.codigo)!
      const clave = `${sucursalId}|${p.codigo}`
      if (yaEstan.has(clave)) resumen.existentes++
      else resumen.nuevas++
      filas.push({ ...p, sucursal_id: sucursalId, x: punto.x, y: punto.y })
    }
  }

  resumen.porSucursal = [...porSucursal.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  // El orden de las filas no importa para la base, pero sí para el test y
  // para que dos corridas del mismo archivo manden exactamente lo mismo.
  filas.sort((a, b) =>
    a.sucursal_id === b.sucursal_id
      ? a.codigo.localeCompare(b.codigo, 'es')
      : a.sucursal_id.localeCompare(b.sucursal_id)
  )
  return { filas, resumen }
}
