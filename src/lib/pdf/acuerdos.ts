/**
 * LOS DOS DOCUMENTOS QUE SE BAJAN DE ACUERDOS COMERCIALES
 * -------------------------------------------------------
 *   1. CONTRATO DE ARRENDAMIENTO de un acuerdo, generado a partir de los
 *      datos cargados en la app (partes, espacio, vigencia, monto, días de
 *      corte, cronograma) con cláusulas estándar y líneas de firma.
 *   2. RELACIÓN DE PENDIENTES POR COBRAR de un proveedor, para mandársela:
 *      totales (atrasado / vence hoy / exigible) y el detalle de las cuotas.
 *
 * Mismas convenciones que el resto de los PDF del repo (ver
 * `reporteModulo.ts`): A4 vertical, helvetica, negro sobre blanco, tablas
 * con `jspdf-autotable` y el logo al pie de TODAS las hojas. Ojo con los
 * caracteres: jsPDF escribe con las fuentes estándar en WinAnsi, así que
 * acá no se usan `·`, `—` ni `…` (salen corruptos) — sólo acentos y `|`.
 */
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { fechasDeCobro, hoyISO, usd } from '../acuerdos'
import type { AcuerdoConRelacion, Proveedor } from '../data/acuerdos'
import { ponerLogoAlPie, xTextoDelPie } from './marcaPie'

const MARGEN = 14
const TAMANO_FUENTE = 10

/** `2026-11-30` → `30/11/2026`. */
function fechaCorta(iso: string): string {
  if (!iso) return '-'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

/** `100% HECHO EN VENEZUELA` → `100-hecho-en-venezuela` (para el nombre del archivo). */
function slug(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** Los datos de contacto que comparten los dos documentos. */
export interface PersonaPdf {
  nombre: string
  rif: string
  contacto: string
  telefono: string
  correo: string
}

/**
 * La planta de las hojas: devuelve el documento junto con los ayudantes que
 * escriben en él (título de sección, párrafo, tabla y pie). Es el mismo
 * patrón que `buildReporteModulo`, sacado a una fábrica para que los dos
 * documentos lo compartan sin duplicar sesenta líneas.
 */
function planta() {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: false })
  const ancho = pdf.internal.pageSize.getWidth()
  const alto = pdf.internal.pageSize.getHeight()
  const anchoUtil = ancho - MARGEN * 2
  let y = MARGEN

  /** Párrafo corriente, con salto de hoja automático. */
  const textoLinea = (value: string, options: { bold?: boolean; size?: number; gap?: number } = {}) => {
    const size = options.size ?? TAMANO_FUENTE
    pdf.setFont('helvetica', options.bold ? 'bold' : 'normal')
    pdf.setFontSize(size)
    pdf.setTextColor(0, 0, 0)
    const lineas = pdf.splitTextToSize(value, anchoUtil) as string[]
    const altoLinea = size * 0.42
    if (y + lineas.length * altoLinea > alto - MARGEN) {
      pdf.addPage()
      y = MARGEN
    }
    pdf.text(lineas, MARGEN, y)
    y += lineas.length * altoLinea + (options.gap ?? 2)
  }

  /** Título de sección, con la línea debajo. */
  const tituloSeccion = (value: string) => {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(TAMANO_FUENTE)
    pdf.setTextColor(0, 0, 0)
    const lineas = pdf.splitTextToSize(value, anchoUtil) as string[]
    const altoLinea = 5.2
    const separacionLinea = 8
    const espacioPosterior = 8
    const desplazamientoLinea = Math.max(0, lineas.length - 1) * altoLinea + separacionLinea
    if (y + desplazamientoLinea + espacioPosterior > alto - MARGEN) {
      pdf.addPage()
      y = MARGEN
    }
    lineas.forEach((linea, index) => pdf.text(linea, MARGEN, y + index * altoLinea))
    pdf.setDrawColor(0)
    pdf.setLineWidth(0.25)
    const posicionLinea = y + desplazamientoLinea
    pdf.line(MARGEN, posicionLinea, ancho - MARGEN, posicionLinea)
    y = posicionLinea + espacioPosterior
  }

  /** Tabla de dos o más columnas (mismo formato que los informes). */
  const tabla = (
    headers: string[],
    rows: (string | number)[][],
    opciones?: { columnStyles?: Record<number, { cellWidth?: number; halign?: 'left' | 'center' | 'right' }> }
  ) => {
    if (!rows.length) return
    autoTable(pdf, {
      head: [headers],
      body: rows,
      startY: y,
      margin: { top: MARGEN, right: MARGEN, bottom: MARGEN, left: MARGEN },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: TAMANO_FUENTE,
        cellPadding: 1.4,
        textColor: 0,
        lineColor: 0,
        lineWidth: 0.2,
        overflow: 'linebreak',
        valign: 'top'
      },
      headStyles: { fontStyle: 'bold', fillColor: [255, 255, 255], textColor: 0 },
      bodyStyles: { fillColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [255, 255, 255] },
      columnStyles: opciones?.columnStyles ?? {},
      rowPageBreak: 'avoid',
      showHead: 'everyPage'
    })
    y = (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y
    y += 3
  }

  /** Reserva espacio para un bloque que no puede cortarse (firmas, por ejemplo). */
  const reservar = (espacio: number) => {
    if (y + espacio > alto - MARGEN) {
      pdf.addPage()
      y = MARGEN
    }
  }

  /** Banda de pie con el logo, en TODAS las hojas. */
  const pieEnTodasLasHojas = (texto: string) => {
    for (let hoja = 1; hoja <= pdf.getNumberOfPages(); hoja++) {
      pdf.setPage(hoja)
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(7)
      pdf.setTextColor(130, 140, 150)
      ponerLogoAlPie(pdf, MARGEN, alto - 7)
      pdf.text(texto, xTextoDelPie(MARGEN), alto - 7)
    }
  }

  const avanzar = (espacio: number) => {
    y += espacio
  }

  const dondeEstoy = () => y

  return { pdf, ancho, alto, anchoUtil, textoLinea, tituloSeccion, tabla, reservar, pieEnTodasLasHojas, avanzar, dondeEstoy }
}

