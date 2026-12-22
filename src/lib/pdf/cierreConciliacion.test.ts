import { describe, expect, it } from 'vitest'
import type { jsPDF } from 'jspdf'
import { notaDeCierre, type CierreIndicador, type SkuConciliacion } from '../data/cierres'
import { buildCierreKpi, type CierreKpiDatos } from './cierreKpi'
import { filasDeConciliacion, notasDeConciliacion, type ConciliacionPorTienda } from './cierreConciliacion'

/**
 * LA CONCILIACIÓN POR TIENDA, EN PAPEL.
 *
 * Dos niveles, como en el resto de los PDF: las FILAS se prueban como dato
 * (qué imprime cada columna y en qué orden) y el documento como TEXTO.
 *
 * Lo importante acá es la CONSISTENCIA con la pantalla: el % de cada tienda
 * y el Total tienen que ser los mismos que muestra el botón «Detalles», o el
 * papel firma un número distinto del que se ve.
 */

function texto(pdf: jsPDF): string {
  return pdf.output().replace(/\\\(/g, '(').replace(/\\\)/g, ')')
}

function sku(parcial: Partial<SkuConciliacion> = {}): SkuConciliacion {
  return { escaneados: 0, conciliados: 0, faltantes: 0, sobrantes: 0, sinDatos: 0, noMatch: 0, ...parcial }
}

const CONCILIACION: CierreIndicador = {
  id: 'c1',
  clave: 'conciliacion_importados',
  nombre: 'Conciliación del inventario',
  departamento: 'Importados',
  fuente: 'EVALUACION',
  modulo: 'Movimientos del Inventario en sucursal',
  item: 'Muestra de conciliación del inventario "No Perecedero"',
  modulos: null,
  peso: 25,
  objetivo: 95,
  banda_min: null,
  banda_max: null,
  sku_departamento: 'IMPORTADOS',
  proporcional: false,
  config: null,
  crecimiento_min: null,
  orden: 2,
  activo: true
}

function conciliacion(parcial: Partial<ConciliacionPorTienda> = {}): ConciliacionPorTienda {
  return {
    objetivo: 95,
    promedio: 92.5,
    evaluaciones: 4,
    sku: sku({ escaneados: 120, conciliados: 111, faltantes: 6, sobrantes: 3 }),
    tiendas: [
      { sucursal: 'San Diego', evaluaciones: 2, promedio: 100, sku: sku({ escaneados: 40, conciliados: 40 }) },
      { sucursal: 'Acacias', evaluaciones: 1, promedio: 80, sku: sku({ escaneados: 40, conciliados: 32, faltantes: 8 }) },
      { sucursal: 'La Mora', evaluaciones: 1, promedio: null, sku: sku({ escaneados: 40, conciliados: 39, sobrantes: 1 }) }
    ],
    ...parcial
  }
}

function datos(parcial: Partial<CierreKpiDatos> = {}): CierreKpiDatos {
  return {
    departamento: 'Importados',
    periodo: '2026-11',
    estado: 'ABIERTO',
    nota: notaDeCierre([CONCILIACION], { c1: 95 }),
    notaCerrada: null,
    cerradoEn: null,
    indicadores: [CONCILIACION],
    valores: { c1: '95' },
    ...parcial
  }
}

