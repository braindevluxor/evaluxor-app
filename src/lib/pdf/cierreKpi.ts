import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  alcanzaElPunto,
  leerPorcentaje,
  sinObjetivo,
  type CierreCambio,
  type CierreIndicador,
  type NotaCierre
} from '../data/cierres'
import { etiquetaPeriodo } from '../data/bonos'
import { CLAVE_JUEGA_GANA, GRUPOS_FORMULARIO, GRUPO_DE_CLAVE } from '../cierresMercadeo'
import { toleranciaDe } from '../cierresTalento'
import {
  ESTILO_TABLA,
  MARGEN,
  pintarBanda,
  pintarTextoLinea,
  pintarTituloSeccion,
  type Geometria
} from './composicion'
import { AMBAR, GRIS, ROJO, VERDE, type RGB } from './graficos'
import { notasPorComprador, type MatrizPorComprador } from './cierrePorComprador'
import { pintarPaginaPorSucursal, type MatrizPorSucursal } from './cierrePorSucursal'
import { pintarPaginaConciliacion, type ConciliacionPorTienda } from './cierreConciliacion'
import { ponerLogoAlPie, xTextoDelPie } from './marcaPie'

/**
 * EL CIERRE DE KPI, EN PAPEL
 * ---------------------------
 * El resultado final de un corte: la MISMA tabla que ve la pantalla, con
 * CADA COLUMNA COMO UN KPI —Punto, Fuente, Peso, Objetivo o banda, % declarado
 * y Resultado— más la nota que de ese corte sale.
 *
 * La regla NO se reimplementa: las filas salen de `filasDeCierre`, que usa
 * `alcanzaElPunto` (la misma función que usa la pantalla y la base), y la
 * nota la pasa quien llama — la que calculó `notaDeCierre`. Así el papel no
 * puede decir algo distinto de lo que se ve en la tabla.
 *
 * Composición: la familia de `composicion.ts` (banda, títulos, tabla) y el
 * pie con la marca, igual que el resto de los PDF del repo.
 *
 * Sin `·` ni otros caracteres que jsPDF no escribe bien con las fuentes WinAnsi.
 */

/* --- Los datos del papel --------------------------------------------------- */

/** Lo que hace falta para pintar el cierre: la tabla y la nota. */
export interface CierreKpiDatos {
  departamento: string
  /** `2026-11`: el formato con el que se guarda el corte. */
  periodo: string
  estado: 'ABIERTO' | 'CERRADO'
  /** La nota en vivo, la misma que ve la pantalla (`notaDeCierre`). */
  nota: NotaCierre
  /** La nota con la que se cerró; null mientras siga abierto. */
  notaCerrada: number | null
  /** `2026-12-07T…` o null. */
  cerradoEn: string | null
  indicadores: readonly CierreIndicador[]
  /** El % de cada punto, como lo guarda la pantalla (texto crudo). */
  valores: Record<string, string>
  /**
   * Las MODIFICACIONES registradas (opcional): el por qué de cada cambio,
   * con su fecha y su nota. Va AL PAPEL para que un corte cerrado no
   * cambie en silencio.
   */
  cambios?: readonly CierreCambio[]
  /**
   * LA SEGUNDA CARA (opcional): la tabla POR SUCURSAL (Red) o POR
   * COMPRADOR (Compras) — se pinta en horizontal después del consolidado.
   * Va armada por la pantalla con `matrizPorSucursal` /
   * `matrizPorComprador`; sin datos, el papel sale como siempre.
   */
  porSucursal?: MatrizPorSucursal
  porComprador?: MatrizPorComprador
  /**
   * EL PROMEDIO de los «Puntos totales» de las sucursales que traen ALGÚN
   * número: la5ª celda del Resumen. Es un dato del papel y NO cambia la
   * nota — la nota sigue saliendo de `notaDeCierre`. null = la tabla no
   * tiene ninguna tienda con puntos; undefined = no hay tabla y la
   * columna no aparece.
   */
  puntosPorSucursal?: number | null
  /**
   * LA TERCERA CARA (opcional): la CONCILIACIÓN POR TIENDA de Importados —
   * el desglose de SKU de cada tienda (escaneados, conciliados, sobrantes,
   * faltantes) con su % y su resultado, el mismo que despliega el botón
   * «Detalles» en pantalla. Va armada por la pantalla con
   * `conciliacionDeImportados`; sin datos, no se pinta.
   */
  conciliacion?: ConciliacionPorTienda
}

