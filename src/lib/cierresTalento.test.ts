import { describe, expect, it } from 'vitest'
import {
  ausentismoDeLaApi,
  numeroTH,
  permisosDeLaApi,
  plantillaDeLaApi,
  presupuestoDelCsv,
  rotacionDeLaApi,
  toleranciaDe
} from './cierresTalento'

/**
 * LOS CUATRO PUNTOS IMPORTADOS DE TALENTO HUMANO
 * ----------------------------------------------
 * Los datos de abajo son los DE VERDAD de los archivos que se importan
 * (rotacion.xlsx, ausentismo.xlsx, COBERTURA DE PLANTILLA.xlsx y el CSV
 * de AppSheet), pegados tal cual: si un parser se rompe, estos tests lo
 * dicen con el número real y no con un fixture inventado.
 */

/**
 * LOS DATOS DE LA API, con los números REALES que devuelven hoy —son los
 * mismos que traían los Excel que se reemplazaron, así que las reglas no
 * cambian: rotación y ausentismo «todas por debajo de su umbral» y
 * cobertura «más del 70 % en 95 % o más».
 *
 * `staff_rotation` envuelve los datos en `{ params, result }`; los otros
 * dos vienen como array directo.
 */
const ROTACION_API = {
  params: { mode: 'mixed', month: '11', year: '2026', previous_month: '10', previous_year: '2026' },
  result: [
    { branch_id: 14, branch_name: 'BARQUISIMETO', start: 52, end: 55, dismissal: 4, rotation: 7.48 },
    { branch_id: 5, branch_name: 'CENTRAL', start: 272, end: 296, dismissal: 9, rotation: 3.17 },
    { branch_id: 6, branch_name: 'CÍRCULO MILITAR', start: 159, end: 162, dismissal: 17, rotation: 10.59 },
    { branch_id: 12, branch_name: 'EL BOSQUE', start: 202, end: 206, dismissal: 8, rotation: 3.92 },
    { branch_id: 4, branch_name: 'EL CASTAÑO', start: 88, end: 89, dismissal: 7, rotation: 7.91 },
    { branch_id: 8, branch_name: 'EUROMAXX (SAN DIEGO)', start: 182, end: 190, dismissal: 7, rotation: 3.76 },
    { branch_id: 3, branch_name: 'EUROMAXX (VILLAS)', start: 64, end: 66, dismissal: 3, rotation: 4.62 },
    { branch_id: 2, branch_name: 'GUACARA', start: 162, end: 182, dismissal: 10, rotation: 5.81 },
    { branch_id: 7, branch_name: 'I.P.S.F.A', start: 111, end: 110, dismissal: 8, rotation: 7.24 },
    { branch_id: 11, branch_name: 'LA VICTORIA', start: 96, end: 97, dismissal: 3, rotation: 3.11 },
    { branch_id: 1, branch_name: 'LAS ACACIAS', start: 75, end: 78, dismissal: 0, rotation: 0 },
    { branch_id: 13, branch_name: 'MORA', start: 65, end: 67, dismissal: 3, rotation: 4.55 },
    { branch_id: 18, branch_name: 'NAGUANAGUA', start: 151, end: 160, dismissal: 9, rotation: 5.79 },
    { branch_id: 10, branch_name: 'SAN JUAN', start: 111, end: 112, dismissal: 10, rotation: 8.97 },
    { branch_id: 15, branch_name: 'SANTA RITA', start: 96, end: 95, dismissal: 6, rotation: 6.28 },
    { branch_id: 16, branch_name: 'TUCACAS', start: 93, end: 103, dismissal: 4, rotation: 4.08 }
  ]
}

