import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devolucionesCentroDelDepartamentoCsv } from './cierresCsv'
import {
  bandasDeConfig,
  comparativaPreciosDelCsv,
  compradoresDeConfig,
  evaluarObjetivos,
  evaluarRentabilidad,
  filasDeObjetivos,
  frecuenciaDespachoDelCsv,
  leerDespachosDelCsv,
  metasDelCsv,
  metasSucursalesDelCsv,
  MINIMO_DESPACHOS,
  ocAbiertasDelMatriz,
  ocNoProgramadasDelMatriz,
  objetivosDeVentas,
  periodoAnterior,
  ponderacionDeConfig,
  rentabilidadDelCsv,
  rentabilidadDeImportadosDelCsv,
  resumenDeCompradores,
  unirDepartamentos,
  ventasDelCsv
} from './cierresCompras'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const sql = fuente('../../supabase/schema.sql')
const pagina = fuente('../pages/Cierres.tsx')

/* --- RENTABILIDAD ---------------------------------------------------------- */

describe('rentabilidadDelCsv', () => {
  const CABECERA = 'Departamento;% Utilidad;Ventas'
  const fila = (d: string, u: string) => `${d};${u};100`

  it('aprueba los departamentos DENTRO de su banda y da el % sobre el total', () => {
    const texto = [
      CABECERA,
      fila('CARNICERIA', '8,5'),
      fila('LACTEOS', '12'),
      fila('HIGIENE', '3') // fuera de banda
    ].join('\n')
    const bandas = {
      CARNICERIA: { min: 5, max: 10 },
      LACTEOS: { min: 10, max: 15 },
      HIGIENE: { min: 6, max: 9 }
    }
    const r = rentabilidadDelCsv(texto, bandas)
    expect(r.departamentos).toBe(3)
    expect(r.evaluables).toBe(3)
    expect(r.cumplen).toBe(2)
    expect(r.porcentaje).toBe(66.67)
    expect(r.filas.map((f) => f.cumple)).toEqual([true, true, false])
  })

  it('SIN BANDA COMPLETA no calcula: el resumen dice cuántos faltan', () => {
    const texto = [CABECERA, fila('CARNICERIA', '8,5'), fila('LACTEOS', '12')].join('\n')
    // Sólo un extremo cargado no es banda.
    const r = rentabilidadDelCsv(texto, { CARNICERIA: { min: 5, max: null } })
    expect(r.porcentaje).toBeNull()
    expect(r.evaluables).toBe(0)
    expect(r.resumen).toContain('Falta definir la banda')
    expect(r.resumen).toContain('2 departamento')
  })

  it('la utilidad que no es número deja el punto sin calcular', () => {
    const texto = [CABECERA, fila('CARNICERIA', 'no-numero')].join('\n')
    const r = rentabilidadDelCsv(texto, { CARNICERIA: { min: 0, max: 100 } })
    expect(r.porcentaje).toBeNull()
    expect(r.filas[0].utilidad).toBeNull()
  })

  it('el límite de la banda es INCLUSIVE en los dos extremos', () => {
    const texto = [CABECERA, fila('A', '5'), fila('B', '10'), fila('C', '4,9')].join('\n')
    const bandas = { A: { min: 5, max: 10 }, B: { min: 5, max: 10 }, C: { min: 5, max: 10 } }
    const r = rentabilidadDelCsv(texto, bandas)
    expect(r.cumplen).toBe(2)
    expect(r.porcentaje).toBe(66.67)
  })

  it('el cruce de bandas tolera mayúsculas y acentos del reporte', () => {
    const texto = [CABECERA, 'Carnicería;7;1'].join('\n')
    const r = rentabilidadDelCsv(texto, { carniceria: { min: 5, max: 10 } })
    expect(r.cumplen).toBe(1)
  })

  it('si el archivo no es el esperado, falla con mensaje claro', () => {
    expect(() => rentabilidadDelCsv('', {})).toThrow(/vacío/)
    expect(() => rentabilidadDelCsv('Utilidad;Ventas\n1;2', {})).toThrow(/no tiene la columna «Departamento»/)
    expect(() => rentabilidadDelCsv('Departamento;Ventas\nA;1', {})).toThrow(/no tiene la columna «% Utilidad»/)
    expect(() => rentabilidadDelCsv('Departamento;% Utilidad\n', {})).toThrow(/no trae departamentos/)
  })

  it('si el reporte trae las DOS utilidades, manda la «% Utilidad»', () => {
    // El reporte real trae la utilidad en $ y la porcentajada: la que se
    // compara contra la banda es la del %.
    const texto = 'Departamento;Utilidad;% Utilidad\nCARNICERIA;1500,00;8,5'
    const r = rentabilidadDelCsv(texto, { CARNICERIA: { min: 5, max: 10 } })
    expect(r.filas[0].utilidad).toBe(8.5)
    expect(r.cumplen).toBe(1)
  })

  it('tolera el símbolo % pegado al valor', () => {
    const r = rentabilidadDelCsv([CABECERA, fila('CARNICERIA', '8,5%')].join('\n'), {
      CARNICERIA: { min: 5, max: 10 }
    })
    expect(r.filas[0].utilidad).toBe(8.5)
    expect(r.porcentaje).toBe(100)
  })

  it('EXCLUYE PRODUCCIÓN, SERVICIOS GENERALes, IMPORTADOS y MERCADEO del cálculo', () => {
    const texto = [
      CABECERA,
      fila('CARNICERIA', '8,5'),
      // El reporte NUMERA los departamentos: la numeración no salva a
      // ninguno de los cuatro.
      fila('24 - PRODUCCIÓN', '99'), // con acento: igual cae en la lista
      fila('25 - Servicios Generales', '99'),
      fila('26 - IMPORTADOS', '99'),
      fila('23 - MERCADEO', '99')
    ].join('\n')
    const r = rentabilidadDelCsv(texto, { CARNICERIA: { min: 5, max: 10 } })
    // Los cuatro excluidos no cuentan ni en el total ni en el %.
    expect(r.departamentos).toBe(1)
    expect(r.excluidos).toBe(4)
    expect(r.evaluables).toBe(1)
    expect(r.porcentaje).toBe(100)
    expect(r.filas).toHaveLength(1)
    expect(r.resumen).toContain('4 fuera del cálculo')
  })

  it('si el archivo sólo trae departamentos excluidos, falla con mensaje claro', () => {
    const texto = [CABECERA, fila('IMPORTADOS', '99'), fila('PRODUCCION', '99')].join('\n')
    expect(() => rentabilidadDelCsv(texto, {})).toThrow(/fuera del cálculo/)
  })

  it('la exclusión también corta en la re-evaluación de bandas', () => {
    // Defense in depth: aunque una fila excluida llegue a evaluarRentabilidad
    // por otro camino, no entra ni al numerador ni al denominador.
    const r = evaluarRentabilidad(
      [
        { departamento: 'CARNICERIA', utilidad: 8.5 },
        { departamento: 'IMPORTADOS', utilidad: 99 }
      ],
      { CARNICERIA: { min: 5, max: 10 } }
    )
    expect(r.departamentos).toBe(1)
    expect(r.excluidos).toBe(1)
    expect(r.porcentaje).toBe(100)
  })

  it('evaluarRentabilidad re-evalúa las mismas filas con otras bandas', () => {
    const texto = [CABECERA, fila('CARNICERIA', '8,5')].join('\n')
    const sinBanda = rentabilidadDelCsv(texto, {})
    expect(sinBanda.porcentaje).toBeNull()
    const conBanda = evaluarRentabilidad(sinBanda.filas, { CARNICERIA: { min: 5, max: 10 } })
    expect(conBanda.porcentaje).toBe(100)
    expect(conBanda.filas[0].cumple).toBe(true)
  })
})

/* --- RENTABILIDAD DE IMPORTADOS -------------------------------------------- */