/** Una fila impresa: un punto (o un grupo de formularios) con sus KPI. */
export interface FilaCierreKpi {
  /** El nombre que se imprime: el del punto, o el del grupo sin la métrica. */
  punto: string
  fuente: string
  peso: number
  /** `100%` · `31–34%` · `+5 % crec.` · `Que no baje` · `Prorrateado`. */
  objetivo: string
  /** `85,5` o vacío (sin declarar). */
  declarado: number | null
  resultado: 'Aprobado' | 'No aprueba' | 'Sin declarar'
  /**
   * El APORTE de un punto PRORRATEADO SIN META (3,6 para72 % sobre un
   * peso de5): es lo que sustituye al «Aprobado / No aprueba», porque
   * éstos no se juzgan contra una meta — el % ES el aporte. null = el
   * punto tiene meta y su resultado manda.
   */
  aporte: number | null
}

/**
 * LA ETIQUETA DE LA FUENTE, para la columna del papel. Es la misma que pinta
 * el tag de la fila, con el nombre de cada procedencia en vez de «CSV» a secas
 * —el papel lo lee alguien que no tiene la pantalla al lado.
 */
function etiquetaFuente(indicador: CierreIndicador): string {
  if (indicador.clave === 'delivery_red') return 'Del cierre de Mercadeo'
  if (indicador.clave === 'metas_ventas') return 'Del cierre de Compras'
  switch (indicador.fuente) {
    case 'EVALUACION':
      return 'Evaluación'
    case 'MANUAL':
      return 'Declarado a mano'
    case 'API':
      return 'Consulta a API'
    case 'FORMULARIO':
      return 'Formulario'
    case 'EXCEL':
      return 'Importación Excel'
    default:
      return 'Importación CSV'
  }
}

/** `100` → `100` · `85.5` → `85,5`: el número como se escribe en pantalla. */
function numero(n: number): string {
  return n.toLocaleString('es-VE', { maximumFractionDigits: 2 })
}

/**
 * EL OBJETIVO DE LA COLUMNA: lo que el punto tiene que alcanzar. Es la MISMA
 * cadena que pinta la celda «Objetivo o banda» de la tabla —con banda manda
 * la banda, y en los puntos de crecimiento manda `crecimiento_min` porque el
 * % declarado ya viene escalado contra esa meta.
 *
 * Los puntos que miden POR SUCURSAL traen además su tolerancia (el % por
 * debajo del cual cada tienda está bien): va detrás, que es parte de lo que
 * hay que cumplir para que el papel no prometa de más.
 */
function textoObjetivo(indicador: CierreIndicador): string {
  // LOS PRORRATEADOS SIN META no llevan objetivo ni banda: su % es el
  // aporte, no hay rango contra el que juzgarlo (ver `sinObjetivo`). Los
  // que NO prorratean (una excepción puntual hecha a mano) pagan el peso
  // entero, y por eso el rótulo los distingue.
  if (sinObjetivo(indicador)) return indicador.proporcional ? 'Prorrateado' : 'Peso entero'
  const conBanda = indicador.banda_min !== null && indicador.banda_max !== null
  const base = conBanda
    ? `${indicador.banda_min}–${indicador.banda_max}%`
    : // JUEGA Y GANA no es de crecimiento: su meta son los días del mes,
      // que el sistema calcula solo («1 concurso/día»), no el +5 % de las
      // otras métricas de Redes.
      indicador.clave === CLAVE_JUEGA_GANA
        ? '1 concurso/día'
        : indicador.crecimiento_min !== null
          ? indicador.crecimiento_min > 0
            ? `+${indicador.crecimiento_min} % crec.`
            : 'Que no baje'
          : `${indicador.objetivo}%`
  const tolerancia = toleranciaDe(indicador.clave, indicador.config)
  return tolerancia === null ? base : `${base} (tol ${numero(tolerancia)}%)`
}

/**
 * La meta de la FILA DE GRUPO: las DIFERENTES de sus miembros, unidas.
 *
 * Redes sociales es UNA fila con cinco métricas y hoy DOS reglas —cuatro
 * de crecimiento y «Juega y gana» contra los días del mes—: con la meta
 * del primero sólo, el papel diría «+5 % crec.» para un punto que no se
 * mide así. Si todas dan lo mismo (el caso normal), sale una sola.
 */
function textoObjetivoDeGrupo(miembros: readonly CierreIndicador[]): string {
  const metas = [...new Set(miembros.map((m) => textoObjetivo(m)))]
  return metas.join(' · ')
}