/* ========================================================================== */
/* 1) CONTRATO DE ARRENDAMIENTO                                               */
/* ========================================================================== */

export interface ContratoAcuerdoDatos {
  /** Id corto del acuerdo: va al pie y al nombre del archivo. */
  codigo: string
  /** Hoy, ISO. */
  fechaEmision: string
  proveedor: PersonaPdf
  espacio: { codigo: string; detalle: string; sucursal: string; tipo: string }
  desde: string
  hasta: string
  montoUsd: number
  frecuencia: string
  diasCorte: number[]
  tipoPago: string
  /** Fechas de cobro del cronograma (salen de `fechasDeCobro`). */
  cronograma: string[]
  /** Si el acuerdo trae un contrato escaneado cargado en la plataforma. */
  tieneAdjunto: boolean
}

/**
 * Arma los datos del contrato desde lo que la pantalla ya tiene: el
 * cronograma sale del MISMO `fechasDeCobro` que el Calendario, el Dashboard
 * y el Historial, así que el PDF nunca discrepa con la app.
 */
export function datosDeContrato(opciones: {
  acuerdo: AcuerdoConRelacion
  proveedor: Proveedor | undefined
  sucursalNombre: string
  tipoEspacio: string
  fechaEmision?: string
}): ContratoAcuerdoDatos {
  const { acuerdo, proveedor } = opciones
  return {
    codigo: acuerdo.id.slice(0, 8),
    fechaEmision: opciones.fechaEmision ?? hoyISO(),
    proveedor: {
      nombre: proveedor?.nombre ?? acuerdo.proveedor?.nombre ?? '-',
      rif: proveedor?.rif ?? '',
      contacto: proveedor?.contacto ?? '',
      telefono: proveedor?.telefono ?? '',
      correo: proveedor?.correo ?? ''
    },
    espacio: {
      codigo: acuerdo.espacio?.codigo ?? '-',
      detalle: acuerdo.espacio?.detalle ?? '',
      sucursal: opciones.sucursalNombre,
      tipo: opciones.tipoEspacio
    },
    desde: acuerdo.fecha_inicio,
    hasta: acuerdo.fecha_fin,
    montoUsd: Number(acuerdo.monto_usd) || 0,
    frecuencia: acuerdo.frecuencia,
    diasCorte: acuerdo.dias_corte ?? [],
    tipoPago: acuerdo.tipo_pago,
    cronograma: fechasDeCobro(acuerdo.fecha_inicio, acuerdo.fecha_fin, acuerdo.frecuencia, acuerdo.dias_corte),
    tieneAdjunto: !!acuerdo.contrato
  }
}

