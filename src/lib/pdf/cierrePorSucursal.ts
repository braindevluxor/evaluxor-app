import autoTable from 'jspdf-autotable'
import type { jsPDF } from 'jspdf'
import {
  alcanzaElPunto,
  leerPorcentaje,
  type CierreIndicador,
  type PromedioAutomatico
} from '../data/cierres'
import type { ResultadoMetasSucursales } from '../cierresCompras'
import type { ResultadoTH } from '../cierresTalento'
import { etiquetaPeriodo } from '../data/bonos'
import {
  ESTILO_TABLA,
  MARGEN,
  pintarBanda,
  type Geometria
} from './composicion'
import { GRIS, ROJO, VERDE, type RGB } from './graficos'

/**
 * EL CIERRE, POR SUCURSAL — la página que sigue al consolidado.
 *
 * UNA FILA POR TIENDA y UNA COLUMNA POR INDICADOR: la primera columna es
 * la sucursal y cada indicador del corte lleva su % en esa tienda. Es el
 * papel para repartir entre los encargados: el consolidado dice cómo va
 * la red, éste dice quién jala.
 *
 * LOS NÚMEROS NO SE RECALCULAN: salen de las MISMAS fuentes que declaró
 * el punto —los promedios por sucursal de la evaluación (`promediosDe`),
 * la regla por tienda de Metas por ventas, las filas de Delivery— y el
 * % declarado de la fila de total es el de la tabla del corte. Los puntos
 * que se declaran A MANO sin desglose (Distribución de carnes, Reporte de
 * monitores) quedan en «—»: inventar un número por tienda sería mentir
 * con forma de tabla.
 *
 * La fila sale en orden alfabético y el universo es el catálogo de
 * sucursales MÁS lo que traiga cada fuente: una tienda sin datos aparece
 * con «—» en todas sus columnas (existe, pero este período no trajo nada
 * de ella).
 */

/** ¿De qué fuente sale la columna? Define de dónde se lee la celda. */
export type FuenteColumna = 'evaluacion' | 'metas' | 'delivery' | 'manual'

/** Una columna de la tabla: un indicador del corte. */
export interface ColumnaPorSucursal {
  clave: string
  /** El nombre tal cual del indicador (lo que dice la fila del corte). */
  nombre: string
  fuente: FuenteColumna
  /** El % DECLARADO del punto: es lo que imprime la fila «Corte». */
  declarado: number | null
}

/** Una celda: el texto a imprimir y si cumple (null = sin dato o sin regla). */
export interface CeldaPorSucursal {
  texto: string
  ok: boolean | null
}

/** La fila de una tienda: su nombre y una celda por indicador. */
export interface FilaPorSucursal {
  sucursal: string
  celdas: CeldaPorSucursal[]
}

export interface MatrizPorSucursal {
  columnas: ColumnaPorSucursal[]
  filas: FilaPorSucursal[]
  /** Cuántas columnas no traen desglose por tienda (para la nota). */
  sinDesglose: number
}

/** Lo que hace falta para armar la matriz. */
export interface EntradaMatriz {
  indicadores: readonly CierreIndicador[]
  /** Los % declarados, como los guarda la pantalla. */
  valores: Record<string, string>
  /** Los promedios por sucursal (los puntos con módulo + ítem). */
  promedios: Record<string, PromedioAutomatico>
  /** El resultado por tienda de Metas por ventas; null = sin archivos. */
  metas: ResultadoMetasSucursales | null
  /** Las filas de Delivery de Mercadeo; null = sin Excel. */
  delivery: ResultadoTH | null
  /** El catálogo de sucursales, para que aparezcan todas. */
  sucursales: readonly string[]
}