/**
 * LAS FILAS DEL PAPEL, en el orden en que se imprimen.
 *
 * Un grupo de formularios es UNA fila —como en la pantalla— con la SUMA de
 * sus pesos y el PROMEDIO de sus %; «aprueba» sólo si aprueban todos, que es
 * la misma condición con la que `notaDeCierre` le da el peso al grupo. Los
 * miembros inactivos no entran ni a la fila ni a la nota, así que el papel y
 * la nota siempre cuentan lo mismo.
 */
export function filasDeCierre(
  indicadores: readonly CierreIndicador[],
  valores: Record<string, string>
): FilaCierreKpi[] {
  const activos = indicadores.filter((i) => i.activo)
  const filas: FilaCierreKpi[] = []
  for (const i of activos) {
    const grupo = GRUPO_DE_CLAVE[i.clave]
    const g = grupo ? GRUPOS_FORMULARIO[grupo] : undefined
    const esPrimeroDeGrupo = !!g && g.claves[0] === i.clave
    // En el papel no hay modo de edición: siempre una fila por grupo.
    if (g && !esPrimeroDeGrupo) continue
    const miembros = g
      ? g.claves
          .map((c) => activos.find((x) => x.clave === c))
          .filter((x): x is CierreIndicador => !!x)
      : [i]

    const numeros = miembros.map((m) => leerPorcentaje(valores[m.id] ?? ''))
    const todosDeclarados = numeros.length > 0 && numeros.every((n) => n !== null)
    const declarado = esPrimeroDeGrupo && g
      ? todosDeclarados
        ? Math.round((numeros.reduce((s, n) => s + (n ?? 0), 0) / numeros.length) * 100) / 100
        : null
      : leerPorcentaje(valores[i.id] ?? '')
    const aprobado = esPrimeroDeGrupo && g
      ? todosDeclarados && numeros.every((n, k) => n !== null && alcanzaElPunto(miembros[k], n))
      : declarado !== null && alcanzaElPunto(i, declarado)
    // EL APORTE de los puntos prorrateados SIN META:72 % de un peso de5
    // =3,6. Va en la columna «Resultado» en vez de «Aprobado / No
    // aprueba», que para éstos no significa nada. Los que NO prorratean
    // (una excepción puntual) aportan el peso ENTERO.
    const aporte =
      declarado !== null && !esPrimeroDeGrupo && sinObjetivo(i)
        ? Math.round(
            Math.min(
              Number(i.peso) || 0,
              i.proporcional ? ((Number(i.peso) || 0) * declarado) / 100 : Number(i.peso) || 0
            ) * 100
          ) / 100
        : null

    filas.push({
      // La fila de grupo muestra el nombre SIN la métrica («Redes sociales»,
      // no «Redes sociales · Cuentas alcanzadas»).
      punto: esPrimeroDeGrupo && g ? i.nombre.split(' · ')[0] : i.nombre,
      fuente: etiquetaFuente(i),
      // La fila de grupo suma los pesos de TODOS sus miembros.
      peso: esPrimeroDeGrupo && g ? Math.round(miembros.reduce((s, m) => s + m.peso, 0) * 100) / 100 : i.peso,
      objetivo: esPrimeroDeGrupo && g ? textoObjetivoDeGrupo(miembros) : textoObjetivo(i),
      declarado,
      resultado: declarado === null ? 'Sin declarar' : aprobado ? 'Aprobado' : 'No aprueba',
      aporte
    })
  }
  return filas
}

/* --- El papel -------------------------------------------------------------- */

