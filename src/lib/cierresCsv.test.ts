import { describe, expect, it } from 'vitest'
import {
  devoluciones25DelCsv,
  finDePeriodo,
  rotacionDelCsv,
  saldosNegativosDelCsv,
  textoDeCsv,
  transferenciasAbiertasDelCsv
} from './cierresCsv'

/**
 * El CSV de «Saldos negativos»: el reporte real del sistema de inventario
 * (`;` como separador, coma decimal) y la regla BINARIA del punto —100 % si
 * ningún negativo tiene la última recepción de hace más de 3 días, 0 % si
 * hay al menos uno—, con los sin fecha fuera del cálculo.
 */

/** Lunes 1/12/2026: el corte de 3 días es 2026-11-28. */
const HOY = '2026-12-01'

/** La cabecera del reporte, abreviada a las columnas que se leen. */
const CABECERA =
  'Localización;Proveedor;Artículo;Descripción;Estatus;Empaque;Cantidad en Mano;Inventario Neto;Cant. Tránsito;Cant. Reservada;Cant. Dev.;Cant. no Disponible;Cant. Recibida;Ult. Cant. Recibida;Departamento'

/** Una fila en la posición exacta de la cabecera: cantidad en la 7ª, fecha en la 14ª. */
function fila(cantidad: string, fecha: string, localizacion = '001 Supermercados Luxor C.A. (Acacias)'): string {
  const c = new Array<string>(15).fill('0')
  c[0] = localizacion
  c[3] = 'Cuello De Pollo El Kg'
  c[4] = 'A'
  c[5] = '1'
  c[6] = cantidad
  c[13] = fecha
  c[14] = 'CARNICERIA'
  return c.join(';')
}

function csv(...filas: string[]): string {
  return [CABECERA, ...filas].join('\n')
}

