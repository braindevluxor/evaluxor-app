import { describe, expect, it } from 'vitest'
import type { jsPDF } from 'jspdf'
import { notaDeCierre, type CierreIndicador } from '../data/cierres'
import { buildCierreKpi, filasDeCierre, altoDePagina, type CierreKpiDatos } from './cierreKpi'
import type { MatrizPorSucursal } from './cierrePorSucursal'
import type { MatrizPorComprador } from './cierrePorComprador'

/**
 * EL CIERRE DE KPI EN PAPEL.
 *
 * Dos niveles, como en el resto de los PDF del repo: las FILAS se prueban
 * como dato (qué imprime cada columna) y el documento como TEXTO (lo que
 * dice), leyendo el archivo crudo con los paréntesis que jsPDF escapa.
 *
 * Lo importante acá es la CONSISTENCIA: el papel tiene que dar la misma nota
 * que `notaDeCierre`, o el resultado final no sirve para firmar.
 */

function texto(pdf: jsPDF): string {
  return pdf.output().replace(/\\\(/g, '(').replace(/\\\)/g, ')')
}

/** Un indicador completo, con lo que haga falta encima. */
function ind(parcial: Partial<CierreIndicador> & { id: string; clave: string; nombre: string }): CierreIndicador {
  return {
    departamento: 'Inventario',
    fuente: 'CSV',
    modulo: null,
    item: null,
    modulos: null,
    peso: 25,
    objetivo: 95,
    banda_min: null,
    banda_max: null,
    sku_departamento: null,
    proporcional: false,
    config: null,
    crecimiento_min: null,
    orden: 1,
    activo: true,
    ...parcial
  }
}

const CONCILIACION = ind({ id: 'i1', clave: 'conciliacion', nombre: 'Conciliación del inventario' })
const SALDOS = ind({ id: 'i2', clave: 'saldos', nombre: 'Saldos negativos', peso: 15, objetivo: 100 })
const BOTES = ind({ id: 'i3', clave: 'botes', nombre: 'Gestión de botes', peso: 60, orden: 2 })

function datos(parcial: Partial<CierreKpiDatos> = {}): CierreKpiDatos {
  return {
    departamento: 'Inventario',
    periodo: '2026-11',
    estado: 'ABIERTO',
    nota: notaDeCierre([CONCILIACION, SALDOS, BOTES], { i1: 100, i2: 100, i3: 95 }),
    notaCerrada: null,
    cerradoEn: null,
    indicadores: [CONCILIACION, SALDOS, BOTES],
    valores: { i1: '100', i2: '100', i3: '95' },
    ...parcial
  }
}

