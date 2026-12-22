import { beforeEach, describe, expect, it, vi } from 'vitest'
import { prepararImportacion, type EspacioImportado } from './acuerdosImportacion'

/**
 * LA IMPORTACIÓN DEL ARCHIVO DE ACUERDOS COMERCIALES
 *
 * La lógica que este test protege es la que NO se ve hasta que falla:
 *
 *  - casar la «Localización» del archivo con la sucursal de la app por su
 *    NÚMERO de tienda («012 Supermercados…» es la 12, con ceros o sin ellos);
 *  - que el TIPO del archivo caiga en el catálogo de la app (el origen dice
 *    «EXHIBIDORES» y acá se llama «Exhibidor») y que lo que no tenga dónde
 *    caer quede en «Otro» y se REPORTÉ, no se pierda;
 *  - repartir los espacios en grilla —el archivo no trae coordenadas—
 *    siempre igual, y dentro del plano (0 a 100, el chequeo de la tabla);
 *  - el resumen con el que la pantalla decide si conviene importar.
 *
 * El lector de Excel se mockea: fabricar un .xlsx real para el test no
 * añade nada a éstas reglas.
 */
const hojas = vi.hoisted(() => ({ valor: {} as Record<string, unknown[][]> }))
vi.mock('./xlsxLectura', () => ({ leerHojasXlsx: vi.fn(async () => hojas.valor) }))

const CABECERA_ESPACIOS = [
  'ID',
  'Nombre',
  'Descripción',
  'Clase',
  'Tipo',
  'Creado por',
  'Fecha creación',
  'Actualizado por',
  'Fecha Actualización'
]
const CABECERA_POSICIONES = [
  'ID',
  'Localización',
  'Espacio',
  'Nombre',
  'Categoria',
  'Posición',
  'Creado por',
  'Fecha creación',
  'Actualizado por',
  'Fecha de Actualización'
]

const ACACIAS = '001 Supermercados Luxor C.A. (Acacias)'
const MARACAY = '012 Supermercados Luxor, C.A (Ipsfa Maracay)'