/** Cómo se leen los días de corte en prosa: `los días 15 y 30 de cada mes`. */
function textoDiasCorte(dias: number[]): string {
  if (!dias.length) return 'según la frecuencia acordada'
  const lista = [...dias].sort((a, b) => a - b)
  if (lista.length === 1) return `el día ${lista[0]} de cada mes`
  const ultimo = lista.pop() as number
  return `los días ${lista.join(', ')} y ${ultimo} de cada mes`
}

/** El cronograma, acotado: hasta 30 cortes se listan enteros. */
function filasCronograma(fechas: string[], monto: number): string[][] {
  const filas = fechas.map((f) => [fechaCorta(f), usd(monto)])
  if (filas.length <= 30) return filas
  const resto = filas.length - 20
  return [...filas.slice(0, 15), [`... ${resto} corte(s) mas ...`, ''], ...filas.slice(-5)]
}

export function buildContratoAcuerdo(datos: ContratoAcuerdoDatos): jsPDF {
  const p = planta()

  p.tituloSeccion('Contrato de arrendamiento de espacio comercial')

  p.tabla(
    ['Dato', 'Detalle'],
    [
      ['Arrendador', 'SUPERMERCADOS LUXOR'],
      ['Arrendatario', datos.proveedor.nombre],
      ['RIF del arrendatario', datos.proveedor.rif || '-'],
      ['Contacto', datos.proveedor.contacto || '-'],
      ['Telefono', datos.proveedor.telefono || '-'],
      ['Correo', datos.proveedor.correo || '-'],
      ['Espacio', datos.espacio.detalle ? `${datos.espacio.codigo} - ${datos.espacio.detalle}` : datos.espacio.codigo],
      ['Tipo de espacio', datos.espacio.tipo],
      ['Sucursal', datos.espacio.sucursal],
      ['Vigencia', `${fechaCorta(datos.desde)} al ${fechaCorta(datos.hasta)}`],
      ['Generado el', fechaCorta(datos.fechaEmision)]
    ],
    { columnStyles: { 0: { cellWidth: 52 } } }
  )

  p.tituloSeccion('Condiciones')

  p.textoLinea(
    `1. OBJETO. El arrendatario toma en alquiler el espacio comercial ${datos.espacio.codigo}${
      datos.espacio.detalle ? ` (${datos.espacio.detalle})` : ''
    } de la sucursal ${datos.espacio.sucursal}, clasificado como ${datos.espacio.tipo}, para la exhibicion y venta de sus productos en el piso de venta.`,
    { gap: 3 }
  )

  p.textoLinea(
    `2. VIGENCIA. El contrato rige desde el ${fechaCorta(datos.desde)} hasta el ${fechaCorta(
      datos.hasta
    )}. Vencido el plazo, el espacio vuelve a estar disponible salvo que las partes acuerden su renovacion.`,
    { gap: 3 }
  )

  p.textoLinea(
    `3. MONTO Y FORMA DE PAGO. El arrendatario pagara ${usd(datos.montoUsd)} USD por cada corte, con frecuencia ${
      datos.frecuencia
    }, ${textoDiasCorte(datos.diasCorte)}. Si un dia de corte cae sabado o domingo, el pago se efectua el viernes anterior. La forma de pago acordada es ${datos.tipoPago}.`,
    { gap: 3 }
  )

  p.textoLinea('4. CRONOGRAMA DE PAGOS. Cortes previstos durante la vigencia:', { gap: 2 })
  const cortes = filasCronograma(datos.cronograma, datos.montoUsd)
  if (cortes.length) {
    p.tabla(['Fecha de corte', 'Monto USD'], cortes, {
      columnStyles: { 0: { cellWidth: 60 }, 1: { cellWidth: 40, halign: 'right' } }
    })
  } else {
    p.textoLinea('Sin fechas de cobro cargadas todavia.', { gap: 3 })
  }

  p.textoLinea(
    '5. USO DEL ESPACIO. El arrendatario debera mantener el espacio en condiciones presentables, sin danos a la imagen del local y con su exhibicion conforme al plano de piso vigente.',
    { gap: 3 }
  )

  p.textoLinea(
    '6. TERMINACION. Cualquiera de las partes puede dar por terminado el contrato antes del vencimiento avisando con anticipacion razonable. El espacio dado de baja vuelve a estar disponible y sus cobros pendientes siguen siendo exigibles.',
    { gap: 3 }
  )

  p.textoLinea(
    `7. DOCUMENTACION. Este contrato se genera automaticamente a partir de los datos cargados en la plataforma${
      datos.tieneAdjunto ? ', donde ademas obra el documento firmado por las partes' : ''
    }. Los cortes no cobrados se detallan en la relacion de pendientes por cobrar que se emite aparte.`,
    { gap: 6 }
  )

  // --- Firmas ---------------------------------------------------------------
  p.reservar(46)
  const anchoCol = (p.anchoUtil - 12) / 2
  const yBase = p.dondeEstoy()
  const columna = (x: number, titulo: string, lineas: string[]) => {
    p.pdf.setFont('helvetica', 'bold')
    p.pdf.setFontSize(9)
    p.pdf.setTextColor(0, 0, 0)
    p.pdf.text(titulo, x, yBase)
    p.pdf.setFont('helvetica', 'normal')
    p.pdf.setFontSize(9)
    lineas.forEach((linea, i) => p.pdf.text(linea, x, yBase + 5 + i * 4.5))
    const yLinea = yBase + 5 + lineas.length * 4.5 + 7
    p.pdf.setDrawColor(0)
    p.pdf.setLineWidth(0.3)
    p.pdf.line(x, yLinea, x + anchoCol, yLinea)
    p.pdf.setFontSize(8)
    p.pdf.text('(Firma)', x, yLinea + 4)
    return yLinea
  }

  columna(MARGEN, 'EL PROVEEDOR', [
    datos.proveedor.nombre,
    datos.proveedor.rif ? `RIF: ${datos.proveedor.rif}` : 'RIF: -'
  ])
  const yDer = columna(MARGEN + anchoCol + 12, 'POR EL ARRENDADOR', ['SUPERMERCADOS LUXOR', ''])
  p.avanzar(yDer - p.dondeEstoy() + 14)

  p.pieEnTodasLasHojas(
    `Contrato ${datos.codigo} | ${datos.proveedor.nombre} | generado el ${fechaCorta(datos.fechaEmision)}`
  )

  return p.pdf
}

