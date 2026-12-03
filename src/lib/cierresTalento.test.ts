import { describe, expect, it } from 'vitest'
import {
  ausentismoDelExcel,
  coberturaDelExcel,
  numeroTH,
  permisosDeLaApi,
  presupuestoDelCsv,
  rotacionDelExcel
} from './cierresTalento'

/**
 * LOS CUATRO PUNTOS IMPORTADOS DE TALENTO HUMANO
 * ----------------------------------------------
 * Los datos de abajo son los DE VERDAD de los archivos que se importan
 * (rotacion.xlsx, ausentismo.xlsx, COBERTURA DE PLANTILLA.xlsx y el CSV
 * de AppSheet), pegados tal cual: si un parser se rompe, estos tests lo
 * dicen con el número real y no con un fixture inventado.
 */

/** `rotacion.xlsx`: encabezado doble (ag-grid) con DOS meses lado a lado. */
const ROTACION: unknown[][] = [
  ['Sucursal', 'Mes anterior (Octubre 2026)', null, null, null, 'Mes solicitado (Noviembre 2026)', null, null, null],
  ['Nombre', 'Activo Inicio', 'Activo Final', 'Egresados', 'Rotación', 'Activo Inicio', 'Activo Final', 'Egresados', 'Rotación'],
  ['BARQUISIMETO', 56, 54, 6, 10.91, 52, 55, 4, 7.48],
  ['CENTRAL', 264, 274, 17, 6.32, 272, 296, 9, 3.17],
  ['CÍRCULO MILITAR', 151, 160, 12, 7.72, 159, 162, 17, 10.59],
  ['EL BOSQUE', 200, 204, 12, 5.94, 202, 206, 8, 3.92],
  ['EL CASTAÑO', 85, 92, 2, 2.26, 88, 89, 7, 7.91],
  ['EUROMAXX (SAN DIEGO)', 195, 190, 9, 4.68, 182, 190, 7, 3.76],
  ['EUROMAXX (VILLAS)', 62, 66, 3, 4.69, 64, 66, 3, 4.62],
  ['GUACARA', 153, 168, 10, 6.23, 162, 182, 10, 5.81],
  ['I.P.S.F.A', 109, 111, 6, 5.45, 111, 110, 8, 7.24],
  ['LA VICTORIA', 98, 100, 8, 8.08, 96, 97, 3, 3.11],
  ['LAS ACACIAS', 73, 77, 2, 2.67, 75, 78, 0, 0],
  ['MORA', 65, 69, 5, 7.46, 65, 67, 3, 4.55],
  ['NAGUANAGUA', 152, 157, 10, 6.47, 151, 160, 9, 5.79],
  ['SAN JUAN', 111, 110, 7, 6.33, 111, 112, 10, 8.97],
  ['SANTA RITA', 90, 94, 6, 6.52, 96, 95, 6, 6.28],
  ['TUCACAS', 95, 95, 12, 12.63, 93, 103, 4, 4.08]
]

/** `ausentismo.xlsx`: una sola fila de encabezado. */
const AUSENTISMO: unknown[][] = [
  ['Sucursal', 'Empleados', 'Horas laborables', 'Horas no laboradas', 'Ausentismo', 'Ausencias Justificadas', 'Ausencias Injustificadas'],
  ['CENTRAL', 284, 49984, 2442, 4.89, 4.27, 0.61],
  ['CÍRCULO MILITAR', 161, 28336, 648, 2.29, 2.15, 0.14],
  ['LAS ACACIAS', 77, 13552, 347, 2.56, 2.48, 0.08],
  ['EUROMAXX (SAN DIEGO)', 186, 32736, 1023, 3.13, 2.76, 0.36],
  ['EUROMAXX (VILLAS)', 65, 11440, 1665, 14.55, 14.16, 0.4],
  ['SAN JUAN', 111, 19536, 300, 1.54, 1.06, 0.47],
  ['EL BOSQUE', 204, 35904, 319, 0.89, 0.71, 0.18],
  ['GUACARA', 172, 30272, 1842, 6.08, 5.48, 0.6],
  ['BARQUISIMETO', 53, 9328, 10, 0.11, 0, 0.11],
  ['I.P.S.F.A', 111, 19536, 697, 3.57, 1.84, 1.72],
  ['MORA', 66, 11616, 344, 2.96, 2.89, 0.07],
  ['LA VICTORIA', 97, 17072, 148, 0.87, 0.75, 0.12],
  ['NAGUANAGUA', 156, 27456, 56, 0.2, 0.06, 0.15],
  ['SANTA RITA', 95, 16720, 423, 2.53, 1.14, 1.39],
  ['TUCACAS', 98, 17248, 14, 0.08, 0, 0.08],
  ['EL CASTAÑO', 89, 15664, 759, 4.85, 4.65, 0.2]
]

