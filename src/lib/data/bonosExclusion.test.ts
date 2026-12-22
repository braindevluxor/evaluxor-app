import { beforeEach, describe, expect, it, vi } from 'vitest'

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }))
vi.mock('../supabase', () => ({ supabase: { from: fromMock } }))

const { alternarExclusion } = await import('./bonos')

/**
 * EXCLUIR A UNA PERSONA DEL CARGO
 * -------------------------------
 * `alternarExclusion` alterna entre las DOS tablas de la lista de
 * ocupantes —excluidos y excepciones— y la que usa AL EXCLUIR es la de
 * EXCLUIDOS, que sólo lleva identidad (cargo, nacionalidad, DNI).
 *
 * El bug que abre este test: escribía en `bonos_cargo_ocupante` (la otra
 * cara, que pide `nombre` y `sucursal_id` NOT NULL) y el guardar
 * tronaba con «null value in column "nombre"».
 */

/** El estado simulado de `bonos_cargo_excluido`. */
let estabaExcluida: { dni: number } | null = null
/** Todo lo que la función tocó: tabla, operación y payload. */
let llamadas: { tabla: string; op: string; payload?: Record<string, unknown> }[] = []

beforeEach(() => {
  estabaExcluida = null
  llamadas = []
  fromMock.mockImplementation((tabla: string) => {
    // Cadena plana: cada método devuelve el mismo objeto y el `await`
    // final lo resuelve tal cual (sin `error` = sin fallo).
    const c: Record<string, unknown> = {}
    const devolver = () => c
    c.select = devolver
    c.eq = devolver
    c.delete = () => {
      llamadas.push({ tabla, op: 'delete' })
      return c
    }
    c.insert = (payload: Record<string, unknown>) => {
      llamadas.push({ tabla, op: 'insert', payload })
      return c
    }
    c.maybeSingle = async () => ({ data: estabaExcluida, error: null })
    return c
  })
})

describe('alternarExclusion · «hay 5, pero sólo 3 cobran»', () => {
  it('AL EXCLUIR escribe en bonos_cargo_excluido — nunca en la de ocupantes', async () => {
    const quedoExcluida = await alternarExclusion('b1', 'V', 12345)

    expect(quedoExcluida).toBe(true)
    expect(llamadas).toHaveLength(1)
    expect(llamadas[0].tabla).toBe('bonos_cargo_excluido')
    expect(llamadas[0].op).toBe('insert')
    // La exclusión sólo necesita la identidad: ni nombre ni sucursal
    // (la de ocupantes, que sí los exige, es la otra cara).
    expect(llamadas[0].payload).toEqual({ bono_cargo_id: 'b1', nacionalidad: 'V', dni: 12345 })
    expect(llamadas[0].payload).not.toHaveProperty('nombre')
  })

  it('SI YA estaba excluida la borra de ahí y devuelve false (reincorporar)', async () => {
    estabaExcluida = { dni: 12345 }

    const quedoExcluida = await alternarExclusion('b1', 'V', 12345)

    expect(quedoExcluida).toBe(false)
    expect(llamadas).toEqual([{ tabla: 'bonos_cargo_excluido', op: 'delete' }])
  })
})