describe('saldosNegativosDelCsv', () => {
  const ACACIAS = '001 Supermercados Luxor C.A. (Acacias)'

  it('todo procesado a tiempo → 100 %', () => {
    const r = saldosNegativosDelCsv(csv(fila('-2349,407', '28/11/2026'), fila('-1334', '1/12/2026')), HOY)
    expect(r).toEqual({
      negativos: 2,
      conFecha: 2,
      sinFecha: 0,
      rezagados: 0,
      porcentaje: 100,
      localizaciones: [{ localizacion: ACACIAS, skus: 2, unidades: 3683.41, conFecha: 2, sinFecha: 0, rezagados: 0 }]
    })
  })

  it('al menos uno con MÁS de 3 días → 0 % (el punto es binario)', () => {
    // 27/11 son 4 días antes del corte: rezagado, aunque el otro esté bien.
    const r = saldosNegativosDelCsv(csv(fila('-108', '27/11/2026'), fila('-72', '1/12/2026')), HOY)
    expect(r.rezagados).toBe(1)
    expect(r.porcentaje).toBe(0)
  })

  it('el día exacto del corte todavía cuenta como a tiempo', () => {
    // «Más de 3 días»: el 28/11 con hoy 01/12 son exactamente 3 → no es más.
    const r = saldosNegativosDelCsv(csv(fila('-60', '28/11/2026')), HOY)
    expect(r.rezagados).toBe(0)
    expect(r.porcentaje).toBe(100)
  })

  it('los sin fecha quedan FUERA: no entran ni al total ni a los rezagados', () => {
    const r = saldosNegativosDelCsv(csv(fila('-767,3', ''), fila('-62,4', '1/12/2026')), HOY)
    expect(r).toEqual({
      negativos: 2,
      conFecha: 1,
      sinFecha: 1,
      rezagados: 0,
      porcentaje: 100,
      localizaciones: [{ localizacion: ACACIAS, skus: 2, unidades: 829.7, conFecha: 1, sinFecha: 1, rezagados: 0 }]
    })

    // Y con uno rezagado entre los que sí tienen fecha, el punto es 0.
    const conRezago = saldosNegativosDelCsv(
      csv(fila('-767,3', ''), fila('-62,4', '1/12/2026'), fila('-60', '20/11/2026')),
      HOY
    )
    expect(conRezago).toMatchObject({ conFecha: 2, sinFecha: 1, rezagados: 1, porcentaje: 0 })

    // Una fecha ilegible se trata como sin fecha: no se juzga lo que no se lee.
    const ilegible = saldosNegativosDelCsv(csv(fila('-60', 'ayer')), HOY)
    expect(ilegible).toMatchObject({ conFecha: 0, sinFecha: 1, porcentaje: null })
  })

  it('si nadie trae fecha no hay de dónde calcular → null', () => {
    const r = saldosNegativosDelCsv(csv(fila('-732,4', ''), fila('-154,8', '')), HOY)
    expect(r).toEqual({
      negativos: 2,
      conFecha: 0,
      sinFecha: 2,
      rezagados: 0,
      porcentaje: null,
      localizaciones: [{ localizacion: ACACIAS, skus: 2, unidades: 887.2, conFecha: 0, sinFecha: 2, rezagados: 0 }]
    })
  })

  it('sólo los NEGATIVOS cuentan, y la coma decimal se lee', () => {
    // El positivo no es saldo negativo: se ignora. Y `-2349,407` tiene que
    // leerse como número —si la coma lo dejara en NaN, el negativo no
    // entraría y el resultado sería null en vez de 100.
    const r = saldosNegativosDelCsv(csv(fila('120', '1/12/2026'), fila('-2349,407', '1/12/2026')), HOY)
    expect(r.negativos).toBe(1)
    expect(r.porcentaje).toBe(100)
  })

  it('lee el reporte REAL tal cual sale del sistema', () => {
    const texto = [
      'Localización;Proveedor;Artículo;Descripción;Estatus;Empaque;Cantidad en Mano;Inventario Neto;Cant. Tránsito;Cant. Reservada;Cant. Dev.;Cant. no Disponible;Cant. Recibida;Ult. Cant. Recibida;Departamento;Categoría;Subcategoría;Ult. Cant. Vendida;Fecha Últ. venta;Fecha Últ. Despacho;Costo Unitario;Costo Promedio;Costo Total;Costo Bruto;IVA;Ubicación;PVP con IVA;Precio Sin Iva;Tasa;Consignación',
      '001 Supermercados Luxor C.A. (Acacias);Supermercados Luxor C.A;100020542;Cuello De Pollo El Kg;A;1;-2349,407;0;0;0;0;0;0;8/12/2025;CARNICERIA;CARNES BLANCAS/POLLO;N/A;4,57;1/12/2026;;0,9;0,9;-2114,4663;0,9;0;;1,2;1,2;930;No',
      '001 Supermercados Luxor C.A. (Acacias);SUPERMERCADOS LUXOR, C.A.;100043209;Huesos Res Desperdicio;A;1;-767,3;0;0;0;0;0;;;CARNICERIA;DESECHOS CARNICOS;HUESOS;357,7;1/12/2026;;0,18;0;0;0,18;0;;0,2;0,2;930;No'
    ].join('\n')
    const r = saldosNegativosDelCsv(texto, HOY)
    // 8/12/2025 está lejísimos del corte → rezagado; el segundo no tiene
    // fecha → fuera del cálculo. Con al menos uno rezagado, el punto es 0.
    expect(r).toEqual({
      negativos: 2,
      conFecha: 1,
      sinFecha: 1,
      rezagados: 1,
      porcentaje: 0,
      localizaciones: [
        { localizacion: '001 Supermercados Luxor C.A. (Acacias)', skus: 2, unidades: 3116.71, conFecha: 1, sinFecha: 1, rezagados: 1 }
      ]
    })
  })

  it('desglosa por localización la cantidad de SKU y las unidades en negativo', () => {
    const norte = '002 Supermercados Luxor C.A. (Norte)'
    const r = saldosNegativosDelCsv(
      csv(
        fila('-10,5', '1/12/2026', ACACIAS), // con fecha
        fila('-20', '', ACACIAS), // SIN fecha: igual cuenta en el desglose
        fila('-300', '1/12/2026', norte),
        fila('50', '1/12/2026', norte) // positivo: ni es negativo ni suma SKU
      ),
      HOY
    )
    expect(r.negativos).toBe(3)
    // De la que MÁS unidades debe a la que menos, con sus conteos por
    // localización (los que el desplegable pinta).
    expect(r.localizaciones).toEqual([
      { localizacion: norte, skus: 1, unidades: 300, conFecha: 1, sinFecha: 0, rezagados: 0 },
      { localizacion: ACACIAS, skus: 2, unidades: 30.5, conFecha: 1, sinFecha: 1, rezagados: 0 }
    ])
  })

  it('si el archivo no es el esperado, falla con mensaje claro', () => {
    expect(() => saldosNegativosDelCsv('', HOY)).toThrow(/vacío/)
    expect(() => saldosNegativosDelCsv('Artículo;Descripción\n1;Pollo', HOY)).toThrow(
      /no tiene la columna «Cantidad en Mano»/
    )
    expect(() =>
      saldosNegativosDelCsv('Localización;Cantidad en Mano\n001;-10', HOY)
    ).toThrow(/no tiene la columna «Ult. Cant. Recibida»/)
  })
})