const AUSENTISMO_API = [
  { branch_id: 5, branch_name: 'CENTRAL', employees_average: 284, absence_index: 4.89 },
  { branch_id: 6, branch_name: 'CÍRCULO MILITAR', employees_average: 161, absence_index: 2.29 },
  { branch_id: 1, branch_name: 'LAS ACACIAS', employees_average: 77, absence_index: 2.56 },
  { branch_id: 8, branch_name: 'EUROMAXX (SAN DIEGO)', employees_average: 186, absence_index: 3.13 },
  { branch_id: 3, branch_name: 'EUROMAXX (VILLAS)', employees_average: 65, absence_index: 14.55 },
  { branch_id: 10, branch_name: 'SAN JUAN', employees_average: 111, absence_index: 1.54 },
  { branch_id: 12, branch_name: 'EL BOSQUE', employees_average: 204, absence_index: 0.89 },
  { branch_id: 2, branch_name: 'GUACARA', employees_average: 172, absence_index: 6.08 },
  { branch_id: 14, branch_name: 'BARQUISIMETO', employees_average: 53, absence_index: 0.11 },
  { branch_id: 7, branch_name: 'I.P.S.F.A', employees_average: 111, absence_index: 3.57 },
  { branch_id: 13, branch_name: 'MORA', employees_average: 66, absence_index: 2.96 },
  { branch_id: 11, branch_name: 'LA VICTORIA', employees_average: 97, absence_index: 0.87 },
  { branch_id: 18, branch_name: 'NAGUANAGUA', employees_average: 156, absence_index: 0.2 },
  { branch_id: 15, branch_name: 'SANTA RITA', employees_average: 95, absence_index: 2.53 },
  { branch_id: 16, branch_name: 'TUCACAS', employees_average: 98, absence_index: 0.08 },
  { branch_id: 4, branch_name: 'EL CASTAÑO', employees_average: 89, absence_index: 4.85 }
]

const COBERTURA_API = [
  { branch_id: 5, branch_name: 'CENTRAL', approved: 310, current: 296, frozen: 6, coverage: 95 },
  { branch_id: 14, branch_name: 'BARQUISIMETO', approved: 56, current: 55, frozen: 4, coverage: 98 },
  { branch_id: 6, branch_name: 'CÍRCULO MILITAR', approved: 168, current: 162, frozen: 5, coverage: 96 },
  { branch_id: 12, branch_name: 'EL BOSQUE', approved: 217, current: 206, frozen: 2, coverage: 94 },
  { branch_id: 4, branch_name: 'EL CASTAÑO', approved: 92, current: 89, frozen: 3, coverage: 96 },
  { branch_id: 8, branch_name: 'EUROMAXX (SAN DIEGO)', approved: 210, current: 190, frozen: 7, coverage: 90 },
  { branch_id: 3, branch_name: 'EUROMAXX (VILLAS)', approved: 67, current: 66, frozen: 1, coverage: 98 },
  { branch_id: 2, branch_name: 'GUACARA', approved: 191, current: 182, frozen: 7, coverage: 95 },
  { branch_id: 7, branch_name: 'I.P.S.F.A', approved: 115, current: 110, frozen: 2, coverage: 95 },
  { branch_id: 11, branch_name: 'LA VICTORIA', approved: 101, current: 97, frozen: 1, coverage: 96 },
  { branch_id: 1, branch_name: 'LAS ACACIAS', approved: 81, current: 78, frozen: 3, coverage: 96 },
  { branch_id: 13, branch_name: 'MORA', approved: 68, current: 67, frozen: 4, coverage: 98 },
  { branch_id: 18, branch_name: 'NAGUANAGUA', approved: 170, current: 160, frozen: 5, coverage: 94 },
  { branch_id: 10, branch_name: 'SAN JUAN', approved: 119, current: 112, frozen: 1, coverage: 94 },
  { branch_id: 15, branch_name: 'SANTA RITA', approved: 98, current: 94, frozen: 2, coverage: 95 },
  { branch_id: 16, branch_name: 'TUCACAS', approved: 108, current: 103, frozen: 5, coverage: 95 }
]