describe('filasDeCierre · la tabla que se imprime', () => {
  it('una fila por punto, con su fuente, peso, objetivo, % y resultado', () => {
    const filas = filasDeCierre([CONCILIACION, SALDOS, BOTES], { i1: '100', i2: '80', i3: '' })
    expect(filas).toEqual([
      {
        punto: 'Conciliación del inventario',
        fuente: 'Importación CSV',
        peso: 25,
        objetivo: '95%',
        declarado: 100,
        resultado: 'Aprobado',
        aporte: null
      },
      // 80 < 100: no aprueba, y con el campo vacío es «Sin declarar» y no 0.
      { punto: 'Saldos negativos', fuente: 'Importación CSV', peso: 15, objetivo: '100%', declarado: 80, resultado: 'No aprueba', aporte: null },
      { punto: 'Gestión de botes', fuente: 'Importación CSV', peso: 60, objetivo: '95%', declarado: null, resultado: 'Sin declarar', aporte: null }
    ])
  })

  it('un punto SIN META que no prorratea aporta el peso ENTERO', () => {
    // Sin meta y NO proporcional (una excepción puntual hecha a mano):
    // paga el peso enteroy el «Resultado» tiene que decir5 — no el aporte
    // proporcional, que sería1 con el20 %.
    const botes = ind({
      id: 'b',
      clave: 'botes_red',
      nombre: 'Botes',
      peso: 5,
      objetivo: 0,
      proporcional: false
    })
    const filas = filasDeCierre([botes], { b: '20' })

    expect(filas[0].objetivo).toBe('Peso entero')
    expect(filas[0].aporte).toBe(5)
    expect(filas[0].resultado).toBe('Aprobado')
    // …y la nota le da los5 enteros (misma cuenta).
    expect(notaDeCierre([botes], { b: 20 }).nota).toBe(5)
  })

  it('los puntos PRORRATEADOS sin meta llevan su APORTE en vez de «Aprobado»', () => {
    // Objetivo0 = no hay meta:72 % de un peso de5 =3,6 y28,67 % de un
    // peso de10 =2,87. Es el número que el equipo está calculando a mano.
    const monitores = ind({
      id: 'm',
      clave: 'reporte_monitores',
      nombre: 'Reporte de monitores',
      peso: 5,
      objetivo: 0,
      proporcional: true
    })
    const carnes = ind({
      id: 'c',
      clave: 'distribucion_carnes',
      nombre: 'Distribución de carnes',
      peso: 10,
      objetivo: 0,
      proporcional: true
    })
    const filas = filasDeCierre([monitores, carnes], { m: '72', c: '28,67' })

    // La columna «Objetivo o banda» dice «Prorrateado»…
    expect(filas.map((f) => f.objetivo)).toEqual(['Prorrateado', 'Prorrateado'])
    // …el aporte va en su campo…
    expect(filas.map((f) => f.aporte)).toEqual([3.6, 2.87])
    // …y sin declarar no hay aporte que mostrar.
    const sinDato = filasDeCierre([monitores], { m: '' })
    expect(sinDato[0].aporte).toBeNull()
  })

  it('la columna «Objetivo o banda» es la MISMA que pinta la pantalla', () => {
    const conBanda = ind({ id: 'r', clave: 'rentabilidad', nombre: 'Rentabilidad', banda_min: 31, banda_max: 34 })
    const conCrecimiento = ind({
      id: 'c',
      clave: 'redes_cuentas',
      nombre: 'Redes sociales',
      fuente: 'FORMULARIO',
      crecimiento_min: 5
    })
    const queNoBaje = ind({
      id: 'q',
      clave: 'recaudacion_objetivo',
      nombre: 'Recaudación',
      fuente: 'FORMULARIO',
      crecimiento_min: 0
    })
    const conTolerancia = ind({
      id: 't',
      clave: 'rotacion_personal',
      nombre: 'Rotación de personal',
      fuente: 'API',
      config: { tolerancia: 3 }
    })
    // JUEGA Y GANA trae `crecimiento_min` como las otras métricas de
    // Redes, pero NO es lo que manda: su meta son los días del mes. Como
    // la fila de grupo es UNA, la meta imprime las DOS reglas del grupo.
    const juegaGana = ind({
      id: 'j',
      clave: 'redes_juega_gana',
      nombre: 'Redes sociales · Juega y gana',
      fuente: 'FORMULARIO',
      crecimiento_min: 5
    })
    const filas = filasDeCierre([conBanda, conCrecimiento, queNoBaje, conTolerancia, juegaGana], {})
    expect(filas.map((f) => f.objetivo)).toEqual([
      '31–34%',
      '+5 % crec. · 1 concurso/día',
      'Que no baje',
      '95% (tol 3%)'
    ])
  })

  it('las columnas de la fuente dicen de DÓNDE sale el número', () => {
    const filas = filasDeCierre(
      [
        ind({ id: 'a', clave: 'x', nombre: 'X', fuente: 'EVALUACION' }),
        ind({ id: 'b', clave: 'y', nombre: 'Y', fuente: 'API' }),
        ind({ id: 'c', clave: 'z', nombre: 'Z', fuente: 'MANUAL' }),
        ind({ id: 'd', clave: 'w', nombre: 'W', fuente: 'EXCEL' }),
        ind({ id: 'e', clave: 'v', nombre: 'V', fuente: 'FORMULARIO' }),
        ind({ id: 'f', clave: 'delivery_red', nombre: 'Delivery', fuente: 'CSV' }),
        ind({ id: 'g', clave: 'metas_ventas', nombre: 'Metas por ventas', fuente: 'CSV' })
      ],
      {}
    )
    expect(filas.map((f) => f.fuente)).toEqual([
      'Evaluación',
      'Consulta a API',
      'Declarado a mano',
      'Importación Excel',
      'Formulario',
      'Del cierre de Mercadeo',
      'Del cierre de Compras'
    ])
  })

  it('un grupo de formularios es UNA fila: suma de pesos y promedio de %', () => {
    // Los cinco de «Redes sociales», como los pinta la pantalla.
    const redes = ['redes_cuentas', 'redes_interacciones', 'redes_likes', 'redes_seguidores', 'redes_juega_gana'].map(
      (clave, k) =>
        ind({
          id: `r${k}`,
          clave,
          nombre: `Redes sociales · ${clave}`,
          fuente: 'FORMULARIO',
          peso: 4,
          crecimiento_min: 5
        })
    )
    const valores = Object.fromEntries(redes.map((r, k) => [r.id, k === 4 ? '80' : '100']))

    const filas = filasDeCierre(redes, valores)
    expect(filas).toHaveLength(1)
    expect(filas[0].punto).toBe('Redes sociales')
    expect(filas[0].peso).toBe(20)
    // Promedio de cuatro 100 y un 80 = 96.
    expect(filas[0].declarado).toBe(96)
    // Todos aprueban (96 >= 100? no) — el grupo aprueba sólo si aprueban TODOS.
    expect(filas[0].resultado).toBe('No aprueba')

    // Y si el último llega, el grupo entero aprueba.
    const todos = filasDeCierre(redes, Object.fromEntries(redes.map((r) => [r.id, '100'])))
    expect(todos[0].resultado).toBe('Aprobado')
  })

  it('un grupo con un miembro SIN DECLARAR queda sin declarar, no promediado', () => {
    const acuerdos = ['acuerdos_negociacion', 'acuerdos_recaudacion'].map((clave, k) =>
      ind({ id: `a${k}`, clave, nombre: `Acuerdos · ${clave}`, fuente: 'FORMULARIO', peso: 3, crecimiento_min: 5 })
    )
    const filas = filasDeCierre(acuerdos, { a0: '100' })
    expect(filas).toHaveLength(1)
    expect(filas[0].declarado).toBeNull()
    expect(filas[0].resultado).toBe('Sin declarar')
  })

  it('los indicadores inactivos no imprimen ni pesan', () => {
    const inactivo = ind({ id: 'i9', clave: 'x', nombre: 'Borrado', activo: false })
    expect(filasDeCierre([CONCILIACION, inactivo], { i1: '100' })).toHaveLength(1)
  })

  it('la suma de los pesos de las filas APROBADAS es la nota de la pantalla', () => {
    // Sin puntos proporcionales la nota ES la suma de los pesos aprobados:
    // si el papel y `notaDeCierre` discrepan, el resultado no sirve.
    const indicadores = [CONCILIACION, SALDOS, BOTES]
    const valores = { i1: '100', i2: '70', i3: '95' }
    const filas = filasDeCierre(indicadores, valores)
    const sumaAprobadas = filas.filter((f) => f.resultado === 'Aprobado').reduce((s, f) => s + f.peso, 0)
    expect(sumaAprobadas).toBe(notaDeCierre(indicadores, { i1: 100, i2: 70, i3: 95 }).nota)
    expect(sumaAprobadas).toBe(85)
  })
})