describe('rotacionDelCsv', () => {
  /** La cabecera REAL del reporte (30 columnas, el mismo de Saldos). */
  const CABECERA =
    'Localización;Proveedor;Artículo;Descripción;Estatus;Empaque;Cantidad en Mano;Inventario Neto;Cant. Tránsito;Cant. Reservada;Cant. Dev.;Cant. no Disponible;Cant. Recibida;Ult. Cant. Recibida;Departamento;Categoría;Subcategoría;Ult. Cant. Vendida;Fecha últ. venta;Fecha últ. Despacho;Costo Unitario;Costo Promedio;Costo Total;Costo Bruto;IVA;Ubicación;PVP con IVA;Precio Sin Iva;Tasa;Consignación'
  /** El corte de Noviembre 2026. */
  const CORTE = '2026-11-30'
  const ACACIAS = '001 Supermercados Luxor C.A. (Acacias)'
  const NAGUANAGUA = '017 Supermercados Luxor C.A. (Naguanagua)'
  const CD = '893 Centro de Distribución Supermercados Luxor'

  /** Una fila completa: stock en la 7ª columna y la recepción en la 14ª. */
  function fila(stock: string, recepcion: string, localizacion = ACACIAS): string {
    const c = new Array<string>(30).fill('0')
    c[0] = localizacion
    c[6] = stock
    c[13] = recepcion
    c[14] = 'IMPORTADOS'
    return c.join(';')
  }

  it('SÓLO cuenta con stock y falla si la recepción pasa del tope', () => {
    const texto = [
      CABECERA,
      fila('10', '01/11/2026'), // 29 días: cumple
      fila('5', '30/10/2026'), // 31 días: NO cumple
      fila('0', '01/01/2020'), // sin stock: no se mira (aunque la fecha sea vieja)
      fila('3', '') // sin fecha: cuenta como fuera de tope (migración)
    ].join('\n')
    const r = rotacionDelCsv(texto, CORTE)
    expect(r).toEqual({
      filas: 4,
      conStock: 3,
      conFecha: 2,
      sinFecha: 1,
      // La de 31 días Y la que no trae fecha.
      vencidos: 2,
      porcentaje: 0,
      localizaciones: [{ localizacion: ACACIAS, conStock: 3, conFecha: 2, sinFecha: 1, vencidos: 2 }]
    })
  })

  it('30 días exactos CUMPLE: el tope no se sale (es > 30, no >=)', () => {
    // 31/10/2026 → 30/11/2026 = 30 días.
    const r = rotacionDelCsv([CABECERA, fila('10', '31/10/2026')].join('\n'), CORTE)
    expect(r).toMatchObject({ conFecha: 1, vencidos: 0, porcentaje: 100 })
  })

  it('el Centro de Distribución tiene TOPE DE 90, no 30', () => {
    // Los MISMOS 90 días en dos localizaciones: en el CD cumple, en una
    // sucursal no — el tope depende de dónde está el stock.
    const texto = [
      CABECERA,
      fila('10', '01/09/2026', CD), // 90 días en el CD: cumple
      fila('6', '01/09/2026', ACACIAS) // 90 días en Acacias: no cumple
    ].join('\n')
    const r = rotacionDelCsv(texto, CORTE)
    expect(r).toMatchObject({ conStock: 2, conFecha: 2, vencidos: 1, porcentaje: 0 })
    expect(r.localizaciones).toEqual([
      // Acacias va primero: es la única que se pasa del tope.
      { localizacion: ACACIAS, conStock: 1, conFecha: 1, sinFecha: 0, vencidos: 1 },
      { localizacion: CD, conStock: 1, conFecha: 1, sinFecha: 0, vencidos: 0 }
    ])
  })

  it('ninguno se pasa del tope → 100 %', () => {
    const texto = [
      CABECERA,
      fila('10', '01/11/2026'),
      fila('2', '15/11/2026', NAGUANAGUA)
    ].join('\n')
    const r = rotacionDelCsv(texto, CORTE)
    expect(r).toMatchObject({ conStock: 2, conFecha: 2, vencidos: 0, porcentaje: 100 })
    expect(r.localizaciones).toHaveLength(2)
  })

  it('sin stock no hay de dónde calcular → null; sin fecha sí se juzga', () => {
    // Sin stock no hay nada que mirar: el punto no se declara.
    expect(rotacionDelCsv([CABECERA, fila('0', '01/10/2026')].join('\n'), CORTE).porcentaje).toBeNull()
    expect(rotacionDelCsv(CABECERA, CORTE).porcentaje).toBeNull()
    // Con stock y sin fecha SÍ se juzga: la migración no cargó la recepción
    // y el stock está desde antes — cuenta como fuera de tope.
    expect(rotacionDelCsv([CABECERA, fila('5', '')].join('\n'), CORTE)).toMatchObject({
      conStock: 1,
      conFecha: 0,
      sinFecha: 1,
      vencidos: 1,
      porcentaje: 0
    })
  })

  it('desglosa por localización, de la que más stock fuera de tope tiene', () => {
    const texto = [
      CABECERA,
      fila('10', '30/10/2026', ACACIAS), // 31 días: vencida
      fila('4', '01/11/2026', ACACIAS), // 29 días: cumple
      fila('7', '15/11/2026', NAGUANAGUA) // 15 días: cumple
    ].join('\n')
    const r = rotacionDelCsv(texto, CORTE)
    expect(r.localizaciones).toEqual([
      // Acacias va primero: tiene la única que se pasa del tope.
      { localizacion: ACACIAS, conStock: 2, conFecha: 2, sinFecha: 0, vencidos: 1 },
      { localizacion: NAGUANAGUA, conStock: 1, conFecha: 1, sinFecha: 0, vencidos: 0 }
    ])
  })

  it('si el archivo no es el esperado, falla con mensaje claro', () => {
    expect(() => rotacionDelCsv('', CORTE)).toThrow(/vacío/)
    expect(() => rotacionDelCsv('Localización;Proveedor\nX;Y', CORTE)).toThrow(/no tiene la columna «Cantidad en Mano»/)
    expect(() => rotacionDelCsv('Localización;Cantidad en Mano\nX;1', CORTE)).toThrow(
      /no tiene la columna «Ult. Cant. Recibida»/
    )
  })
})