/** El CSV de AppSheet, tal cual (formato venezolano, separador `;`). */
const PRESUPUESTO = `"ID_KPI";"ID_CONTABILIDAD";"FECHA";"AREA";"PRESUPUESTO";"GASTO";"PAGADO";"OBSERVACION";"RESULTADO";
"CPC2026-10-1";"";"01/10/2026";"ADMINSTRACION";"528.480,15 $";"617.152,15 $";"352.369,04 $";"";"-88.672,00 $";
"CPC2026-10-2";"";"01/10/2026";"IMPUESTOS";"658.359,56 $";"413.746,12 $";"657.130,51 $";"";"244.613,44 $";
"CPC2026-10-3";"";"01/10/2026";"SERVICIOS GENERALES";"338.584,92 $";"221.282,63 $";"235.522,33 $";"";"117.302,29 $";
"CPC2026-10-4";"";"01/10/2026";"MERCADEO";"33.327,04 $";"10.742,54 $";"53.462,02 $";"";"22.584,50 $";
"CPC2026-10-5";"";"01/10/2026";"RRHH";"1.272.272,21 $";"915.967,56 $";"941.101,12 $";"";"356.304,65 $";
"CPC2026-10-6";"";"01/10/2026";"SEGURIDAD";"32.786,60 $";"72,19 $";"148,49 $";"";"32.714,41 $";
"CPC2026-10-7";"";"01/10/2026";"COMPRAS";"14.107.704,82 $";"15.311.298,78 $";"14.230.531,72 $";"";"-1.203.593,96 $";
"CPC2026-10-8";"";"01/10/2026";"SISTEMAS";"9.464,71 $";"22.088,94 $";"16.894,26 $";"";"-12.624,23 $";`

describe('numeroTH · los números de estos archivos', () => {
  it('lee el formato venezolano de AppSheet (miles con punto, decimal con coma)', () => {
    expect(numeroTH('528.480,15 $')).toBe(528480.15)
    expect(numeroTH('1.272.272,21 $')).toBe(1272272.21)
    expect(numeroTH('72,19 $')).toBe(72.19)
    expect(numeroTH('-88.672,00 $')).toBe(-88672)
  })

  it('lee el formato de ag-grid (coma decimal) y los enteros', () => {
    expect(numeroTH('4.89')).toBe(4.89)
    expect(numeroTH(95)).toBe(95)
    expect(numeroTH(0)).toBe(0)
    expect(numeroTH('95 %')).toBe(95)
  })

  it('una celda vacía o de texto no es un número', () => {
    expect(numeroTH('')).toBeNull()
    expect(numeroTH(null)).toBeNull()
    expect(numeroTH('sin dato')).toBeNull()
  })
})

describe('rotacionDeLaApi · la PROPORCIÓN de sucursales por debajo de 5 %', () => {
  it('lee `result` (el envoltorio de staff_rotation) y cuenta las que llegan a 5', () => {
    const r = rotacionDeLaApi(ROTACION_API)
    expect(r.total).toBe(16)
    // Llegan o pasan de 5: BARQUISIMETO 7,48 · CÍRCULO 10,59 ·
    // EL CASTAÑO 7,91 · GUACARA 5,81 · I.P.S.F.A 7,24 · NAGUANAGUA 5,79 ·
    // SAN JUAN 8,97 · SANTA RITA 6,28 = 8. Las otras 8 quedan por debajo.
    expect(r.cumplen).toBe(8)
    // La UNIDAD del punto es la PROPORCIÓN: 8 de 16 = 50, no un 0 binario
    // que perdía el punto entero por una sucursal de más.
    expect(r.porcentaje).toBe(50)
    expect(r.resumen).toContain('8 por debajo de 5 %')
    expect(r.resumen).toContain('API consultada')
  })

  it('una respuesta donde TODAS pasan el umbral da 100', () => {
    const r = rotacionDeLaApi({
      params: { month: '11', year: '2026' },
      result: [
        { branch_name: 'A', rotation: 1 },
        { branch_name: 'B', rotation: 2.5 }
      ]
    })
    expect(r).toMatchObject({ porcentaje: 100, total: 2, cumplen: 2 })
    expect(r.resumen).toContain('todas por debajo de 5 %')
  })

  it('si la API no devuelve la lista, no inventa un número', () => {
    expect(rotacionDeLaApi({ message: 'Es necesario iniciar sesión' }).porcentaje).toBeNull()
    expect(rotacionDeLaApi(null).porcentaje).toBeNull()
    expect(rotacionDeLaApi([]).porcentaje).toBeNull()
  })
})

