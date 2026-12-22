import { describe, expect, it } from 'vitest'
import { alternarOrden, ordenarPor } from './orden'

/**
 * El orden de las planillas: el ciclo del encabezado y la comparación.
 *
 * Lo que protege: que «10 contactos» no quede después de «2» (los números
 * se comparan como números) y que el ciclo ASC → DESC → ASC no se rompa
 * cuando se cambia de columna.
 */
describe('orden · alternarOrden', () => {
  it('la primera vez ASC, después DESC y vuelta a empezar', () => {
    const inicial = { campo: 'nombre', dir: 'asc' } as const
    expect(alternarOrden(inicial, 'nombre')).toEqual({ campo: 'nombre', dir: 'desc' })
    expect(alternarOrden({ campo: 'nombre', dir: 'desc' }, 'nombre')).toEqual({ campo: 'nombre', dir: 'asc' })
  })

  it('tocar OTRA columna arranca en ASC', () => {
    expect(alternarOrden({ campo: 'nombre', dir: 'desc' }, 'rif')).toEqual({ campo: 'rif', dir: 'asc' })
  })
})

describe('orden · ordenarPor', () => {
  const filas = [
    { nombre: 'Beta', contactos: 10 },
    { nombre: 'Alfa', contactos: 2 },
    { nombre: 'ñandú', contactos: 0 }
  ]

  it('los números comparan como números (no como texto)', () => {
    const porContactos = ordenarPor(filas, (f) => f.contactos, 'asc')
    expect(porContactos.map((f) => f.contactos)).toEqual([0, 2, 10])
    // Si comparara como texto saldría 0, 10, 2.
    expect(ordenarPor(filas, (f) => f.contactos, 'desc').map((f) => f.contactos)).toEqual([10, 2, 0])
  })

  it('el texto ordena en español (la ñ va después de la n)', () => {
    const nombres = ordenarPor(filas, (f) => f.nombre, 'asc').map((f) => f.nombre)
    expect(nombres).toEqual(['Alfa', 'Beta', 'ñandú'])
  })

  it('no toca el arreglo original', () => {
    const original = filas.map((f) => f.nombre)
    ordenarPor(filas, (f) => f.nombre, 'desc')
    expect(filas.map((f) => f.nombre)).toEqual(original)
  })

  it('lo que no tiene dato se compara como vacío (no como «null»)', () => {
    const conVacio = [{ a: '' }, { a: 'x' }, { a: null as unknown as string }]
    const ordenadas = ordenarPor(conVacio, (f) => f.a ?? '', 'asc')
    expect(ordenadas[0].a).toBe('')
  })
})