export function descargarContratoAcuerdo(datos: ContratoAcuerdoDatos): void {
  const pdf = buildContratoAcuerdo(datos)
  const partes = [slug(datos.espacio.codigo), slug(datos.proveedor.nombre)].filter(Boolean)
  pdf.save(`contrato-${partes.join('-') || 'acuerdo'}-${datos.codigo}.pdf`)
}

/* ========================================================================== */
/* 2) RELACIÓN DE PENDIENTES POR COBRAR                                       */
/* ========================================================================== */

export interface RelacionPendientesDatos {
  proveedor: PersonaPdf
  /** Hoy, ISO. */
  fechaEmision: string
  /** Con qué filtro se emitió: todas las exigibles o sólo las atrasadas. */
  alcance: 'todas' | 'atrasadas'
  totales: {
    atrasado: number
    atrasadoCuotas: number
    hoy: number
    hoyCuotas: number
    exigible: number
    exigibleCuotas: number
  }
  /** Lo que queda afuera por ser futuro (se informa, no se cobra todavía). */
  futuras: { cantidad: number; monto: number }
  filas: {
    /** Fecha de corte, ISO. */
    corte: string
    /** Días de atraso; null si vence hoy. */
    diasAtraso: number | null
    espacio: string
    /** Vigencia del acuerdo al que pertenece. */
    acuerdo: { desde: string; hasta: string }
    tipoPago: string
    monto: number
  }[]
}

