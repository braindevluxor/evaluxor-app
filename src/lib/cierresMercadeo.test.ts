import { describe, expect, it } from 'vitest'
import {
  GRUPO_DE_CLAVE,
  GRUPOS_FORMULARIO,
  CLAVE_JUEGA_GANA,
  crecimiento,
  deliveryDelMatriz,
  diasDelPeriodo,
  esClaveDeFormulario,
  juegaGana,
  marcaPropia,
  numeroDeCampo,
  parsearEvidencia,
  periodoAnterior,
  porcentajeDeCrecimiento,
  porcentajeDeImagenes,
  redondear2,
  resumenDeImagenes
} from './cierresMercadeo'

describe('los grupos de formulario', () => {
  it('cada clave de cada grupo apunta a SU grupo', () => {
    for (const [grupo, g] of Object.entries(GRUPOS_FORMULARIO)) {
      expect(g.claves.length).toBeGreaterThan(0)
      for (const clave of g.claves) {
        expect(GRUPO_DE_CLAVE[clave]).toBe(grupo)
        expect(esClaveDeFormulario(clave)).toBe(true)
      }
    }
  })

  it('Redes sociales son CINCO indicadores y Acuerdos DOS', () => {
    expect(GRUPOS_FORMULARIO.redes.claves).toEqual([
      'redes_cuentas',
      'redes_interacciones',
      'redes_likes',
      'redes_seguidores',
      'redes_juega_gana'
    ])
    expect(GRUPOS_FORMULARIO.acuerdos.claves).toEqual(['acuerdos_negociacion', 'acuerdos_recaudacion'])
    // Delivery NO está: no es un formulario, se importa de un Excel.
    expect(esClaveDeFormulario('delivery')).toBe(false)
    expect(esClaveDeFormulario('presupuesto')).toBe(false)
  })
})

describe('deliveryDelMatriz · el Excel del mes', () => {
  /** El archivo real: título, en blanco, cabecera y después las filas. */
  const archivo = (filas: unknown[][]) => [
    ['DELIVERY DEL 01 AL 30 DE NOVIEMBRE DE 2026', null, null, null],
    [null, null, null, null],
    ['SUCURSAL', 'META', 'NOVIEMBRE', 'ALCANCE'],
    ...filas
  ]

  it('cuenta las sucursales con alcance del 100 % y deja fuera el TOTAL', () => {
    const r = deliveryDelMatriz(
      archivo([
        ['ACACIAS', 330, 378, 378 / 330], // 114,55 % → OK
        ['SAN JUAN', 721, 671, 671 / 721], // 93,07 % → no
        ['NAGUANAGUA', 441, 486, 486 / 441], // 110,20 % → OK
        ['TOTAL', 1492, 1535, 1535 / 1492] // el pie no se cuenta
      ])
    )
    expect(r).toMatchObject({ porcentaje: 66.67, total: 3, cumplen: 2 })
    expect(r.filas.map((f) => f.nombre)).toEqual(['ACACIAS', 'SAN JUAN', 'NAGUANAGUA'])
    expect(r.filas.map((f) => f.ok)).toEqual([true, false, true])
    expect(r.resumen).toContain('3 sucursales')
    expect(r.resumen).toContain('2 con alcance del 100 %')
  })

  it('el ejemplo de 12 de 15: 80 % (y con peso 15, la nota saca 12)', () => {
    const filas = Array.from({ length: 15 }, (_, i) => [
      `S${i + 1}`,
      100,
      i < 12 ? 100 : 90,
      i < 12 ? 1 : 0.9
    ])
    const r = deliveryDelMatriz(archivo(filas))
    expect(r).toMatchObject({ porcentaje: 80, total: 15, cumplen: 12 })
    // La regla del punto: proporcional → peso × % = 15 × 80 % = 12.
    expect(Math.round(15 * (r.porcentaje ?? 0)) / 100).toBe(12)
  })

  it('la columna de la entrega se llama como el MES, no sólo NOVIEMBRE', () => {
    const r = deliveryDelMatriz([
      ['SUCURSAL', 'META', 'DICIEMBRE', 'ALCANCE'],
      ['A', 10, 10, 1],
      ['B', 10, 5, 0.5]
    ])
    expect(r).toMatchObject({ porcentaje: 50, total: 2, cumplen: 1 })
  })

  it('sin la cabecera «SUCURSAL» lanza un error claro', () => {
    expect(() => deliveryDelMatriz([['OTRA COSA'], ['A', 1, 1]])).toThrow('SUCURSAL')
  })

  it('una sucursal sin meta no se mide: sin datos no hay %', () => {
    const r = deliveryDelMatriz(archivo([['A', 0, 0, null]]))
    expect(r.porcentaje).toBeNull()
    expect(r.total).toBe(0)
  })

  it('si la columna de entrega no está, se usa el ALCANCE del archivo', () => {
    const r = deliveryDelMatriz([
      ['SUCURSAL', 'META', 'ALCANCE'],
      ['A', 100, 1.05],
      ['B', 100, 0.95]
    ])
    expect(r).toMatchObject({ porcentaje: 50, total: 2, cumplen: 1 })
  })
})