describe('textoDeCsv y finDePeriodo', () => {
  it('lee UTF-8 y cae a ANSI cuando el archivo no es UTF-8', () => {
    const utf8 = new TextEncoder().encode('Localización;Cantidad')
    expect(textoDeCsv(utf8)).toBe('Localización;Cantidad')

    // «ó» en ANSI es el byte 0xF3, que NO es UTF-8 válido: si se leyera
    // como UTF-8 saldría «Localizaci�n» y la búsqueda por columna fallaría.
    const ansi = new Uint8Array([76, 111, 99, 97, 108, 105, 122, 97, 99, 105, 111, 110]) // «Localizacion» sin tilde
    expect(textoDeCsv(ansi)).toBe('Localizacion')
    const ansiConTilde = new Uint8Array([76, 111, 99, 97, 108, 105, 122, 97, 99, 105, 243, 110])
    expect(textoDeCsv(ansiConTilde)).toBe('Localización')
  })

  it('el corte es el ÚLTIMO DÍA del período', () => {
    expect(finDePeriodo('2026-11')).toBe('2026-11-30')
    expect(finDePeriodo('2026-02')).toBe('2026-02-28')
    expect(finDePeriodo('2028-02')).toBe('2028-02-29') // bisiesto
    expect(() => finDePeriodo('noviembre')).toThrow(/Período inválido/)
  })
})

