import { describe, expect, it } from 'vitest'
import { normalizarTexto } from './acuerdos'

/**
 * EL TEXTO COMPARABLE de un proveedor.
 *
 * Sirve para el buscador de la tabla y para chocar contra el
 * `unique (nombre)` de la base: sin esto «PASTAS CAPRÍ» y «PASTAS  CAPRI»
 * pasan por ser dos proveedores distintos de «PASTAS CAPRI».
 */
describe('normalizarTexto · lo comparable de un nombre', () => {
  it('ignora mayúsculas y acentos', () => {
    expect(normalizarTexto('PASTAS CAPRÍ')).toBe('pastas capri')
    expect(normalizarTexto('Última Hora')).toBe('ultima hora')
    expect(normalizarTexto('pastaS capri')).toBe(normalizarTexto('PASTAS CAPRI'))
  })

  it('colapsa los espacios de más y los de los bordes', () => {
    expect(normalizarTexto('PASTAS   CAPRI')).toBe('pastas capri')
    expect(normalizarTexto('  pastas capri  ')).toBe('pastas capri')
    expect(normalizarTexto('pastas\t capri')).toBe('pastas capri')
  })

  it('no borra letras ni signos: «CAPRI, C.A.» sigue siendo otro nombre', () => {
    expect(normalizarTexto('PASTAS CAPRI, C.A.')).toBe('pastas capri, c.a.')
    expect(normalizarTexto('PASTAS CAPRI')).not.toBe(normalizarTexto('PASTAS CAPRI, C.A.'))
  })
})
