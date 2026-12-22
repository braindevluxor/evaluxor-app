import { describe, expect, it } from 'vitest'
import {
  TOLERANCIA_CARNES,
  distribucionCarnesDelXlsx,
  type ResultadoCarnes
} from './cierresCarnes'

/**
 * LA IMPORTACIÓN DE DISTRIBUCIÓN DE CARNES.
 *
 * Las hojas de este test son una COPIA de las de verdad: la de porcentajes
 * completa y dos sucursales reales, con sus decimales de Excel. Lo que se
 * prueba es la REGLA (banda ±1,5 y los PTOS que se ganan) y que el número
 * que sale al final es el promedio de las tiendas.
 */

const HOJA_PORCENTAJE: unknown[][] = [
  ['SEGMENTO', 'PTOS.', 'SUGERIDO'],
  ['PARRILLERO ECONOMICO', 1, 0.0189],
  ['PARRILLERO', 1, 0.08],
  ['PREMIUM', 3, 0.2729],
  ['PRIMERA', 2, 0.1024],
  ['SEGUNDA', 2, 0.1408],
  ['TERCERA', 1, 0.1756]
]

const HOJA_DISTRIBUCION: unknown[][] = [
  [
    'SUCURSAL', 'PREMIUM', 'PRIMERA', 'SEGUNDA', 'TERCERA',
    'PARRILLERO', 'PARRILLERO ECONOMICO', 'TOTAL', 'FECHA', 'MES', 'AÑO'
  ],
  // Acacias: PREMIUM fuera, PRIMERA y PARRILLERO y PARR. ECONÓMICO dentro.
  [
    'ACACIAS', 0.4182596200983625, 0.09103999230950946, 0.17183039342056655,
    0.20145265473351057, 0.09167637258941903, 0.025740966848631964, 4,
    'Sat Oct 31 2026', 'NOV', 2026
  ],
  // San Juan: sólo PARRILLERO y PARRILLERO ECONÓMICO.
  [
    'SAN JUAN', 0.25106609124483614, 0.22104196866807205, 0.20024762420927034,
    0.21284709764637091, 0.09027102874255748, 0.024526189488893114, 2,
    'Sat Oct 31 2026', 'NOV', 2026
  ]
]

function leer(periodo = '2026-11'): ResultadoCarnes {
  return distribucionCarnesDelXlsx(
    { porcentaje: HOJA_PORCENTAJE, distribucion: HOJA_DISTRIBUCION },
    periodo
  )
}

describe('la banda de cada sugerido', () => {
  it('es de ±1,5 puntos porcentuales, IGUAL para todos los segmentos', () => {
    const r = leer()
    expect(TOLERANCIA_CARNES).toBe(1.5)
    const por = new Map(r.segmentos.map((s) => [s.nombre, s]))
    // El ejemplo del equipo: PARRILLERO sugiere 8 % y admite de 6,5 a 9,5.
    expect(por.get('PARRILLERO')).toMatchObject({
      ptos: 1,
      sugerido: 8,
      bandaMin: 6.5,
      bandaMax: 9.5
    })
    // …y el mismo ±1,5 en el de 3 puntos y en el más chico.
    expect(por.get('PREMIUM')).toMatchObject({ ptos: 3, bandaMin: 25.79, bandaMax: 28.79 })
    expect(por.get('PARRILLERO ECONOMICO')).toMatchObject({ bandaMin: 0.39, bandaMax: 3.39 })
    // Los PTOS suman el peso del indicador: 10.
    expect(r.totalPtos).toBe(10)
  })

  it('la celda se juzga contra SU banda: dentro gana sus PTOS, afuera no', () => {
    const r = leer()
    const acacias = r.sucursales.find((s) => s.sucursal === 'ACACIAS')!
    const celdas = new Map(acacias.celdas.map((c) => [c.segmento, c]))

    // Acacias PARRILLERO = 9,17 % → dentro de 6,5–9,5 → gana 1 punto.
    expect(celdas.get('PARRILLERO')).toEqual({ segmento: 'PARRILLERO', real: 9.17, ok: true })
    // PRIMERA = 9,1 % → dentro de 8,74–11,74 → gana 2.
    expect(celdas.get('PRIMERA')?.ok).toBe(true)
    // PARRILLERO ECONÓMICO = 2,57 % → dentro de 0,39–3,39 → gana 1.
    expect(celdas.get('PARRILLERO ECONOMICO')?.ok).toBe(true)
    // PREMIUM = 41,83 % → lejos de 25,79–28,79 → NO gana sus 3.
    expect(celdas.get('PREMIUM')).toMatchObject({ real: 41.83, ok: false })
    // SEGUNDA = 17,18 % y TERCERA = 20,15 % → afuera de las suyas.
    expect(celdas.get('SEGUNDA')?.ok).toBe(false)
    expect(celdas.get('TERCERA')?.ok).toBe(false)

    // Su cuenta: 2 (PRIMERA) + 1 (PARRILLERO) + 1 (PARR. ECONÓMICO) = 4 de 10.
    expect(acacias.ptos).toBe(4)
    expect(acacias.porcentaje).toBe(40)
  })

  it('el borde de la banda cuenta como adentro', () => {
    const r = distribucionCarnesDelXlsx(
      {
        porcentaje: HOJA_PORCENTAJE,
        distribucion: [
          HOJA_DISTRIBUCION[0],
          // 6,5 exacto (el piso) y 9,5 exacto (el techo): los DOS entran.
          ['BORDE', 0.2729, 0.1024, 0.1408, 0.1756, 0.065, 0.0339, 0, '', 'NOV', 2026],
          ['TECHO', 0.2729, 0.1024, 0.1408, 0.1756, 0.095, 0.0039, 0, '', 'NOV', 2026]
        ]
      },
      '2026-11'
    )
    const borde = r.sucursales.find((s) => s.sucursal === 'BORDE')!
    expect(borde.celdas.find((c) => c.segmento === 'PARRILLERO')).toEqual({
      segmento: 'PARRILLERO',
      real: 6.5,
      ok: true
    })
    const techo = r.sucursales.find((s) => s.sucursal === 'TECHO')!
    expect(techo.celdas.find((c) => c.segmento === 'PARRILLERO')?.ok).toBe(true)
  })
})