/** `COBERTURA DE PLANTILLA.xlsx`. */
const COBERTURA: unknown[][] = [
  ['Sucursal', 'Personal aprobado', 'Personal actual', 'Vacantes', 'Congelados', 'Cobertura (%)'],
  ['CENTRAL', 310, 296, 14, 6, 95],
  ['BARQUISIMETO', 56, 55, 1, 4, 98],
  ['CÍRCULO MILITAR', 168, 162, 6, 5, 96],
  ['EL BOSQUE', 217, 206, 11, 2, 94],
  ['EL CASTAÑO', 92, 89, 3, 3, 96],
  ['EUROMAXX (SAN DIEGO)', 210, 190, 20, 7, 90],
  ['EUROMAXX (VILLAS)', 67, 66, 1, 1, 98],
  ['GUACARA', 191, 182, 9, 7, 95],
  ['I.P.S.F.A', 115, 110, 5, 2, 95],
  ['LA VICTORIA', 101, 97, 4, 1, 96],
  ['LAS ACACIAS', 81, 78, 3, 3, 96],
  ['MORA', 68, 67, 1, 4, 98],
  ['NAGUANAGUA', 170, 160, 10, 5, 94],
  ['SAN JUAN', 119, 112, 7, 1, 94],
  ['SANTA RITA', 98, 94, 4, 2, 95],
  ['TUCACAS', 108, 103, 5, 5, 95]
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

describe('rotacionDelExcel · todas por debajo de 5 %', () => {
  it('toma la ÚLTIMA columna «Rotación» (la del mes solicitado), no la del anterior', () => {
    // Octubre tenía BARQUISIMETO en 10,91 y LA VICTORIA en 8,08; con la
    // columna equivocada el conteo saldría distinto.
    const r = rotacionDelExcel(ROTACION)
    expect(r.total).toBe(16)
    // En Noviembre llegan o pasan de 5: BARQUISIMETO 7,48 · CÍRCULO 10,59 ·
    // EL CASTAÑO 7,91 · GUACARA 5,81 · I.P.S.F.A 7,24 · NAGUANAGUA 5,79 ·
    // SAN JUAN 8,97 · SANTA RITA 6,28 = 8. Las otras 8 quedan por debajo.
    expect(r.cumplen).toBe(8)
    expect(r.porcentaje).toBe(0)
    expect(r.resumen).toContain('8 llegan o pasan de 5 %')
  })

  it('una planilla donde TODAS pasan el umbral da 100', () => {
    const r = rotacionDelExcel([
      ROTACION[0],
      ROTACION[1],
      ['A', 1, 1, 0, 9, 1, 1, 0, 1],
      ['B', 1, 1, 0, 9, 1, 1, 0, 2.5]
    ])
    expect(r).toMatchObject({ porcentaje: 100, total: 2, cumplen: 2 })
    expect(r.resumen).toContain('todas por debajo de 5 %')
  })

  it('sin la columna «Rotación» no inventa un número', () => {
    const r = rotacionDelExcel([['Sucursal'], ['A', 1]])
    expect(r.porcentaje).toBeNull()
    expect(r.resumen).toContain('no trae la columna')
  })
})

describe('ausentismoDelExcel · todas por debajo de 3 %', () => {
  it('cuenta las sucursales que llegan o pasan de 3 %', () => {
    const r = ausentismoDelExcel(AUSENTISMO)
    expect(r.total).toBe(16)
    // CENTRAL 4,89 · EUROMAXX SD 3,13 · EUROMAXX VILLAS 14,55 ·
    // GUACARA 6,08 · I.P.S.F.A 3,57 · EL CASTAÑO 4,85 = 6 fuera.
    expect(r.cumplen).toBe(10)
    expect(r.porcentaje).toBe(0)
    expect(r.resumen).toContain('6 llegan o pasan de 3 %')
  })

  it('una planilla limpia da 100', () => {
    const r = ausentismoDelExcel([
      AUSENTISMO[0],
      ['A', 1, 1, 1, 0.5],
      ['B', 1, 1, 1, 2.99]
    ])
    expect(r).toMatchObject({ porcentaje: 100, total: 2, cumplen: 2 })
  })
})

describe('coberturaDelExcel · más del 70 % de las sucursales en 95 % o más', () => {
  it('con las 16 del archivo hacen falta 12 y hay exactamente 12', () => {
    const r = coberturaDelExcel(COBERTURA)
    expect(r.total).toBe(16)
    // Las que están EN 95 o más: las 4 abajo (94, 90, 94, 94) no cuentan.
    expect(r.cumplen).toBe(12)
    // 12/16 = 75 % > 70 % → pasa. Para «más del 70 %» de 16 hacen
    // falta 12 (11,2 redondeado hacia arriba).
    expect(r.porcentaje).toBe(100)
    expect(r.resumen).toContain('hacían falta 12')
  })

  it('con 11 de 16 (68,75 %) NO pasa: hay que superar el 70 %', () => {
    const filas: unknown[][] = [COBERTURA[0]]
    for (let i = 0; i < 16; i++) filas.push([`S${i}`, 100, i < 11 ? 95 : 80, 0, 0, i < 11 ? 95 : 80])
    const r = coberturaDelExcel(filas)
    expect(r).toMatchObject({ total: 16, cumplen: 11, porcentaje: 0 })
    expect(r.resumen).toContain('sólo 11')
  })

  it('con exactamente el 70 % (11,2 de 16 no es posible) — el corte es estricto', () => {
    // 70 % exacto NO es «más del 70 %»: con 10 de 15 (66,7) no pasa y
    // con 11 de 15 (73,3) sí.
    const filas: unknown[][] = [COBERTURA[0]]
    for (let i = 0; i < 15; i++) filas.push([`S${i}`, 100, i < 10 ? 95 : 80, 0, 0, i < 10 ? 95 : 80])
    expect(coberturaDelExcel(filas).porcentaje).toBe(0)
    const filas2: unknown[][] = [COBERTURA[0]]
    for (let i = 0; i < 15; i++) filas2.push([`S${i}`, 100, i < 11 ? 95 : 80, 0, 0, i < 11 ? 95 : 80])
    expect(coberturaDelExcel(filas2).porcentaje).toBe(100)
  })
})

describe('presupuestoDelCsv · cada área dentro de su presupuesto', () => {
  it('con el archivo real falla: COMPRAS y SISTEMAS se pasan en gasto', () => {
    const r = presupuestoDelCsv(PRESUPUESTO)
    expect(r.total).toBe(8)
    // IMPUESTOS, SERVICIOS GENERALES y RRHH cumplen; SEGURIDAD también
    // (gasto 72,19 y pagado 148,49 contra 32.786,60).
    expect(r.cumplen).toBe(4)
    expect(r.porcentaje).toBe(0)
    expect(r.resumen).toContain('ADMINSTRACION')
    expect(r.resumen).toContain('COMPRAS')
    expect(r.resumen).toContain('SISTEMAS')
  })

  it('el PAGADO también tiene que entrar: gasto bien pero pagado mal no pasa', () => {
    const csv = `"AREA";"PRESUPUESTO";"GASTO";"PAGADO"
"A";"100,00 $";"50,00 $";"150,00 $"
"B";"100,00 $";"50,00 $";"50,00 $"`
    const r = presupuestoDelCsv(csv)
    expect(r.total).toBe(2)
    expect(r.cumplen).toBe(1)
    expect(r.porcentaje).toBe(0)
    expect(r.resumen).toContain('A se pasan')
  })

  it('todas dentro del presupuesto da 100', () => {
    const csv = `"AREA";"PRESUPUESTO";"GASTO";"PAGADO"
"A";"100,00 $";"50,00 $";"50,00 $"
"B";"100,00 $";"99,00 $";"1,00 $"`
    expect(presupuestoDelCsv(csv)).toMatchObject({ porcentaje: 100, total: 2, cumplen: 2 })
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
