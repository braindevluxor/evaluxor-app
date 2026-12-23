import autoTable from 'jspdf-autotable'
import type { jsPDF } from 'jspdf'
import {
  alcanzaElPunto,
  leerPorcentaje,
  sinObjetivo,
  type CierreIndicador,
  type PromedioAutomatico
} from '../data/cierres'
import type { ResultadoMetasSucursales } from '../cierresCompras'
import { toleranciaDe, type ResultadoTH } from '../cierresTalento'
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
  /** Los puntos de ese % declarado (la segunda línea de la fila «Corte»). */
  puntos: number | null
}

/** Una celda: el texto a imprimir y si cumple (null = sin dato o sin regla). */
export interface CeldaPorSucursal {
  texto: string
  ok: boolean | null
  /**
   * LOS PUNTOS que ese % representa para ESTE indicador: la segunda línea
   * de la celda. null = sin dato.
   */
  puntos: number | null
}

/**
 * LOS PUNTOS de un % para UN indicador: la MISMA regla de la nota.
 *
 * 1. SIN ALCANZAR LA META no se aporta nada — la MISMA condición con la
 *    que `notaDeCierre` decide si el punto entra: 70 % con una meta de 70
 *    son 0 puntos, no el 70 % del peso (ésa era la diferencia entre el
 *    papel y la nota).
 * 2. Binario → el peso ENTERO. Prorrateado → `peso × % / 100`.
 * 3. SIEMPRE TOPEADO AL PESO: 114 % sobre un peso de 5 aporta 5, no 5,7
 *    — nadie suma más que su propio peso.
 *
 * La usa también la cara «Por comprador», que es el mismo papel.
 */
export function puntosDe(i: CierreIndicador, pct: number | null): number | null {
  if (pct === null) return null
  if (!alcanzaElPunto(i, pct)) return 0
  const peso = Number(i.peso) || 0
  const bruto = i.proporcional ? (peso * pct) / 100 : peso
  return Math.round(Math.min(peso, bruto) * 100) / 100
}

/**
 * El `ok` de una celda: `null` (gris, sin regla) para los puntos
 * PRORRATEADOS SIN META —no hay objetivo contra el que juzgar el número
 * de una tienda, sólo su aporte—. Los demás siguen verde/rojo como
 * siempre.
 */
function okDe(i: CierreIndicador, cumple: boolean): boolean | null {
  return sinObjetivo(i) ? null : cumple
}

/**
 * Los puntos de UNA CELDA de esta cara: si la celda está VERDE —su fuente
 * dijo que cumple—, aporta su PESO COMPLETO; si no, la cuenta de siempre.
 *
 * Pasaba con las API de Talento Humano: la fuente juzga con SU regla (la
 * rotación, por ejemplo, cumple con un número BAJO) y el papel quedaba
 * con verdes de «4,6% / 0». Y como Rotación y Ausentismo son
 * PROPORCIONALES, el prorrateo les daba 0,92 en vez del peso entero:
 * verde = cumple = el peso completo.
 *
 * Los PRORRATEADOS SIN META no cambian: su % ES el aporte, no hay peso
 * que dar (y sin meta la puerta de `alcanzaElPunto` está siempre abierta).
 * `ok === null` (gris) y `ok === false` (rojo) siguen con `puntosDe`.
 *
 * Sólo cambia ésta cara: la columna del pie —la de la nota— sigue saliendo
 * de `puntosDe`, así que la nota no se mueve.
 */
function puntosDeCelda(i: CierreIndicador, pct: number | null, ok: boolean | null): number | null {
  if (pct === null) return null
  if (sinObjetivo(i)) return puntosDe(i, pct)
  if (ok !== true) return puntosDe(i, pct)
  return Math.round((Number(i.peso) || 0) * 100) / 100
}

/**
 * El número de vuelta de una celda, para poder compararla con el promedio
 * de su columna: `«3,8»` →3,8. Las que no traen dato («—», «S/D») dan
 * null y no entran a la cuenta.
 */
