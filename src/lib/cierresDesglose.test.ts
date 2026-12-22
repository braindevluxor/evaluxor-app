import { describe, expect, it } from 'vitest'
import {
  cuentaDeDesglose,
  esDesgloseManual,
  esSucursalExcluida,
  parsearDesglose,
  promedioDeDesglose,
  serializarDesglose,
  sucursalesEvaluadas
} from './cierresDesglose'

/**
 * EL DESGLOSE POR SUCURSAL DE «Reporte de monitores».
 *
 * Lo que se prueba acá es la CUENTA (el promedio del punto, que es lo que
 * termina en la nota) y la evidencia que va al bucket — un archivo viejo o
 * de otro período no puede llenar la lista.
 */

const SUCURSALES = ['Acacias', 'La Mora', 'San Diego']

describe('promedioDeDesglose', () => {
  it('promedia las tiendas con número y las BLANCAS no cuentan', () => {
    // 85 y 95 → 90: La Mora quedó vacía y no hunde el promedio.
    expect(
      promedioDeDesglose(SUCURSALES, { Acacias: '85', 'La Mora': '', 'San Diego': '95' })
    ).toBe(90)
  })

  it('sólo carga de las de la lista: una sucursal de más no entra', () => {
    expect(promedioDeDesglose(SUCURSALES, { Acacias: '80', Guacara: '10' })).toBe(80)
  })

  it('sin ninguna carga no hay número: el punto queda «Sin declarar»', () => {
    expect(promedioDeDesglose(SUCURSALES, {})).toBeNull()
    expect(promedioDeDesglose(SUCURSALES, { Acacias: '', 'La Mora': '  ' })).toBeNull()
    // …y un texto que no es número tampoco cuenta.
    expect(promedioDeDesglose(SUCURSALES, { Acacias: 'no sé' })).toBeNull()
  })

  it('redondea a dos decimales, como declara la pantalla', () => {
    // (85 + 90 + 95) / 3 = 90 exacto; (85 + 90 + 91) / 3 = 88,666…
    expect(promedioDeDesglose(SUCURSALES, { Acacias: '85', 'La Mora': '90', 'San Diego': '91' })).toBe(
      88.67
    )
  })

  it('acepta el % con coma, como se escribe en todo el repo', () => {
    expect(promedioDeDesglose(SUCURSALES, { Acacias: '85,5', 'La Mora': '90,5' })).toBe(88)
  })
})

describe('cuentaDeDesglose', () => {
  it('dice cuántas cargaron y cuántas faltan de la lista', () => {
    expect(cuentaDeDesglose(SUCURSALES, { Acacias: '85', 'San Diego': '95' })).toEqual({
      conDato: 2,
      faltan: 1
    })
    expect(cuentaDeDesglose(SUCURSALES, {})).toEqual({ conDato: 0, faltan: 3 })
  })
})

describe('la evidencia que va al bucket', () => {
  it('guarda y devuelve lo mismo, pero SÓLO del período pedido', () => {
    const guardado = serializarDesglose('2026-11', { Acacias: '85' })
    expect(parsearDesglose(guardado, '2026-11')).toEqual({ Acacias: '85' })
    // De otro mes no sirve: esos números no son de este corte.
    expect(parsearDesglose(guardado, '2026-12')).toBeNull()
  })

  it('un archivo que no es un desglose no llena la lista', () => {
    expect(parsearDesglose('{"tipo":"otra_cosa","periodo":"2026-11"}', '2026-11')).toBeNull()
    expect(parsearDesglose('no es json', '2026-11')).toBeNull()
    expect(parsearDesglose('null', '2026-11')).toBeNull()
    expect(parsearDesglose('{"tipo":"por_sucursal","periodo":"2026-11"}', '2026-11')).toBeNull()
  })
})

describe('esDesgloseManual', () => {
  it('sólo Reporte de monitores se carga así hoy', () => {
    expect(esDesgloseManual('reporte_monitores')).toBe(true)
    // Los demás siguen como estaban: Distribución de carnes sigue a mano
    // total y los automáticos salen de su fuente.
    expect(esDesgloseManual('distribucion_carnes')).toBe(false)
    expect(esDesgloseManual('')).toBe(false)
  })
})

describe('Oficina Central queda fuera de la lista', () => {
  const CATÁLOGO = ['Acacias', 'La Mora', 'Oficina Central', 'San Diego']

  it('no se le pide número: sale de la lista y del promedio', () => {
    expect(sucursalesEvaluadas(CATÁLOGO)).toEqual(['Acacias', 'La Mora', 'San Diego'])
    expect(esSucursalExcluida('Oficina Central')).toBe(true)
    expect(esSucursalExcluida('La Mora')).toBe(false)
  })

  it('aunque tenga número cargado, no entra al cálculo', () => {
    // Con las tres tiendas cargadas al100, Oficina Central NO suma ni
    // divide: el promedio sigue siendo sobre las que SÍ se evalúan.
    const cargado = { Acacias: '100', 'La Mora': '100', 'Oficina Central': '100', 'San Diego': '100' }
    expect(promedioDeDesglose(CATÁLOGO, cargado)).toBe(100)
    expect(cuentaDeDesglose(CATÁLOGO, cargado)).toEqual({ conDato: 3, faltan: 0 })
  })
})
