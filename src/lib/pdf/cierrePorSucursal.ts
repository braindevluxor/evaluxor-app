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
import { canonica, llaveSucursal as llaveNombre } from '../sucursalesNombres'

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
export type FuenteColumna =
  | 'evaluacion'
  | 'metas'
  | 'delivery'
  | 'th'
  | 'desglose'
  | 'departamento'
  | 'manual'

/**
 * Lo que la matriz necesita del PUNTO IMPORTADO (sólo lo que trae filas
 * por sucursal): las API de Talento Humano y el Control del presupuesto.
 * Se declara acá en vez de importar `Importado` de la pantalla para no
 * acoplar el módulo a ella.
 */
export interface ImportadoTh {
  tipo: 'th'
  r: { filas: readonly { nombre: string; valor: number | null; ok: boolean }[] }
}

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
  /**
   * Los PUNTOS IMPORTADOS del corte, por clave: las API de Talento Humano
   * traen una fila por tienda (Rotación, Ausentismo, Cobertura y
   * Permisos), que es lo que llena sus columnas en la tabla.
   */
  importes?: Readonly<Record<string, ImportadoTh>>
  /**
   * Los % POR SUCURSAL que se cargan A MANO (Reporte de monitores): clave
   * del indicador → sucursal → número. Es la fuente de SU columna en la
   * tabla; sin nada cargado, la columna sigue en «—».
   */
  manuales?: Readonly<Record<string, Readonly<Record<string, number>>>>
}

/** La fuente de una columna, según lo que el punto trae. */
function fuenteDe(
  i: CierreIndicador,
  promedios: Record<string, PromedioAutomatico>,
  importes?: Readonly<Record<string, ImportadoTh>>,
  manuales?: Readonly<Record<string, Readonly<Record<string, number>>>>
): FuenteColumna {
  if (i.clave === 'metas_ventas') return 'metas'
  if (i.clave === 'delivery_red') return 'delivery'
  if (promedios[i.clave]) return 'evaluacion'
  // Los % cargados a mano por tienda (Reporte de monitores).
  if (manuales?.[i.clave] && Object.keys(manuales[i.clave]).length > 0) return 'desglose'
  // Las API de TH (y el presupuesto) traen sus filas en el importado.
  if (importes?.[i.clave]?.tipo === 'th') return 'th'
  return 'manual'
}

/** El nombre corto de la columna: el del punto, sin el grupo. */
function nombreColumna(i: CierreIndicador): string {
  return i.nombre.split(' · ')[0]
}

/**
 * La SUCURSAL de una fila de las API de Talento Humano.
 *
 * Rotación, Ausentismo y Cobertura mandan UNA FILA POR TIENDA con su
 * nombre; Permisos concatenó «SUCURSAL · TIPO · CATEGORÍA · ESTADO» y
 * sólo interesa la primera parte. El Control del presupuesto trae ÁREAS
 * (RRHH, Compras…), que no cruzan con ninguna tienda — por eso su
 * columna queda en «—» en la tabla por sucursal.
 */