describe('rentabilidadDeImportadosDelCsv', () => {
  const CABECERA = 'Departamento;% Utilidad;Ventas'
  const fila = (d: string, u: string) => `${d};${u};100`
  const banda = { min: 31, max: 34 }

  it('declara la UTILIDAD de la fila IMPORTADOS — no una fracción', () => {
    // El mismo CSV que Compras: acá se juzga SÓLO la fila IMPORTADOS contra
    // la banda del punto (31–34), y el % que se tecleaba a mano era la
    // utilidad tal cual.
    const texto = [
      CABECERA,
      fila('CARNICERIA', '8,5'),
      fila('26 - IMPORTADOS', '32,5'),
      fila('MERCADEO', '99')
    ].join('\n')
    const r = rentabilidadDeImportadosDelCsv(texto, banda)
    expect(r.porcentaje).toBe(32.5)
    expect(r.departamentos).toBe(1)
    expect(r.filas).toHaveLength(1)
    expect(r.filas[0].departamento).toBe('26 - IMPORTADOS')
    expect(r.filas[0].cumple).toBe(true)
    expect(r.resumen).toContain('IMPORTADOS 32.5 %')
    expect(r.resumen).toContain('dentro de su banda')
  })

  it('fuera de la banda el punto no aprueba, pero el % sigue siendo la utilidad', () => {
    const r = rentabilidadDeImportadosDelCsv([CABECERA, fila('IMPORTADOS', '40')].join('\n'), banda)
    // El % declarado es 40: `alcanzaElPunto` con banda 31–34 lo rechaza.
    expect(r.porcentaje).toBe(40)
    expect(r.cumplen).toBe(0)
    expect(r.resumen).toContain('FUERA de su banda')
  })

  it('los límites de la banda son INCLUSIVE', () => {
    const dentro = rentabilidadDeImportadosDelCsv([CABECERA, fila('IMPORTADOS', '34')].join('\n'), banda)
    expect(dentro.cumplen).toBe(1)
    const borde = rentabilidadDeImportadosDelCsv([CABECERA, fila('IMPORTADOS', '31')].join('\n'), banda)
    expect(borde.cumplen).toBe(1)
    const afuera = rentabilidadDeImportadosDelCsv([CABECERA, fila('IMPORTADOS', '30,9')].join('\n'), banda)
    expect(afuera.cumplen).toBe(0)
  })

  it('SIN BANDA COMPLETA no hay número: el archivo queda para definirla', () => {
    const texto = [CABECERA, fila('IMPORTADOS', '32,5')].join('\n')
    const r = rentabilidadDeImportadosDelCsv(texto, { min: 31, max: null })
    expect(r.porcentaje).toBeNull()
    expect(r.evaluables).toBe(0)
    expect(r.resumen).toContain('falta la banda del punto')
    expect(r.resumen).toContain('«Pesos y objetivos»')
  })

  it('la utilidad que no es número deja el punto sin calcular', () => {
    const r = rentabilidadDeImportadosDelCsv([CABECERA, fila('IMPORTADOS', 'n/d')].join('\n'), banda)
    expect(r.porcentaje).toBeNull()
    expect(r.resumen).toContain('no trae utilidad numérica')
  })

  it('si el reporte no trae la fila IMPORTADOS, falla con mensaje claro', () => {
    const texto = [CABECERA, fila('CARNICERIA', '8,5')].join('\n')
    expect(() => rentabilidadDeImportadosDelCsv(texto, banda)).toThrow(/no trae la fila IMPORTADOS/)
    expect(() => rentabilidadDeImportadosDelCsv('', banda)).toThrow(/vacío/)
  })

  it('NO mezcla el criterio de Compras: el otro punto sigue excluyendo IMPORTADOS', () => {
    // El mismo archivo leído por los DOS puntos: Compras saca un % sobre
    // sus departamentos (sin IMPORTADOS), Importados declara SU utilidad.
    const texto = [CABECERA, fila('CARNICERIA', '8,5'), fila('IMPORTADOS', '32,5')].join('\n')
    const compras = rentabilidadDelCsv(texto, { CARNICERIA: { min: 5, max: 10 } })
    expect(compras.departamentos).toBe(1)
    expect(compras.excluidos).toBe(1)
    expect(compras.porcentaje).toBe(100)
    const importados = rentabilidadDeImportadosDelCsv(texto, banda)
    expect(importados.porcentaje).toBe(32.5)
    expect(importados.excluidos).toBe(0)
  })
})

/* --- CONFIG GUARDADA ------------------------------------------------------- */

describe('bandasDeConfig / ponderacionDeConfig', () => {
  it('las bandas incompletas o invertidas se descartan de la evaluación', () => {
    const cfg = {
      bandas: {
        A: { min: 1, max: 9 },
        B: { min: 5 }, // sin máx
        C: { min: 9, max: 5 }, // invertida
        D: { min: 'x', max: 5 } // no numérica
      }
    }
    const bandas = bandasDeConfig(cfg)
    // Las llaves se normalizan como al evaluar (minúsculas sin acentos).
    expect(bandas.a).toEqual({ min: 1, max: 9 })
    expect(bandas.b).toEqual({ min: 5, max: null })
    expect(bandas.c).toBeUndefined()
    expect(bandas.d).toEqual({ min: null, max: 5 })
  })

  it('bandas vacías o basura caen a config nulo sin lanzar', () => {
    expect(bandasDeConfig(null)).toEqual({})
    expect(bandasDeConfig({})).toEqual({})
    expect(bandasDeConfig({ bandas: 'no' })).toEqual({})
  })

  it('los compradores se leen del MISMO config, con la llave normalizada', () => {
    const cfg = {
      compradores: {
        'CARNICERIA': '  Ana   Pérez ',
        'Frutas Verduras y Hortalizas': 'Beto',
        'PESCADERIA': '', // sin asignar
        'LACTEOS': 42 // no texto
      }
    }
    const compradores = compradoresDeConfig(cfg)
    // La llave va como al evaluar: minúsculas y sin acentos.
    expect(compradores.carniceria).toBe('Ana Pérez')
    expect(compradores['frutas verduras y hortalizas']).toBe('Beto')
    expect(compradores.pescaderia).toBeUndefined()
    expect(compradores.lacteos).toBeUndefined()
  })

  it('sin compradores (config nulo o basura) el mapa queda vacío', () => {
    expect(compradoresDeConfig(null)).toEqual({})
    expect(compradoresDeConfig({})).toEqual({})
    expect(compradoresDeConfig({ compradores: 'no' })).toEqual({})
  })

  it('unirDepartamentos junta los desgloses SIN REPETIR y conserva lo ya asignado', () => {
    const guardados = { lacteos: 'Beto' }
    const lista = unirDepartamentos(
      guardados,
      ['5 - CARNICERIA', 'Frutas Verduras y Hortalizas'],
      ['CARNICERIA', 'PESCADERIA'], // CARNICERIA ya está (con otra escritura)
      ['Lácteos', 'LACTEOS'] // el guardado YA está: no se duplica
    )
    // El primer nombre en aparecer es el que se muestra; sin repetidos.
    expect(lista).toEqual(['lacteos', '5 - CARNICERIA', 'Frutas Verduras y Hortalizas', 'PESCADERIA'])
  })

  it('el resumen agrupa por comprador con los asignados primero y falta al final', () => {
    const departamentos = ['CARNICERIA', 'PESCADERIA', 'LACTEOS', 'HIGIENE']
    const compradores = { carniceria: 'Ana Pérez', lacteos: 'Ana Pérez', pescaderia: 'Beto' }
    const grupos = resumenDeCompradores(departamentos, compradores)
    expect(grupos.map((g) => [g.comprador, g.departamentos.length])).toEqual([
      ['Ana Pérez', 2],
      ['Beto', 1],
      ['', 1] // sin asignar, al final
    ])
    expect(grupos[2].departamentos).toEqual(['HIGIENE'])
  })

  it('la ponderación sólo se acepta completa y dentro de 0..100', () => {
    expect(ponderacionDeConfig({ crecimiento: 60, metas: 40 })).toEqual({ crecimiento: 60, metas: 40 })
    expect(ponderacionDeConfig(null)).toEqual({ crecimiento: 50, metas: 50 })
    expect(ponderacionDeConfig({ crecimiento: 120, metas: 40 })).toEqual({ crecimiento: 50, metas: 50 })
    expect(ponderacionDeConfig({ crecimiento: 60 })).toEqual({ crecimiento: 50, metas: 50 })
  })

  it('periodoAnterior da vuelta el año en enero', () => {
    expect(periodoAnterior('2026-07')).toBe('2026-06')
    expect(periodoAnterior('2026-01')).toBe('2025-12')
    expect(periodoAnterior('basura')).toBe('basura')
  })
})

/* --- METAS POR VENTAS (RED DE SUCURSALES) ---------------------------------- */