describe('numeroDeCampo · lo que se teclea en los campos', () => {
  it('lee el formato venezolano (punto de miles, coma decimal)', () => {
    expect(numeroDeCampo('12.504')).toBe(12504)
    expect(numeroDeCampo('3,5')).toBe(3.5)
    expect(numeroDeCampo('1.234,56')).toBe(1234.56)
  })

  it('lee también el formato plano', () => {
    expect(numeroDeCampo('12504')).toBe(12504)
    expect(numeroDeCampo('12504.5')).toBe(12504.5)
    expect(numeroDeCampo('0')).toBe(0)
  })

  it('vacío o ilegible es null, no cero', () => {
    // Un campo en blanco no puede ser «declaró cero».
    expect(numeroDeCampo('')).toBeNull()
    expect(numeroDeCampo('   ')).toBeNull()
    expect(numeroDeCampo('abc')).toBeNull()
  })
})

describe('crecimiento · mes actual contra mes anterior', () => {
  it('el caso de Redes sociales: 1.000 → 1.070 es +7 %', () => {
    expect(crecimiento(1000, 1070)).toBeCloseTo(7, 10)
  })

  it('un mes igual al anterior crece 0 %, que no es «sin datos»', () => {
    expect(crecimiento(500, 500)).toBe(0)
    expect(crecimiento(0, 0)).toBe(0)
  })

  it('un mes anterior en 0 no tiene base y no inventa un número', () => {
    expect(crecimiento(0, 500)).toBeNull()
    expect(crecimiento(0, -1)).toBeNull()
  })

  it('un retroceso sale negativo (y el % declarado lo trata aparte)', () => {
    expect(crecimiento(1000, 900)).toBeCloseTo(-10, 10)
  })
})

describe('porcentajeDeCrecimiento · el % que se declara', () => {
  it('escala contra la meta y topea en 100', () => {
    // Meta 5 %: 2,5 de crecimiento declara 50, 7 declara 100.
    expect(porcentajeDeCrecimiento(1000, 1025, 5)).toMatchObject({ crecimiento: 2.5, porcentaje: 50 })
    expect(porcentajeDeCrecimiento(1000, 1070, 5)).toMatchObject({ crecimiento: 7, porcentaje: 100 })
    // Nunca pasa de 100: crecer de más no da más puntos.
    expect(porcentajeDeCrecimiento(10, 1000, 5).porcentaje).toBe(100)
  })

  it('un crecimiento negativo declara 0, nunca un número negativo', () => {
    expect(porcentajeDeCrecimiento(1000, 900, 5)).toMatchObject({ crecimiento: -10, porcentaje: 0 })
  })

  it('Acuerdos/Negociación usa la meta de 3 %', () => {
    expect(porcentajeDeCrecimiento(1000, 1030, 3).porcentaje).toBe(100)
    expect(porcentajeDeCrecimiento(1000, 1015, 3).porcentaje).toBe(50)
  })

  it('Recaudación va con meta 0: «que no baje»', () => {
    // Igual o mejor que el mes anterior → 100; cualquier baja → 0.
    expect(porcentajeDeCrecimiento(1000, 1000, 0).porcentaje).toBe(100)
    expect(porcentajeDeCrecimiento(1000, 1200, 0).porcentaje).toBe(100)
    expect(porcentajeDeCrecimiento(1000, 999, 0).porcentaje).toBe(0)
  })

  it('sin base no hay %, y el mensaje dice por qué', () => {
    const r = porcentajeDeCrecimiento(0, 500, 5)
    expect(r.porcentaje).toBeNull()
    expect(r.resumen).toContain('mes anterior está en 0')
  })

  it('el aviso nombra el crecimiento y la meta', () => {
    expect(porcentajeDeCrecimiento(1000, 1025, 5).resumen).toContain('2,5 %')
    expect(porcentajeDeCrecimiento(1000, 1025, 5).resumen).toContain('5 %')
  })
})