function sucursalDeFilaTh(nombre: string): string {
  return nombre.split(' · ')[0].trim()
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
    fuente: fuenteDe(i, entrada.promedios, entrada.importes, entrada.manuales),
    declarado: leerPorcentaje(entrada.valores[i.id] ?? '')
  }))

  // LOS OFICIALES: los nombres del catálogo son los que se IMPRIMEN, y lo
  // demás se cruza contra ellos (ver `canonica`).
  const oficiales = new Map<string, string>()
  for (const s of entrada.sucursales) {
    const llave = llaveNombre(s)
    if (llave) oficiales.set(llave, s.trim())
  }
  // SIN CATÁLOGO (la RPC no respondió): el respaldo son las sucursales
  // de la EVALUACIÓN, que salen de la misma base y con las mismas
  // nombres oficiales. Así el cruce de las API sigue resolviendo
  // «EUROMAXX (SAN DIEGO)» → «San Diego» en vez de dejar la columna
  // entera en «—» por un catálogo que no llegó.
  if (oficiales.size === 0) {
    for (const i of activos) {
      for (const s of entrada.promedios[i.clave]?.sucursales ?? []) {
        const llave = llaveNombre(s.sucursal)
        if (llave && !oficiales.has(llave)) oficiales.set(llave, s.sucursal.trim())
      }
    }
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
  // OJO con las filas de las API de TH: NO se meten al universo. Sus
  // columnas sólo LLENAN las tiendas del catálogo — meterlas abriría
  // filas de más, porque el presupuesto trae ÁREAS (RRHH, Compras…) que
  // no son tiendas. Si la API trae una tienda que el catálogo no tiene,
  // no aparece: el catálogo es el que manda.

  // ÍNDICES por columna, cruzando por la MISMA llave canónica.
  const porColumna = activos.map((i) => {
    const mapa = new Map<string, CeldaPorSucursal>()
    const fuente = fuenteDe(i, entrada.promedios, entrada.importes, entrada.manuales)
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
    } else if (fuente === 'th') {
      // Las API de Talento Humano: UNA FILA POR TIENDA con su número
      // (rotación, ausentismo, cobertura). Sin número —Permisos, que
      // juzga por vigencia— manda el % de SUS filas que están bien.
      const agrupado = new Map<string, { total: number; cumplen: number; valores: number[] }>()
      for (const f of entrada.importes?.[i.clave]?.r.filas ?? []) {
        const suc = canon(sucursalDeFilaTh(f.nombre))
        if (!suc) continue
        const g = agrupado.get(suc) ?? { total: 0, cumplen: 0, valores: [] }
        g.total++
        if (f.ok) g.cumplen++
        if (f.valor !== null) g.valores.push(f.valor)
        agrupado.set(suc, g)
      }
      for (const [suc, g] of agrupado) {
        if (g.valores.length > 0) {
          const promedio =
            Math.round((g.valores.reduce((a, b) => a + b, 0) / g.valores.length) * 100) / 100
          mapa.set(suc, { texto: numeroPor(promedio), ok: g.cumplen === g.total })
        } else {
          const pct = Math.round((g.cumplen / g.total) * 100)
          mapa.set(suc, { texto: `${pct}%`, ok: pct === 100 })
        }
      }
    } else if (fuente === 'desglose') {
      // Los % que cargó el Líder A MANO (Reporte de monitores): uno por
      // tienda, tal cual se teclearon, juzgados con la MISMA regla que la
      // fila —el objetivo del punto—. Una tienda sin número no abre celda.
      for (const [suc, valor] of Object.entries(entrada.manuales?.[i.clave] ?? {})) {
        const llave = canon(suc)
        if (!llave) continue
        mapa.set(llave, { texto: numeroPor(valor), ok: alcanzaElPunto(i, valor) })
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
  datos: {
    departamento: string
    periodo: string
    cerradoEn: string | null
    hoy: string
    /**
     * Cómo se llama la cara: «Por sucursal» (Red de sucursales) o
     * «Por comprador» (Compras). Va en el título de la banda.
     */
    rotulo?: string
    /** Las notas al pie; si no vienen, van las de la tabla por tienda. */
    notas?: readonly string[]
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
    `Cierre de KPI - ${datos.departamento} - ${datos.rotulo ?? 'Por sucursal'}`,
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
  const notas = datos.notas ?? [
    'Cada indicador en su columna: verde cumple, rojo no cumple y «—» es sin dato para esa tienda en este período.',
    matriz.sinDesglose > 0
      ? `${matriz.sinDesglose} indicador(es) no traen dato por sucursal (se declaran a mano o sus filas no son por tienda): quedan en «—».`
      : '',
    'Las columnas de evaluación salen del promedio de las tiendas; las de API, de su fila por tienda.'
  ].filter(Boolean)
  let notaY = y + 5
  for (const nota of notas) {
    const lineas = pdf.splitTextToSize(nota, geo.anchoUtil)
    pdf.text(lineas, MARGEN, notaY)
    notaY += lineas.length * 3.4
  }

  // El ALTO de la hoja que acaba de crearse: quien llama lo registra para
  // que el pie caiga al fondo de CADA hoja (ver `altoDePagina`).
  return pdf.internal.pageSize.getHeight()
}
