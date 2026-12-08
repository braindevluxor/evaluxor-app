import autoTable from 'jspdf-autotable'
import type { jsPDF } from 'jspdf'
import type { SkuConciliacion } from '../data/cierres'
import { etiquetaPeriodo } from '../data/bonos'
import { ESTILO_TABLA, MARGEN, pintarBanda, type Geometria } from './composicion'
import { GRIS, ROJO, VERDE, type RGB } from './graficos'

/**
 * LA CONCILIACIÓN, POR TIENDA — la cara que le falta al cierre de Importados.
 *
 * La tabla POR SUCURSAL reparte los INDICADORES por tienda; ésta hace al
 * revés: desarma UN punto —la conciliación del inventario— y lo muestra con
 * lo que la pantalla muestra en su botón «Detalles»: las evaluaciones con
 * datos de cada tienda, sus SKU en las cuatro cubetas (escaneados,
 * conciliados, sobrantes y faltantes), su % y si aprueba.
 *
 * LA MISMA CUENTA QUE LA PANTALLA: el % de cada tienda sale del `promedio`
 * que trae la RPC (Match / Total SKU de ESA tienda) y el Total del período
 * es el PROMEDIO SIMPLE de esa lista —cada sucursal pesa lo misma, aunque
 * tenga una evaluación o cinco—, mientras que los SKU del Total son la SUMA
 * de las tiendas. Nada se recalcula acá: el papel no puede dar un número
 * distinto del que declara el punto.
 *
 * Sólo se pinta cuando la pantalla la arma (Importados, ver
 * `conciliacionDeImportados` en Cierres.tsx).
 */

/** Lo que hace falta para pintar la cara de conciliación por tienda. */
export interface ConciliacionPorTienda {
  /** El objetivo del punto: contra él se juzga cada tienda. */
  objetivo: number
  /** El % del período, el MISMO que declara el punto (null = sin datos). */
  promedio: number | null
  /** Evaluaciones del período CON información del ítem. */
  evaluaciones: number
  /** Los SKU sumados de todas las tiendas (los conteos sí se suman). */
  sku: SkuConciliacion
  /** Una fila por tienda, en cualquier orden: se imprime en alfabético. */
  tiendas: readonly {
    sucursal: string
    evaluaciones: number
    promedio: number | null
    sku: SkuConciliacion
  }[]
}

/** Una fila impresa: la del Total o la de una tienda, con su resultado. */
export interface FilaConciliacion {
  /** `Total del período` o el nombre de la tienda. */
  sucursal: string
  /** true en la primera fila: va con negrita y es la del punto. */
  total: boolean
  evaluaciones: number
  escaneados: number
  conciliados: number
  sobrantes: number
  faltantes: number
  pct: number | null
  resultado: 'Aprueba' | 'No aprueba' | 'Sin datos'
}

/** El resultado de un % contra el objetivo del punto (misma regla que la pantalla). */
function resultadoDe(pct: number | null, objetivo: number): FilaConciliacion['resultado'] {
  if (pct === null) return 'Sin datos'
  return pct >= objetivo ? 'Aprueba' : 'No aprueba'
}

/** `0` → `0`, `3.76` → `3,8`: el % como lo escribe la otra cara del PDF. */
function numeroPor(n: number): string {
  return n.toLocaleString('es-VE', { maximumFractionDigits: 1 })
}

/** `1234` → `1.234`: los SKU, sin decimales. */
function conteo(n: number): string {
  return n.toLocaleString('es-VE', { maximumFractionDigits: 0 })
}

/**
 * LAS FILAS DEL PAPEL: el Total del período PRIMERO (con la suma de SKU y el
 * promedio del punto) y después las tiendas en alfabético — el mismo orden
 * en que se imprime la tabla por sucursal.
 */
export function filasDeConciliacion(c: ConciliacionPorTienda): FilaConciliacion[] {
  const total: FilaConciliacion = {
    sucursal: 'Total del período',
    total: true,
    evaluaciones: c.evaluaciones,
    escaneados: c.sku.escaneados,
    conciliados: c.sku.conciliados,
    sobrantes: c.sku.sobrantes,
    faltantes: c.sku.faltantes,
    pct: c.promedio,
    resultado: resultadoDe(c.promedio, c.objetivo)
  }
  const tiendas = [...c.tiendas]
    .sort((a, b) => a.sucursal.localeCompare(b.sucursal, 'es'))
    .map<FilaConciliacion>((s) => ({
      sucursal: s.sucursal,
      total: false,
      evaluaciones: s.evaluaciones,
      escaneados: s.sku.escaneados,
      conciliados: s.sku.conciliados,
      sobrantes: s.sku.sobrantes,
      faltantes: s.sku.faltantes,
      pct: s.promedio,
      resultado: resultadoDe(s.promedio, c.objetivo)
    }))
  return [total, ...tiendas]
}