/** El archivo de prueba: 5 espacios en el catálogo, 10 posiciones. */
function archivoDePrueba(): Record<string, unknown[][]> {
  return {
    espacios: [
      CABECERA_ESPACIOS,
      [10, 'LV1 Línea de caja', 'LV1', 'FÍSICO', 'CABEZAL', 'KMESSINA', 46031, 'KMESSINA', '2026-01-09'],
      [11, 'IP1 Línea de Caja', 'IP1', 'FÍSICO', 'CABEZAL', 'KMESSINA', 46035, 'KMESSINA', '2026-01-13'],
      [12, 'Valla Tucacas 01', '20x4m', 'FÍSICO', 'Vallas', 'JRODRIGUEZ', 46036, 'JRODRIGUEZ', '2026-01-14'],
      [13, 'Instagram Venela', 'instagram', 'DIGITAL', 'Redes sociales', 'JRODRIGUEZ', 46037, 'JRODRIGUEZ', '2026-01-15'],
      // Su TIPO no existe ni en el mapa ni en el catálogo de la app.
      [14, 'Góndola Centro', 'G-01', 'FÍSICO', 'PROMOCIONES', 'KMESSINA', 46038, 'KMESSINA', '2026-01-16']
    ],
    posiciones: [
      CABECERA_POSICIONES,
      [1, ACACIAS, 'LV1 Línea de caja', 'Cabezal LV1', 'SILVER', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      [2, ACACIAS, 'IP1 Línea de Caja', 'Cabezal IP1', 'GOLD', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      [3, MARACAY, 'Valla Tucacas 01', 'Valla 01', 'SILVER', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      [4, MARACAY, 'LV1 Línea de caja', 'Cabezal LV1', 'SILVER', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      // Repetida en la MISMA tienda: se conserva la primera.
      [5, ACACIAS, 'LV1 Línea de caja', 'Cabezal LV1', 'SILVER', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      // Tienda que no está en la app.
      [6, '999 Supermercado Fantasma', 'LV1 Línea de caja', 'x', 'SILVER', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      [7, ACACIAS, 'Góndola Centro', 'Góndola', 'SILVER', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      // No está en la hoja «espacios».
      [8, ACACIAS, 'Desconocido Z', '', 'SILVER', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      // Sin espacio que identificar.
      [9, ACACIAS, '', '', 'SILVER', 'xy', 'KMESSINA', 46037, 'KMESSINA', '2026-01-15'],
      [10, MARACAY, 'Instagram Venela', 'Instagram', 'GOLD', 'xy', 'JRODRIGUEZ', 46038, 'JRODRIGUEZ', '2026-01-16']
    ]
  }
}

const SUCURSALES = [
  { id: 'suc-1', nombre: 'Las Acacias', shop_id: '1' },
  { id: 'suc-12', nombre: 'IPSFA Maracay', shop_id: '12' }
]
const TIPOS = [
  { id: 't-cabezal', nombre: 'Cabezal' },
  { id: 't-valla', nombre: 'Valla publicitaria' },
  { id: 't-redes', nombre: 'Redes sociales' },
  { id: 't-otro', nombre: 'Otro' }
]

function preparar(existentes: { sucursal_id: string; codigo: string }[] = []) {
  return prepararImportacion(new Blob([]), { sucursales: SUCURSALES, tipos: TIPOS, existentes })
}

beforeEach(() => {
  hojas.valor = archivoDePrueba()
})

describe('acuerdos importación · casar el archivo con la app', () => {
  it('la Localización se casa por el NÚMERO de tienda, con ceros o sin ellos', async () => {
    const { filas } = await preparar()
    expect(filas).toHaveLength(7)
    expect(filas.filter((f) => f.sucursal_id === 'suc-1')).toHaveLength(4)
    expect(filas.filter((f) => f.sucursal_id === 'suc-12')).toHaveLength(3)
  })

  it('cada espacio queda con los datos del archivo: tipo, categoría, clase y etiqueta', async () => {
    const { filas } = await preparar()
    const lv1 = filas.find((f) => f.sucursal_id === 'suc-1' && f.codigo === 'LV1 Línea de caja')!
    expect(lv1).toMatchObject({
      tipo_id: 't-cabezal', // «CABEZAL» del archivo → «Cabezal» de la app
      categoria: 'SILVER',
      clase: 'FÍSICO',
      detalle: 'Cabezal LV1' // la etiqueta de la hoja «posiciones»
    })

    // «Vallas» del archivo → «Valla publicitaria» de la app.
    expect(filas.find((f) => f.codigo === 'Valla Tucacas 01')!.tipo_id).toBe('t-valla')
    // La única DIGITAL: es la de redes sociales.
    const instagram = filas.find((f) => f.codigo === 'Instagram Venela')!
    expect(instagram).toMatchObject({ tipo_id: 't-redes', clase: 'DIGITAL', categoria: 'GOLD' })
  })

  it('lo que no tiene dónde caer va a «Otro» y queda REPORTADO, no perdido', async () => {
    const { filas, resumen } = await preparar()
    // La que no está en el catálogo…
    expect(filas.find((f) => f.codigo === 'Desconocido Z')!.tipo_id).toBe('t-otro')
    expect(filas.find((f) => f.codigo === 'Desconocido Z')!.clase).toBeNull()
    // …y la de un TIPO que la app no conoce (está en el catálogo, pero no en su mapa).
    expect(filas.find((f) => f.codigo === 'Góndola Centro')!.tipo_id).toBe('t-otro')
    expect(resumen.tiposSinMapear).toEqual(['PROMOCIONES'])
    expect(resumen.sinCatalogo).toBe(1)
  })
})

describe('acuerdos importación · el resumen', () => {
  it('suma exactamente: lo que entra y lo que se queda afuera', async () => {
    const { filas, resumen } = await preparar([{ sucursal_id: 'suc-1', codigo: 'LV1 Línea de caja' }])
    expect(resumen.posiciones).toBe(10)
    expect(resumen.sinSucursal).toBe(1) // la del «999 Supermercado Fantasma»
    expect(resumen.sinEspacio).toBe(1) // la que viene sin espacio
    expect(resumen.duplicadas).toBe(1) // la repetida en Acacias
    expect(resumen.existentes).toBe(1) // LV1 de Acacias ya estaba en la base
    expect(resumen.nuevas).toBe(6)
    expect(filas).toHaveLength(resumen.nuevas + resumen.existentes)
    expect(resumen.posiciones).toBe(filas.length + resumen.sinSucursal + resumen.sinEspacio + resumen.duplicadas)
    expect(resumen.porSucursal).toEqual([
      { nombre: 'IPSFA Maracay', shopId: '12', espacios: 3 },
      { nombre: 'Las Acacias', shopId: '1', espacios: 4 }
    ])
  })
})

describe('acuerdos importación · la grilla del plano', () => {
  it('reparte TODO dentro del plano y sin apilar dos espacios en el mismo punto', async () => {
    const { filas } = await preparar()
    for (const f of filas) {
      expect(f.x, `${f.codigo} x`).toBeGreaterThanOrEqual(0)
      expect(f.x, `${f.codigo} x`).toBeLessThanOrEqual(100)
      expect(f.y, `${f.codigo} y`).toBeGreaterThanOrEqual(0)
      expect(f.y, `${f.codigo} y`).toBeLessThanOrEqual(100)
    }
    for (const sucursal of ['suc-1', 'suc-12']) {
      const puntos = filas.filter((f) => f.sucursal_id === sucursal).map((f) => `${f.x},${f.y}`)
      expect(new Set(puntos).size, `puntos de ${sucursal}`).toBe(puntos.length)
    }
  })

  it('dos corridas del mismo archivo reparten IGUAL (y el orden no depende del azar)', async () => {
    const primera = await preparar()
    const segunda = await preparar()
    expect(segunda.filas).toEqual(primera.filas)
    // Acacias tiene 4 espacios → 2×2: el último queda abajo a la derecha.
    const lv1 = primera.filas.find((f) => f.sucursal_id === 'suc-1' && f.codigo === 'LV1 Línea de caja')!
    expect([lv1.x, lv1.y]).toEqual([72.5, 72.5])
  })
})

describe('acuerdos importación · si el archivo no es ése, no se toca nada', () => {
  it('corta cuando falta una hoja', async () => {
    hojas.valor = { espacios: archivoDePrueba().espacios }
    await expect(preparar()).rejects.toThrow(/hojas «espacios» y «posiciones»/)
  })

  it('corta cuando las columnas no son las del archivo de acuerdos', async () => {
    hojas.valor = { ...archivoDePrueba(), posiciones: [['A', 'B', 'C'], [1, 2, 3]] }
    await expect(preparar()).rejects.toThrow(/no es el de Acuerdos comerciales/)
  })

  it('las columnas se exigen EN SU ORDEN, no sólo que estén', async () => {
    const posiciones = archivoDePrueba().posiciones!
    // «Espacio» y «Nombre» cambiados de lugar: el casamiento saldría mal.
    const cambiadas = posiciones.map((f) => [f[0], f[1], f[3], f[2], f[4], f[5], f[6], f[7], f[8], f[9]])
    hojas.valor = { ...archivoDePrueba(), posiciones: cambiadas }
    await expect(preparar()).rejects.toThrow(/columna 3 debería ser «Espacio»/)
  })
})

describe('acuerdos importación · las filas que se mandan', () => {
  it('son sólo lo que la tabla necesita (ni IDs del archivo ni fechas)', async () => {
    const { filas } = await preparar()
    for (const fila of filas as EspacioImportado[]) {
      expect(Object.keys(fila).sort()).toEqual([
        'categoria',
        'clase',
        'codigo',
        'detalle',
        'sucursal_id',
        'tipo_id',
        'x',
        'y'
      ])
    }
  })
})
