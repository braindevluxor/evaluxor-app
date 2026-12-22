import { describe, expect, it } from 'vitest'
import type { CierreIndicador } from '../data/cierres'
import {
  matrizPorComprador,
  notasPorComprador,
  type DepartamentoComprador
} from './cierrePorComprador'

/**
 * LA SEGUNDA CARA DEL CIERRE DE COMPRAS: una fila por COMPRADOR y una
 * columna por indicador — la misma forma que la tabla por sucursal de Red
 * de sucursales, con la regla que eligió el equipo para cada columna:
 * promedio donde hay número y % que cumplen donde es binario.
 */

function ind(parcial: Partial<CierreIndicador> & { id: string; clave: string; nombre: string }): CierreIndicador {
  return {
    departamento: 'Compras',
    fuente: 'CSV',
    modulo: null,
    item: null,
    modulos: null,
    peso: 10,
    objetivo: 100,
    banda_min: null,
    banda_max: null,
    sku_departamento: null,
    proporcional: false,
    config: null,
    crecimiento_min: null,
    orden: 1,
    activo: true,
    ...parcial
  }
}

const RENTABILIDAD = ind({ id: 'r1', clave: 'rentabilidad_deptos', nombre: 'Rentabilidad' })
const OBJETIVOS = ind({ id: 'o1', clave: 'objetivos_ventas', nombre: 'Incremento en ventas' })
const DEVOLUCIONES = ind({ id: 'd1', clave: 'devoluciones_centro_depto', nombre: 'Devoluciones' })
const COMPARATIVA = ind({ id: 'c1', clave: 'comparativa_precios', nombre: 'Comparativa de precios' })
const FRECUENCIA = ind({ id: 'f1', clave: 'frecuencia_despacho', nombre: 'Frecuencia de despachos' })
/** Los que NO van a la tabla: son de los analistas o no tienen departamento. */
const OC_ABIERTAS = ind({ id: 'oc1', clave: 'oc_abiertas', nombre: 'Órdenes de compra abiertas' })
const OC_NO_PROG = ind({ id: 'oc2', clave: 'oc_no_programadas', nombre: 'Órdenes de compra no programadas' })
const FALLA = ind({ id: 'fa1', clave: 'falla_mercancia', nombre: 'Falla de mercancía', fuente: 'MANUAL' })
const PAGOS = ind({ id: 'pg1', clave: 'pagos_factura', nombre: 'Pagos según factura', fuente: 'MANUAL' })

/** `[departamento, número, cumple]` → la fila del módulo. */
function deps(filas: readonly [string, number | null, boolean][]): DepartamentoComprador[] {
  return filas.map(([departamento, valor, cumple]) => ({ departamento, valor, cumple }))
}

/** La entrada con dos compradores ya repartidos. */
function entrada(parcial: Partial<Parameters<typeof matrizPorComprador>[0]> = {}) {
  return {
    indicadores: [
      RENTABILIDAD,
      OBJETIVOS,
      DEVOLUCIONES,
      COMPARATIVA,
      FRECUENCIA,
      FALLA,
      PAGOS,
      // Son de los ANALISTAS: no deben aparecer ni en «—».
      OC_ABIERTAS,
      OC_NO_PROG
    ],
    valores: { r1: '80', o1: '60', d1: '100', c1: '45', f1: '', fa1: '', pg1: '', oc1: '0', oc2: '0' },
    compradores: { carniceria: 'Ana Pérez', lacteos: 'Ana Pérez', pescaderia: 'Beto' },
    porIndicador: {},
    ...parcial
  }
}