/** El color del % y del resultado: verde aprueba, rojo no, gris sin datos. */
function colorDe(fila: FilaConciliacion): RGB {
  if (fila.resultado === 'Sin datos') return GRIS
  return fila.resultado === 'Aprueba' ? VERDE : ROJO
}

/** Las celdas numéricas: a la derecha, y en negrita en la fila del Total. */
function estilos(fila: FilaConciliacion): { halign: 'right'; fontStyle: 'bold' | 'normal' } {
  return { halign: 'right', fontStyle: fila.total ? 'bold' : 'normal' }
}

/** Lo que dice el pie, para que el papel explique la cuenta. */
export function notasDeConciliacion(c: ConciliacionPorTienda): string[] {
  return [
    'Cada tienda con sus SKU del período: «Conciliados» cuadran, «Sobrantes» tienen de más y «Faltantes» de menos.',
    'La conciliación de cada tienda es conciliados / escaneados x 100; el Total del período es el PROMEDIO SIMPLE de las tiendas —cada una pesa lo mismo, aunque tenga una evaluación o cinco—.',
    `Sólo entran las evaluaciones con información del ítem (las en blanco o «No aplica» no cuentan). Aprueba desde ${numeroPor(c.objetivo)}%.`
  ]
}

/**
 * LA PÁGINA, en horizontal — ocho columnas no entran en vertical. Misma
 * banda y mismo pie que las otras caras del cierre.
 *
 * Devuelve el ALTO de la hoja creada, para que quien llama lo registre y el
 * pie caiga al fondo de CADA hoja (ver `altoDePagina`).
 */
export function pintarPaginaConciliacion(
  pdf: jsPDF,
  c: ConciliacionPorTienda,
  datos: {
    departamento: string
    periodo: string
    cerradoEn: string | null
    hoy: string
  }
): number {
  pdf.addPage('a4', 'landscape')
  // El ancho y el alto se releen DESPUÉS del addPage: antes siguen siendo
  // los de la hoja anterior (portrait).
  const geo: Geometria = {
    y: MARGEN,
    anchoUtil: pdf.internal.pageSize.getWidth() - MARGEN * 2,
    ancho: pdf.internal.pageSize.getWidth(),
    alto: pdf.internal.pageSize.getHeight()
  }

  geo.y = pintarBanda(
    pdf,
    `Cierre de KPI - ${datos.departamento} - Conciliación por tienda`,
    `${etiquetaPeriodo(datos.periodo)}${datos.cerradoEn ? ` - CERRADO el ${datos.cerradoEn}` : ''} - emitido ${datos.hoy}`,
    geo
  )

  const filas = filasDeConciliacion(c)
  const anchoSucursal = 54
  const anchoColumna = (geo.anchoUtil - anchoSucursal) / 7

  autoTable(pdf, {
    ...ESTILO_TABLA,
    head: [
      [
        'Sucursal',
        'Evaluaciones',
        'SKU escaneados',
        'Conciliados',
        'Sobrantes',
        'Faltantes',
        'Conciliación',
        'Resultado'
      ]
    ],
    body: filas.map((f) => [
      {
        content: f.sucursal,
        styles: { fontStyle: (f.total ? 'bold' : 'normal') as 'bold' | 'normal' }
      },
      { content: conteo(f.evaluaciones), styles: estilos(f) },
      { content: conteo(f.escaneados), styles: estilos(f) },
      { content: conteo(f.conciliados), styles: estilos(f) },
      { content: conteo(f.sobrantes), styles: estilos(f) },
      { content: conteo(f.faltantes), styles: estilos(f) },
      {
        content: f.pct === null ? '—' : `${numeroPor(f.pct)}%`,
        styles: { ...estilos(f), textColor: colorDe(f) }
      },
      {
        content: f.resultado,
        styles: {
          halign: 'center' as const,
          textColor: colorDe(f),
          fontStyle: 'bold' as const
        }
      }
    ]),
    startY: geo.y + 2,
    margin: { top: MARGEN, right: MARGEN, bottom: MARGEN, left: MARGEN },
    styles: { ...ESTILO_TABLA.styles, fontSize: 8, cellPadding: [2, 2.5] },
    headStyles: { ...ESTILO_TABLA.headStyles, fontSize: 8 },
    columnStyles: {
      0: { cellWidth: anchoSucursal },
      // Las seis numéricas a la derecha; Conciliación también, Resultado al centro.
      ...Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [i + 1, { cellWidth: anchoColumna, halign: 'right' as const }])
      ),
      7: { cellWidth: anchoColumna, halign: 'center' as const }
    }
  })

  // La nota, debajo de la tabla (o de la última página, si hay varias).
  const y =
    (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? geo.y + 20
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7.5)
  pdf.setTextColor(...GRIS)
  let notaY = y + 5
  for (const nota of notasDeConciliacion(c)) {
    const lineas = pdf.splitTextToSize(nota, geo.anchoUtil)
    pdf.text(lineas, MARGEN, notaY)
    notaY += lineas.length * 3.4
  }

  return pdf.internal.pageSize.getHeight()
}
