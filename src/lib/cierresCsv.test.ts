import { describe, expect, it } from 'vitest'
import { saldosNegativosDelCsv } from './cierresCsv'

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