describe('ausentismoDeLaApi · la PROPORCIÓN de sucursales por debajo de 2 %', () => {
  it('cuenta las sucursales que llegan o pasan de 2 %', () => {
    const r = ausentismoDeLaApi(AUSENTISMO_API)
    expect(r.total).toBe(16)
    // CENTRAL 4,89 · CÍRCULO MILITAR 2,29 · ACACIAS 2,56 · EUROMAXX SD
    // 3,13 · EUROMAXX VILLAS 14,55 · GUACARA 6,08 · I.P.S.F.A 3,57 ·
    // MORA 2,96 · SANTA RITA 2,53 · EL CASTAÑO 4,85 = 10 fuera.
    expect(r.cumplen).toBe(6)
    // 6 de 16 = 37,5: el punto se prorratea en vez de quedarse en 0.
    expect(r.porcentaje).toBe(37.5)
    expect(r.resumen).toContain('6 por debajo de 2 %')
  })

  it('una respuesta limpia da 100', () => {
    const r = ausentismoDeLaApi([
      { branch_name: 'A', absence_index: 0.5 },
      { branch_name: 'B', absence_index: 1.99 }
    ])
    expect(r).toMatchObject({ porcentaje: 100, total: 2, cumplen: 2 })
  })

  it('si la API no devuelve la lista, no inventa un número', () => {
    expect(ausentismoDeLaApi({ error: 'x' }).porcentaje).toBeNull()
  })
})

describe('toleranciaDe · la tolerancia editable de Rotación y Ausentismo', () => {
  it('lee la del config y si no trae, la de la semilla (5 % y 2 %)', () => {
    expect(toleranciaDe('rotacion_personal', null)).toBe(5)
    expect(toleranciaDe('ausentismo', null)).toBe(2)
    expect(toleranciaDe('rotacion_personal', { tolerancia: 3.5 })).toBe(3.5)
    expect(toleranciaDe('ausentismo', { tolerancia: 1.25 })).toBe(1.25)
    // Una tolerancia rota (texto, negativa o fuera de rango) no deja al
    // punto sin umbral: manda la de la semilla.
    expect(toleranciaDe('rotacion_personal', { tolerancia: 'x' })).toBe(5)
    expect(toleranciaDe('rotacion_personal', { tolerancia: -1 })).toBe(5)
    expect(toleranciaDe('ausentismo', { tolerancia: 150 })).toBe(2)
    // Los demás puntos no tienen tolerancia: `null`.
    expect(toleranciaDe('permisos_vigencia', { tolerancia: 3 })).toBeNull()
    expect(toleranciaDe('cobertura_plantilla', null)).toBeNull()
    // EVALUACIÓN EN SUCURSAL: no trae semilla, sólo la que se le cargue
    // (es el mínimo desde el que prorratea en la cara «Por sucursal»).
    expect(toleranciaDe('evaluacion_sucursal', { tolerancia: 65 })).toBe(65)
    expect(toleranciaDe('evaluacion_sucursal', null)).toBeNull()
    expect(toleranciaDe('evaluacion_sucursal', { tolerancia: 'x' })).toBeNull()
  })

  it('rotación con tolerancia 3,5 %: 3,4 pasa y 3,6 no (con la de 5 % pasan las dos)', () => {
    const datos = {
      params: { month: '11', year: '2026' },
      result: [
        { branch_name: 'A', rotation: 3.4 },
        { branch_name: 'B', rotation: 3.6 }
      ]
    }
    const r = rotacionDeLaApi(datos, toleranciaDe('rotacion_personal', { tolerancia: 3.5 }))
    // 1 de 2 = 50: la tolerancia sigue decidiendo QUÉ sucursal pasa, y el
    // punto declara la proporción de las que pasan.
    expect(r).toMatchObject({ total: 2, cumplen: 1, porcentaje: 50 })
    expect(r.resumen).toContain('1 por debajo de 3.5 %')
    expect(rotacionDeLaApi(datos).porcentaje).toBe(100)
  })

  it('ausentismo con tolerancia 3 %: 2,5 pasa (con la de 2 % no)', () => {
    const datos = [
      { branch_name: 'A', absence_index: 1.5 },
      { branch_name: 'B', absence_index: 2.5 }
    ]
    expect(ausentismoDeLaApi(datos, 3)).toMatchObject({ total: 2, cumplen: 2, porcentaje: 100 })
    expect(ausentismoDeLaApi(datos).cumplen).toBe(1)
  })
})