/** El `finalY` de la última tabla pintada, para seguir escribiendo debajo. */
function ultimaY(pdf: jsPDF, y: number): number {
  return (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y
}

const hoy = (): string => new Date().toLocaleDateString('es')

/** `2026-12-07T…` → `07/12/2026`; vacío o inválido → vacío. */
function fechaCorta(iso: string | null): string {
  if (!iso) return ''
  const [a, m, d] = iso.slice(0, 10).split('-')
  if (!a || !m || !d) return ''
  return `${d}/${m}/${a}`
}

/** El color del resultado: verde aprueba, rojo no, gris sin declarar. */
function colorDeResultado(resultado: FilaCierreKpi['resultado']): RGB {
  if (resultado === 'Aprobado') return VERDE
  if (resultado === 'No aprueba') return ROJO
  return GRIS
}

/**
 * El ALTO de una hoja concreta (mm), según el registro de altos que va
 * llenando `buildCierreKpi` en el orden en que se crean.
 *
 * `pdf.internal.pageSize` refleja la ÚLTIMA hoja agregada —con una cara
 * horizontal quedó en210 y el pie de la VERTICAL salía a media página,
 * encima de la tabla—, así que el formato sale del registro y no de ahí.
 *
 * Una hoja que no está registrada (una tabla partida por autoTable) toma
 * el de la última conocida.
 */
export function altoDePagina(hoja: number, altos: readonly number[]): number {
  const alto = altos[hoja - 1]
  if (alto) return alto
  return altos[altos.length - 1] ?? 297 // el A4 vertical con el que nace
}

/** El pie de todas las hojas, con la marca a la izquierda. */
function pintarPie(pdf: jsPDF, texto: string, altos: readonly number[]): void {
  for (let hoja = 1; hoja <= pdf.getNumberOfPages(); hoja++) {
    pdf.setPage(hoja)
    // El alto ES de ESTA hoja: el pie tiene que caer al fondo de la suya.
    const alto = altoDePagina(hoja, altos)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7)
    pdf.setTextColor(...GRIS)
    ponerLogoAlPie(pdf, MARGEN, alto - 7)
    pdf.text(texto, xTextoDelPie(MARGEN), alto - 7)
  }
}

/** El paladar de firma: dos renglones con su etiqueta debajo. */
function pintarFirmas(pdf: jsPDF, geo: Geometria, izquierda: string, derecha: string): void {
  if (geo.y + 30 > geo.alto - MARGEN) {
    pdf.addPage()
    geo.y = MARGEN
  }
  const anchoCampo = (geo.anchoUtil - 14) / 2
  const segundaColumna = MARGEN + anchoCampo + 14
  const lineaY = geo.y + 18
  const firma = (etiqueta: string, x: number) => {
    pdf.setDrawColor(100, 116, 139)
    pdf.setLineWidth(0.25)
    pdf.line(x, lineaY, x + anchoCampo, lineaY)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(45, 52, 64)
    pdf.text(etiqueta, x, lineaY + 5)
  }
  firma(izquierda, MARGEN)
  firma(derecha, segundaColumna)
}

/**
 * EL RESULTADO FINAL, listo para imprimir y firmar.
 *
 * La nota que se imprime es la que CERRÓ el corte si está cerrado —la que
 * escribió la base en `bonos_pago`— y, mientras siga abierto, la que calcula
 * la pantalla: el papel nunca promete una nota que todavía no existe.
 */