describe('metasSucursalesDelCsv · la regla por tienda', () => {
  const ventas = [
    'Departamento;Localización;Ventas',
    'CARNICERIA;Acacias;120',
    'LACTEOS;Acacias;90',
    'CARNICERIA;Norte;120',
    'LACTEOS;Norte;150',
    'FRUVER;Norte;80',
    'HIGIENE;Norte;110',
    'CARNICERIA;Sur;120',
    'LACTEOS;Sur;150',
    'FRUVER;Sur;110',
    'HIGIENE;Sur;80'
  ].join('\n')
  const metas = [
    'Departamento;Sucursal;Meta',
    'CARNICERIA;Acacias;100',
    'LACTEOS;Acacias;100',
    'CARNICERIA;Norte;100',
    'LACTEOS;Norte;100',
    'FRUVER;Norte;100',
    'HIGIENE;Norte;100',
    'CARNICERIA;Sur;100',
    'LACTEOS;Sur;100',
    'FRUVER;Sur;100',
    'HIGIENE;Sur;100'
  ].join('\n')

  it('una tienda cumple con ≥70 % de sus departamentos y el % es de TIENDAS', () => {
    const r = metasSucursalesDelCsv(ventas, metas)
    // Acacias 1 de 2 (50 %) no llega; Norte 3 de 4 (75 %) y Sur 3 de 4 sí.
    expect(r.sucursales).toBe(3)
    expect(r.cumplen).toBe(2)
    expect(r.porcentaje).toBe(66.67)
    expect(r.departamentos).toBe(10)
    expect(r.departamentosCumplen).toBe(7)
    expect(r.resumen).toContain('2 de 3 sucursales')
    // El DESGLOSE por tienda: las que cumplen primero, con su cuenta y
    // el detalle de departamentos que abre el desplegable.
    expect(r.tiendas).toHaveLength(3)
    expect(r.tiendas.map((t) => t.sucursal)).toEqual(['Norte', 'Sur', 'Acacias'])
    expect(r.tiendas[0]).toEqual({
      sucursal: 'Norte',
      departamentos: 4,
      cumple: 3,
      cumpleUmbral: true,
      detalle: [
        { departamento: 'CARNICERIA', ventas: 120, meta: 100, cumple: true },
        { departamento: 'LACTEOS', ventas: 150, meta: 100, cumple: true },
        { departamento: 'FRUVER', ventas: 80, meta: 100, cumple: false },
        { departamento: 'HIGIENE', ventas: 110, meta: 100, cumple: true }
      ]
    })
    expect(r.tiendas[2]).toEqual({
      sucursal: 'Acacias',
      departamentos: 2,
      cumple: 1,
      cumpleUmbral: false,
      detalle: [
        { departamento: 'CARNICERIA', ventas: 120, meta: 100, cumple: true },
        { departamento: 'LACTEOS', ventas: 90, meta: 100, cumple: false }
      ]
    })
  })

  it('el umbral es EXCLUSIVO desde 70 (70 exactos cumplen) y con 0 tiendas no hay número', () => {
    // 2 de 4 departamentos = 50 %: con umbral 50 la tienda cumple.
    const v = ['Departamento;Localización;Ventas', 'A;T1;110', 'B;T1;90', 'C;T1;110', 'D;T1;90'].join('\n')
    const m = ['Departamento;Sucursal;Meta', 'A;T1;100', 'B;T1;100', 'C;T1;100', 'D;T1;100'].join('\n')
    const r = metasSucursalesDelCsv(v, m, 50)
    expect(r.cumplen).toBe(1)
    expect(r.porcentaje).toBe(100)
    // Sin filas de meta: no se inventa un cero.
    const vacio = metasSucursalesDelCsv(v, 'Departamento;Sucursal;Meta')
    expect(vacio.porcentaje).toBeNull()
    expect(vacio.resumen).toContain('no traen metas por tienda')
  })

  it('un archivo sin columna de tienda no sirve y lo dice', () => {
    expect(() =>
      metasSucursalesDelCsv(ventas, 'Departamento;Meta\nCARNICERIA;100')
    ).toThrow('no tiene la columna')
  })

  it('el cruce de tiendas tolera la escritura distinta entre archivos', () => {
    // El reporte de ventas escribe la localización larga y el de metas la
    // corta: el par EXACTO falla, manda el CONTENIDO MUTUO (igual que parDeOc).
    const vLarga = [
      'Departamento;Localización;Ventas',
      'CARNICERIA;001 Supermercados Luxor C.A. (Acacias);150'
    ].join('\n')
    const mCorta = ['Departamento;Sucursal;Meta', 'CARNICERIA;ACACIAS;100'].join('\n')
    const r = metasSucursalesDelCsv(vLarga, mCorta)
    expect(r.porcentaje).toBe(100)
    expect(r.departamentosCumplen).toBe(1)
    // Con ventas DEBAJO de la meta, el mismo cruce sigue pareando (y no cumple).
    const vBaja = [
      'Departamento;Localización;Ventas',
      'CARNICERIA;001 Supermercados Luxor C.A. (Acacias);80'
    ].join('\n')
    const r2 = metasSucursalesDelCsv(vBaja, mCorta)
    expect(r2.porcentaje).toBe(0)
    expect(r2.departamentosCumplen).toBe(0)
  })

  it('las cabeceras en MAYÚSCULAS no tiran el punto', () => {
    // EL ARCHIVO REAL de metas sale TODO en mayúsculas
    // (`DEPARTAMENTO;META;ALCANCE;…;SUCURSAL`). La comparación era exacta,
    // así que `colDepto` quedaba en -1, el parser TIRABA y el punto entero
    // se quedaba sin detalle: «Metas por ventas» vacía y «Objetivos en las
    // ventas» sin calcular, con el archivo subido y legible a la vista.
    const v = [
      'Localización;Departamento;Unidades',
      '001 Supermercados Luxor C.A. (Acacias);CARNICERIA;150'
    ].join('\n')
    const m = ['DEPARTAMENTO;META;SUCURSAL', 'CARNICERIA;100;ACACIAS'].join('\n')
    const r = metasSucursalesDelCsv(v, m)
    expect(r.porcentaje).toBe(100)
    expect(r.departamentosCumplen).toBe(1)
    expect(r.tiendas[0].sucursal).toBe('ACACIAS')
  })

  it('cruza por el nombre corto entre paréntesis cuando el contenido mutuo no llega', () => {
    // Ventas escribe «001 Supermercados Luxor C.A. (Mora)» y metas «LA
    // MORA»: ni el nombre completo contiene al otro, pero el NOMBRE CORTO
    // entre paréntesis sí. Sin eso la tienda quedaba con ventas 0 en todos
    // sus departamentos y hundía el punto.
    const m = ['Departamento;Sucursal;Meta', 'CARNICERIA;LA MORA;100'].join('\n')
    const vLarga = [
      'Departamento;Localización;Ventas',
      'CARNICERIA;001 Supermercados Luxor C.A. (Mora);150'
    ].join('\n')
    const r = metasSucursalesDelCsv(vLarga, m)
    expect(r.departamentosCumplen).toBe(1)
    expect(r.porcentaje).toBe(100)
    expect(r.tiendas[0].sucursal).toBe('LA MORA')

    // Con ventas DEBAJO de la meta, el mismo cruce sigue pareando (no cumple).
    const vBaja = ['Departamento;Localización;Ventas', 'CARNICERIA;001 Supermercados Luxor C.A. (Mora);80'].join(
      '\n'
    )
    const r2 = metasSucursalesDelCsv(vBaja, m)
    expect(r2.departamentosCumplen).toBe(0)
    expect(r2.tiendas[0].sucursal).toBe('LA MORA')
  })

  it('los nombres RÓTULOS del reporte de ventas cruzan con los de metas', () => {
    // El formato REAL: número, cadena y la tienda entre paréntesis — sin
    // esto, «(Mora)» no cruzaba con «LA MORA» ni «(Sta. Rita)» con
    // «SANTA RITA», y esas tiendas entraban al cálculo con VENTA CERO.
    const ventas = [
      'Departamento;Localización;Ventas',
      'CESTA BASICA;006 Supermercados Luxor C.A.(Mora);150',
      'CESTA BASICA;003 Supermercados Luxor, C.A. (Sta. Rita);120',
      'CESTA BASICA;008 Supermercados Luxor, C.A (Villas);90'
    ].join('\n')
    const metas = [
      'Departamento;Sucursal;Meta',
      'CESTA BASICA;LA MORA;100',
      'CESTA BASICA;SANTA RITA;100',
      'CESTA BASICA;VILLAS DE ARAGUA;100'
    ].join('\n')

    const r = metasSucursalesDelCsv(ventas, metas)

    // Las TRES cruzaron: ninguna quedó con venta 0 (VILLAS no CUMPLE —
    // 90 < 100—, pero su venta SÍ se le asignó).
    expect(r.departamentos).toBe(3)
    expect(r.departamentosCumplen).toBe(2)
    const p = new Map(r.tiendas.map((t) => [t.sucursal, t]))
    expect(p.get('LA MORA')?.cumple).toBe(1)
    expect(p.get('SANTA RITA')?.cumple).toBe(1)
    expect(p.get('VILLAS DE ARAGUA')?.cumple).toBe(0)
    expect(p.get('VILLAS DE ARAGUA')?.detalle[0]).toMatchObject({ ventas: 90, meta: 100 })
    expect(r.sinMeta).toBe(0)
  })

  it('la tienda que VENDIÓ pero no tiene meta se muestra, sin entrar al cálculo', () => {
    const ventas = [
      'Departamento;Localización;Ventas',
      'CESTA BASICA;005 Supermercados Luxor, C.A (San Diego);150',
      'CESTA BASICA;001 Supermercados Luxor C.A. (Acacias);150'
    ].join('\n')
    const metas = ['Departamento;Sucursal;Meta', 'CESTA BASICA;ACACIAS;100'].join('\n')

    const r = metasSucursalesDelCsv(ventas, metas)

    // El % sólo mira las que tienen meta: San Diego no lo mueve.
    expect(r.sucursales).toBe(1)
    expect(r.departamentos).toBe(1)
    expect(r.departamentosCumplen).toBe(1)
    expect(r.porcentaje).toBe(100)
    // …pero APARECE al final del desglose, marcada y sin nada que juzgar.
    expect(r.sinMeta).toBe(1)
    const ultima = r.tiendas[r.tiendas.length - 1]
    expect(ultima).toMatchObject({
      sucursal: '005 Supermercados Luxor, C.A (San Diego)',
      sinMeta: true,
      departamentos: 0,
      detalle: []
    })
    expect(r.resumen).toContain('1 con ventas y sin meta')
  })

  it('EUROMAXX en metas es San Diego en ventas: el grupo une en las dos direcciones', () => {
    // La misma tienda con distinto nombre según el archivo: en metas sale
    // como EUROMAXX y en el catálogo/ventas como San Diego.
    const ventas = [
      'Departamento;Localización;Ventas',
      'CESTA BASICA;005 Supermercados Luxor, C.A (San Diego);150'
    ].join('\n')
    const metas = ['Departamento;Sucursal;Meta', 'CESTA BASICA;EUROMAXX;100'].join('\n')

    const r = metasSucursalesDelCsv(ventas, metas)

    // UNA sola tienda, con la venta de San Diego asignada a su meta.
    expect(r.sucursales).toBe(1)
    expect(r.departamentosCumplen).toBe(1)
    expect(r.tiendas[0].sucursal).toBe('EUROMAXX')
    expect(r.tiendas[0].detalle[0]).toMatchObject({ ventas: 150, meta: 100 })
    // Y NO aparece como «sin meta»: sus ventas sí tienen dónde caer.
    expect(r.sinMeta).toBe(0)
    expect(r.resumen).not.toContain('sin meta')
  })
})