describe('matrizPorComprador · una fila por comprador, una columna por indicador', () => {
  it('CON NÚMERO promedia sus departamentos; el color dice si todos cumplen', () => {
    const m = matrizPorComprador(
      entrada({
        porIndicador: {
          rentabilidad_deptos: deps([
            ['CARNICERIA', 30, true],
            ['LACTEOS', 25, false],
            ['PESCADERIA', 40, true]
          ])
        }
      })
    )

    const ana = m.filas.find((f) => f.sucursal === 'Ana Pérez')
    // (30 + 25) / 2 = 27,5 — y en rojo porque Lácteos no está en su banda.
    expect(ana?.celdas[0]).toMatchObject({ texto: '27,5%', ok: false })
    // Beto: sólo Pescadería (40) y todo cumpliendo.
    const beto = m.filas.find((f) => f.sucursal === 'Beto')
    expect(beto?.celdas[0]).toMatchObject({ texto: '40%', ok: true })
  })

  it('BINARIO muestra el % de SUS departamentos que cumplen', () => {
    const m = matrizPorComprador(
      entrada({
        porIndicador: {
          objetivos_ventas: deps([
            ['CARNICERIA', null, true],
            ['LACTEOS', null, false]
          ]),
          devoluciones_centro_depto: deps([['CARNICERIA', null, true]])
        }
      })
    )

    const ana = m.filas.find((f) => f.sucursal === 'Ana Pérez')
    // Objetivos: 1 de 2 → 50 %, en rojo (no es el 100 %).
    expect(ana?.celdas[1]).toMatchObject({ texto: '50%', ok: false })
    // Devoluciones: 1 de 1 → 100 %, en verde.
    expect(ana?.celdas[2]).toMatchObject({ texto: '100%', ok: true })
  })

  it('lo que no tiene departamento queda en «—», las OC no entran y la fila de total usa el declarado', () => {
    const m = matrizPorComprador(entrada({ porIndicador: { rentabilidad_deptos: deps([['CARNICERIA', 30, true]]) } }))

    // NI las dos de Órdenes de compra (son de los analistas)…
    expect(m.columnas.map((c) => c.clave)).not.toContain('oc_abiertas')
    expect(m.columnas.map((c) => c.clave)).not.toContain('oc_no_programadas')
    // …ni Frencia/Falla/Pagos traen número para Ana.
    const ana = m.filas.find((f) => f.sucursal === 'Ana Pérez')
    expect(ana?.celdas.map((c) => c.texto)).toEqual(['30%', '—', '—', '—', '—', '—', '—'])
    // …y la columna declara su % del corte (Comparativa, en cambio, no).
    expect(m.columnas.map((c) => c.declarado)).toEqual([80, 60, 100, 45, null, null, null])
    // Sólo los DOS manuales quedan sin departamento.
    expect(m.sinDesglose).toBe(2)
  })

  it('los departamentos SIN comprador van a su propia fila, al final', () => {
    const m = matrizPorComprador(
      entrada({
        compradores: { carniceria: 'Ana Pérez' },
        porIndicador: {
          rentabilidad_deptos: deps([
            ['CARNICERIA', 30, true],
            ['SIN ASIGNAR DEPTO', 10, false]
          ])
        }
      })
    )

    expect(m.filas.map((f) => f.sucursal)).toEqual(['Ana Pérez', 'Sin asignar'])
    expect(m.filas[1].celdas[0]).toMatchObject({ texto: '10%', ok: false })
  })

  it('los grupos y sus notas dicen qué significa cada columna', () => {
    const m = matrizPorComprador(entrada())
    // Sin departamentos importados no hay grupos: nada que pintar (la
    // pantalla no manda la página en ese caso).
    expect(m.filas).toHaveLength(0)
    // Sólo los DOS manuales quedan sin departamento (Frecuencia ahora SÍ
    // tiene columna: se atribuye por departamento del reporte).
    expect(m.columnas.filter((c) => c.fuente === 'manual').map((c) => c.clave)).toEqual([
      'falla_mercancia',
      'pagos_factura'
    ])

    const conDatos = matrizPorComprador(
      entrada({ porIndicador: { rentabilidad_deptos: deps([['CARNICERIA', 30, true]]) } })
    )
    const notas = notasPorComprador(conDatos)
    expect(notas.join(' ')).toContain('verde cumple, rojo no cumple')
    expect(notas.join(' ')).toContain('PROMEDIO')
    expect(notas.join(' ')).toContain('2 indicador(es) no tienen departamento')
  })
})