function numeroDeCelda(celda: CeldaPorSucursal): number | null {
  const n = Number(celda.texto.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** La fila de una tienda: su nombre y una celda por indicador. */
export interface FilaPorSucursal {
  sucursal: string
  celdas: CeldaPorSucursal[]
  /**
   * LA SUMA de los puntos de sus celdas: lo que esa tienda aportaría al
   * cierre si cada indicador se juzgara con SU número. null = ninguna
   * celda trae dato, y entonces la columna sale en «—».
   */
  puntos: number | null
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
   * LOS % POR SUCURSAL que van en la columna de un punto sin otra fuente:
   * la carga a mano (Reporte de monitores) o el resultado de un importado
   * con SU regla (Distribución de carnes). Clave del indicador → sucursal →
   * número; sin nada, la columna sigue en «—».
   */
  porSucursal?: Readonly<Record<string, Readonly<Record<string, number>>>>
}

/** La fuente de una columna, según lo que el punto trae. */
function fuenteDe(
  i: CierreIndicador,
  promedios: Record<string, PromedioAutomatico>,
  importes?: Readonly<Record<string, ImportadoTh>>,
  porSucursal?: Readonly<Record<string, Readonly<Record<string, number>>>>
): FuenteColumna {
  if (i.clave === 'metas_ventas') return 'metas'
  if (i.clave === 'delivery_red') return 'delivery'
  if (promedios[i.clave]) return 'evaluacion'
  // Los % por tienda que trae el punto (carga a mano o importado).
  if (porSucursal?.[i.clave] && Object.keys(porSucursal[i.clave]).length > 0) return 'desglose'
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
 * LOS PUNTOS QUE RELLENAN SU COLUMNA CON EL % DECLARADO: Botes y
 * Devoluciones (de Red).
 *
 * Son automáticos (salen de la evaluación), pero una tienda sin
 * evaluaciones dejaba su celda en «—» mientras el punto sí tenía número
 * en la fila de total — y un guion ahí se lee como «no se evaluó», que
 * no es lo que dice el cierre.
 */
const DECLARADO_EN_LA_CELDA = new Set(['botes_red', 'devoluciones_red'])

/**
 * LOS CIERRES QUE RELLENAN TODAS SUS CELDAS: Inventario.
 *
 * Sus seis columnas son o de evaluación (con tiendas que no tienen
 * evaluaciones del ítem) o importadas SIN desglose por tienda — de
 * cualquier forma, buena parte de la tabla salía en «—» mientras el
 * punto sí tenía su % declarado. Con esto TODA celda muestra el % de SU
 * columna (o `0% / 0` si no hay declarado) y la hoja sale completa.
 *
 * Sólo éste: los demás cierres siguen con «—» donde no hay dato, que es
 * lo que dicen.
 */
const RELLENA_CON_DECLARADO = new Set(['Inventario'])

/**
 * ¿Esta columna se rellena con el % declarado en vez de quedarse en
 * «—»»? Nunca las de carga por tienda (`desglose`): ahí el vacío es
 * «no cargó» y se marca «S/D».
 */
function rellenaConDeclarado(i: CierreIndicador, fuente: FuenteColumna): boolean {
  if (fuente === 'desglose') return false
  return DECLARADO_EN_LA_CELDA.has(i.clave) || RELLENA_CON_DECLARADO.has(i.departamento)
}

/**
 * LA MATRIZ, en el orden en que se imprime: los indicadores activos en su
 * orden y las sucursales en alfabético. Cada celda sale de la fuente de
 * SU columna; sin fuente, «—».
 */
export function matrizPorSucursal(entrada: EntradaMatriz): MatrizPorSucursal {
  const activos = entrada.indicadores.filter((i) => i.activo)
  const columnas: ColumnaPorSucursal[] = activos.map((i) => {
    const declarado = leerPorcentaje(entrada.valores[i.id] ?? '')
    return {
      clave: i.clave,
      nombre: nombreColumna(i),
      fuente: fuenteDe(i, entrada.promedios, entrada.importes, entrada.porSucursal),
      declarado,
      puntos: puntosDe(i, declarado)
    }
  })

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
    const fuente = fuenteDe(i, entrada.promedios, entrada.importes, entrada.porSucursal)
    const declarado = leerPorcentaje(entrada.valores[i.id] ?? '')
    // SIN DATO: la raya genérica, o «S/D» en las columnas que se cargan
    // POR TIENDA (Reporte de monitores, Distribución de carnes) — ahí «S/D»
    // dice «sin cargar», que es más claro que una raya para quien reparte
    // la lista entre los encargados.
    const sinDato: CeldaPorSucursal = {
      texto: fuente === 'desglose' ? 'S/D' : '—',
      ok: null,
      puntos: null
    }

    // EL RELLENO: las columnas que muestran el % declarado del punto en
    // cada tienda (Botes y Devoluciones de Red, y TODAS las de
    // Inventario). Las que traen evaluaciones más abajo sobrescriben con
    // SU número — éste es sólo lo que falta.
    if (rellenaConDeclarado(i, fuente)) {
      const pct = declarado ?? 0
      const relleno: CeldaPorSucursal = {
        texto: numeroPor(pct),
        ok: okDe(i, alcanzaElPunto(i, pct)),
        puntos: puntosDe(i, pct)
      }
      for (const llave of nombres.keys()) mapa.set(llave, relleno)
    }
    if (fuente === 'evaluacion') {
      const lista = entrada.promedios[i.clave]?.sucursales ?? []
      for (const s of lista) {
        const valor = s.promedio
        mapa.set(
          canon(s.sucursal),
          valor === null
            ? sinDato
            : {
                texto: numeroPor(valor),
                ok: okDe(i, alcanzaElPunto(i, valor)),
                puntos: puntosDe(i, valor)
              }
        )
      }
    } else if (fuente === 'metas') {
      for (const t of entrada.metas?.tiendas ?? []) {
        // El % de la tienda: sus departamentos que llegaron a la meta.
        const pct =
          t.departamentos > 0 ? Math.round((t.cumple / t.departamentos) * 1000) / 10 : null
        const ok = pct === null ? null : okDe(i, t.cumpleUmbral)
        mapa.set(
          canon(t.sucursal),
          pct === null ? sinDato : { texto: numeroPor(pct), ok, puntos: puntosDeCelda(i, pct, ok) }
        )
      }
    } else if (fuente === 'delivery') {
      for (const f of entrada.delivery?.filas ?? []) {
        const ok = f.valor === null ? null : okDe(i, f.ok)
        mapa.set(
          canon(f.nombre),
          f.valor === null ? sinDato : { texto: numeroPor(f.valor), ok, puntos: puntosDeCelda(i, f.valor, ok) }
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
          const ok = okDe(i, g.cumplen === g.total)
          mapa.set(suc, { texto: numeroPor(promedio), ok, puntos: puntosDeCelda(i, promedio, ok) })
        } else {
          const pct = Math.round((g.cumplen / g.total) * 100)
          // SIN el '%' en el texto: lo pone el formato de la celda
          // («50% / 5»), igual que en las demás.
          const ok = okDe(i, pct === 100)
          mapa.set(suc, { texto: numeroPor(pct), ok, puntos: puntosDeCelda(i, pct, ok) })
        }
      }
    } else if (fuente === 'desglose') {
      // Los % por tienda que trae el punto (la carga a mano de Reporte de
      // monitores o el importado de Distribución de carnes): juzgados con
      // la MISMA regla que la fila —el objetivo del punto—. Una tienda
      // sin número no abre celda.
      for (const [suc, valor] of Object.entries(entrada.porSucursal?.[i.clave] ?? {})) {
        const llave = canon(suc)
        if (!llave) continue
        mapa.set(llave, {
          texto: numeroPor(valor),
          ok: okDe(i, alcanzaElPunto(i, valor)),
          puntos: puntosDe(i, valor)
        })
      }
    }

    // LOS PRORRATEADOS SIN META no se juzgan contra una meta: van contra
    // el PROMEDIO de SU columna —arriba verde, abajo rojo—. Es la única
    // regla posible cuando el % ES el aporte y no hay rango que comparar.
    if (sinObjetivo(i)) {
      const numeros = [...mapa.values()]
        .map(numeroDeCelda)
        .filter((n): n is number => n !== null)
      if (numeros.length > 0) {
        const promedio = numeros.reduce((a, b) => a + b, 0) / numeros.length
        for (const [llave, celda] of mapa) {
          const valor = numeroDeCelda(celda)
          if (valor === null) continue
          mapa.set(llave, { ...celda, ok: valor >= promedio })
        }
      }
    }
    // EVALUACIÓN EN SUCURSAL: acá se reparten los 25 PUNTOS de «Control
    // del presupuesto» (que no sale en esta cara), PRORRATEADOS y sólo a
    // partir de la TOLERANCIA del punto —por debajo, 0—. Sólo ésta cara:
    // la columna del pie sigue con el peso propio del punto (0) y la nota
    // no se mueve.
    if (i.clave === 'evaluacion_sucursal') {
      const peso = Number(activos.find((x) => x.clave === 'presupuesto')?.peso) || 25
      const tolerancia = toleranciaDe(i.clave, i.config)
      for (const [llave, celda] of mapa) {
        const pct = numeroDeCelda(celda)
        if (pct === null) continue
        const bruto = (peso * pct) / 100
        const puntos =
          tolerancia !== null && pct < tolerancia ? 0 : Math.round(bruto * 100) / 100
        mapa.set(llave, { ...celda, puntos })
      }
    }

    return { fuente, mapa, sinDato }
  })

  const filas: FilaPorSucursal[] = [...nombres.entries()]
    .map(([llave, sucursal]) => {
      const celdas = porColumna.map((c) => c.mapa.get(llave) ?? c.sinDato)
      // LOS PUNTOS TOTALES DE LA FILA: suma de los de sus celdas. Las que
      // no traen dato no aportan nada (no se les inventa un0 ni se les
      // resta el peso), y si NINGUNA trae dato la fila queda en «—».
      const conDato = celdas.filter((c) => c.puntos !== null)
      const puntos =
        conDato.length === 0
          ? null
          : Math.round(conDato.reduce((s, c) => s + (c.puntos ?? 0), 0) * 100) / 100
      return { sucursal, celdas, puntos }
    })
    // DE MAYOR A MENOR puntaje: así la tabla se lee como el ranking que
    // es — quién jala arriba, quién no abajo. Las SIN DATO quedan al
    // final (su puntaje es null) y con el mismo puntaje —o sin ninguno—
    // manda el alfabético, que es como se listan siempre.
    .sort((a, b) => {
      const pa = a.puntos ?? -1
      const pb = b.puntos ?? -1
      if (pa !== pb) return pb - pa
      return a.sucursal.localeCompare(b.sucursal, 'es')
    })

  return {
    columnas,
    filas,
    // SIN DESGLOSE = las columnas que quedan en «—»: las que se rellenan
    // con el % declarado no cuentan, porque su celda ya trae número.
    sinDesglose: columnas.filter(
      (c, k) => c.fuente === 'manual' && !rellenaConDeclarado(activos[k], c.fuente)
    ).length
  }
}

/** `85.5` → `85,5`: el % como se escribe en todo el repo. */
function numeroPor(n: number): string {
  return n.toLocaleString('es-VE', { maximumFractionDigits: 1 })
}

/**
 * Los puntos como se imprimen: hasta DOS decimales, porque un peso chico
 * se parte —4,25 de un peso de 5 se perdería redondeando a uno.
 */
function numeroPuntos(n: number): string {
  return n.toLocaleString('es-VE', { maximumFractionDigits: 2 })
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

  /**
   * LA COLUMNA QUE NO SE IMPRIME: «Control del presupuesto» se pidió sacar
   * de esta cara. Se quita de los TÍTULOS y de las CELDAS (que van por
   * índice, hay que filtrarlas juntas), pero los TOTALES se quedan con
   * sus puntos: son la MISMA cuenta con la que sale la nota.
   */
  const ocultas = new Set(['presupuesto'])
  const ver = matriz.columnas.map((c) => !ocultas.has(c.clave))
  const columnas = matriz.columnas.filter((_, k) => ver[k])
  const celdasDe = (f: FilaPorSucursal) => f.celdas.filter((_, k) => ver[k])
  const fuera = matriz.columnas.filter((_, k) => !ver[k])

  const anchoSucursal = 52
  // La ÚLTIMA columna es el TOTAL de la fila: entra en el reparto.
  const anchoColumna =
    (geo.anchoUtil - anchoSucursal) / Math.max(columnas.length + 1, 1)

  autoTable(pdf, {
    ...ESTILO_TABLA,
    head: [['Sucursal', ...columnas.map((c) => c.nombre), 'Puntos totales']],
    body: matriz.filas.map((f) => [
      { content: f.sucursal, styles: { fontStyle: 'bold' as const } },
      ...celdasDe(f).map((celda) => {
        // UNA línea: «66% / 4» —el % de la tienda y, después de la barra,
        // los PUNTOS que ese % vale para este indicador. El % se agrega
        // sólo si la celda no lo trae ya (Compras lo imprime con).
        const pct = celda.texto.endsWith('%') ? celda.texto : `${celda.texto}%`
        return {
          content:
            celda.puntos === null ? celda.texto : `${pct} / ${numeroPuntos(celda.puntos)}`,
          styles: {
            halign: 'right' as const,
            textColor: colorDeCelda(celda),
            fontStyle: (celda.ok === false ? 'bold' : 'normal') as 'bold' | 'normal'
          }
        }
      }),
      // LOS PUNTOS TOTALES de la fila: la suma de sus celdas.
      {
        content: f.puntos === null ? '—' : numeroPuntos(f.puntos),
        styles: { halign: 'right' as const, fontStyle: 'bold' as const }
      }
    ]),
    foot: [
      [
        { content: 'Corte (declarado)', styles: { fontStyle: 'bold' as const } },
        ...columnas.map((c) => ({
          content:
            c.declarado === null || c.puntos === null
              ? // El pie dice «S/D» en las columnas que se cargan por tienda,
                // igual que sus celdas.
                c.fuente === 'desglose'
                ? 'S/D'
                : '—'
              : `${numeroPor(c.declarado)}% / ${numeroPuntos(c.puntos)}`,
          styles: { halign: 'right' as const, fontStyle: 'bold' as const }
        })),
        // LOS PUNTOS TOTALES DEL CORTE: la suma de la fila del pie —los
        // puntos de cada % declarado—, que es la misma cuenta con la que
        // sale la nota.
        {
          content: matriz.columnas.some((c) => c.puntos !== null)
            ? numeroPuntos(matriz.columnas.reduce((s, c) => s + (c.puntos ?? 0), 0))
            : '—',
          styles: { halign: 'right' as const, fontStyle: 'bold' as const }
        }
      ]
    ],
    startY: geo.y + 2,
    margin: { top: MARGEN, right: MARGEN, bottom: MARGEN, left: MARGEN },
    // El relleno vertical va en1,5 (no2) para que las16 tiendas terminen
    // en ~159 mm y debajo siga habiendo sitio para la nota del pie.
    styles: { ...ESTILO_TABLA.styles, fontSize: 8, cellPadding: [1.5, 2.5] },
    headStyles: { ...ESTILO_TABLA.headStyles, fontSize: 8 },
    columnStyles: {
      0: { cellWidth: anchoSucursal },
      ...Object.fromEntries(
        columnas.map((_, i) => [i + 1, { cellWidth: anchoColumna, halign: 'right' as const }])
      ),
      // La columna del TOTAL, al final.
      [columnas.length + 1]: { cellWidth: anchoColumna, halign: 'right' as const }
    }
  })

  // La nota, debajo de la tabla (o de la última página, si hay varias).
  const y =
    (pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? geo.y + 20
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7.5)
  pdf.setTextColor(...GRIS)
  const notas = datos.notas ?? [
    'Cada indicador en su columna: verde cumple, rojo no cumple, «—» es sin dato y «S/D» es la sucursal sin cargar en esa columna.',
    'Cada celda va como «66% / 4»: el % de esa tienda y, después de la barra, los PUNTOS que ese % vale para el indicador —peso × % / 100, o el peso entero si el indicador no es proporcional y llega a su objetivo (la misma regla de la nota).',
    matriz.sinDesglose > 0
      ? `${matriz.sinDesglose} indicador(es) no traen dato por sucursal (se declaran a mano o sus filas no son por tienda): quedan en «—».`
      : '',
    'Las columnas de evaluación salen del promedio de las tiendas; las de API, de su fila por tienda.',
    'La última columna («Puntos totales») suma los puntos de esa fila: las celdas sin dato no aportan nada, y en la fila del pie es la misma cuenta con la que sale la nota.'
  ].filter(Boolean)
  // LO QUE NO SE MUESTRA en esta cara, para que los totales se entiendan:
  // la columna sale, pero sus puntos siguen adentro de la suma.
  const fueraDeEstaCara: string[] = []
  if (fuera.length) {
    fueraDeEstaCara.push(
      `${fuera.map((c) => `«${c.nombre}»`).join(', ')} no se muestra en esta cara: sus puntos sí entran en los totales, porque es parte de la nota.`
    )
  }
  let notaY = y + 5
  for (const nota of [...notas, ...fueraDeEstaCara]) {
    const lineas = pdf.splitTextToSize(nota, geo.anchoUtil)
    pdf.text(lineas, MARGEN, notaY)
    notaY += lineas.length * 3.4
  }

  // El ALTO de la hoja que acaba de crearse: quien llama lo registra para
  // que el pie caiga al fondo de CADA hoja (ver `altoDePagina`).
  return pdf.internal.pageSize.getHeight()
}