/** `Acacías` / `ACACIAS` / `La Mora. ` → la misma llave para cruzar. */
export function llaveNombre(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // La puntuación que a veces pega el export («La Mora.»): no es parte
    // del nombre de la tienda.
    .replace(/[.,;:'"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // El artículo no cambia de qué tienda se habla: «Las Acacias» es
    // «ACACIAS» y «El Bosque» es «BOSQUE» — el mismo export en mayúsculas
    // y sin artículo.
    .replace(/^(el|la|los|las)\s+/, '')
}

/**
 * ALIAS: un nombre con el que OTRA fuente llama a una tienda ya conocida.
 *
 * Van en llaves normalizadas (`llaveNombre`) y a mano porque eran
 * AMBIGUOS para el cruce por contenido: «IPSFA» cabe en las dos tiendas
 * IPSFA del catálogo y «BQTO» no está contenido en ninguna.
 *
 * Decididos con el equipo:
 *  · `BQTO` (abreviatura del Excel de delivery) es IPSFA Barquisimeto;
 *  · `IPSFA` (como viene en el CSV de metas) es IPSFA Maracay.
 */
const ALIAS_SUCURSALES: Record<string, string> = {
  bqto: 'ipsfa barquisimeto',
  ipsfa: 'ipsfa maracay'
}

/**
 * LA LLAVE CANÓNICA contra el CATÁLOGO DE SUCURSALES: los oficiales son
 * los del catálogo y las demás fuentes los traen recortados o en otro
 * formato («ACACIAS», «BQTO», «EUROMAXX»).
 *
 * Con el oficial directo no hay nada que resolver; después manda el ALIAS
 * (lo que era ambiguo, resuelto a mano) y recién después se busca por
 * CONTENIDO —«acacias» está dentro de «las acacias»— y sólo se acepta con
 * UN ÚNICO candidato: con dos no se mezcla nada. Una fila de más es
 * preferible a sumarle los números de una tienda a otra.
 */
function canonica(llave: string, oficiales: readonly string[]): string {
  if (!llave) return llave
  if (oficiales.includes(llave)) return llave
  const alias = ALIAS_SUCURSALES[llave]
  if (alias) return oficiales.includes(alias) ? alias : llave
  if (llave.length < 4) return llave
  const candidatos = oficiales.filter((o) => o.includes(llave) || llave.includes(o))
  return candidatos.length === 1 ? candidatos[0] : llave
}

/** La fuente de una columna, según lo que el punto trae. */
function fuenteDe(i: CierreIndicador, promedios: Record<string, PromedioAutomatico>): FuenteColumna {
  if (i.clave === 'metas_ventas') return 'metas'
  if (i.clave === 'delivery_red') return 'delivery'
  if (promedios[i.clave]) return 'evaluacion'
  return 'manual'
}

/** El nombre corto de la columna: el del punto, sin el grupo. */
function nombreColumna(i: CierreIndicador): string {
  return i.nombre.split(' · ')[0]
}

/**
 * LA MATRIZ, en el orden en que se imprime: los indicadores activos en su
 * orden y las sucursales en alfabético. Cada celda sale de la fuente de
 * SU columna; sin fuente, «—».
 */
export function matrizPorSucursal(entrada: EntradaMatriz): MatrizPorSucursal {
  const activos = entrada.indicadores.filter((i) => i.activo)
  const columnas: ColumnaPorSucursal[] = activos.map((i) => ({
    clave: i.clave,
    nombre: nombreColumna(i),
    fuente: fuenteDe(i, entrada.promedios),
    declarado: leerPorcentaje(entrada.valores[i.id] ?? '')
  }))

  // LOS OFICIALES: los nombres del catálogo son los que se IMPRIMEN, y lo
  // demás se cruza contra ellos (ver `canonica`).
  const oficiales = new Map<string, string>()
  for (const s of entrada.sucursales) {
    const llave = llaveNombre(s)
    if (llave) oficiales.set(llave, s.trim())
  }
  const clavesOficiales = [...oficiales.keys()]
  const canon = (nombre: string) => canonica(llaveNombre(nombre), clavesOficiales)

  // EL UNIVERSO: el catálogo MÁS lo que traiga cada fuente, ordenado —
  // unificando por la llave CANÓNICA para que «ACACIAS» y «Las Acacias»
  // sean UNA fila con el nombre oficial.
  const nombres = new Map<string, string>()
  const meter = (nombre: string) => {
    const llave = canon(nombre)
    if (!llave || nombres.has(llave)) return
    nombres.set(llave, oficiales.get(llave) ?? nombre.trim())
  }
  for (const s of entrada.sucursales) meter(s)
  for (const i of activos) {
    for (const s of entrada.promedios[i.clave]?.sucursales ?? []) meter(s.sucursal)
  }
  for (const t of entrada.metas?.tiendas ?? []) meter(t.sucursal)
  for (const f of entrada.delivery?.filas ?? []) meter(f.nombre)

  // ÍNDICES por columna, cruzando por la MISMA llave canónica.
  const porColumna = activos.map((i) => {
    const mapa = new Map<string, CeldaPorSucursal>()
    const fuente = fuenteDe(i, entrada.promedios)
    const sinDato: CeldaPorSucursal = { texto: '—', ok: null }
    if (fuente === 'evaluacion') {
      const lista = entrada.promedios[i.clave]?.sucursales ?? []
      for (const s of lista) {
        const valor = s.promedio
        mapa.set(
          canon(s.sucursal),
          valor === null
            ? sinDato
            : { texto: numeroPor(valor), ok: alcanzaElPunto(i, valor) }
        )
      }
    } else if (fuente === 'metas') {
      for (const t of entrada.metas?.tiendas ?? []) {
        // El % de la tienda: sus departamentos que llegaron a la meta.
        const pct =
          t.departamentos > 0 ? Math.round((t.cumple / t.departamentos) * 1000) / 10 : null
        mapa.set(
          canon(t.sucursal),
          pct === null ? sinDato : { texto: numeroPor(pct), ok: t.cumpleUmbral }
        )
      }
    } else if (fuente === 'delivery') {
      for (const f of entrada.delivery?.filas ?? []) {
        mapa.set(
          canon(f.nombre),
          f.valor === null ? sinDato : { texto: numeroPor(f.valor), ok: f.ok }
        )
      }
    }
    return { fuente, mapa, sinDato }
  })

  const filas: FilaPorSucursal[] = [...nombres.entries()]
    .sort((a, b) => a[1].localeCompare(b[1], 'es'))
    .map(([llave, sucursal]) => ({
      sucursal,
      celdas: porColumna.map((c) => c.mapa.get(llave) ?? c.sinDato)
    }))

  return {
    columnas,
    filas,
    sinDesglose: columnas.filter((c) => c.fuente === 'manual').length
  }
}

/** `85.5` → `85,5`: el % como se escribe en todo el repo. */
function numeroPor(n: number): string {
  return n.toLocaleString('es-VE', { maximumFractionDigits: 1 })
}

/** El color de una celda: verde si cumple, rojo si no, gris sin dato. */
function colorDeCelda(celda: CeldaPorSucursal): RGB {
  if (celda.ok === null) return GRIS
  return celda.ok ? VERDE : ROJO
}

/**
 * LA PÁGINA, en horizontal — ocho indicadores en columna no entran en
 * vertical. Misma banda, misma tabla y el MISMO pie que el consolidado:
 * son dos caras del mismo documento.
 */
export function pintarPaginaPorSucursal(
  pdf: jsPDF,
  matriz: MatrizPorSucursal,
  datos: { departamento: string; periodo: string; cerradoEn: string | null; hoy: string }
): void {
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
    `Cierre de KPI - ${datos.departamento} - Por sucursal`,
    `${etiquetaPeriodo(datos.periodo)}${datos.cerradoEn ? ` - CERRADO el ${datos.cerradoEn}` : ''} - emitido ${datos.hoy}`,
    geo
  )

  const anchoSucursal = 52
  const anchoColumna = (geo.anchoUtil - anchoSucursal) / Math.max(matriz.columnas.length, 1)

  autoTable(pdf, {
    ...ESTILO_TABLA,
    head: [['Sucursal', ...matriz.columnas.map((c) => c.nombre)]],
    body: matriz.filas.map((f) => [
      { content: f.sucursal, styles: { fontStyle: 'bold' as const } },
      ...f.celdas.map((celda) => ({
        content: celda.texto,
        styles: {
          halign: 'right' as const,
          textColor: colorDeCelda(celda),
          fontStyle: (celda.ok === false ? 'bold' : 'normal') as 'bold' | 'normal'
        }
      }))
    ]),
    foot: [
      [
        { content: 'Corte (declarado)', styles: { fontStyle: 'bold' as const } },
        ...matriz.columnas.map((c) => ({
          content: c.declarado === null ? '—' : `${numeroPor(c.declarado)}%`,
          styles: { halign: 'right' as const, fontStyle: 'bold' as const }
        }))
      ]
    ],
    startY: geo.y + 2,
    margin: { top: MARGEN, right: MARGEN, bottom: MARGEN, left: MARGEN },
    styles: { ...ESTILO_TABLA.styles, fontSize: 8, cellPadding: [2, 2.5] },
    headStyles: { ...ESTILO_TABLA.headStyles, fontSize: 8 },
    columnStyles: {
      0: { cellWidth: anchoSucursal },
      ...Object.fromEntries(
        matriz.columnas.map((_, i) => [i + 1, { cellWidth: anchoColumna, halign: 'right' as const }])
      )
    }
  })

  // La nota, debajo de la tabla (o de la última página, si hay varias).
  const y =
    (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? geo.y + 20
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7.5)
  pdf.setTextColor(...GRIS)
  const notas = [
    'Cada indicador en su columna: verde cumple, rojo no cumple y «—» es sin dato para esa tienda en este período.',
    matriz.sinDesglose > 0
      ? `${matriz.sinDesglose} indicador(es) se declaran a mano sin desglose por sucursal (Distribución de carnes y Reporte de monitores).`
      : '',
    'Metas por ventas muestra el % de departamentos de la tienda que llegaron a su meta; Delivery, el % entregado.'
  ].filter(Boolean)
  let notaY = y + 5
  for (const nota of notas) {
    const lineas = pdf.splitTextToSize(nota, geo.anchoUtil)
    pdf.text(lineas, MARGEN, notaY)
    notaY += lineas.length * 3.4
  }
}