/* --- OBJETIVOS EN LAS VENTAS ----------------------------------------------- */

describe('ventas y metas por departamento', () => {
  it('lee ventas y metas por su columna y devuelve el nombre del departamento', () => {
    const ventas = ventasDelCsv('Departamento;Ventas\nCARNICERIA;100\nLácteos;50')
    expect(ventas.get('CARNICERIA')).toBe(100)
    expect(ventas.get('Lácteos')).toBe(50)
    const metas = metasDelCsv('Departamento;Meta\nCARNICERIA;90')
    expect(metas.get('CARNICERIA')).toBe(90)
  })

  it('lee la cabecera en MAYÚSCULAS del archivo real de metas', () => {
    // `metas.csv` sale TODO en mayúsculas (`DEPARTAMENTO;META;ALCANCE;…`).
    // La comparación era exacta: `colDepto` quedaba en -1, el parser
    // TIRABA y «Objetivos en las ventas» se quedaba sin calcular con el
    // archivo subido y legible a la vista.
    const metas = metasDelCsv('DEPARTAMENTO;META;ALCANCE\nCARNICERIA;90;80')
    expect(metas.get('CARNICERIA')).toBe(90)
    // Y la de ventas, con la cabecera mezclada que ya traía, sigue igual.
    expect(ventasDelCsv('Localización;Departamento;Unidades\nAcacias;CARNICERIA;10').get('CARNICERIA')).toBe(10)
  })

  it('rechaza archivos sin las columnas esperadas', () => {
    expect(() => ventasDelCsv('Otra;Columna\na;b')).toThrow(/«Departamento»/)
    expect(() => ventasDelCsv('Departamento;Otra\na;1')).toThrow(/«Ventas»/)
    expect(() => metasDelCsv('Departamento;Otra\na;1')).toThrow(/«Meta»/)
  })

  it('las ventas del detalle se SUMAN por departamento', () => {
    // El reporte real es de DETALLE: una fila por artículo y localización.
    const texto = [
      'Localización;Artículo;Descripción;Departamento;Proveedor;Consignación;Unidades;Costo Total;Total Venta;Margen %;Utilidad;%Partic. Global;% Partic. Categ.',
      'Acacias;1;Art A;5 - CARNICERIA;Prov;No;10,00;1;2;30;4;0,1;2',
      'Acacias;2;Art B;5 - CARNICERIA;Prov;Si;5,50;1;2;30;4;0,1;2',
      'Castaño;3;Art C;5 - CARNICERIA;Prov;No;4,00;1;2;30;4;0,1;2',
      'Acacias;4;Art D;9 - CONSUMO MASIVO;Prov;No;1,00;1;2;30;4;0,1;2'
    ].join('\n')
    const ventas = ventasDelCsv(texto)
    expect(ventas.get('5 - CARNICERIA')).toBe(19.5)
    expect(ventas.get('9 - CONSUMO MASIVO')).toBe(1)
    expect(ventas.size).toBe(2)
  })

  it('la suma agrupa también variantes de mayúsculas y acentos', () => {
    const texto = [
      'Departamento;Unidades',
      'CARNICERIA;10',
      'carnicería;5,5'
    ].join('\n')
    expect(ventasDelCsv(texto).get('CARNICERIA')).toBe(15.5)
  })

  it('lee la cabecera en MAYÚSCULAS, como la exporta el sistema', () => {
    // El archivo real de metas sale TODO en mayúsculas:
    // `DEPARTAMENTO;META;ALCANCE;PORCENTAJE;STATUS;SUCURSAL;…` — con la
    // columna escrita a mano se rechazaba con «no tiene la columna
    // «Departamento»» aunque estuviera ahí.
    const metas = [
      'DEPARTAMENTO;META;ALCANCE;PORCENTAJE;STATUS;SUCURSAL;FECHA;MES;AÑO',
      'CESTA BASICA;140759;116245;-17,42%;;ACACIAS;01/11/2026;NOVIEMBRE;2026',
      'CESTA BASICA;20000;18000;-10%;;EL BOSQUE;01/11/2026;NOVIEMBRE;2026',
      'FRUTAS VERDURAS Y HORTALIZAS;70356;62765,487;-10,79%;;ACACIAS;01/11/2026;NOVIEMBRE;2026'
    ].join('\n')

    // Una fila POR SUCURSAL: la meta del departamento es SU SUMA.
    const porDepto = metasDelCsv(metas)
    expect(porDepto.get('CESTA BASICA')).toBe(160759)
    expect(porDepto.get('FRUTAS VERDURAS Y HORTALIZAS')).toBe(70356)

    // …y el mismo archivo sirve para el punto POR SUCURSAL (tienda + dep).
    const ventas = 'DEPARTAMENTO;SUCURSAL;VENTAS\nCESTA BASICA;ACACIAS;100000\nCESTA BASICA;EL BOSQUE;50000'
    const r = metasSucursalesDelCsv(ventas, metas)
    expect(r.sucursales).toBe(2) // ACACIAS y EL BOSQUE
    expect(r.departamentos).toBe(3) // CESTA×ACACIAS, CESTA×BOSQUE, FRUTAS×ACACIAS
    expect(r.departamentosCumplen).toBe(1) // sólo CESTA×EL BOSQUE llega
  })
})