describe('devoluciones25DelCsv', () => {
  /** La cabecera REAL del reporte (17 columnas). */
  const CABECERA =
    'Fecha:;N° Devolución:;Proveedor;Estatus;Localización;Artículo;Barra;Descripción del Artículo;Unidades por empaque;Cantidad devuelta;Departamento;Categoria;Costo unitario;Costo Total;Fecha De Despacho;Motivo;Observaciones'
  const SAN_DIEGO = '005 Supermercados Luxor, C.A (San Diego)'
  const BARQUISIMETO = '011 Supermercados Luxor, C.A (Barquisimeto)'
  /** El corte de Noviembre 2026. */
  const CORTE = '2026-11-30'

  function fila(fecha: string, numero: string, unidades: string, sucursal = SAN_DIEGO): string {
    const c = new Array<string>(17).fill('')
    c[0] = fecha
    c[1] = numero
    c[2] = 'Proveedor X'
    c[3] = 'Pendiente por Despachar'
    c[4] = sucursal
    c[5] = '100012991'
    c[8] = '8'
    c[9] = unidades
    c[15] = 'Inventario No Disp'
    return c.join(';')
  }

  it('cuenta por DEVOLUCIÓN (el N° agrupa sus renglones) y es binario', () => {
    const texto = [
      CABECERA,
      // El 63853 tiene TRES renglones: es UNA devolución, y el más viejo
      // (01/10) manda para medir la edad.
      fila('01/12/2026', '63853', '3'),
      fila('01/12/2026', '63853', '137'),
      fila('01/10/2026', '63853', '83'),
      // 05/11 con corte 30/11 = exactamente 25 días: A TIEMPO (no es más).
      fila('05/11/2026', '63854', '10', BARQUISIMETO),
      // 04/11 = 26 días: vencida.
      fila('04/11/2026', '63855', '7'),
      // Línea de continuación de un campo multilínea: no es una devolución.
      '002-D59857-F02/11/26-R12652-"'
    ].join('\n')
    const r = devoluciones25DelCsv(texto, CORTE)
    expect(r).toEqual({
      devoluciones: 3,
      aTiempo: 1,
      vencidas: 2,
      unidades: 240,
      porcentaje: 0,
      // De la que MÁS vencidas tiene a la que menos.
      sucursales: [
        { sucursal: SAN_DIEGO, devoluciones: 2, unidades: 230, vencidas: 2, pctATiempo: 0 },
        { sucursal: BARQUISIMETO, devoluciones: 1, unidades: 10, vencidas: 0, pctATiempo: 100 }
      ]
    })
  })

  it('ninguna pasó de 25 días → 100 %', () => {
    const texto = [CABECERA, fila('05/11/2026', '63854', '10', BARQUISIMETO)].join('\n')
    const r = devoluciones25DelCsv(texto, CORTE)
    expect(r.porcentaje).toBe(100)
    expect(r).toMatchObject({ devoluciones: 1, aTiempo: 1, vencidas: 0 })
  })

  it('sin devoluciones (o sólo continuaciones) no inventa un número', () => {
    expect(devoluciones25DelCsv(CABECERA, CORTE)).toEqual({
      devoluciones: 0,
      aTiempo: 0,
      vencidas: 0,
      unidades: 0,
      porcentaje: null,
      sucursales: []
    })
    expect(devoluciones25DelCsv([CABECERA, '002-D59857-F02/11/26-R12652-"'].join('\n'), CORTE).porcentaje).toBeNull()
  })

  it('si el archivo no es el esperado, falla con mensaje claro', () => {
    expect(() => devoluciones25DelCsv('', CORTE)).toThrow(/vacío/)
    expect(() => devoluciones25DelCsv('Proveedor;Estatus\nX;Y', CORTE)).toThrow(
      /no empieza con la columna «Fecha»/
    )
    expect(() =>
      devoluciones25DelCsv('Fecha:;N° Devolución:;Proveedor\n01/12/2026;63853;X', CORTE)
    ).toThrow(/no tiene la columna «Localización»/)
  })
})

