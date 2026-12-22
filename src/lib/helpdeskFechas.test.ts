import { describe, expect, it } from 'vitest'
import { enRango, etiquetaMes, mesesEntre } from './helpdeskFechas'

/**
 * El filtro «desde / hasta» del Dashboard y los pasos de agrupación
 * (mes y semana) que ofrece el módulo. Las fechas se comparan como texto
 * ordenable — sin `Date`, sin zonas horarias.
 */

describe('enRango · el filtro desde/hasta', () => {
  it('sin fechas entra todo: es el histórico completo', () => {
    expect(enRango('2024-03-11T10:00:00+00:00', '', '')).toBe(true)
    expect(enRango('2026-12-31T23:59:59+00:00', '', '')).toBe(true)
  })

  it('recorta por los dos extremos, inclusive', () => {
    const caso = '2026-06-15T09:00:00+00:00'
    expect(enRango(caso, '2026-06-15', '')).toBe(true) // el mismo día del «desde»
    expect(enRango(caso, '', '2026-06-15')).toBe(true) // el mismo día del «hasta»
    expect(enRango(caso, '2026-06-16', '')).toBe(false)
    expect(enRango(caso, '', '2026-06-14')).toBe(false)
    expect(enRango(caso, '2026-01-01', '2026-12-31')).toBe(true)
    expect(enRango(caso, '2027-01-01', '2027-12-31')).toBe(false)
  })

  it('un caso sin fecha no entra en ningún rango', () => {
    expect(enRango('', '', '')).toBe(false)
  })
})

describe('mesesEntre · el eje X del gráfico', () => {
  it('arma el rango completo de meses, inclusive', () => {
    expect(mesesEntre('2026-01-15', '2026-04-10')).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
    ])
    expect(mesesEntre('2026-12-01', '2027-02-01')).toEqual([
      '2026-12',
      '2027-01',
      '2027-02',
    ])
  })

  it('un solo mes es un solo punto', () => {
    expect(mesesEntre('2026-07-02', '2026-07-30')).toEqual(['2026-07'])
    expect(mesesEntre('2026-07-02', '2026-07-02')).toEqual(['2026-07'])
  })

  it('con un extremo vacío se corta en el otro', () => {
    expect(mesesEntre('2026-03-01', '')).toEqual(['2026-03'])
    expect(mesesEntre('', '2026-03-01')).toEqual(['2026-03'])
  })

  it('sin ningún extremo no hay eje', () => {
    expect(mesesEntre('', '')).toEqual([])
  })
})

describe('etiquetaMes · cómo se pinta el eje', () => {
  it('mes corto con el año de dos dígitos y sin punto final', () => {
    expect(etiquetaMes('2026-01')).toBe('ene 26')
    expect(etiquetaMes('2026-12')).toBe('dic 26')
    expect(etiquetaMes('2025-09')).toBe('sep 25')
  })
})
