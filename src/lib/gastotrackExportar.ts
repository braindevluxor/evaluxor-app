/**
 * LA EXPORTACIÓN DEL REGISTRO DE GASTOTRACK — CSV, XLSX y PDF.
 * --------------------------------------------------------------
 * Tres formatos del MISMO conjunto de filas (las que el usuario filtró):
 *
 *  - **CSV**: el formato del export de AppSheet que entró — UTF-8 con BOM,
 *    separador `;`, coma decimal y fechas dd/mm/aaaa —, así el archivo que
 *    sale de acá se abre igual que el que se importó.
 *  - **XLSX**: con el escritor propio del repo (`crearXlsx`): encabezado
 *    en negritas, fila 1 congelada y autofiltro, sin dependencias.
 *  - **PDF**: A4 horizontal con `jspdf-autotable` y el logo al pie de cada
 *    hoja (mismas convenciones que los PDF del repo). Ojo: jsPDF escribe
 *    en WinAnsi, así que `·`, `—` y `…` se sanean antes de escribir.
 */
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { crearXlsx, type CeldaExcel } from './xlsx'
import { ponerLogoAlPie, xTextoDelPie } from './pdf/marcaPie'
import type { GastoTrack } from './data/gastotrack'

export type FormatoExport = 'csv' | 'xlsx' | 'pdf'

/**
 * El PDF se corta en 5.000 renglones: `jspdf-autotable` con 34.174 filas
 * arma cientos de páginas y se cuelga el navegador. CSV y Excel —que
 * aguantan el registro entero— son el camino para el histórico completo.
 */
export const TOPE_PDF = 5000

const MARGEN = 12
const nf = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const COLUMNAS = [
  'Fecha',
  'Departamento',
  'Sucursal',
  'Razón social',
  'Proveedor',
  'Concepto',
  'N° factura',
  'Método de pago',
  'Monto BS.',
  'Total USD',
  'Observaciones',
]

/** `2026-12-13` → `13/12/2026`; fecha vacía (filas viejas) → vacío. */
function fechaCorta(iso: string | null): string {
  if (!iso) return ''
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

/** Una fila en el orden de `COLUMNAS`: fechas ya formateadas, números crudos. */
function valores(g: GastoTrack): CeldaExcel[] {
  return [
    fechaCorta(g.fecha),
    g.departamento,
    g.sucursal,
    g.razon_social,
    g.proveedor,
    g.concepto,
    g.numero_factura,
    g.metodo_pago,
    g.monto_bs,
    g.total,
    g.observaciones,
  ]
}

/** El CSV: `;` como separador (como el de AppSheet) y coma decimal. */
function csvDe(gastos: GastoTrack[]): string {
  const linea = (celdas: CeldaExcel[]): string =>
    celdas
      .map((c) => {
        const t = c === null || c === undefined ? '' : typeof c === 'number' ? String(c).replace('.', ',') : String(c)
        return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
      })
      .join(';')
  return '\uFEFF' + [COLUMNAS as CeldaExcel[], ...gastos.map(valores)].map(linea).join('\r\n')
}

/** jsPDF escribe en WinAnsi: fuera los caracteres que salen corruptos. */
function paraPdf(texto: string): string {
  return texto.replace(/[\u2014\u2026\u00B7]/g, '-')
}

function descargar(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob)
  try {
    const enlace = document.createElement('a')
    enlace.href = url
    enlace.download = nombre
    document.body.appendChild(enlace)
    enlace.click()
    enlace.remove()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

function pdfDe(gastos: GastoTrack[], nombre: string, subtitulo: string): void {
  const completo = gastos.length
  const filas = gastos.slice(0, TOPE_PDF)
  const nota = completo > TOPE_PDF ? ` - PDF: primeros ${TOPE_PDF} de ${completo} gastos` : ''

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const alto = doc.internal.pageSize.getHeight()

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text('GastoTrack - Registro de gastos', MARGEN, 14)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(90, 100, 110)
  doc.text(paraPdf(subtitulo + nota), MARGEN, 19)
  doc.setTextColor(0)

  autoTable(doc, {
    head: [COLUMNAS],
    body: filas.map((g) =>
      valores(g).map((c) => (typeof c === 'number' ? nf.format(c) : paraPdf(c ?? '') || '-'))
    ),
    startY: 24,
    margin: { top: MARGEN, right: MARGEN, bottom: 14, left: MARGEN },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7,
      cellPadding: 1.2,
      textColor: 0,
      lineColor: [200, 210, 220],
      lineWidth: 0.2,
      overflow: 'linebreak',
      valign: 'top',
    },
    headStyles: { fontStyle: 'bold', fillColor: [241, 245, 249], textColor: 0 },
    columnStyles: { 8: { halign: 'right' }, 9: { halign: 'right' } },
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
  })

  // El pie con el logo, en TODAS las hojas (misma banda que el resto de
  // los PDF del repo).
  const hoy = fechaCorta(new Date().toISOString().slice(0, 10))
  for (let pagina = 1; pagina <= doc.getNumberOfPages(); pagina++) {
    doc.setPage(pagina)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(130, 140, 150)
    ponerLogoAlPie(doc, MARGEN, alto - 6)
    doc.text(
      paraPdf(`GastoTrack - ${filas.length} gastos - exportado ${hoy}`),
      xTextoDelPie(MARGEN),
      alto - 6
    )
  }

  doc.save(`${nombre}.pdf`)
}

/**
 * Baja el conjunto de filas en el formato elegido. `subtitulo` describe
 * los filtros activos (va en el PDF y en el nombre no: el nombre sólo
 * lleva la fecha de hoy).
 */
export function exportarGastos(
  gastos: GastoTrack[],
  formato: FormatoExport,
  nombreBase: string,
  subtitulo: string
): void {
  if (formato === 'csv') {
    descargar(new Blob([csvDe(gastos)], { type: 'text/csv;charset=utf-8' }), `${nombreBase}.csv`)
    return
  }
  if (formato === 'xlsx') {
    const bytes = crearXlsx([{ nombre: 'Gastos', filas: [COLUMNAS as CeldaExcel[], ...gastos.map(valores)] }])
    descargar(
      new Blob([new Uint8Array(bytes)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${nombreBase}.xlsx`
    )
    return
  }
  pdfDe(gastos, nombreBase, subtitulo)
}