describe('marcaPropia · 1 SKU al mes y la deuda que se acumula', () => {
  it('lo que confirmó el usuario: sin deuda y sin incorporar queda 1', () => {
    const r = marcaPropia(0, 0, 0)
    expect(r).toMatchObject({ debido: 1, porcentaje: 0, deudaSiguiente: 1 })
  })

  it('incorporar 1 con deuda 0 cubre el mes: 100 % y sin deuda', () => {
    const r = marcaPropia(0, 1, 0)
    expect(r).toMatchObject({ debido: 1, porcentaje: 100, deudaSiguiente: 0 })
  })

  it('la deuda atrasada se acumula en el debido', () => {
    // Debe 3 (1 del mes + 2 atrasados) e incorpora 1 → 33,33 % y siguen 2.
    const r = marcaPropia(2, 1, 0)
    expect(r).toMatchObject({ debido: 3, porcentaje: 33.33, deudaSiguiente: 2 })
  })

  it('incorporar de más no pasa de 100 ni deja deuda en negativo', () => {
    const r = marcaPropia(0, 5, 0)
    expect(r.porcentaje).toBe(100)
    expect(r.deudaSiguiente).toBe(0)
  })

  it('cada producto que DEJA DE EXHIBIRSE suma 3 a la deuda', () => {
    const r = marcaPropia(0, 1, 1)
    expect(r.deudaSiguiente).toBe(3)
    // Cubre el mes, así que el % pasa aunque haya la falta.
    expect(r.porcentaje).toBe(100)
    expect(r.resumen).toContain('+3')
  })

  it('los negativos se tratan como 0: no se puede incorporar menos de lo que no había', () => {
    const r = marcaPropia(-5, -2, -1)
    expect(r).toMatchObject({ deudaAnterior: 0, incorporados: 0, ausentes: 0, deudaSiguiente: 1 })
  })
})

describe('Diseño y publicidad · el objetivo es que no haya capturas', () => {
  it('cero capturas pasa; con al menos una no', () => {
    expect(porcentajeDeImagenes(0)).toBe(100)
    expect(porcentajeDeImagenes(1)).toBe(0)
    expect(porcentajeDeImagenes(12)).toBe(0)
  })

  it('el aviso dice cuántas hay y qué significa', () => {
    expect(resumenDeImagenes(0)).toContain('Sin capturas')
    expect(resumenDeImagenes(3)).toContain('3 captura')
    expect(resumenDeImagenes(3)).toContain('0 %')
  })
})

describe('diasDelPeriodo · la meta de Juega y gana', () => {
  it('cuenta los días del mes del período', () => {
    expect(diasDelPeriodo('2026-12')).toBe(31)
    expect(diasDelPeriodo('2026-04')).toBe(30)
    expect(diasDelPeriodo('2026-02')).toBe(28)
    // Bisiesto: la meta se calcula, no se escribe a mano.
    expect(diasDelPeriodo('2028-02')).toBe(29)
  })

  it('un período ilegible no inventa días: devuelve null', () => {
    expect(diasDelPeriodo('2026')).toBeNull()
    expect(diasDelPeriodo('2026-13')).toBeNull()
    expect(diasDelPeriodo('')).toBeNull()
  })
})