describe('plantillaDeLaApi · la PROPORCIÓN de sucursales en cobertura', () => {
  it('con las 16 del archivo llegan 12: el % es 75, no un 100 binario', () => {
    const r = plantillaDeLaApi(COBERTURA_API)
    expect(r.total).toBe(16)
    // Las que están EN 95 o más: las 4 abajo (94, 90, 94, 94) no cuentan.
    expect(r.cumplen).toBe(12)
    expect(r.porcentaje).toBe(75)
    expect(r.resumen).toContain('12 en 95 % o más')
    expect(r.resumen).toContain('75 %')
  })

  it('14 de 16 = 87,5: el número con el que se prorratea el peso del punto', () => {
    const filas = Array.from({ length: 16 }, (_, i) => ({
      branch_name: `S${i}`,
      coverage: i < 14 ? 95 : 80
    }))
    expect(plantillaDeLaApi(filas)).toMatchObject({ total: 16, cumplen: 14, porcentaje: 87.5 })
    expect(plantillaDeLaApi(filas).resumen).toContain('87.5 %')
  })

  it('una sucursal menos BAJA el % en vez de tumbar el punto a cero', () => {
    // Antes 11 de 16 (68,75 %) daba 0 y perdía el punto entero: ahora es el
    // número que se prorratea — y el mínimo para aprobar lo pone el
    // OBJETIVO del indicador, no éste.
    const filas = Array.from({ length: 16 }, (_, i) => ({
      branch_name: `S${i}`,
      coverage: i < 11 ? 95 : 80
    }))
    expect(plantillaDeLaApi(filas)).toMatchObject({ total: 16, cumplen: 11, porcentaje: 68.75 })
    expect(plantillaDeLaApi(filas).resumen).toContain('68.75 %')
  })

  it('redondea a dos decimales', () => {
    // 2 de 3 = 66,666… → 66,67.
    const filas = [
      { branch_name: 'A', coverage: 95 },
      { branch_name: 'B', coverage: 95 },
      { branch_name: 'C', coverage: 50 }
    ]
    expect(plantillaDeLaApi(filas).porcentaje).toBe(66.67)
  })

  it('si la API no devuelve la lista, no inventa un número', () => {
    expect(plantillaDeLaApi(undefined).porcentaje).toBeNull()
    expect(plantillaDeLaApi([]).porcentaje).toBeNull()
  })
})