describe('evaluarObjetivos', () => {
  const actual = ventasDelCsv('Departamento;Ventas\nA;110\nB;90\nC;100')
  const anterior = ventasDelCsv('Departamento;Ventas\nA;100\nB;100\nC;90')
  const metas = metasDelCsv('Departamento;Meta\nA;105\nB;95\nC;110')

  it('crecimiento: MÁS que el mes pasado, aunque sea por 1 unidad', () => {
    const r = evaluarObjetivos(
      filas(actual, anterior, metas),
      { crecimiento: 50, metas: 50 }
    )
    // A creció (110>100), B no (90<100), C creció (100>90).
    expect(r.crecimiento).toEqual({ evaluados: 3, cumplen: 2, porcentaje: 66.67 })
    // A alcanzó (110>=105), B sí (90<95 NO → no alcanza), C no (100<110).
    expect(r.metas).toEqual({ evaluados: 3, cumplen: 1, porcentaje: 33.33 })
    expect(r.porcentaje).toBe(50)
  })

  it('la ponderación mueve el % final', () => {
    const f = filas(actual, anterior, metas)
    const todoCrecimiento = evaluarObjetivos(f, { crecimiento: 100, metas: 0 })
    expect(todoCrecimiento.porcentaje).toBe(66.67)
    const todoMetas = evaluarObjetivos(f, { crecimiento: 0, metas: 100 })
    expect(todoMetas.porcentaje).toBe(33.33)
  })

  it('el cruce tolera que un archivo numerere los departamentos y el otro no', () => {
    // El reporte de ventas trae «6 - CESTA BASICA» y el de metas sólo
    // «CESTA BASICA»: sin quitar la numeración, ninguna fila tendría meta.
    const r = evaluarObjetivos(
      filas(
        ventasDelCsv('Departamento;Ventas\n6 - CESTA BASICA;100'),
        ventasDelCsv('Departamento;Ventas\n6 - CESTA BASICA;80'),
        metasDelCsv('Departamento;Meta\nCESTA BASICA;90')
      ),
      { crecimiento: 50, metas: 50 }
    )
    expect(r.filas[0].meta).toBe(90)
    expect(r.metas.evaluados).toBe(1)
    expect(r.metas.cumplen).toBe(1) // 100 >= 90
    expect(r.crecimiento.cumplen).toBe(1) // 100 > 80
  })

  it('EXCLUYE MERCADEO, SERVICIOS GENERALes e IMPORTADOS (PRODUCCION sí evalúa)', () => {
    const actual = ventasDelCsv(
      'Departamento;Ventas\nMERCADEO;100\nServicios Generales;100\nIMPORTADOS;100\nPRODUCCION;100\nCARNICERIA;110'
    )
    const anterior = ventasDelCsv(
      'Departamento;Ventas\nMERCADEO;100\nServicios Generales;100\nIMPORTADOS;100\nPRODUCCION;90\nCARNICERIA;100'
    )
    const metas = metasDelCsv(
      'Departamento;Meta\nMERCADEO;1\nServicios Generales;1\nIMPORTADOS;1\nPRODUCCION;95\nCARNICERIA;105'
    )
    const r = objetivosDeVentas(actual, anterior, metas, { crecimiento: 50, metas: 50 })
    // Sólo quedan CARNICERIA y PRODUCCION: los tres excluidos ni aparecen.
    expect(r.excluidos).toBe(3)
    expect(r.filas.map((f) => f.departamento).sort()).toEqual(['CARNICERIA', 'PRODUCCION'])
    // CARNICERIA creció y alcanzó; PRODUCCION creció pero no alcanzó (100 >= 95 → sí).
    expect(r.crecimiento.evaluados).toBe(2)
    expect(r.crecimiento.cumplen).toBe(2)
    expect(r.metas.cumplen).toBe(2)
    expect(r.resumen).toContain('3 fuera del cálculo')
  })

  it('un departamento SIN mes anterior o SIN meta queda FUERA del denominador', () => {
    const r = evaluarObjetivos(
      filas(
        ventasDelCsv('Departamento;Ventas\nNUEVO;50'),
        ventasDelCsv('Departamento;Ventas\nOTRO;80'),
        metasDelCsv('Departamento;Meta\nSIN_META;10')
      ),
      { crecimiento: 50, metas: 50 }
    )
    // NUEVO no está en el mes anterior → sin dato; tampoco tiene meta.
    expect(r.crecimiento.evaluados).toBe(0)
    expect(r.metas.evaluados).toBe(0)
    expect(r.porcentaje).toBeNull()
  })

  it('sin nada comparable no inventa un número', () => {
    const r = evaluarObjetivos([], { crecimiento: 50, metas: 50 })
    expect(r.porcentaje).toBeNull()
    expect(r.resumen).toContain('no hay de dónde calcular')
  })
})

/** Las filas de objetivos a partir de los tres mapas (atajo de test). */
function filas(
  actual: Map<string, number>,
  anterior: Map<string, number>,
  metas: Map<string, number>
) {
  return filasDeObjetivos(actual, anterior, metas)
}

/* --- FRECUENCIA DE DESPACHO ------------------------------------------------ */

describe('frecuenciaDespachoDelCsv', () => {
  const CABECERA = 'Proveedor;Sucursal;Fecha Despacho;Fecha Recepción;Cantidad Recibida'
  const fila = (p: string, s: string, fd: string, fr: string, cant: string) =>
    `${p};${s};${fd};${fr};${cant}`
  const PERIODO = '2026-11'

  it('aprueba con 4 despachos y excluye las recepciones 0', () => {
    const texto = [
      CABECERA,
      fila('Proveedor X', 'Acacias', '02/11/2026', '03/11/2026', '10'),
      fila('Proveedor X', 'Acacias', '08/11/2026', '09/11/2026', '10'),
      fila('Proveedor X', 'Acacias', '15/11/2026', '16/11/2026', '10'),
      fila('Proveedor X', 'Acacias', '22/11/2026', '23/11/2026', '10'),
      // Proveedor Y en Acacias: sólo 3 despachos con recepción → falta.
      fila('Proveedor Y', 'Acacias', '01/11/2026', '02/11/2026', '5'),
      fila('Proveedor Y', 'Acacias', '10/11/2026', '11/11/2026', '5'),
      fila('Proveedor Y', 'Acacias', '20/11/2026', '21/11/2026', '5'),
      // Proveedor Z con recepción 0: NO es contemplado.
      fila('Proveedor Z', 'Merey', '05/11/2026', '', '0'),
      fila('Proveedor Z', 'Merey', '12/11/2026', '', '0')
    ].join('\n')
    const r = frecuenciaDespachoDelCsv(texto, PERIODO)
    expect(r.pares).toHaveLength(3)
    expect(r.evaluados).toBe(2)
    expect(r.excluidos).toBe(1)
    expect(r.cumplen).toBe(1)
    expect(r.porcentaje).toBe(0) // Proveedor Y se queda en 3
    expect(r.resumen).toContain('1 con recepción 0')
    expect(MINIMO_DESPACHOS).toBe(4)
  })

  it('100 % cuando todos los pares evaluados llegan al mínimo', () => {
    const texto = [
      CABECERA,
      fila('P', 'S1', '01/11/2026', '02/11/2026', '1'),
      fila('P', 'S1', '05/11/2026', '06/11/2026', '1'),
      fila('P', 'S1', '15/11/2026', '16/11/2026', '1'),
      fila('P', 'S1', '25/11/2026', '26/11/2026', '1')
    ].join('\n')
    expect(frecuenciaDespachoDelCsv(texto, PERIODO).porcentaje).toBe(100)
  })

  it('sólo cuentan los despachos DEL PERÍODO', () => {
    const texto = [
      CABECERA,
      fila('P', 'S1', '01/11/2026', '02/11/2026', '1'),
      fila('P', 'S1', '05/11/2026', '06/11/2026', '1'),
      fila('P', 'S1', '15/11/2026', '16/11/2026', '1'),
      fila('P', 'S1', '25/11/2026', '26/11/2026', '1'),
      // Diciembre: fuera del período.
      fila('P', 'S1', '05/12/2026', '06/12/2026', '1')
    ].join('\n')
    const r = frecuenciaDespachoDelCsv(texto, PERIODO)
    expect(r.pares[0].despachos).toBe(4)
  })

  it('sin despachos en el período no inventa un número', () => {
    expect(frecuenciaDespachoDelCsv(CABECERA, PERIODO).porcentaje).toBeNull()
    expect(frecuenciaDespachoDelCsv(CABECERA, PERIODO).resumen).toContain('no trae despachos')
  })

  it('si falta una columna clave o toda la recepción, falla con mensaje claro', () => {
    expect(() => frecuenciaDespachoDelCsv('', PERIODO)).toThrow(/vacío/)
    expect(() => frecuenciaDespachoDelCsv('Proveedor;Otro\na;b', PERIODO)).toThrow(/«Sucursal»/)
    expect(() =>
      frecuenciaDespachoDelCsv('Proveedor;Sucursal;Fecha Despacho\nP;S;01/11/2026', PERIODO)
    ).toThrow(/recepción 0/)
  })
})