describe('el número del punto', () => {
  it('es el PROMEDIO de las tiendas del archivo, cada una pesa lo mismo', () => {
    const r = leer()
    // Acacias 40 % (4 de 10) y San Juan 20 % (2 de 10) → 30 %.
    expect(r.sucursales.map((s) => [s.sucursal, s.porcentaje])).toEqual([
      ['ACACIAS', 40],
      ['SAN JUAN', 20]
    ])
    expect(r.porcentaje).toBe(30)
    expect(r.resumen).toContain('2 sucursales')
    expect(r.resumen).toContain('10 puntos en juego')
    expect(r.resumen).toContain('promedio 30 %')
  })

  it('una celda SIN número no se evalúa y no le resta puntos a la tienda', () => {
    const r = distribucionCarnesDelXlsx(
      {
        porcentaje: HOJA_PORCENTAJE,
        distribucion: [
          HOJA_DISTRIBUCION[0],
          ['VACIA', 0.4182596200983625, '', 0.17183039342056655, 0.20145265473351057,
            0.09167637258941903, 0.025740966848631964, 0, '', 'NOV', 2026]
        ]
      },
      '2026-11'
    )
    const vacia = r.sucursales[0]
    // Sólo se evaluaron CINCO segmentos (PRIMERA no traía número)…
    expect(vacia.celdas).toHaveLength(5)
    // …y los que sí estaban en banda siguen sumando.
    expect(vacia.ptos).toBe(2) // PARRILLERO + PARRILLERO ECONÓMICO
  })
})

describe('lo que corta la importación', () => {
  it('un archivo de OTRO mes no se importa', () => {
    expect(() => leer('2026-10')).toThrow(/El archivo es de NOV\/2026 y el cierre es de OCT\/2026/)
  })

  it('sin la hoja de porcentajes, o sin sucursales, se corta con mensaje', () => {
    expect(() =>
      distribucionCarnesDelXlsx({ porcentaje: [], distribucion: HOJA_DISTRIBUCION }, '2026-11')
    ).toThrow(/hoja «porcentaje» no trae segmentos/)

    expect(() =>
      distribucionCarnesDelXlsx(
        { porcentaje: HOJA_PORCENTAJE, distribucion: [HOJA_DISTRIBUCION[0]] },
        '2026-11'
      )
    ).toThrow(/no trae ninguna sucursal/)
  })

  it('si las columnas de la hoja no cruzan con la de porcentajes, se corta', () => {
    expect(() =>
      distribucionCarnesDelXlsx(
        {
          porcentaje: HOJA_PORCENTAJE,
          distribucion: [['SUCURSAL', 'OTRA COSA', 'MES', 'AÑO'], ['ACACIAS', 1, 'NOV', 2026]]
        },
        '2026-11'
      )
    ).toThrow(/no trae ninguna columna/)
  })
})