describe('presupuestoDelCsv · sólo el área de RRHH', () => {
  it('con el archivo real sólo evalúa RRHH, que está dentro de su presupuesto', () => {
    const r = presupuestoDelCsv(PRESUPUESTO)
    // De las 8 áreas del archivo sólo cuenta RRHH: presupuesto 1.272.272,21
    // contra gasto 915.967,56 y pagado 941.101,12 → dentro.
    expect(r.total).toBe(1)
    expect(r.cumplen).toBe(1)
    expect(r.porcentaje).toBe(100)
    expect(r.resumen).toContain('el área de RRHH')
    // Las demás áreas no aparecen ni en el desglose ni en el resumen.
    expect(r.filas.map((f) => f.nombre)).toEqual(['RRHH'])
    expect(r.resumen).not.toContain('ADMINSTRACION')
    expect(r.resumen).not.toContain('COMPRAS')
  })

  it('el PAGADO también tiene que entrar: gasto bien pero pagado mal no pasa', () => {
    const csv = `"AREA";"PRESUPUESTO";"GASTO";"PAGADO"
"RRHH";"100,00 $";"50,00 $";"150,00 $"
"MERCADEO";"100,00 $";"50,00 $";"50,00 $"`
    const r = presupuestoDelCsv(csv)
    // MERCADEO queda fuera: sólo RRHH se evalúa (y se pasa en pagado).
    expect(r.total).toBe(1)
    expect(r.cumplen).toBe(0)
    expect(r.porcentaje).toBe(0)
    expect(r.resumen).toContain('RRHH se pasa')
  })

  it('todas dentro del presupuesto da 100 (y acepta variantes del área)', () => {
    const csv = `"AREA";"PRESUPUESTO";"GASTO";"PAGADO"
"RRHH";"100,00 $";"50,00 $";"50,00 $"
"RECURSOS HUMANOS";"100,00 $";"99,00 $";"1,00 $"`
    expect(presupuestoDelCsv(csv)).toMatchObject({ porcentaje: 100, total: 2, cumplen: 2 })
  })

  it('si el archivo no trae RRHH, no inventa un número', () => {
    const csv = `"AREA";"PRESUPUESTO";"GASTO";"PAGADO"
"COMPRAS";"100,00 $";"50,00 $";"50,00 $"`
    expect(presupuestoDelCsv(csv).porcentaje).toBeNull()
    expect(presupuestoDelCsv(csv).resumen).toContain('no trae el área de RRHH')
  })

  it('sin las columnas que hace falta no inventa un número', () => {
    expect(presupuestoDelCsv('"OTRA";"X"\n"1";"2"').porcentaje).toBeNull()
    expect(presupuestoDelCsv('sólo una línea').porcentaje).toBeNull()
  })
})

describe('permisosDeLaApi · ninguno vencido', () => {
  it('con un vencido en la lista el punto es 0', () => {
    const r = permisosDeLaApi([
      { branch_name: 'BARQUISIMETO', status_name: 'Vencido' },
      { branch_name: 'EUROMAXX (VILLAS)', status_name: 'Vigente' },
      { branch_name: 'CÍRCULO MILITAR', status_name: 'Vigente' }
    ])
    expect(r).toMatchObject({ porcentaje: 0, total: 3, cumplen: 2 })
    expect(r.resumen).toContain('1 vencidos')
  })

  it('el renglón dice SUCURSAL · TIPO · CATEGORÍA · ESTADO', () => {
    // El nombre del desglose identifica el permiso COMPLETO: sin tipo y
    // categoría, «BARQUISIMETO · Vencido» no dice qué permiso venció.
    const r = permisosDeLaApi([
      {
        branch_name: 'BARQUISIMETO',
        type_name: 'Permiso Sanitario',
        category_name: 'INSOPESCA',
        status_name: 'Vencido'
      }
    ])
    expect(r.filas[0].nombre).toBe('BARQUISIMETO · Permiso Sanitario · INSOPESCA · Vencido')
    // Un campo vacío no deja separadores colgando.
    const s = permisosDeLaApi([{ branch_name: 'A', status_name: 'Vigente' }])
    expect(s.filas[0].nombre).toBe('A · Vigente')
  })

  it('«Inhabilitado» NO es vencido: sólo el vencido hunde el punto', () => {
    const r = permisosDeLaApi([
      { branch_name: 'A', status_name: 'Vigente' },
      { branch_name: 'B', status_name: 'Inhabilitado' },
      { branch_name: 'C', status_name: 'Vencido' }
    ])
    expect(r.cumplen).toBe(2)
    expect(r.porcentaje).toBe(0)
  })

  it('ninguno vencido da 100', () => {
    const r = permisosDeLaApi([
      { branch_name: 'A', status_name: 'Vigente' },
      { branch_name: 'B', status_name: 'Inhabilitado' }
    ])
    expect(r).toMatchObject({ porcentaje: 100, total: 2, cumplen: 2 })
    expect(r.resumen).toContain('ninguno vencido')
  })

  it('si la API no devuelve una lista, no inventa un número', () => {
    expect(permisosDeLaApi({ message: 'Es necesario iniciar sesión' }).porcentaje).toBeNull()
    expect(permisosDeLaApi(null).porcentaje).toBeNull()
    expect(permisosDeLaApi([]).porcentaje).toBeNull()
  })
})