describe('transferenciasAbiertasDelCsv', () => {
  /** La cabecera REAL del reporte (24 columnas). */
  const CABECERA =
    'Localizacion Origen;Localizacion Destino;Fecha Solicitud;Fecha Hábíl;Fecha Recepción;Fecha De Envío;N° Recepción;N° Transferencia;Artículo;Descripción del Artículo;Departamento;Categoría;Subcategoría;Unidades por empaque;Cantidad Solicitada;Cantidad empacada;Cantidad Recibida ;Diferencia;Tipo De Operación;Motivo;Costo Unitario;Costo Total;Tasa;Aprobado Por'

  const SAN_JUAN = '002 Supermercado Casa San Juan C.A.'
  const CIRCULO = '009 Supermercado Luxor C.A. (Circulo Militar)'

  /**
   * Una fila completa: la recepción va en la 5ª columna y el N° de
   * transferencia en la 8ª (tal cual el reporte real).
   */
  function fila(recepcion: string, origen = SAN_JUAN, numero = '300038860'): string {
    const c = new Array<string>(24).fill('0')
    c[0] = origen
    c[1] = '003 Supermercados Luxor, C.A. (Sta. Rita)'
    c[2] = '9/11/2026'
    c[3] = '9/11/2026'
    c[4] = recepcion
    c[7] = numero
    c[8] = '100008827'
    return c.join(';')
  }

  it('los renglones del MISMO N° de transferencia cuentan como UNA sola', () => {
    // Tres renglones (tres artículos) de la transferencia 300038860, todos
    // sin fecha: es UNA transferencia abierta, no tres faltas.
    const r = transferenciasAbiertasDelCsv([CABECERA, fila(''), fila(''), fila('')].join('\n'))
    expect(r).toEqual({
      filas: 3,
      transferencias: 1,
      recibidas: 0,
      faltas: 1,
      porcentaje: 0,
      sucursales: [{ sucursal: SAN_JUAN, filas: 3, transferencias: 1, recibidas: 0, faltas: 1 }]
    })
  })

  it('está recibida si ALGÚN renglón trae Fecha Recepción', () => {
    // La fecha se carga una vez por transferencia y no siempre en todos sus
    // renglones: con que uno la traiga, la transferencia llegó.
    const r = transferenciasAbiertasDelCsv([CABECERA, fila(''), fila('9/11/2026'), fila('')].join('\n'))
    expect(r).toEqual({
      filas: 3,
      transferencias: 1,
      recibidas: 1,
      faltas: 0,
      porcentaje: 100,
      sucursales: [{ sucursal: SAN_JUAN, filas: 3, transferencias: 1, recibidas: 1, faltas: 0 }]
    })
  })

  it('ninguna falta → 100 %', () => {
    const texto = [CABECERA, fila('9/11/2026', SAN_JUAN, 'A1'), fila('10/11/2026', SAN_JUAN, 'A2')].join('\n')
    const r = transferenciasAbiertasDelCsv(texto)
    expect(r).toEqual({
      filas: 2,
      transferencias: 2,
      recibidas: 2,
      faltas: 0,
      porcentaje: 100,
      sucursales: [{ sucursal: SAN_JUAN, filas: 2, transferencias: 2, recibidas: 2, faltas: 0 }]
    })
  })

  it('desglosa por Localizacion Origen, de la que más faltas tiene', () => {
    // San Juan: la T1 con DOS renglones (una transferencia) + la T2 → 2
    // transferencias abiertas. Circulo: una recibida.
    const texto = [
      CABECERA,
      fila('', SAN_JUAN, 'T1'),
      fila('', SAN_JUAN, 'T1'),
      fila('', SAN_JUAN, 'T2'),
      fila('9/11/2026', CIRCULO, 'T3')
    ].join('\n')
    const r = transferenciasAbiertasDelCsv(texto)
    expect(r.transferencias).toBe(3)
    expect(r.faltas).toBe(2)
    expect(r.sucursales).toEqual([
      // San Juan tiene más faltas (2) y va primero.
      { sucursal: SAN_JUAN, filas: 3, transferencias: 2, recibidas: 0, faltas: 2 },
      { sucursal: CIRCULO, filas: 1, transferencias: 1, recibidas: 1, faltas: 0 }
    ])
  })

  it('sin filas (o sólo continuaciones) no inventa un número', () => {
    expect(transferenciasAbiertasDelCsv(CABECERA)).toEqual({
      filas: 0,
      transferencias: 0,
      recibidas: 0,
      faltas: 0,
      porcentaje: null,
      sucursales: []
    })
    // Una línea partida (menos columnas que la cabecera) no es una fila.
    expect(transferenciasAbiertasDelCsv([CABECERA, '002;003'].join('\n')).filas).toBe(0)
  })

  it('si el archivo no es el esperado, falla con mensaje claro', () => {
    expect(() => transferenciasAbiertasDelCsv('')).toThrow(/vacío/)
    expect(() => transferenciasAbiertasDelCsv('Localizacion Origen;Destino\nX;Y')).toThrow(
      /no tiene la columna «Fecha Recepción»/
    )
    expect(() => transferenciasAbiertasDelCsv('Fecha Recepción;Destino\n;X')).toThrow(
      /no tiene la columna «Localizacion Origen»/
    )
    // Sin el N° no se pueden agrupar los renglones: se avisa en vez de
    // contar cada renglón como una transferencia distinta.
    expect(() => transferenciasAbiertasDelCsv('Fecha Recepción;Localizacion Origen\n;X')).toThrow(
      /no tiene la columna «N° Transferencia»/
    )
  })
})