/* --- ÓRDENES DE COMPRA ----------------------------------------------------- */

/** El Excel de OC como lo devuelve `read-excel-file`: cabecera + filas. */
const OC_CABECERA = [
  'Orden de Compra',
  'Compañia',
  'Localización',
  'Proveedor',
  'Tipo de orden',
  'Estatus',
  'Fecha creación'
]

const DESPACHOS_CAB = 'Proveedor;Sucursal;Fecha Despacho;Fecha Recepción;Cantidad Recibida'
/** La cabecera del reporte CON el N° de OC: es la llave del cruce. */
const DESPACHOS_CON_OC = `${DESPACHOS_CAB};N° Orden de compra`

describe('ocAbiertasDelMatriz', () => {
  it('incumple la OC abierta emitida ANTES de la última recepción del proveedor', () => {
    const oc = [
      OC_CABECERA,
      [90001, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-02'],
      // Emitida DESPUÉS de la recepción del 05/11: no incumple.
      [90002, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-20']
    ]
    const despachos = [
      DESPACHOS_CAB,
      'Proveedor X;Acacias;04/11/2026;05/11/2026;10',
      'Proveedor X;Acacias;15/11/2026;16/11/2026;10'
    ].join('\n')
    const r = ocAbiertasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.oc).toBe(2)
    expect(r.evaluable).toBe(2)
    expect(r.incumplidas).toHaveLength(1)
    expect(r.incumplidas[0].orden).toBe('90001')
    expect(r.porcentaje).toBe(0)
    // El DESGLOSE se lleva TODAS las juzgadas: la que incumple (90001) y
    // la que cumple (90002) — el usuario necesita ver los dos lados.
    expect(r.filas.map((f) => f.orden)).toEqual(['90001', '90002'])
    expect(r.filas.map((f) => f.motivo !== '')).toEqual([true, false])
  })

  it('100 % si ninguna OC abierta es anterior a su recepción', () => {
    const oc = [OC_CABECERA, [90002, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-20']]
    const despachos = [DESPACHOS_CAB, 'Proveedor X;Acacias;04/11/2026;05/11/2026;10'].join('\n')
    const r = ocAbiertasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.porcentaje).toBe(100)
  })

  it('una OC que YA TIENE RECEPCIÓN no es abierta (aunque el estatus diga Aprobada)', () => {
    const oc = [
      OC_CABECERA,
      [90001, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-02'],
      [90002, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-04']
    ]
    // 90001 tiene recepción propia el 05/11 → NO está abierta, no evalúa.
    // 90002 no tiene recepción → abierta; su emisión (04/11) es anterior a
    // la recepción del proveedor (05/11) → incumple.
    const despachos = [
      DESPACHOS_CON_OC,
      'Proveedor X;Acacias;04/11/2026;05/11/2026;10;90001'
    ].join('\n')
    const r = ocAbiertasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.oc).toBe(2)
    expect(r.evaluable).toBe(1)
    expect(r.incumplidas.map((f) => f.orden)).toEqual(['90002'])
    expect(r.resumen).toContain('ya recibidas')
  })

  it('un estatus distinto de «Aprobada» NO es una OC abierta', () => {
    const oc = [
      OC_CABECERA,
      [90001, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Cerrada', '2026-11-01']
    ]
    const despachos = [DESPACHOS_CAB, 'Proveedor X;Acacias;04/11/2026;05/11/2026;10'].join('\n')
    const r = ocAbiertasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.evaluable).toBe(0)
    expect(r.porcentaje).toBeNull()
    expect(r.resumen).toContain('No se pudo cruzar')
  })

  it('la localización se casa aunque el texto no sea idéntico', () => {
    const oc = [
      OC_CABECERA,
      [90001, 'Luxor', '001 Supermercados Luxor (Acacias)', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-02']
    ]
    const despachos = [DESPACHOS_CAB, 'Proveedor X;Acacias;25/11/2026;26/11/2026;10'].join('\n')
    const r = ocAbiertasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.incumplidas).toHaveLength(1)
  })

  it('si el Excel no es el esperado, falla con mensaje claro', () => {
    expect(() => ocAbiertasDelMatriz([], leerDespachosDelCsv(DESPACHOS_CAB, '2026-11'))).toThrow(/vacío/)
    expect(() =>
      ocAbiertasDelMatriz([['Proveedor']], leerDespachosDelCsv(DESPACHOS_CAB, '2026-11'))
    ).toThrow(/no tiene la columna «Orden de Compra»/)
  })
})

describe('ocNoProgramadasDelMatriz', () => {
  it('incumple la OC emitida el MISMO DÍA que la recepción DE ESA OC', () => {
    const oc = [
      OC_CABECERA,
      [90001, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-05'],
      [90002, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-20']
    ]
    const despachos = [
      DESPACHOS_CON_OC,
      // La recepción de la OC 90001 es el 05/11: mismo día que su emisión.
      'Proveedor X;Acacias;04/11/2026;05/11/2026;10;90001',
      // La de la 90002 es el 26/11: su emisión (20/11) no coincide.
      'Proveedor X;Acacias;25/11/2026;26/11/2026;10;90002'
    ].join('\n')
    const r = ocNoProgramadasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.incumplidas.map((f) => f.orden)).toEqual(['90001'])
    expect(r.porcentaje).toBe(0)
  })

  it('la recepción de OTRA OC no desmentida a ésta: el cruce es por N°', () => {
    const oc = [
      OC_CABECERA,
      // Emitida el 05/11, pero su recepción es el 26/11: la recepción del
      // 05/11 es de la OC 90001, no de ésta.
      [90002, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-05']
    ]
    const despachos = [
      DESPACHOS_CON_OC,
      'Proveedor X;Acacias;04/11/2026;05/11/2026;10;90001',
      'Proveedor X;Acacias;25/11/2026;26/11/2026;10;90002'
    ].join('\n')
    const r = ocNoProgramadasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.incumplidas).toHaveLength(0)
    expect(r.porcentaje).toBe(100)
  })

  it('una OC SIN recepción propia queda fuera del conteo', () => {
    const oc = [OC_CABECERA, [90003, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-05']]
    const despachos = [
      DESPACHOS_CON_OC,
      'Proveedor X;Acacias;04/11/2026;05/11/2026;10;90001' // de OTRA OC
    ].join('\n')
    const r = ocNoProgramadasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.evaluable).toBe(0)
    expect(r.porcentaje).toBeNull()
    expect(r.resumen).toContain('sin recepción propia')
  })

  it('si el reporte no trae el N° de OC, el punto no se calcula', () => {
    const oc = [OC_CABECERA, [90001, 'Luxor', 'Acacias', 'Proveedor X', 'N/B', 'Aprobada', '2026-11-05']]
    const despachos = [DESPACHOS_CAB, 'Proveedor X;Acacias;04/11/2026;05/11/2026;10'].join('\n')
    const r = ocNoProgramadasDelMatriz(oc, leerDespachosDelCsv(despachos, '2026-11'))
    expect(r.porcentaje).toBeNull()
    expect(r.resumen).toContain('N° Orden de compra')
  })
})

describe('leerDespachosDelCsv', () => {
  it('la cabecera real (con «N° Recepción») no se coloca en vez de la fecha', () => {
    // El reporte real trae «N° Recepción» (un número) Y «Fecha recepción»:
    // si se busca sólo «Recepción» se agarraba el número, isoDe devolvía
    // null y TODAS las filas se descartaban → 0 pares, cruce imposible.
    const texto = [
      'N° Recepción;Fecha envío;Fecha recepción;Proveedor;N° Orden de compra;Localización',
      '260431;30/11/2026;30/11/2026;Alimentos Polar Comercial C.A.;98451;003 Supermercados Luxor, C.A. (Sta. Rita)',
      '260430;28/11/2026;29/11/2026;Alimentos Polar Comercial C.A.;96294;003 Supermercados Luxor, C.A. (Sta. Rita)',
      // Sin fecha de recepción: no aporta fecha de cruce.
      '260420;15/11/2026;;Alimentos Polar Comercial C.A.;98000;003 Supermercados Luxor, C.A. (Sta. Rita)'
    ].join('\n')
    const d = leerDespachosDelCsv(texto, '2026-11')
    expect(d.pares).toBe(1)
    expect(d.usaDespachos).toBe(false)
    const lista = d.porProveedor.get('alimentos polar comercial c.a.')
    // La última RECEPCIÓN manda (30/11), no el envío (29/11).
    expect(lista?.[0].ultimaRecepcion).toBe('2026-11-30')
    expect(lista?.[0].recepciones.size).toBe(2)
  })

  it('el cruce de OC usa el N° del reporte de recepciones', () => {
    const texto = [
      'N° Recepción;Fecha envío;Fecha recepción;Proveedor;N° Orden de compra;Localización',
      '260431;29/11/2026;30/11/2026;Mondelez Vz, C.A;98613;002 Supermercado Casa San Juan C.A.'
    ].join('\n')
    const despachos = leerDespachosDelCsv(texto, '2026-11')
    const oc = [
      ['Orden de Compra', 'Compañia', 'Localización', 'Proveedor', 'Tipo de orden', 'Estatus', 'Fecha creación'],
      // Emitida ANTES de la recepción del 30/11 y SIN recepción propia
      // → abierta que incumple.
      [98600, 'Luxor', '002 Supermercado Casa San Juan C.A.', 'Mondelez Vz, C.A', 'N/B', 'Aprobada', '2026-11-20'],
      // Recibida el mismo día que su emisión → ya no es abierta, pero
      // incumple como NO PROGRAMADA.
      [98613, 'Luxor', '002 Supermercado Casa San Juan C.A.', 'Mondelez Vz, C.A', 'N/B', 'Aprobada', '2026-11-30']
    ]
    const r = ocAbiertasDelMatriz(oc, despachos)
    // La 98613 tiene recepción → no está abierta → no se evalúa.
    expect(r.evaluable).toBe(1)
    expect(r.incumplidas.map((f) => f.orden)).toEqual(['98600'])

    // Mismo día que la recepción DE ESA OC → no programada.
    const n = ocNoProgramadasDelMatriz(oc, despachos)
    expect(n.incumplidas.map((f) => f.orden)).toEqual(['98613'])
  })

  it('cruza sólo contra las RECEPCIONES cuando el reporte las trae', () => {
    const texto = [
      DESPACHOS_CAB,
      'P;S;04/11/2026;05/11/2026;10',
      // Sin recepción: la fila no aporta fecha de cruce.
      'P;S;10/11/2026;;10'
    ].join('\n')
    const d = leerDespachosDelCsv(texto, '2026-11')
    expect(d.pares).toBe(1)
    expect(d.usaDespachos).toBe(false)
    const lista = d.porProveedor.get('p')
    expect(lista?.[0].ultimaRecepcion).toBe('2026-11-05')
    expect(lista?.[0].recepciones.has('2026-11-05')).toBe(true)
  })

  it('si el reporte no trae recepciones, usa los despachos y lo avisa', () => {
    const texto = 'Proveedor;Sucursal;Fecha Despacho\nP;S;04/11/2026'
    const d = leerDespachosDelCsv(texto, '2026-11')
    expect(d.usaDespachos).toBe(true)
    expect(d.pares).toBe(1)
    expect(d.porProveedor.get('p')?.[0].ultimaRecepcion).toBe('2026-11-04')
  })
})

/* --- DEVOLUCIONES DEL CENTRO POR DEPARTAMENTO ------------------------------ */

describe('devolucionesCentroDelDepartamentoCsv', () => {
  const CABECERA =
    'Fecha:;N° Devolución:;Proveedor;Estatus;Localización;Artículo;Barra;Descripción del Artículo;Unidades por empaque;Cantidad devuelta;Departamento;Categoria;Costo unitario;Costo Total;Fecha De Despacho;Motivo;Observaciones'
  const CORTE = '2026-11-30'
  const CD = '893 Centro de Distribución Supermercados Luxor'

  function fila(fecha: string, numero: string, depto: string): string {
    const c = new Array<string>(17).fill('')
    c[0] = fecha
    c[1] = numero
    c[4] = CD
    c[9] = '5'
    c[10] = depto
    return c.join(';')
  }

  it('agrupa por DEPARTAMENTO y mantiene el filtro del Centro', () => {
    const texto = [
      CABECERA,
      fila('05/11/2026', '1', 'CARNICERIA'), // 25 días → a tiempo
      fila('04/11/2026', '2', 'CARNICERIA'), // 26 días → vencida
      fila('05/11/2026', '3', 'LACTEOS') // 25 días → a tiempo
    ].join('\n')
    const r = devolucionesCentroDelDepartamentoCsv(texto, CORTE)
    expect(r.vencidas).toBe(1)
    expect(r.porcentaje).toBe(0)
    expect(r.sucursales.map((d) => d.sucursal).sort()).toEqual(['CARNICERIA', 'LACTEOS'])
    const carnes = r.sucursales.find((d) => d.sucursal === 'CARNICERIA')
    expect(carnes?.devoluciones).toBe(2)
    expect(carnes?.vencidas).toBe(1)
  })

  it('una devoluci\u00f3n fuera del Centro no entra', () => {
    const c = new Array<string>(17).fill('')
    c[0] = '04/11/2026'
    c[1] = '9'
    c[4] = '001 Supermercados Luxor (Acacias)'
    c[9] = '5'
    c[10] = 'CARNICERIA'
    const r = devolucionesCentroDelDepartamentoCsv([CABECERA, c.join(';')].join('\n'), CORTE)
    expect(r.devoluciones).toBe(0)
    expect(r.porcentaje).toBeNull()
  })

  it('si falta la columna Departamento, falla con mensaje claro', () => {
    const sinDepto =
      'Fecha:;N° Devolución:;Proveedor;Estatus;Localización;Artículo;Barra;Descripción del Artículo;Unidades por empaque;Cantidad devuelta;Categoria;Costo unitario;Costo Total;Fecha De Despacho;Motivo;Observaciones'
    expect(() => devolucionesCentroDelDepartamentoCsv(sinDepto, CORTE)).toThrow(/«Departamento»/)
  })
})

/* --- LA INTEGRACIÓN (texto fuente) ----------------------------------------- */

describe('cierres de Compras · dónde vive', () => {
  it('el catálogo trae los NUEVE indicadores con peso 0 y sus fuentes', () => {
    const esperados: [string, string][] = [
      ['rentabilidad_deptos', 'CSV'],
      ['objetivos_ventas', 'CSV'],
      ['devoluciones_centro_depto', 'CSV'],
      ['frecuencia_despacho', 'CSV'],
      ['falla_mercancia', 'MANUAL'],
      ['comparativa_precios', 'MANUAL'],
      ['oc_abiertas', 'EXCEL'],
      ['oc_no_programadas', 'EXCEL'],
      ['pagos_factura', 'MANUAL']
    ]
    for (const [clave, fuente] of esperados) {
      expect(sql, clave).toContain(`('Compras', '${clave}'`)
      expect(sql, `${clave} fuente`).toContain(`'${fuente}'`)
    }
    // Los pesos van en 0: los reparte el Líder desde «Pesos y objetivos».
    expect(sql).toContain("('Compras', 'rentabilidad_deptos', 'Rentabilidad', 'CSV', 0, 100, 1)")
    // El config jsonb guarda bandas y ponderación, y el check de `fuente`
    // vuelve a admitir EXCEL (los dos puntos de Órdenes de compra) y suma
    // FORMULARIO (los de Mercadeo), que la fusión agregó.
    expect(sql).toContain('add column if not exists config jsonb')
    expect(sql).toContain("check (fuente in ('EVALUACION', 'CSV', 'MANUAL', 'EXCEL', 'API', 'FORMULARIO'))")
  })

  it('la pantalla importa, restaura y despliega los puntos de Compras', () => {
    // Las seis claves importables entran a la cadena única de parsers…
    for (const clave of [
      'rentabilidad_deptos',
      'objetivos_ventas',
      'devoluciones_centro_depto',
      'frecuencia_despacho',
      'oc_abiertas',
      'oc_no_programadas'
    ]) {
      expect(pagina, clave).toContain(`'${clave}'`)
    }
    // …con sus títulos de importación y sus parsers.
    expect(pagina).toContain('rentabilidadDelCsv(')
    expect(pagina).toContain('objetivosDeVentas(')
    expect(pagina).toContain('frecuenciaDespachoDelCsv(')
    expect(pagina).toContain('ocAbiertasDelMatriz(')
    expect(pagina).toContain('ocNoProgramadasDelMatriz(')
    expect(pagina).toContain('devolucionesCentroDelDepartamentoCsv(')
    // Los dos de OC son EXCEL y se cruzan con el reporte de despachos.
    expect(pagina).toContain("'oc_abiertas', 'oc_no_programadas'")
    expect(pagina).toContain("leerCsvCierros(periodo, departamento, 'frecuencia_despacho')")
    // Objetivos en las ventas: hasta tres archivos con nombre fijo y
    // herencia del mes anterior desde el cierre previo.
    expect(pagina).toContain("'ventas-actual.csv'")
    expect(pagina).toContain("'ventas-anterior.csv'")
    expect(pagina).toContain("'metas.csv'")
    expect(pagina).toContain('periodoAnterior(periodo)')
    // Las bandas y la ponderación se editan desde los desplegables.
    expect(pagina).toContain('guardarBanda')
    expect(pagina).toContain('guardarPonderacion')
    expect(pagina).toContain('guardarConfig')
    // El COMPRADOR de cada departamento: se guarda en el MISMO config de
    // Rentabilidad y las tres tablas por departamento lo comparten.
    expect(pagina).toContain('guardarComprador')
    expect(pagina).toContain('compradoresDeConfig')
    expect(pagina).toContain('unirDepartamentos')
    // La identificación vive en su MODAL, con el botón en la cabecera
    // (sólo Compras), y la sugerencia sale del bono «Comprador/a».
    expect(pagina).toContain("title=\"Qué comprador lleva cada departamento\"")
    expect(pagina).toContain('DistribucionPorComprador')
    expect(pagina).toContain('listarBonosCargo')
    expect(pagina).toContain('ocupantesDeCargo')
    // Los CUATRO paneles de desglose se importan desde CierresCompras.
    expect(pagina).toContain('DetalleRentabilidad')
    expect(pagina).toContain('DetalleObjetivos')
    expect(pagina).toContain('DetalleFrecuencia')
    expect(pagina).toContain('DetalleOc')
  })

  it('los paneles de Compras viven en su propio archivo', () => {
    const paneles = fuente('../pages/CierresCompras.tsx')
    expect(paneles).toContain('export function DetalleRentabilidad')
    expect(paneles).toContain('export function DetalleObjetivos')
    expect(paneles).toContain('export function DetalleFrecuencia')
    expect(paneles).toContain('export function DetalleOc')
    // El espacio para definir las bandas: dos campos por departamento.
    expect(paneles).toContain('Banda mínima de ${f.departamento}')
    expect(paneles).toContain('Banda máxima de ${f.departamento}')
    // Y la ponderación configurable de las dos sub-reglas.
    expect(paneles).toContain('aria-label="Peso del crecimiento intermensual"')
    // LA VENTANA de distribución: la columna dejó de estar en las tablas y
    // vive en su modal, con el resumen por comprador y la tabla asignable.
    expect(paneles).toContain('export function DistribucionPorComprador')
    // El desglose POR TIENDA de Metas por ventas (el panel del «Detalles»),
    // con el desplegable de departamentos de cada sucursal.
    expect(paneles).toContain('export function DetalleMetasPorTienda')
    expect(paneles).toContain('Ver los departamentos de')
    expect(paneles).toContain('aria-expanded={abierta === t.sucursal}')
    expect(paneles).toContain('<th className="py-1 pr-4">Comprador</th>')
    expect(paneles).toContain('aria-label={`Comprador de ${departamento}`}')
    expect(paneles).toContain('ID_NOMINA_COMPRADORES')
    expect(paneles).toContain('Sin asignar')
    // El desglose de OC lista TODAS las juzgadas con su badge de estado.
    expect(paneles).toContain('r.filas.map((f, idx) => (')
    expect(paneles).toContain('<Badge color={2}>Cumple</Badge>')
    // Las tablas por departamento NO llevan la columna: sólo bandas y datos.
    const rentabilidad = paneles.slice(
      paneles.indexOf('export function DetalleRentabilidad'),
      paneles.indexOf('export function DetalleObjetivos')
    )
    expect(rentabilidad).not.toContain('CampoComprador')
    expect(rentabilidad).not.toContain('>Comprador</th>')
  })
})

describe('comparativaPreciosDelCsv · el cuadro del Dpto. de Precios', () => {
  /** La cabecera REAL de la hoja (16 columnas), como sale a CSV. */
  const CAB = [
    'DEPARTAMENTO',
    'TOTAL COMP',
    'SKU POR DEBAJO',
    'SEM 1 %',
    'TOTAL COMP',
    'SKU POR DEBAJO',
    'SEM 2 %',
    'TOTAL COMP',
    'SKU POR DEBAJO',
    'SEM 3 %',
    'TOTAL COMP',
    'SKU POR DEBAJO',
    'SEM 4 %',
    'MES',
    'AÑO',
    'TOTAL PORCENTUAL'
  ]

  /** Las filas del cuadro como el CSV que sube el Dpto. de Precios. */
  const csv = (filas: unknown[][]) => filas.map((f) => f.join(';')).join('\n')

  it('toma sólo las filas del MES y promedia la ÚLTIMA columna', () => {
    const r = comparativaPreciosDelCsv(
      csv([
        CAB,
        ['CESTA BASICA', 46, 12, 0.26, 46, 20, 0.43, 48, 17, 0.35, 48, 24, 0.5, 'NOV', 2026, 0.3875],
        ['CARNICERIA', 18, 6, 0.33, 18, 4, 0.22, 18, 12, 0.67, 18, 10, 0.55, 'NOV', 2026, 0.4425],
        // Sin TOTAL PORCENTUAL: queda fuera del promedio, pero se cuenta.
        ['LIMPIEZA', 7, 3, 0.42, 7, 4, 0.57, 7, 4, 0.57, 7, 5, 0.71, 'NOV', 2026, null],
        // OTRO MES: no entra.
        ['PAPELERIA', 7, 3, 0.42, 7, 4, 0.57, 7, 4, 0.57, 7, 5, 0.71, 'OCT', 2026, 0.57]
      ]),
      '2026-11'
    )
    // (38,75 + 44,25) / 2 = 41,5 — la de LIMPIEZA no cuenta.
    expect(r.porcentaje).toBe(41.5)
    expect(r.departamentos).toBe(3)
    expect(r.sinTotal).toBe(1)
    expect(r.mes).toBe('NOV-2026')
    expect(r.filas.map((f) => f.departamento)).toEqual(['CESTA BASICA', 'CARNICERIA', 'LIMPIEZA'])
    // Y TODAS las columnas quedan para el desglose, en %.
    expect(r.filas[0].semanas).toEqual([
      { total: 46, debajo: 12, porcentaje: 26 },
      { total: 46, debajo: 20, porcentaje: 43 },
      { total: 48, debajo: 17, porcentaje: 35 },
      { total: 48, debajo: 24, porcentaje: 50 }
    ])
    expect(r.filas[0].totalPorcentual).toBe(38.75)
    expect(r.filas[2].totalPorcentual).toBeNull()
    expect(r.resumen).toContain('3 departamentos de NOV 2026')
    expect(r.resumen).toContain('1 sin % total')
    expect(r.resumen).toContain('41.5 %')
  })

  it('si el archivo no trae el mes del cierre, corta con el nombre del mes', () => {
    const r = csv([
      CAB,
      ['PAPELERIA', 7, 3, 0.42, 7, 4, 0.57, 7, 4, 0.57, 7, 5, 0.71, 'OCT', 2026, 0.57]
    ])
    expect(() => comparativaPreciosDelCsv(r, '2026-11')).toThrow(/NOV 2026/)
    expect(() => comparativaPreciosDelCsv(r, '2026-11')).toThrow(/otro mes/)
  })

  it('con la columna «SEM 4 %» ausente se quedan las tres que haya', () => {
    // La cabecera sin el bloque COMPLETO de la semana 4 (su %, su total
    // y su «SKU por debajo»): quedan tres semanas.
    const sin4 = [...CAB.slice(0, 10), ...CAB.slice(13)]
    const r = comparativaPreciosDelCsv(
      csv([
        sin4,
        ['CESTA BASICA', 46, 12, 0.26, 46, 20, 0.43, 48, 17, 0.35, 'NOV', 2026, 0.3467]
      ]),
      '2026-11'
    )
    expect(r.filas[0].semanas).toHaveLength(3)
    expect(r.porcentaje).toBe(34.67)
  })

  it('los errores dicen qué falta y qué reporte hay que exportar', () => {
    expect(() => comparativaPreciosDelCsv('', '2026-11')).toThrow(/exportá el cuadro comparativo/)
    // Dos filas para que llegue a mirar la cabecera (con una sólo avisa
    // que el archivo está vacío)…
    expect(() => comparativaPreciosDelCsv(csv([['OTRA'], ['X']]), '2026-11')).toThrow(/Departamento/)
    // …y sólo cabecera, sin datos.
    expect(() => comparativaPreciosDelCsv(csv([CAB]), '2026-11')).toThrow(/vacío/)
  })
})