describe('permisosDeLaApi · la tolerancia del objetivo (o la banda)', () => {
  /** `n` permisos: los primeros `vencidos` vencidos, el resto vigentes. */
  const lista = (n: number, vencidos: number) =>
    Array.from({ length: n }, (_, i) => ({
      branch_name: `SUCURSAL ${i + 1}`,
      status_name: i < vencidos ? 'Vencido' : 'Vigente'
    }))

  it('con 126 permisos y objetivo 95 %, 119 vigentes bastan (el mínimo redondea hacia abajo)', () => {
    const umbral = { objetivo: 95, banda_min: null, banda_max: null }
    // 126 × 95 % = 119,7 → 119 completos bastan: 7 vencidos aprueban.
    const r = permisosDeLaApi(lista(126, 7), umbral)
    expect(r).toMatchObject({ porcentaje: 100, total: 126, cumplen: 119 })
    expect(r.resumen).toContain('7 vencidos (119 vigentes, mínimo 119)')
    // Uno más vencido (118 vigentes) queda corto: 0 %.
    const s = permisosDeLaApi(lista(126, 8), umbral)
    expect(s).toMatchObject({ porcentaje: 0, total: 126, cumplen: 118 })
    expect(s.resumen).toContain('mínimo 119')
  })

  it('el objetivo 100 % (el de la semilla) sigue exigiendo ninguno vencido', () => {
    const umbral = { objetivo: 100, banda_min: null, banda_max: null }
    expect(permisosDeLaApi(lista(10, 1), umbral).porcentaje).toBe(0)
    expect(permisosDeLaApi(lista(10, 0), umbral).porcentaje).toBe(100)
  })

  it('sin umbral (catálogo sin cargar) también se exige el 100 %: nada cambia por accidente', () => {
    expect(permisosDeLaApi(lista(10, 1)).porcentaje).toBe(0)
  })

  it('la BANDA aporta el mínimo si tiene sus dos extremos', () => {
    // Banda 90–100: bastan 90 vigentes aunque el objetivo diga 100.
    const conBanda = { objetivo: 100, banda_min: 90, banda_max: 100 }
    expect(permisosDeLaApi(lista(100, 10), conBanda).porcentaje).toBe(100)
    expect(permisosDeLaApi(lista(100, 11), conBanda).porcentaje).toBe(0)
    // Un extremo sólo no es banda (igual que `alcanzaElPunto`): manda el
    // objetivo, que sigue en 100.
    const unExtremo = { objetivo: 100, banda_min: 90, banda_max: null }
    expect(permisosDeLaApi(lista(100, 1), unExtremo).porcentaje).toBe(0)
  })
})