describe('buildCierreKpi · el papel', () => {
  it('dice qué corte es, con la nota y las columnas de cada KPI', () => {
    const t = texto(buildCierreKpi(datos()))
    expect(t).toContain('Cierre de KPI - Inventario')
    expect(t).toContain('Noviembre 2026')
    expect(t).toContain('Punto')
    expect(t).toContain('Fuente')
    expect(t).toContain('Peso')
    expect(t).toContain('Objetivo o banda')
    expect(t).toContain('% declarado')
    expect(t).toContain('Resultado')
    expect(t).toContain('Conciliaci')
    expect(t).toContain('Aprobado')
    expect(t).toContain('Firmas')
  })

  it('con el corte ABIERTO se marca como borrador: no promete una nota final', () => {
    const t = texto(buildCierreKpi(datos()))
    expect(t).toContain('ABIERTO (borrador, sin cerrar)')
    expect(t).toContain('se congela al cerrar')
    // La nota en vivo sí aparece, pero como lo que vale hoy.
    expect(t).toContain('Resumen')
  })

  it('con el corte CERRADO imprime la nota con la que cerró, no la recalculada', () => {
    const t = texto(
      buildCierreKpi(
        datos({
          estado: 'CERRADO',
          notaCerrada: 73.5,
          cerradoEn: '2026-12-07T10:00:00+00:00',
          // La pantalla calcularía otra cosa: manda la que cerró.
          nota: notaDeCierre([CONCILIACION, SALDOS, BOTES], { i1: 100, i2: 100, i3: 100 })
        })
      )
    )
    expect(t).toContain('CERRADO el 07/12/2026')
    expect(t).toContain('73,5')
    // El párrafo de arriba, que sólo aparece con el corte cerrado (jsPDF
    // parte el renglón, así que se afirma al inicio y no a la frase entera).
    expect(t).toContain('Resultado final del corte de indicadores')
    expect(t).not.toContain('borrador')
  })

  it('las MODIFICACIONES van al papel, antes del resumen', () => {
    const t = texto(
      buildCierreKpi(
        datos({
          cambios: [
            {
              comentario: 'Correccion de devoluciones',
              nota_anterior: 60,
              nota_nueva: 75,
              valores: [],
              created_at: '2026-12-22T10:00:00'
            }
          ]
        })
      )
    )
    // La fecha, el por qué y la nota salen ANTES del resumen: es lo
    // primero que hay que leer en un corte que no quedó como cerró. La
    // línea es corta a propósito (jsPDF parte los renglones largos).
    expect(t).toContain('Modificado el 22/12/2026: Correccion de devoluciones (nota 60 a 75).')
    // Sin modificaciones registradas, no aparece.
    expect(texto(buildCierreKpi(datos()))).not.toContain('Modificado el')
  })

  it('una nota que no suma 100 se avisa en el papel', () => {
    const roto = [CONCILIACION, SALDOS]
    const t = texto(
      buildCierreKpi(
        datos({
          indicadores: roto,
          valores: { i1: '100', i2: '100' },
          nota: notaDeCierre(roto, { i1: 100, i2: 100 })
        })
      )
    )
    expect(t).toContain('Los pesos suman 40 y no 100')
  })

  it('sin puntos cargados el papel lo dice en vez de salir vacío', () => {
    const t = texto(
      buildCierreKpi(datos({ indicadores: [], valores: {}, nota: notaDeCierre([], {}) }))
    )
    expect(t).toContain('no tiene puntos cargados')
  })

  /** La matriz por sucursal, armada a mano (el armado se prueba aparte). */
  const MATRIZ: MatrizPorSucursal = {
    columnas: [
      {
        clave: 'gestion_operativa',
        nombre: 'Gestión operativa',
        fuente: 'evaluacion',
        declarado: 92,
        puntos: 27.6
      },
      {
        clave: 'distribucion_carnes',
        nombre: 'Distribución de carnes',
        fuente: 'manual',
        declarado: 80,
        puntos: 8
      }
    ],
    filas: [
      {
        sucursal: 'Acacias',
        celdas: [
          { texto: '96', ok: true, puntos: 28.8 },
          { texto: '—', ok: null, puntos: null }
        ],
        puntos: 28.8
      },
      {
        sucursal: 'El Bosque',
        celdas: [
          { texto: '70', ok: false, puntos: 21 },
          { texto: '—', ok: null, puntos: null }
        ],
        puntos: 21
      }
    ],
    sinDesglose: 1
  }

  it('con porSucursal, el documento agrega la SEGUNDA cara: la tabla por tienda', () => {
    const pdf = buildCierreKpi(datos({ porSucursal: MATRIZ }))
    expect(pdf.getNumberOfPages()).toBe(2)
    const t = texto(pdf)
    expect(t).toContain('Por sucursal')
    expect(t).toContain('Acacias')
    expect(t).toContain('El Bosque')
    // La fila de pie con el % DECLARADO de cada punto.
    expect(t).toContain('Corte (declarado)')
    expect(t).toContain('92%')
    // …y los DOS números de cada celda: el % de la tienda y, debajo, los
    // PUNTOS que ese % vale para el indicador (el pie, también).
    expect(t).toContain('28,8') // Acacias en Gestión operativa:30 ×96/100
    expect(t).toContain('27,6') // el pie:30 ×92/100
    // …y el formato completo, en UNA línea.
    expect(t).toContain('96% / 28,8')
    // …y la columna del TOTAL de la fila, al final.
    expect(t).toContain('Puntos totales')
  })

  it('el Resumen lleva el PROMEDIO de los puntos por sucursal, aparte de la nota', () => {
    // Es un dato del papel: la nota sigue saliendo de `notaDeCierre` y
    // ésta es la5ª celda, con las tiendas que traen ALGÚN número.
    const conDato = texto(buildCierreKpi(datos({ porSucursal: MATRIZ, puntosPorSucursal: 24.9 })))
    expect(conDato).toContain('Promedio por sucursal')
    expect(conDato).toContain('24,9')

    // Sin el dato (o sin tabla), la columna no aparece.
    const sinDato = texto(buildCierreKpi(datos({ porSucursal: MATRIZ })))
    expect(sinDato).not.toContain('Promedio por sucursal')
  })

  it('sin porSucursal sale como siempre: una sola hoja', () => {
    const pdf = buildCierreKpi(datos())
    expect(pdf.getNumberOfPages()).toBe(1)
    expect(texto(pdf)).not.toContain('Por sucursal')
  })

  it('con la matriz vacía no se pinta la hoja de más', () => {
    const pdf = buildCierreKpi(datos({ porSucursal: { ...MATRIZ, filas: [] } }))
    expect(pdf.getNumberOfPages()).toBe(1)
  })

  it('con 16 tiendas la tabla cabe en UNA hoja y deja sitio para la nota', () => {
    // La cara por sucursal imprime «66% / 4» en cada celda: con16
    // filas la tabla se estira y, si no cabe, autoTable la parte en dos
    // hojas y la nota del pie se queda sin espacio.
    const sucursales = [
      'Circulo Militar', 'El Bosque', 'El Castaño', 'Euromaxx Villas de Aragua', 'Guacara',
      'IPSFA Barquisimeto', 'IPSFA Maracay', 'La Mora', 'La Victoria', 'Las Acacias',
      'Naguanagua', 'Oficina Central', 'San Diego', 'San Juan', 'Santa Rita', 'Tucacas'
    ]
    const columnas = MATRIZ.columnas.concat(
      MATRIZ.columnas.map((c, i) => ({ ...c, clave: `x${i}`, nombre: `Otro punto ${i}` }))
    )
    const matriz: MatrizPorSucursal = {
      columnas,
      filas: sucursales.map((s) => ({
        sucursal: s,
        celdas: columnas.map(() => ({ texto: '96', ok: true, puntos: 28.8 })),
        puntos: Math.round(28.8 * columnas.length * 100) / 100
      })),
      sinDesglose: 0
    }

    const pdf = buildCierreKpi(datos({ porSucursal: matriz }))
    // El consolidado y la tabla, juntos: la cara NO se parte.
    expect(pdf.getNumberOfPages()).toBe(2)
    const finalY = (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0
    // La hoja horizontal tiene196 mm hasta el fondo (210 −14 de margen) y
    // la nota ocupa hasta ~22 mm: si la tabla pasa de174, se le pega.
    expect(finalY).toBeLessThan(174)
  })

  /** La tabla de Compras, armada a mano (el armado se prueba aparte). */
  const MATRIZ_COMPRADOR: MatrizPorComprador = {
    columnas: [
      {
        clave: 'rentabilidad_deptos',
        nombre: 'Rentabilidad',
        fuente: 'departamento',
        declarado: 80,
        puntos: 16
      },
      {
        clave: 'frecuencia_despacho',
        nombre: 'Frecuencia de despachos',
        fuente: 'manual',
        declarado: null,
        puntos: null
      }
    ],
    filas: [
      {
        sucursal: 'Ana Pérez',
        celdas: [
          { texto: '30%', ok: true, puntos: 6 },
          { texto: '—', ok: null, puntos: null }
        ],
        puntos: 6
      },
      {
        sucursal: 'Sin asignar',
        celdas: [
          { texto: '10%', ok: false, puntos: 2 },
          { texto: '—', ok: null, puntos: null }
        ],
        puntos: 2
      }
    ],
    sinDesglose: 1
  }

  it('con porComprador, el documento agrega la cara de COMPRAS', () => {
    const pdf = buildCierreKpi(datos({ porComprador: MATRIZ_COMPRADOR }))
    expect(pdf.getNumberOfPages()).toBe(2)
    const t = texto(pdf)
    expect(t).toContain('Por comprador')
    expect(t).toContain('Ana P')
    expect(t).toContain('Sin asignar')
    // La fila de total, con el % declarado del punto.
    expect(t).toContain('80%')
    // Las notas explican qué es el promedio y qué el % de departamentos.
    expect(t).toContain('PROMEDIO')
  })

  it('porComprador sin filas no abre la hoja', () => {
    const pdf = buildCierreKpi(datos({ porComprador: { ...MATRIZ_COMPRADOR, filas: [] } }))
    expect(pdf.getNumberOfPages()).toBe(1)
  })

  it('el alto de cada hoja sale del REGISTRO, no de la última agregada', () => {
    // `internal.pageSize` queda en210 con una cara horizontal: sin el
    // registro, el pie de la vertical salía a media página.
    expect(altoDePagina(1, [297, 210])).toBe(297)
    expect(altoDePagina(2, [297, 210])).toBe(210)
    // Una hoja que no se registró (una tabla partida) toma la última
    // conocida; sin nada, el A4 vertical con el que nace el documento.
    expect(altoDePagina(3, [297, 210])).toBe(210)
    expect(altoDePagina(1, [])).toBe(297)
  })

  it('con porComprador el documento queda con sus tres hojas', () => {
    const pdf = buildCierreKpi(datos({ porSucursal: MATRIZ, porComprador: MATRIZ_COMPRADOR }))
    expect(pdf.getNumberOfPages()).toBe(3)
    expect(texto(pdf)).toContain('Por comprador')
    // …y con sólo el consolidado, una.
    expect(buildCierreKpi(datos()).getNumberOfPages()).toBe(1)
  })
})