export function buildCierreKpi(datos: CierreKpiDatos): jsPDF {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: false })
  const ancho = pdf.internal.pageSize.getWidth()
  const alto = pdf.internal.pageSize.getHeight()
  const anchoUtil = ancho - MARGEN * 2
  const geo: Geometria = { y: MARGEN, anchoUtil, ancho, alto }

  const cerrado = datos.estado === 'CERRADO'
  const notaFinal = cerrado ? (datos.notaCerrada ?? datos.nota.nota) : datos.nota.nota
  const filas = filasDeCierre(datos.indicadores, datos.valores)
  const periodo = etiquetaPeriodo(datos.periodo)
  /**
   * LOS ALTOS DE CADA HOJA, en el orden en que se crean: el pie se pinta
   * al final y `internal.pageSize` sólo recuerda la ÚLTIMA (con una cara
   * horizontal se quedó en210 y el de la vertical salía a media página).
   * La primera es el A4 vertical con el que nace el documento.
   */
  const altos: number[] = [pdf.internal.pageSize.getHeight()]

  geo.y = pintarBanda(
    pdf,
    `Cierre de KPI - ${datos.departamento}`,
    cerrado
      ? `${periodo} - CERRADO el ${fechaCorta(datos.cerradoEn)} - emitido ${hoy()}`
      : `${periodo} - ABIERTO (borrador, sin cerrar) - emitido ${hoy()}`,
    geo
  )

  geo.y = pintarTextoLinea(
    pdf,
    cerrado
      ? 'Resultado final del corte de indicadores. La nota es la suma de los pesos de los puntos aprobados y es la que se aplicó a los pagos de bono de este período y departamento.'
      : 'Borrador del corte de indicadores: la nota se recalcula con cada declaración y se congela al cerrar. No representa todavía el resultado final.',
    geo,
    { size: 9, gap: 8, color: GRIS }
  )

  /* --- El resumen: la nota y cómo está compuesta --- */
  geo.y = pintarTituloSeccion(pdf, 'Resumen', geo)
  // EL PROMEDIO POR SUCURSAL va como5ª celda sólo si viene de la tabla:
  // es un dato del papel aparte de la nota.
  const conPromedio = datos.puntosPorSucursal !== undefined
  const celdasResumen = 4 + (conPromedio ? 1 : 0)
  // Extraído para que TypeScript estreche el tipo (el `!== undefined` del
  // spread no lo hace dentro del arreglo).
  const promedioPorSucursal = datos.puntosPorSucursal ?? null
  autoTable(pdf, {
    ...ESTILO_TABLA,
    head: [
      [
        'Nota final',
        'Puntos aprobados',
        'Sin declarar',
        'Pesos totales',
        ...(conPromedio ? ['Promedio por sucursal'] : [])
      ]
    ],
    body: [
      [
        { content: numero(notaFinal), styles: { halign: 'center' as const, fontStyle: 'bold' as const, fontSize: 13 } },
        { content: `${datos.nota.aprobados} de ${filas.length}`, styles: { halign: 'center' as const } },
        {
          content: String(datos.nota.faltantes),
          styles: {
            halign: 'center' as const,
            textColor: datos.nota.faltantes > 0 ? AMBAR : undefined
          }
        },
        { content: numero(datos.nota.pesosTotal), styles: { halign: 'center' as const } },
        ...(conPromedio
          ? [
              {
                content: promedioPorSucursal === null ? '—' : numero(promedioPorSucursal),
                styles: { halign: 'center' as const, fontStyle: 'bold' as const }
              }
            ]
          : [])
      ]
    ],
    startY: geo.y,
    margin: { top: MARGEN, right: MARGEN, bottom: MARGEN, left: MARGEN },
    // La hoja del Resumen es VERTICAL (182 mm útiles): con cinco
    // columnas iguales cada una queda en ~36 mm y «Promedio por sucursal»
    // no cabe — se le da ancho de más y las otras se reparten el resto
    // (son números cortos: «0 de 0», «100»).
    columnStyles: Object.fromEntries(
      Array.from({ length: celdasResumen }, (_, k) => [
        k,
        {
          cellWidth:
            conPromedio && k === celdasResumen - 1
              ? 46
              : (anchoUtil - (conPromedio ? 46 : 0)) / (conPromedio ? 4 : celdasResumen)
        }
      ])
    )
  })
  geo.y = ultimaY(pdf, geo.y) + 4

  if (datos.nota.pesosTotal !== 100) {
    geo.y = pintarTextoLinea(
      pdf,
      `Los pesos suman ${numero(datos.nota.pesosTotal)} y no 100: la nota de este corte no es comparable con la de los demás períodos.`,
      geo,
      { size: 8.5, gap: 6, color: AMBAR }
    )
  }

  /* --- Las columnas, cada una un KPI --- */
  geo.y = pintarTituloSeccion(pdf, 'Detalle por punto', geo)
  if (filas.length === 0) {
    geo.y = pintarTextoLinea(pdf, 'Este corte no tiene puntos cargados.', geo, { gap: 6 })
  } else {
    autoTable(pdf, {
      ...ESTILO_TABLA,
      head: [['Punto', 'Fuente', 'Peso', 'Objetivo o banda', '% declarado', 'Resultado']],
      body: filas.map((f) => [
        f.punto,
        f.fuente,
        { content: numero(f.peso), styles: { halign: 'right' as const } },
        { content: f.objetivo, styles: { halign: 'right' as const } },
        {
          content: f.declarado === null ? '—' : `${numero(f.declarado)}%`,
          styles: { halign: 'right' as const, fontStyle: 'bold' as const }
        },
        {
          // Los PRORRATEADOS sin meta muestran SU APORTE («3,6») en vez
          // de «Aprobado / No aprueba»: no tienen meta que juzgar y su
          // número ya es el peso que aporta.
          content: f.aporte !== null ? numero(f.aporte) : f.resultado,
          styles: {
            halign: 'center' as const,
            // El aporte se colorea por si APORTA: verde con número, rojo
            // en0 — no hay meta que juzgar, pero sí que decir si algo
            // está aportando o no.
            textColor:
              f.aporte !== null ? (f.aporte > 0 ? VERDE : ROJO) : colorDeResultado(f.resultado),
            fontStyle: 'bold' as const
          }
        }
      ]),
      foot: [
        [
          { content: 'Total', styles: { fontStyle: 'bold' as const } },
          '',
          { content: numero(filas.reduce((s, f) => s + f.peso, 0)), styles: { halign: 'right' as const } },
          '',
          '',
          {
            content: `Nota ${numero(notaFinal)}`,
            styles: { halign: 'center' as const, fontStyle: 'bold' as const }
          }
        ]
      ],
      startY: geo.y,
      margin: { top: MARGEN, right: MARGEN, bottom: MARGEN, left: MARGEN },
      columnStyles: {
        0: { cellWidth: 58 },
        1: { cellWidth: 26 },
        2: { cellWidth: 14, halign: 'right' },
        3: { cellWidth: 30, halign: 'right' },
        4: { cellWidth: 24, halign: 'right' },
        5: { cellWidth: 30, halign: 'center' }
      }
    })
    geo.y = ultimaY(pdf, geo.y) + 4
  }

  /* --- Quién responde del número --- */
  // EL BLOQUE DE FIRMAS ENTERO (título + paladar + la nota al pie): si no
  // cabe, se salta de hoja ANTES de pintar nada. Si no, el título quedaba
  // al final de una hoja y las líneas o la nota en la siguiente — y si lo
  // que saltaba era sólo la nota, la hoja nueva salía casi vacía, con una
  // sola línea y el pie.
  if (geo.y + 56 > geo.alto - MARGEN) {
    pdf.addPage()
    geo.y = MARGEN
  }
  geo.y = pintarTituloSeccion(pdf, 'Firmas', geo)
  pintarFirmas(pdf, geo, 'Evaluador', 'Líder')
  geo.y += 30
  geo.y = pintarTextoLinea(
    pdf,
    'Con las firmas anteriores queda constancia del resultado del corte de indicadores.',
    geo,
    { size: 9, color: GRIS }
  )

  /* --- LAS MODIFICACIONES: el por qué de cada cambio. Van DESPUÉS de las
       firmas A PROPÓSITO: son unos milímetros que, puestos antes del
       Resumen, empujaban el bloque de firmas a una segunda hoja. Acá no
       tocan a nadie (la cara siguiente arranca con su propia hoja) y van
       compactas para que quepan en ésta. Sin `→`: jsPDF no lo escribe. --- */
  for (const c of datos.cambios ?? []) {
    const nota =
      c.nota_anterior !== null && c.nota_nueva !== null
        ? ` (nota ${numero(c.nota_anterior)} a ${numero(c.nota_nueva)})`
        : ''
    geo.y = pintarTextoLinea(
      pdf,
      `Modificado el ${fechaCorta(c.created_at)}: ${c.comentario.trim()}${nota}.`,
      geo,
      { size: 8.5, gap: 4 }
    )
  }

  /* --- LA SEGUNDA CARA: la misma tabla, POR SUCURSAL o POR COMPRADOR --- */
  if (datos.porSucursal && datos.porSucursal.filas.length > 0) {
    altos.push(
      pintarPaginaPorSucursal(pdf, datos.porSucursal, {
        departamento: datos.departamento,
        periodo: datos.periodo,
        cerradoEn: cerrado ? fechaCorta(datos.cerradoEn) : null,
        hoy: hoy()
      })
    )
  }
  if (datos.porComprador && datos.porComprador.filas.length > 0) {
    altos.push(
      pintarPaginaPorSucursal(pdf, datos.porComprador, {
        departamento: datos.departamento,
        periodo: datos.periodo,
        cerradoEn: cerrado ? fechaCorta(datos.cerradoEn) : null,
        hoy: hoy(),
        rotulo: 'Por comprador',
        notas: notasPorComprador(datos.porComprador)
      })
    )
  }

  /* --- LA OTRA CARA DE IMPORTADOS: la conciliación desarmada por tienda --- */
  if (datos.conciliacion && datos.conciliacion.tiendas.length > 0) {
    altos.push(
      pintarPaginaConciliacion(pdf, datos.conciliacion, {
        departamento: datos.departamento,
        periodo: datos.periodo,
        cerradoEn: cerrado ? fechaCorta(datos.cerradoEn) : null,
        hoy: hoy()
      })
    )
  }

  pintarPie(pdf, `Cierre de KPI - ${datos.departamento} - ${periodo} - ${hoy()}`, altos)
  return pdf
}

/** Genera y descarga el resultado final del corte. */
export function descargarCierreKpi(datos: CierreKpiDatos): void {
  const slug = datos.departamento
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  buildCierreKpi(datos).save(`cierre-kpi-${slug || 'cierre'}-${datos.periodo}.pdf`)
}