describe('filasDeConciliacion · el Total y las tiendas, como los pinta la pantalla', () => {
  it('el Total va primero con la suma de SKU y el promedio del punto', () => {
    const [total, ...tiendas] = filasDeConciliacion(conciliacion())
    expect(total).toEqual({
      sucursal: 'Total del período',
      total: true,
      evaluaciones: 4,
      escaneados: 120,
      conciliados: 111,
      sobrantes: 3,
      faltantes: 6,
      pct: 92.5,
      resultado: 'No aprueba' // 92,5 < objetivo 95
    })
    // Las tres tiendas, detrás.
    expect(tiendas).toHaveLength(3)
  })

  it('las tiendas salen en ALFABÉTICO con SU número y SU resultado', () => {
    const filas = filasDeConciliacion(conciliacion())
    expect(filas.slice(1).map((f) => f.sucursal)).toEqual(['Acacias', 'La Mora', 'San Diego'])

    const por = new Map(filas.map((f) => [f.sucursal, f]))
    // Acacias: 80% contra objetivo 95 → no aprueba, con sus SKU.
    expect(por.get('Acacias')).toMatchObject({
      total: false,
      evaluaciones: 1,
      escaneados: 40,
      conciliados: 32,
      faltantes: 8,
      sobrantes: 0,
      pct: 80,
      resultado: 'No aprueba'
    })
    // San Diego: 100% → aprueba.
    expect(por.get('San Diego')).toMatchObject({ pct: 100, resultado: 'Aprueba' })
    // La Mora: sin % → no se inventa número ni resultado.
    expect(por.get('La Mora')).toMatchObject({ pct: null, resultado: 'Sin datos' })
  })

  it('el objetivo es el del punto: mueve el resultado de TODAS las filas', () => {
    const relajada = filasDeConciliacion(conciliacion({ objetivo: 70 }))
    // 92,5 del Total ahora sí aprueba, y Acacias (80) también.
    expect(relajada[0].resultado).toBe('Aprueba')
    expect(relajada.find((f) => f.sucursal === 'Acacias')?.resultado).toBe('Aprueba')
    // …pero La Mora sigue sin datos: no se juzga lo que no existe.
    expect(relajada.find((f) => f.sucursal === 'La Mora')?.resultado).toBe('Sin datos')
  })

  it('sin tiendas no hay filas: la hoja no se abre con sólo el Total', () => {
    expect(filasDeConciliacion(conciliacion({ tiendas: [] }))).toHaveLength(1)
  })

  it('las notas dicen de dónde sale el número', () => {
    const notas = notasDeConciliacion(conciliacion()).join(' ')
    expect(notas).toContain('PROMEDIO SIMPLE')
    expect(notas).toContain('conciliados / escaneados x 100')
    expect(notas).toContain('Aprueba desde 95%')
  })
})

describe('la página de conciliación por tienda', () => {
  it('banda, columnas, Total y cada tienda con su resultado', () => {
    const t = texto(buildCierreKpi(datos({ conciliacion: conciliacion() })))

    // La cara, con su rótulo.
    expect(t).toContain('Cierre de KPI - Importados - Conciliación por tienda')
    // Las columnas del panel de «Detalles».
    expect(t).toContain('Evaluaciones')
    expect(t).toContain('SKU escaneados')
    expect(t).toContain('Conciliados')
    expect(t).toContain('Sobrantes')
    expect(t).toContain('Faltantes')
    expect(t).toContain('Conciliación')
    // El Total del período y las tres tiendas.
    expect(t).toContain('Total del período')
    expect(t).toContain('Acacias')
    expect(t).toContain('La Mora')
    expect(t).toContain('San Diego')
    // Los resultados, con el color que les corresponde.
    expect(t).toContain('Aprueba')
    expect(t).toContain('No aprueba')
    expect(t).toContain('Sin datos')
    // La nota explica la cuenta.
    expect(t).toContain('PROMEDIO SIMPLE')
  })

  it('el número impreso es el mismo que declara el punto', () => {
    const t = texto(buildCierreKpi(datos({ conciliacion: conciliacion({ promedio: 100 }) })))
    // 100% del período y 100% de San Diego, con el mismo formato.
    expect(t).toContain('100%')
    // …y los SKU del Total, sumados (120 = 40 + 40 + 40).
    expect(t).toContain('120')
  })

  it('sin conciliacion no se abre la hoja (el papel sigue como siempre)', () => {
    const sin = texto(buildCierreKpi(datos()))
    expect(sin).not.toContain('Conciliación por tienda')
    expect(sin).not.toContain('SKU escaneados')

    // …y con datos pero SIN tiendas, tampoco: no hay nada que repartir.
    const vacia = texto(buildCierreKpi(datos({ conciliacion: conciliacion({ tiendas: [] }) })))
    expect(vacia).not.toContain('Conciliación por tienda')
  })
})
