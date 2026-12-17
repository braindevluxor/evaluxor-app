/**
 * La PLANIFICACIÓN DE VISITAS, en PDF (botón «Descargar» del planificador).
 *
 * Es lo que se manda por correo a Analistas, Gerencia de Talento Humano y
 * Coordinación de Transporte: UNA FILA POR SUCURSAL con sólo TRES
 * columnas —FECHA, SUCURSAL y EVALUADOR— más la NOTA que recuerda por
 * qué importa cumplirlas.
 *
 * `filasPlanificacion` es PURO: la pantalla pasa los planes que ya tiene
 * cargados y el test lo prueba sin tocar la base.
 *
 * Monocromo, como el resto de los PDF: negro sobre blanco y SIN `ñ`
 * (jsPDF escribe con las fuentes estándar en WinAnsi y ese carácter sale
 * corrupto).
 */
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { PlanVisita } from '../data/visitas'
import { ponerLogoAlPie, xTextoDelPie } from './marcaPie'

const MARGEN = 14
const ANCHO = 210 - MARGEN * 2 // A4 vertical, con los dos márgenes
const ALTO = 297

/**
 * LA NOTA que acompaña el correo, pedida por Gerencia: recuerda que de
 * cumplir estrictamente estas visitas depende que las sucursales se
 * revisen a tiempo para calcular sus indicadores, que son los que llegan
 * a Presidencia y a Gerencia de Recursos Humanos.
 */
export const NOTA_VISITAS =
  'Del cumplimiento estricto de estas visitas depende que las sucursales sean revisadas de manera oportuna para el cálculo de sus indicadores de gestión, los cuales deben llegar a Presidencia y a la Gerencia de Recursos Humanos para tramitar las gestiones posteriores necesarias.'

/** UNA fila: una sucursal de un día, con su evaluador. */
export interface FilaPlanificacion {
  /** `YYYY-MM-DD`. */
  fecha: string
  sucursal: string
  evaluador: string
}

/**
 * Las filas del PDF: UNA POR SUCURSAL PLANIFICADA (un día con tres
 * sucursales da tres renglones), en orden de fecha.
 *
 * SÓLO lo planificado: esto es la planificación, no el historial —lo ya
 * evaluado ya está en el sistema que lo genera.
 */
export function filasPlanificacion(planes: PlanVisita[]): FilaPlanificacion[] {
  return [...planes]
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .flatMap((p) =>
      p.sucursales.map((s) => ({
        fecha: p.fecha,
        sucursal: s.sucursalNombre || '-',
        // VARIOS evaluadores: uno por renglón dentro de la celda (la
        // tabla ya viene con `overflow: 'linebreak'`).
        evaluador: s.evaluadores.length
          ? s.evaluadores.map((v) => v.nombre).join('\n')
          : '-'
      }))
    )
}

export interface PlanificacionVisitasDatos {
  /** 'Diciembre 2026' */
  mes: string
  /** `YYYY-MM-DD` del día en que se genera. */
  generado: string
  filas: FilaPlanificacion[]
}

/** 'YYYY-MM-DD' → '16/12/2026'. */
function fechaCorta(iso: string): string {
  const [anio, mes, dia] = iso.split('-')
  if (!anio || !mes || !dia) return iso
  return `${dia}/${mes}/${anio}`
}

function slug(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export function buildPlanificacionVisitas(datos: PlanificacionVisitasDatos): jsPDF {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })

  // --- Título ---------------------------------------------------------
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(16)
  pdf.setTextColor(24, 35, 72) // el navy de la marca
  pdf.text('PLANIFICACIÓN DE VISITAS', MARGEN, 20)

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(10)
  pdf.setTextColor(100, 116, 139)
  pdf.text(`${datos.mes} · generado el ${fechaCorta(datos.generado)}`, MARGEN, 27)

  // --- La tabla: SÓLO tres columnas ------------------------------------
  if (datos.filas.length === 0) {
    pdf.setTextColor(100, 116, 139)
    pdf.text('Sin sucursales planificadas para este mes.', MARGEN, 40)
  } else {
    autoTable(pdf, {
      startY: 35,
      head: [['FECHA', 'SUCURSAL', 'EVALUADOR']],
      body: datos.filas.map((f) => [fechaCorta(f.fecha), f.sucursal, f.evaluador]),
      styles: {
        fontSize: 10,
        cellPadding: 3,
        overflow: 'linebreak',
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.1
      },
      headStyles: { fillColor: [24, 35, 72], textColor: 255, fontSize: 10 },
      columnStyles: {
        0: { cellWidth: 28 },
        1: { cellWidth: 77 },
        2: { cellWidth: 77 }
      },
      margin: { left: MARGEN, right: MARGEN }
    })
  }

  // --- LA NOTA --------------------------------------------------------
  const nota = pdf.splitTextToSize(NOTA_VISITAS, ANCHO) as string[]
  let y =
    (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 35
  y += 12
  if (y + nota.length * 4.5 > ALTO - 24) {
    pdf.addPage()
    y = 24
  }
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(10)
  pdf.setTextColor(24, 35, 72)
  pdf.text('NOTA', MARGEN, y)
  y += 5.5
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  pdf.setTextColor(71, 85, 105)
  pdf.text(nota, MARGEN, y)

  // --- Pie: de qué mes es, en todas las hojas --------------------------
  const pie = `Planificación de visitas · ${datos.mes}`
  for (let hoja = 1; hoja <= pdf.getNumberOfPages(); hoja++) {
    pdf.setPage(hoja)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7)
    pdf.setTextColor(130, 140, 150)
    ponerLogoAlPie(pdf, MARGEN, ALTO - 7)
    pdf.text(pie, xTextoDelPie(MARGEN), ALTO - 7)
  }

  return pdf
}

/** El archivo, con el nombre del mes: `planificacion-visitas-diciembre-2026.pdf`. */
export async function descargarPlanificacionVisitas(
  datos: PlanificacionVisitasDatos
): Promise<void> {
  const pdf = buildPlanificacionVisitas(datos)
  const mes = slug(datos.mes) || 'mes'
  pdf.save(`planificacion-visitas-${mes}.pdf`)
}