describe('juegaGana · un concurso por día del mes', () => {
  it('con un concurso por día llega al 100 %, y si sobran también', () => {
    expect(juegaGana(30, 30)).toMatchObject({ concursos: 30, dias: 30, porcentaje: 100 })
    expect(juegaGana(45, 30).porcentaje).toBe(100)
    // El caso del usuario al revés: 30 concursos en un mes de 31 no llegan.
    expect(juegaGana(30, 31).porcentaje).toBe(0)
  })

  it('con uno menos no llega: BINARIO, sin puntos intermedios', () => {
    expect(juegaGana(29, 30).porcentaje).toBe(0)
    expect(juegaGana(0, 30).porcentaje).toBe(0)
    // No es proporcional: 29 de 30 no declara 96,67 %.
    expect(juegaGana(29, 30).porcentaje).not.toBeCloseTo(96.67, 2)
  })

  it('el aviso dice los dos números y cuántos faltan', () => {
    expect(juegaGana(28, 30).resumen).toContain('28 concursos sobre 30 días')
    expect(juegaGana(28, 30).resumen).toContain('faltan 2')
    expect(juegaGana(30, 30).resumen).toContain('100 %')
  })

  it('sin días que evaluar lanza, en vez de declarar un % inventado', () => {
    expect(() => juegaGana(10, 0)).toThrow('días del mes')
    expect(() => juegaGana(10, Number.NaN)).toThrow('días del mes')
  })

  it('lo negativo cuenta cero', () => {
    expect(juegaGana(-5, 30).concursos).toBe(0)
  })

  it('es el indicador de Redes que NO va con crecimiento', () => {
    expect(CLAVE_JUEGA_GANA).toBe('redes_juega_gana')
    expect(GRUPOS_FORMULARIO.redes.claves).toContain(CLAVE_JUEGA_GANA)
  })
})

describe('periodoAnterior · de dónde sale el mes anterior', () => {
  it('retrocede un mes y cruza el año', () => {
    expect(periodoAnterior('2026-12')).toBe('2026-11')
    expect(periodoAnterior('2026-02')).toBe('2026-01')
    expect(periodoAnterior('2026-01')).toBe('2025-12')
  })

  it('un período mal formado se queda igual, para no inventar fechas', () => {
    expect(periodoAnterior('2026')).toBe('2026')
    expect(periodoAnterior('')).toBe('')
  })
})

describe('parsearEvidencia · lo que se guardó al declarar', () => {
  it('lee la evidencia de crecimiento con sus filas', () => {
    const texto = JSON.stringify({
      tipo: 'crecimiento',
      periodo: '2026-12',
      filas: { redes_cuentas: { anterior: 1000, actual: 1070, crecimiento: 7, porcentaje: 100 } }
    })
    const e = parsearEvidencia(texto)
    expect(e?.tipo).toBe('crecimiento')
    expect(e?.filas?.redes_cuentas.actual).toBe(1070)
  })

  it('lee la de Marca propia, con la deuda para el mes siguiente', () => {
    const texto = JSON.stringify({
      tipo: 'marca_propia',
      periodo: '2026-12',
      marca: { deudaAnterior: 2, debido: 3, incorporados: 1, ausentes: 0, porcentaje: 33.33, deudaSiguiente: 2 }
    })
    expect(parsearEvidencia(texto)?.marca?.deudaSiguiente).toBe(2)
  })

  it('un archivo que no lo es devuelve null en vez de romper', () => {
    expect(parsearEvidencia('no es json')).toBeNull()
    expect(parsearEvidencia('{"tipo":"otra"}')).toBeNull()
    expect(parsearEvidencia('{"tipo":"crecimiento"}')).toBeNull() // sin periodo
    expect(parsearEvidencia('null')).toBeNull()
  })
})

describe('redondear2', () => {
  it('es lo que admite cierre_valor.porcentaje', () => {
    expect(redondear2(33.333333)).toBe(33.33)
    expect(redondear2(2.5)).toBe(2.5)
  })
})
