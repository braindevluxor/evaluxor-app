import { describe, expect, it } from 'vitest'
import { avanceDe, numeroDeCodigo } from './devproyectos'

/**
 * Piezas PURAS de los proyectos de Métricas Dev: el avance (que nunca se
 * teclea) y el ORDEN de la lista.
 *
 * El orden es el que se pidió para el tablero: **DP-1 primero**, y para
 * eso hay que leer el NÚMERO del código — ordenar el texto daría DP-1,
 * DP-10, DP-11, DP-2.
 */

describe('numeroDeCodigo · el orden de la lista de proyectos', () => {
  it('ordena por el número de la secuencia, no alfabéticamente', () => {
    const desorden = ['DP-10', 'DP-2', 'DP-1', 'DP-11']
    const orden = [...desorden].sort(
      (a, b) => numeroDeCodigo(a) - numeroDeCodigo(b) || a.localeCompare(b)
    )
    expect(orden).toEqual(['DP-1', 'DP-2', 'DP-10', 'DP-11'])

    // El orden alfabético (el que daba la base) se llevaba DP-10 delante
    // de DP-2: ése es exactamente el bug.
    expect([...desorden].sort()).toEqual(['DP-1', 'DP-10', 'DP-11', 'DP-2'])
  })

  it('un código sin número va AL FINAL, no al principio', () => {
    // Number('') es 0: sin este control, un código raro saltaría a la
    // cabeza de la lista.
    expect(numeroDeCodigo('SIN-CODIGO')).toBe(Number.MAX_SAFE_INTEGER)
    expect(numeroDeCodigo('DP-1')).toBe(1)
    expect(numeroDeCodigo('DP-10')).toBe(10)
  })
})

describe('avanceDe · el avance sale de los hitos, nunca se teclea', () => {
  it('sin hitos no hay avance: null, no 0 (un plan vacío no está al 0 %)', () => {
    expect(avanceDe([])).toEqual({ porcentaje: null, listos: 0, total: 0 })
  })

  it('es listos ÷ total, con dos decimales', () => {
    expect(
      avanceDe([{ listo: true }, { listo: false }, { listo: true }, { listo: false }])
    ).toEqual({ porcentaje: 50, listos: 2, total: 4 })

    // 2 de 3 = 66,666… → 66,67
    expect(avanceDe([{ listo: true }, { listo: true }, { listo: false }]).porcentaje).toBe(66.67)
    expect(avanceDe([{ listo: true }, { listo: true }, { listo: true }]).porcentaje).toBe(100)
  })
})