export function buildRelacionPendientes(datos: RelacionPendientesDatos): jsPDF {
  const p = planta()

  p.tituloSeccion('Relacion de pendientes por cobrar')

  p.tabla(
    ['Dato', 'Detalle'],
    [
      ['Proveedor', datos.proveedor.nombre],
      ['RIF', datos.proveedor.rif || '-'],
      ['Contacto', datos.proveedor.contacto || '-'],
      ['Telefono', datos.proveedor.telefono || '-'],
      ['Correo', datos.proveedor.correo || '-'],
      ['Alcance', datos.alcance === 'atrasadas' ? 'Sólo cuotas atrasadas' : 'Todas las cuotas exigibles'],
      ['Emitida el', fechaCorta(datos.fechaEmision)]
    ],
    { columnStyles: { 0: { cellWidth: 44 } } }
  )

  p.tituloSeccion('Totales')
  p.tabla(
    ['Concepto', 'Cuotas', 'Monto USD'],
    [
      ['Atrasado (vencido sin cobrar)', `${datos.totales.atrasadoCuotas}`, usd(datos.totales.atrasado)],
      ['Vence hoy', `${datos.totales.hoyCuotas}`, usd(datos.totales.hoy)],
      ['Total exigible a la fecha', `${datos.totales.exigibleCuotas}`, usd(datos.totales.exigible)]
    ],
    {
      columnStyles: {
        0: { cellWidth: 78 },
        1: { cellWidth: 26, halign: 'right' },
        2: { cellWidth: 40, halign: 'right' }
      }
    }
  )

  p.tituloSeccion('Detalle de las cuotas exigibles')
  if (!datos.filas.length) {
    p.textoLinea('Sin cuotas exigibles a la fecha: todo lo vencido esta cobrado.', { gap: 4 })
  } else {
    p.tabla(
      ['Corte', 'Atraso', 'Espacio', 'Acuerdo', 'Pago', 'Monto USD'],
      datos.filas.map((f) => [
        fechaCorta(f.corte),
        f.diasAtraso == null ? 'Hoy' : `${f.diasAtraso} dia(s)`,
        f.espacio,
        `${fechaCorta(f.acuerdo.desde)} al ${fechaCorta(f.acuerdo.hasta)}`,
        f.tipoPago,
        usd(f.monto)
      ]),
      {
        columnStyles: {
          0: { cellWidth: 22 },
          1: { cellWidth: 22, halign: 'right' },
          2: { cellWidth: 24 },
          3: { cellWidth: 40 },
          4: { cellWidth: 32 },
          5: { cellWidth: 26, halign: 'right' }
        }
      }
    )
    const total = datos.filas.reduce((s, f) => s + (Number(f.monto) || 0), 0)
    // El total va como párrafo y no como fila: `autoTable` necesita body y
    // acá sólo se cierra la suma de lo de arriba.
    p.textoLinea(`Total exigible: ${usd(total)} USD en ${datos.filas.length} cuota(s).`, { bold: true, gap: 4 })
  }

  p.textoLinea(
    'Entra solo lo exigible de acuerdos vivos: lo atrasado y lo que vence hoy. Las fechas futuras no se listan hasta que llegue su dia de corte.' +
      (datos.futuras.cantidad
        ? ` Quedan afuera ${datos.futuras.cantidad} cuota(s) futura(s) por ${usd(datos.futuras.monto)} USD.`
        : ''),
    { size: 8.5, gap: 3 }
  )
  p.textoLinea('Montos expresados en dolares (USD). Documento generado automaticamente por EvaLuxor.', {
    size: 8.5,
    gap: 3
  })

  p.pieEnTodasLasHojas(
    `Relacion de pendientes | ${datos.proveedor.nombre} | ${fechaCorta(datos.fechaEmision)}`
  )

  return p.pdf
}

export function descargarRelacionPendientes(datos: RelacionPendientesDatos): void {
  const pdf = buildRelacionPendientes(datos)
  pdf.save(`relacion-pendientes-${slug(datos.proveedor.nombre) || 'proveedor'}-${datos.fechaEmision}.pdf`)
}
