import { Fragment, useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { CalendarCheck, ChevronDown, Download, Lock, Pencil, Printer, Upload, Users } from 'lucide-react'
import { PortalCabecera } from '../components/PortalCabecera'
import { avisar } from '../lib/aviso'
import { useAuth } from '../context/AuthContext'
import { hoyISO } from '../lib/acuerdos'
import { puedeEvaluar } from '../lib/roles'
import {
  cronogramaDespachosDelCsv,
  devoluciones25DelCsv,
  devolucionesCentroDelCsv,
  devolucionesCentroDelDepartamentoCsv,
  finDePeriodo,
  rotacionDelCsv,
  rotacionCentroDelCsv,
  saldosNegativosDelCsv,
  textoDeCsv,
  transferenciasAbiertasDelCsv,
  unirPartes,
  type ResultadoCronograma,
  type ResultadoDevoluciones25,
  type ResultadoRotacion,
  type ResultadoSaldosNegativos,
  type ResultadoTransferencias
} from '../lib/cierresCsv'
import {
  bandasDeConfig,
  comparativaPreciosDelCsv,
  compradoresDeConfig,
  evaluarObjetivos,
  evaluarRentabilidad,
  frecuenciaDespachoDelCsv,
  leerDespachosDelCsv,
  metasDelCsv,
  metasSucursalesDelCsv,
  ocAbiertasDelMatriz,
  ocNoProgramadasDelMatriz,
  objetivosDeVentas,
  ordenDeImportacion,
  ponderacionDeConfig,
  periodoAnterior,
  rentabilidadDelCsv,
  rentabilidadDeImportadosDelCsv,
  unirDepartamentos,
  ventasDelCsv,
  llaveDeDepartamento,
  type BandaRentabilidad,
  type PonderacionVentas,
  type ResultadoComparativa,
  type ResultadoFrecuencia,
  type ResultadoMetasSucursales,
  type ResultadoObjetivos,
  type ResultadoOc,
  type ResultadoRentabilidad
} from '../lib/cierresCompras'
import { leerMatrizXlsx } from '../lib/xlsxLectura'
import { descargarCierreKpi } from '../lib/pdf/cierreKpi'
import {
  ausentismoDeLaApi,
  permisosDeLaApi,
  plantillaDeLaApi,
  presupuestoDelCsv,
  rotacionDeLaApi,
  toleranciaDe,
  type ResultadoTH
} from '../lib/cierresTalento'
import {
  CLAVE_JUEGA_GANA,
  GRUPOS_FORMULARIO,
  GRUPO_DE_CLAVE,
  deliveryDelMatriz,
  diasDelPeriodo,
  esClaveDeFormulario,
  juegaGana,
  marcaPropia,
  numeroDeCampo,
  numeroEs,
  parsearEvidencia,
  porcentajeDeCrecimiento,
  porcentajeDeImagenes,
  resumenDeImagenes,
  type EvidenciaFila,
  type EvidenciaFormulario
} from '../lib/cierresMercadeo'
import {
  etiquetaPeriodo,
  periodosRecientes,
  periodoDe,
  listarBonosCargo,
  listarNominaLocal,
  nominaDeTabla,
  ocupantesDeCargo
} from '../lib/data/bonos'
import {
  alcanzaElPunto,
  abrirCierre,
  borrarImagenCierros,
  cerrarCierre,
  comoObtenerDe,
  descargarCsvCierros,
  guardarConfig,
  guardarComoObtener,
  guardarPesoObjetivo,
  guardarValor,
  leerCsvCierros,
  leerPorcentaje,
  listarCambiosCierre,
  listarCierre,
  listarDepartamentosCierre,
  listarImagenesCierros,
  listarIndicadores,
  modificarValoresCerrados,
  notaDeCierre,
  pagosPendientesDe,
  pdfPresidenciaDe,
  promediosDe,
  sinObjetivo,
  subirCsvCierros,
  subirImagenCierros,
  subirJsonCierros,
  subirPdfPresidencia,
  verImagenCierros,
  valorDeOtroCierre,
  type Cierre,
  type CierreCambio,
  type CierreIndicador,
  type PromedioAutomatico
} from '../lib/data/cierres'
import { sucursalesPublicas } from '../lib/data/menuSucursal'
import { matrizPorSucursal, type ImportadoTh } from '../lib/pdf/cierrePorSucursal'
import type { ConciliacionPorTienda } from '../lib/pdf/cierreConciliacion'
import { DetalleCarnes } from '../components/DetalleCarnes'
import {
  CLAVES_DESGLOSE_MANUAL,
  cuentaDeDesglose,
  esDesgloseManual,
  parsearDesglose,
  promedioDeDesglose,
  serializarDesglose,
  sucursalesEvaluadas,
  type PorcentajePorSucursal
} from '../lib/cierresDesglose'
import {
  distribucionCarnesDelXlsx,
  type ResultadoCarnes
} from '../lib/cierresCarnes'
import { matrizPorComprador, type DepartamentoComprador } from '../lib/pdf/cierrePorComprador'
import {
  DetalleComparativa,
  DetalleFrecuencia,
  DetalleMetasPorTienda,
  DetalleObjetivos,
  DetalleOc,
  DetalleRentabilidad,
  DistribucionPorComprador
} from './CierresCompras'
import { Badge, Button, Confirmar, EmptyState, Field, Modal, Select, SkeletonFilas, Textarea, cn } from '../components/ui'
import { FormularioCierre, type CamposGrupo } from '../components/FormularioCierre'

/** `2026-12-01T14:30:00+00:00` → `2026-12-01` (fecha LOCAL); vacío o inválido → hoy. */
function fechaLocalDe(iso: string): string {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return hoyISO()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** La llave del BORRADOR de los formularios de un corte, en el equipo. */
function llaveBorrador(periodo: string, departamento: string): string {
  return `cierres-borrador:${periodo}:${departamento}`
}

/** `3116.707` → `3.116,71`: las unidades en negativo, sin símbolo. */
function nUnidades(n: number): string {
  return new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 }).format(n)
}

/**
 * RED DE SUCURSALES · De DÓNDE SALE el número de los dos puntos que no se
 * declaran ni se importan en este cierre: la pantalla los re-toma solos en
 * cada carga (ver `cargar`) mientras el cierre esté abierto. El % NO se
 * edita a mano — se muestra como los automáticos, con esta fuente en el
 * título—; si la fuente todavía no existe, el punto queda «Sin declarar»
 * y se arregla ALLÁ (subiendo los archivos en Compras o declarando en
 * Mercadeo), no acá.
 */
const FUENTES_EXTERNAS: Record<string, string> = {
  delivery_red: 'Sale del cierre de Mercadeo · Servicio de Delivery',
  metas_ventas: 'Sale de las ventas y metas de Compras · ≥70 % de departamentos por tienda'
}

/**
 * METAS POR VENTAS (Red de sucursales): la regla por TIENDA sobre los
 * archivos que YA subió Compras — ventas-actual.csv y metas.csv de
 * «Objetivos en las ventas»—. No se vuelve a subir nada acá. `null` =
 * todavía no están los dos archivos en Compras (o no se pudieron leer).
 * Devuelve el resultado COMPLETO: el resumen (sucursales cumplen X de Y,
 * pares tienda-departamento) es lo que se muestra en la fila para que se
 * vea el cálculo, no sólo el número.
 */
async function resultadoMetasDeCompras(
  periodo: string
): Promise<{ resultado: ResultadoMetasSucursales; creado: string } | null> {
  // Caché por período: el resultado lo piden DOS efectos (el % en `cargar`
  // y el desglose en la restauración) y el archivo de ventas pesa ~14 MB —
  // se parsea una sola vez por carga de pantalla.
  if (cacheMetas?.periodo === periodo) {
    return { resultado: cacheMetas.resultado, creado: cacheMetas.creado }
  }
  const [ventas, metas] = await Promise.all([
    leerCsvCierros(periodo, 'Compras', 'objetivos_ventas', 'ventas-actual.csv'),
    leerCsvCierros(periodo, 'Compras', 'objetivos_ventas', 'metas.csv')
  ])
  if (!ventas || !metas) return null
  try {
    const [tVentas, tMetas] = await Promise.all([
      textoDeCsv(new Uint8Array(await ventas.blob.arrayBuffer())),
      textoDeCsv(new Uint8Array(await metas.blob.arrayBuffer()))
    ])
    const resultado = metasSucursalesDelCsv(tVentas, tMetas)
    const creado = fechaLocalDe(ventas.creado)
    cacheMetas = { periodo, resultado, creado }
    return { resultado, creado }
  } catch {
    return null
  }
}

/** La última corrida de `resultadoMetasDeCompras` (ver ahí: ~14 MB). */
let cacheMetas: { periodo: string; resultado: ResultadoMetasSucursales; creado: string } | null = null

/**
 * TIRA LA CACHÉ de Metas por ventas: se llama DESPUÉS de subir ventas o
 * metas nuevas, para que el próximo cálculo (el de la fila de Compras, el
 * de Red de sucursales o el de la tanda masiva) lea los archivos recién
 * subidos y no los del mismo período de antes.
 */
function invalidarCacheMetas(): void {
  cacheMetas = null
}

/**
 * Los puntos que se declaran IMPORTANDO UN ARCHIVO (y no tecleando):
 * casi todos CSV; Delivery y los dos de Órdenes de compra traen un
 * `.xlsx` (se leen con `leerMatrizXlsx`). Los tres que eran Excel de
 * Talento Humano pasaron a la API (ver `CLAVES_API`).
 */
const CLAVES_IMPORTABLES = [
  'saldos_negativos',
  'devoluciones_25_dias',
  'transferencias_abiertas',
  'rotacion_importados',
  'presupuesto',
  // Almacén y logistica: las mismas reglas acotadas al Centro de Distribución
  // y el cronograma semanal de despachos.
  'rotacion_centro',
  'devoluciones_centro',
  'cronograma_despachos',
  // COMPRAS: rentabilidad con banda por departamento, objetivos de ventas
  // (hasta tres archivos), devoluciones del Centro agrupadas por
  // departamento, frecuencia de despacho y las dos reglas de órdenes de
  // compra —éstas en Excel y cruzadas con el reporte de despachos que ya
  // está guardado en `frecuencia_despacho`.
  'rentabilidad_deptos',
  'objetivos_ventas',
  'devoluciones_centro_depto',
  'frecuencia_despacho',
  'oc_abiertas',
  'oc_no_programadas',
  // COMPRAS · COMPARATIVA DE PRECIOS: el cuadro semanal del Dpto. de
  // Precios en CSV (una fila por departamento, semanas y «TOTAL
  // PORCENTUAL») — el % es el promedio de esa ÚLTIMA columna en el mes
  // del cierre; TODAS las columnas se muestran en el desglose.
  'comparativa_precios',
  // RED DE SUCURSALES · DISTRIBUCIÓN DE CARNES: un `.xlsx` con DOS hojas
  // —la de porcentajes (segmento · PTOS · sugerido) y la de distribución
  // (el % de cada tienda en cada segmento)—, juzgado contra la banda del
  // sugerido con ±1,5 puntos.
  'distribucion_carnes',
  // MERCADEO: Delivery, con un Excel de una fila por sucursal (META y lo
  // entregado del mes). Los otros nueve puntos se declaran con un
  // formulario, no importando (ver `GRUPOS_FORMULARIO`). IMPORTADOS: la
  // rentabilidad, que antes se tecleaba a mano. Ojo: `delivery_red` NO está
  // acá —su fila sigue rotulada «Del cierre de Mercadeo»—, pero sí en su
  // familia, así que la carga masiva lo declara con el MISMO Excel.
  'delivery',
  'rentabilidad'
] as const

/**
 * Los puntos que se declaran CONSULTANDO UNA API (Talento Humano).
 *
 * `permisos_vigencia` va a su propio endpoint (no depende del período);
 * los otros tres piden el recurso CON EL PERÍODO del cierre en
 * `year`/`month`, así que el número es el del mes que se cierra. Esos
 * tres venían de un Excel: es el mismo número, sin exportar ni subir
 * archivo. La respuesta se guarda como `consulta.json` en el bucket para
 * restaurarla al recargar. Si se DECLARA es por `fuente`, no por ésta
 * lista — Almacén y logistica tiene «Vigencia de los permisos» declarado
 * a mano con la misma clave.
 */
const CLAVES_API = ['permisos_vigencia', 'rotacion_personal', 'ausentismo', 'cobertura_plantilla'] as const

/** Los puntos cuyo archivo es un `.xlsx` (Delivery, OC y Distribución de carnes). */
const CLAVES_EXCEL = [
  'delivery',
  'delivery_red',
  'oc_abiertas',
  'oc_no_programadas',
  'distribucion_carnes'
] as const

/** ¿Este punto se importa de un Excel y no de un CSV? */
function esExcelClave(clave: string): boolean {
  return (CLAVES_EXCEL as readonly string[]).includes(clave)
}

/**
 * LAS FAMILIAS DE ARCHIVO: UN reporte de origen que alimenta VARIOS puntos
 * de VARIOS cortes, cada uno con SU criterio. Es la misma exportación con
 * filtros distintos — el mismo CSV de disponibilidad juzga Saldos en
 * Inventario (negativos con más de 3 días), Rotación en Importados (tope 30
 * días) y Rotación del Centro en Almacén (sólo CD, tope 14 días, sin tres
 * departamentos); el de Devoluciones, lo mismo con y sin filtro de Centro;
 * un Excel de Delivery va a Mercadeo y a Red de sucursales; y el de
 * rentabilidad lo leen Compras (todas las filas contra SUS bandas) e
 * Importados (sólo la suya, contra la banda del punto).
 *
 * En la carga masiva cada familia es UN SLOT con UN archivo: se elige una vez
 * y se importa a todos sus puntos, cada uno con su parser.
 */
const FAMILIAS_DE_ARCHIVO: {
  /** La llave del slot en `archivos`. */
  id: string
  /** Cómo se llama el archivo de origen (el título del slot). */
  reporte: string
  /** Las claves de los puntos que leen ESE archivo. */
  claves: readonly string[]
  /**
   * ¿Se puede subir en VARIAS PARTES? El sistema parte los reportes
   * grandes y acá se unen (cabecera única) antes de parsear — el archivo
   * que queda guardado es el COMBINADO, para que la descarga posterior
   * traiga lo mismo que se importó.
   */
  partes?: boolean
}[] = [
  {
    id: 'disponibilidad',
    reporte: 'Reporte de disponibilidad de inventario',
    claves: ['saldos_negativos', 'rotacion_importados', 'rotacion_centro'],
    // Es el que sale en varios archivos: miles de filas por almacén.
    partes: true
  },
  {
    id: 'devoluciones',
    reporte: 'Reporte de Devoluciones al proveedor',
    claves: ['devoluciones_25_dias', 'devoluciones_centro', 'devoluciones_centro_depto']
  },
  { id: 'delivery', reporte: 'Excel de Delivery del mes', claves: ['delivery', 'delivery_red'] },
  {
    id: 'rentabilidad',
    reporte: 'Reporte de rentabilidad por departamento',
    claves: ['rentabilidad_deptos', 'rentabilidad']
  },
  {
    id: 'oc',
    reporte: 'Excel de Órdenes de compra',
    claves: ['oc_abiertas', 'oc_no_programadas']
  }
]

/** La familia a la que pertenece una clave (null = es un archivo suelto). */
function familiaDe(clave: string): (typeof FAMILIAS_DE_ARCHIVO)[number] | null {
  return FAMILIAS_DE_ARCHIVO.find((f) => f.claves.includes(clave)) ?? null
}

/**
 * ¿Este punto se puede subir EN VARIAS PARTES? La misma regla para el
 * botón de la fila y para el slot de la carga masiva: los claves de una
 * familia que declare `partes` (hoy, el reporte de disponibilidad).
 */
function aceptaPartes(claveOId: string): boolean {
  return FAMILIAS_DE_ARCHIVO.some(
    (f) => f.partes && (f.id === claveOId || f.claves.includes(claveOId))
  )
}

/**
 * VARIAS PARTES de un mismo reporte → UN solo `File`.
 *
 * Cada parte se decodifica con el MISMO respaldo de siempre (UTF-8 o
 * Windows-1252) y `unirPartes` las junta con una sola cabecera. El nombre
 * deja ver cuántas entraron —es el que se guarda y se descarga después—.
 */
async function combinarPartes(archivos: readonly File[]): Promise<File> {
  if (archivos.length === 1) return archivos[0]
  const textos = await Promise.all(
    archivos.map(async (f) => textoDeCsv(new Uint8Array(await f.arrayBuffer())))
  )
  const base = archivos[0].name.replace(/\.csv$/i, '')
  const combinado = unirPartes(textos)
  return new File([combinado], `${base} (${archivos.length} partes).csv`, {
    type: 'text/csv'
  })
}

/**
 * TODAS las claves de las familias: van a la tanda masiva Y a la
 * restauración al abrir (los puntos que comparten archivo se restauran
 * desde SU carpeta; si falta, el resto del flujo los cubre).
 */
const CLAVES_FAMILIAS: string[] = FAMILIAS_DE_ARCHIVO.flatMap((f) => [...f.claves])

/**
 * ¿Este punto entra en un SLOT de la carga masiva? Los de `CLAVES_IMPORTABLES`
 * y también los de una familia —`delivery_red` no se importa fila por fila
 * (su badge dice «Del cierre de Mercadeo»), pero SÍ va en la tanda con el
 * mismo Excel que Mercadeo.
 */
function entraEnLaTanda(clave: string): boolean {
  return (CLAVES_IMPORTABLES as readonly string[]).includes(clave) || familiaDe(clave) !== null
}

/**
 * EL CRITERIO PROPIO de cada punto: qué juzga, del archivo que comparte con
 * los demás. Es lo que se lista en la carga masiva bajo el nombre del
 * archivo, para que se vea por qué un mismo CSV da tres números distintos.
 */
function criterioDe(clave: string): string {
  switch (clave) {
    case 'saldos_negativos':
      return 'Saldos negativos con más de 3 días sin procesar'
    case 'rotacion_importados':
      return 'Tope 30 días desde la última recepción (90 en Centro)'
    case 'rotacion_centro':
      return 'Sólo Centro de Distribución · tope 14 días · sin IMPORTADOS, SERVICIOS GENERALES ni MERCADEO'
    case 'devoluciones_25_dias':
      return 'Todas las localizaciones · ninguna devolución con más de 25 días'
    case 'devoluciones_centro':
      return 'Sólo Centro de Distribución · ninguna con más de 25 días'
    case 'devoluciones_centro_depto':
      return 'Sólo Centro · agrupado por departamento · ninguna con más de 25 días'
    case 'delivery':
      return 'Una fila por sucursal: META y entregado del mes'
    case 'delivery_red':
      return 'Mismo Excel que Mercadeo, con la regla del cierre de Red de sucursales'
    case 'rentabilidad_deptos':
      return 'Todas las filas, cada una contra SU banda (se define en el desglose)'
    case 'rentabilidad':
      return 'Sólo la fila IMPORTADOS · contra la banda del punto'
    case 'oc_abiertas':
    case 'oc_no_programadas':
      return 'Se cruza con «Frecuencia de despacho» del mismo cierre'
    case 'objetivos_ventas':
      return 'Crecimiento y alcance de metas — con sus TRES archivos'
    default:
      return tituloDeImportacion(clave)
  }
}

/**
 * QUÉ MUESTRA EL DETALLE de un punto a nivel de módulo.
 *
 *  - `MODULO` (un módulo con `item` null): SIEMPRE por ÍTEM —una columna
 *    por ítem del módulo—. Es el caso de «Evaluación del CENDIS» de
 *    Importados.
 *  - `MODULOS` (un array): por ÍTEM o por EVALUACIÓN según `config.detalle`
 *    del punto, que por defecto es por ÍTEM.
 *
 * POR QUÉ EXISTE LA LLAVE: «Gestión operativa» de Red de sucursales apunta
 * al módulo «Operaciones de sucursal», que tiene TREINTA ítems —una tabla
 * de treinta columnas no se lee—, y su detalle pide una fila por
 * evaluación con su FECHA y su PUNTAJE. «Evaluación del CENDIS» tiene tres
 * ítems y sí se leen: por eso un punto los pide y el otro no.
 */
function detalleDeModulo(
  indicador: Pick<CierreIndicador, 'config'>,
  tipoItem: string | null
): 'item' | 'evaluaciones' {
  if (tipoItem === 'MODULO') return 'item'
  if (tipoItem !== 'MODULOS') return 'item'
  return indicador.config?.detalle === 'evaluaciones' ? 'evaluaciones' : 'item'
}

/** La clave del punto → el recurso que se le pide a `/api/th-evaluaciones`. */
const RECURSOS_API: Record<string, string> = {
  rotacion_personal: 'staff_rotation',
  ausentismo: 'monthly_absences',
  cobertura_plantilla: 'staff_coverage'
}

/** La URL de la consulta a la API de Talento Humano para esta clave. */
function urlDeConsulta(clave: string, periodo: string): string {
  if (clave === 'permisos_vigencia') return '/api/th-permisos'
  const [year, month] = periodo.split('-')
  const consulta = new URLSearchParams({ recurso: RECURSOS_API[clave], year, month })
  return `/api/th-evaluaciones?${consulta.toString()}`
}

/**
 * El parser de la respuesta, según el punto que la pidió. El INDICADOR
 * viaja junto: Vigencia de los permisos usa su objetivo (o su banda)
 * como tolerancia de la regla.
 */
function parsearApi(clave: string, datos: unknown, indicador?: CierreIndicador | null): ResultadoTH {
  switch (clave) {
    case 'permisos_vigencia':
      return permisosDeLaApi(datos, indicador)
    case 'rotacion_personal':
      return rotacionDeLaApi(datos, toleranciaDe('rotacion_personal', indicador?.config))
    case 'ausentismo':
      return ausentismoDeLaApi(datos, toleranciaDe('ausentismo', indicador?.config))
    default:
      return plantillaDeLaApi(datos)
  }
}

/**
 * Los puntos que se declaran con un FORMULARIO en la pantalla (Mercadeo).
 *
 * No se teclea el %: se teclean los DATOS —mes anterior contra mes actual,
 * los SKU de marca propia, las capturas— y la cuenta lo calcula. Las claves
 * salen de `GRUPOS_FORMULARIO`, que es el que agrupa las que se declaran
 * JUNTAS: Redes sociales son CINCO indicadores con UN solo panel.
 */
const CLAVES_FORMULARIO: string[] = Object.values(GRUPOS_FORMULARIO).flatMap((g) => g.claves)

/** Los de crecimiento y Marca propia: guardan su evidencia como JSON. */
const CLAVES_CON_EVIDENCIA = CLAVES_FORMULARIO.filter(
  (clave) => GRUPOS_FORMULARIO[GRUPO_DE_CLAVE[clave]].tipo !== 'imagenes'
)

/** El título del botón de importación, que nombra el reporte esperado. */
function tituloDeImportacion(clave: string): string {
  switch (clave) {
    case 'devoluciones_25_dias':
      return 'Importar el reporte de Devoluciones al proveedor'
    case 'transferencias_abiertas':
      return 'Importar el reporte de Transferencias y devoluciones sucursales'
    case 'presupuesto':
      return 'Importar el CSV de Control del presupuesto (AppSheet)'
    case 'devoluciones_centro':
      return 'Importar el reporte de Devoluciones al proveedor (Centro de Distribución)'
    case 'rotacion_centro':
      return 'Importar el Reporte de disponibilidad de inventario (Centro de Distribución, 1 o varias partes)'
    case 'saldos_negativos':
    case 'rotacion_importados':
      return 'Importar el Reporte de disponibilidad de inventario (1 o varias partes)'
    case 'comparativa_precios':
      return 'Importar el CSV de Comparativa de precios (cuadro semanal del Dpto. de Precios)'
    case 'cronograma_despachos':
      return 'Importar el CSV de Pedidos y despachos desde almacén'
    case 'rentabilidad_deptos':
    case 'rentabilidad':
      return 'Importar el CSV de rentabilidad por departamento'
    case 'objetivos_ventas':
      return 'Importar las ventas y las metas del mes'
    case 'delivery':
    case 'delivery_red':
      return 'Importar el Excel de Delivery del mes (una fila por sucursal: META y entregado)'
    case 'devoluciones_centro_depto':
      return 'Importar el reporte de Devoluciones al proveedor (Centro, por departamento)'
    case 'frecuencia_despacho':
      return 'Importar el reporte de despachos y recepciones de proveedores'
    case 'oc_abiertas':
      return 'Importar el Excel de Órdenes de compra (cruza con el reporte de despachos)'
    case 'oc_no_programadas':
      return 'Importar el Excel de Órdenes de compra (cruza con el reporte de despachos)'
    default:
      return 'Importar el Reporte de disponibilidad de inventario'
  }
}

/**
 * Un archivo importado o una API consultada, con SU regla: cada punto
 * tiene su parser y —los que lo traen— su desplegable (localización para
 * saldos, sucursal para devoluciones).
 */
type Importado =
  | { tipo: 'saldos'; r: ResultadoSaldosNegativos; nombre: string; ruta: string; creado: string }
  | { tipo: 'devoluciones'; r: ResultadoDevoluciones25; nombre: string; ruta: string; creado: string }
  | { tipo: 'transferencias'; r: ResultadoTransferencias; nombre: string; ruta: string; creado: string }
  | { tipo: 'rotacion'; r: ResultadoRotacion; nombre: string; ruta: string; creado: string }
  | { tipo: 'cronograma'; r: ResultadoCronograma; nombre: string; ruta: string; creado: string }
  | { tipo: 'th'; r: ResultadoTH; nombre: string; ruta: string; creado: string }
  | { tipo: 'rentabilidad'; r: ResultadoRentabilidad; nombre: string; ruta: string; creado: string }
  | { tipo: 'objetivos'; r: ResultadoObjetivos; nombre: string; ruta: string; creado: string }
  | { tipo: 'frecuencia'; r: ResultadoFrecuencia; nombre: string; ruta: string; creado: string }
  | { tipo: 'oc'; r: ResultadoOc; nombre: string; ruta: string; creado: string }
  // RED DE SUCURSALES · Metas por ventas: el resultado de la regla por
  // tienda sobre los archivos de Compras — el panel lo arma la misma
  // función que da el %, así que lo que se muestra es lo que se declara.
  | { tipo: 'metas'; r: ResultadoMetasSucursales; nombre: string; ruta: string; creado: string }
  // COMPRAS · Comparativa de precios: el cuadro semanal del Dpto. de
  // Precios, con TODAS sus columnas para el desglose.
  | { tipo: 'comparativa'; r: ResultadoComparativa; nombre: string; ruta: string; creado: string }
  // RED DE SUCURSALES · Distribución de carnes: el `.xlsx` con DOS hojas
  // (los sugeridos con sus PTOS y el % de cada tienda en cada segmento).
  | { tipo: 'carnes'; r: ResultadoCarnes; nombre: string; ruta: string; creado: string }

/**
 * El resultado de importar o restaurar un CSV de cierre: la MISMA cadena de
 * parsers para los DOS caminos (la importación y la restauración al abrir),
 * que antes estaba duplicada —de ahí salió el bug de `presupuesto`, que
 * sólo existía en la importación.
 *
 * Va el INDICADOR ENTERO (y no sólo su `config`): además de las bandas por
 * departamento de Rentabilidad de Compras, la rentabilidad de IMPORTADOS
 * juzga contra la banda del PUNTO (`banda_min`/`banda_max`), que viaja en el
 * mismo registro. El resto de los puntos andan sin él.
 *
 * Devuelve el resultado AUNQUE el % salga null: el que importa avisa con
 * `avisoDeSinDatos` y el que restaura simplemente lo salta.
 */
function importadoDeCsv(
  clave: string,
  texto: string,
  periodo: string,
  archivo: { nombre: string; ruta: string; creado: string },
  indicador?: CierreIndicador | null
): Importado {
  const corte = finDePeriodo(periodo)
  const { nombre, ruta, creado } = archivo
  if (clave === 'presupuesto') return { tipo: 'th', r: presupuestoDelCsv(texto), nombre, ruta, creado }
  if (clave === 'devoluciones_25_dias')
    return { tipo: 'devoluciones', r: devoluciones25DelCsv(texto, corte), nombre, ruta, creado }
  if (clave === 'devoluciones_centro')
    return { tipo: 'devoluciones', r: devolucionesCentroDelCsv(texto, corte), nombre, ruta, creado }
  if (clave === 'devoluciones_centro_depto')
    return { tipo: 'devoluciones', r: devolucionesCentroDelDepartamentoCsv(texto, corte), nombre, ruta, creado }
  if (clave === 'transferencias_abiertas')
    return { tipo: 'transferencias', r: transferenciasAbiertasDelCsv(texto), nombre, ruta, creado }
  if (clave === 'rotacion_importados') return { tipo: 'rotacion', r: rotacionDelCsv(texto, corte), nombre, ruta, creado }
  if (clave === 'rotacion_centro') return { tipo: 'rotacion', r: rotacionCentroDelCsv(texto, corte), nombre, ruta, creado }
  if (clave === 'cronograma_despachos')
    return { tipo: 'cronograma', r: cronogramaDespachosDelCsv(texto, periodo), nombre, ruta, creado }
  if (clave === 'rentabilidad_deptos')
    return {
      tipo: 'rentabilidad',
      r: rentabilidadDelCsv(texto, bandasDeConfig(indicador?.config ?? null)),
      nombre,
      ruta,
      creado
    }
  // RENTABILIDAD DE IMPORTADOS: el MISMO reporte, SÓLO la fila de IMPORTADOS
  // contra la banda del punto (no contra las bandas por departamento).
  if (clave === 'rentabilidad')
    return {
      tipo: 'rentabilidad',
      r: rentabilidadDeImportadosDelCsv(texto, {
        min: indicador?.banda_min ?? null,
        max: indicador?.banda_max ?? null
      }),
      nombre,
      ruta,
      creado
    }
  // COMPARATIVA DE PRECIOS: el cuadro del Dpto. de Precios, en CSV.
  if (clave === 'comparativa_precios') {
    return {
      tipo: 'comparativa',
      r: comparativaPreciosDelCsv(texto, periodo),
      nombre,
      ruta,
      creado
    }
  }
  if (clave === 'frecuencia_despacho')
    return { tipo: 'frecuencia', r: frecuenciaDespachoDelCsv(texto, periodo), nombre, ruta, creado }
  // Sin clave conocida: Saldos Negativos, el punto por defecto de siempre.
  return { tipo: 'saldos', r: saldosNegativosDelCsv(texto, creado), nombre, ruta, creado }
}

/** Qué avisar cuando el archivo no da de dónde calcular el % del punto. */
function avisoDeSinDatos(imp: Importado): string {
  if (imp.tipo === 'th') return imp.r.resumen
  if (imp.tipo === 'carnes') return imp.r.resumen
  if (imp.tipo === 'rentabilidad') return imp.r.resumen
  if (imp.tipo === 'objetivos') return imp.r.resumen
  if (imp.tipo === 'frecuencia') return imp.r.resumen
  if (imp.tipo === 'oc') return imp.r.resumen
  if (imp.tipo === 'metas') return imp.r.resumen
  if (imp.tipo === 'comparativa') return imp.r.resumen
  if (imp.tipo === 'devoluciones') return 'El archivo no trae devoluciones: no hay de dónde calcular el punto.'
  if (imp.tipo === 'transferencias') return 'El archivo no trae transferencias: no hay de dónde calcular el punto.'
  if (imp.tipo === 'rotacion') {
    // El parser arma el motivo concreto (sin filas del CD, filas rotas,
    // sin stock…): «no trae stock con fecha» era el síntoma, no la causa.
    return (
      imp.r.aviso || 'El archivo no trae stock con fecha de última recepción: no hay de dónde calcular el punto.'
    )
  }
  if (imp.tipo === 'cronograma') return 'El archivo no trae despachos en el período: no hay de dónde calcular el punto.'
  return 'El archivo no trae negativos con fecha de última recepción: no hay de dónde calcular el punto.'
}

/** El aviso de la importación, con la cuenta de SU punto. */
function resumenDeImportacion(imp: Importado): string {
  if (imp.tipo === 'th') return imp.r.resumen
  if (imp.tipo === 'carnes') return imp.r.resumen
  // Los puntos de Compras ya traen su resumen armado por el parser.
  if (imp.tipo === 'rentabilidad') return imp.r.resumen
  if (imp.tipo === 'objetivos') return imp.r.resumen
  if (imp.tipo === 'frecuencia') return imp.r.resumen
  if (imp.tipo === 'oc') return imp.r.resumen
  if (imp.tipo === 'metas') return imp.r.resumen
  if (imp.tipo === 'comparativa') return imp.r.resumen
  if (imp.tipo === 'saldos') {
    const d = imp.r.rezagados === 0 ? 'ninguno con más de 3 días' : `${imp.r.rezagados} con más de 3 días`
    return `CSV importado: ${imp.r.negativos} negativos · ${imp.r.conFecha} con fecha (${imp.r.sinFecha} sin fecha, fuera del cálculo) · ${d} → ${imp.r.porcentaje} %.`
  }
  if (imp.tipo === 'devoluciones') {
    const d = imp.r.vencidas === 0 ? 'ninguna pasó de 25 días' : `${imp.r.vencidas} pasaron de 25 días`
    return `CSV importado: ${imp.r.devoluciones} devoluciones · ${d} → ${imp.r.porcentaje} %.`
  }
  if (imp.tipo === 'rotacion') {
    const d = imp.r.vencidos === 0 ? 'ninguno se pasa del tope' : `${imp.r.vencidos} fuera de tope`
    const sf = imp.r.sinFecha > 0 ? ` (${imp.r.sinFecha} sin fecha, también cuentan)` : ''
    return `CSV importado: ${imp.r.conStock} con stock · ${imp.r.conFecha} con fecha${sf} · ${d} → ${imp.r.porcentaje} %.`
  }
  if (imp.tipo === 'cronograma') {
    const faltan = imp.r.combinaciones - imp.r.cumplen
    const d = faltan === 0 ? 'todas las combinaciones cumplen' : `${faltan} combinaciones sin el mínimo`
    return `CSV importado: ${imp.r.detalle.length} sucursales × ${imp.r.semanas.length} semanas (${imp.r.despachos} despachos) · ${d} → ${imp.r.porcentaje} %.`
  }
  return `CSV importado: ${imp.r.transferencias ?? imp.r.filas} transferencias · ${imp.r.faltas} abiertas → ${imp.r.porcentaje} %.`
}

/**
 * Una celda de conteo de SKU en el desglose por sucursal.
 *
 * `undefined` = la RPC todavía no trae ese desglose (bloque viejo sin
 * aplicar): se muestra «—» en vez de inventar un cero que haría pensar que
 * no se escaneó nada.
 */
function celdaSku(n: number | undefined) {
  return (
    <td className="py-1.5 pr-4 text-right font-semibold tabular-nums text-slate-700">{n ?? '—'}</td>
  )
}

/**
 * Una celda del desglose POR ÍTEM de un punto a nivel de módulo: el % que
 * sacó ese ítem en esa unidad. «—» si esa unidad no lo puntuó (sin
 * respuesta, o «No aplica»): no se inventa un cero.
 */
function celdaModulo(pct: number | null | undefined) {
  if (pct === null || pct === undefined) {
    return <td className="py-1.5 pr-4 text-right font-semibold tabular-nums text-slate-400">—</td>
  }
  return (
    <td className="py-1.5 pr-4 text-right font-semibold tabular-nums text-slate-700">{pct}%</td>
  )
}

/** Lo que salió de UN punto de la tanda masiva de importación. */
interface ResultadoTanda {
  departamento: string
  punto: string
  ok: boolean
  aviso: string
}

/**
 * UN SLOT de la ventana de carga masiva: UN ARCHIVO DE ORIGEN con todos los
 * puntos que lo leen. Los de una familia (mismo reporte, criterios
 * distintos) comparten slot y UNA sola elección de archivo; los sueltos van
 * con uno por punto.
 */
interface SlotImportacion {
  /** La llave en `archivos` (o el slot de Objetivos). */
  id: string
  /** El nombre del archivo de origen. */
  titulo: string
  /** ¿Agrupa varios puntos de un mismo reporte? */
  esFamilia: boolean
  /** ¿Se sube `.xlsx` en vez de `.csv`? */
  excel: boolean
  puntos: { destino: string; ind: CierreIndicador }[]
}

/**
 * LA CARGA MASIVA: TODAS las importaciones que faltan, de TODOS los
 * cierres, en UNA ventana y UN solo botón — en vez de ir corte por corte
 * y punto por punto.
 *
 * Cada fila es un slot con su archivo (los puntos que no se importan no
 * aparecen). Objetivos en las ventas lleva sus TRES archivos y el de
 * Órdenes de compra es UNO para los DOS puntos; «Frecuencia de despacho»
 * se carga ANTES que las dos de OC porque su cruce la lee del bucket.
 *
 * Al importar se hace lo MISMO que hace la fila del cierre: misma cadena
 * de parsers, el % queda en `cierre_valor` y el archivo en el bucket — y
 * si el corte del destino todavía no existía, se ABRE (es lo que haría a
 * mano; si ya está CERRADO no se toca nada y se avisa). Los API y los
 * formularios NO entran acá: esos se declaran en su pantalla.
 */
function ImportacionMasiva({
  open,
  periodo,
  departamentos,
  onClose,
  onListo
}: {
  open: boolean
  periodo: string
  departamentos: readonly string[]
  onClose: () => void
  /** Terminó la tanda: la pantalla recarga todo. */
  onListo: () => void
}) {
  const [catalogos, setCatalogos] = useState<Record<string, CierreIndicador[]>>({})
  const [cargando, setCargando] = useState(false)
  /** Archivos elegidos, por el ID del slot (una familia = un archivo). */
  const [archivos, setArchivos] = useState<Record<string, File | null>>({})
  /** Los TRES archivos de Objetivos, por departamento. */
  const [ventasElegidas, setVentasElegidas] = useState<
    Record<string, { actual?: File; metas?: File; anterior?: File }>
  >({})
  /** El punto que se está importando (null = no hay tanda en curso). */
  const [importando, setImportando] = useState<string | null>(null)
  const [resultados, setResultados] = useState<ResultadoTanda[]>([])

  // LOS CATÁLOGOS DE TODOS LOS CIERRES al abrir: son los que dicen qué
  // puntos importables tiene cada departamento.
  useEffect(() => {
    if (!open) return
    let vivo = true
    setCargando(true)
    setResultados([])
    setArchivos({})
    setVentasElegidas({})
    void (async () => {
      const mapa: Record<string, CierreIndicador[]> = {}
      for (const d of departamentos) {
        try {
          mapa[d] = await listarIndicadores(d)
        } catch {
          mapa[d] = []
        }
      }
      if (vivo) {
        setCatalogos(mapa)
        setCargando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [open, departamentos])

  /**
   * LOS SLOTS DE LA VENTANA: UN ARCHIVO DE ORIGEN con TODOS sus puntos.
   *
   * Los que comparten reporte (las familias de `FAMILIAS_DE_ARCHIVO`) van en
   * UN solo slot con UN solo archivo, y al importar cada punto usa SU
   * criterio. Los archivos sueltos quedan con su slot de siempre.
   */
  const slots = ((): SlotImportacion[] => {
    const porSlot = new Map<string, SlotImportacion>()
    for (const destino of Object.keys(catalogos)) {
      for (const ind of catalogos[destino] ?? []) {
        if (!entraEnLaTanda(ind.clave)) continue
        const familia = familiaDe(ind.clave)
        const id = familia ? familia.id : `${destino}|${ind.clave}`
        const slot: SlotImportacion = porSlot.get(id) ?? {
          id,
          titulo: familia ? familia.reporte : ind.nombre,
          esFamilia: !!familia,
          excel: esExcelClave(ind.clave),
          puntos: []
        }
        slot.puntos.push({ destino, ind })
        porSlot.set(id, slot)
      }
    }
    return [...porSlot.values()]
  })()

  /** Lo que se puede importar ahora mismo (para el botón). */
  const tandaActual = (): { puntos: { destino: string; ind: CierreIndicador; archivo: File }[]; objetivos: string[] } => {
    const puntos: { destino: string; ind: CierreIndicador; archivo: File }[] = []
    const objetivos: string[] = []
    for (const slot of slots) {
      // OBJETIVOS: tres archivos propios, no un slot común.
      const obj = slot.puntos.find((p) => p.ind.clave === 'objetivos_ventas')
      if (obj) {
        const v = ventasElegidas[obj.destino]
        if (v?.actual && v?.metas) objetivos.push(obj.destino)
        continue
      }
      const archivo = archivos[slot.id]
      if (!archivo) continue
      for (const p of slot.puntos) puntos.push({ ...p, archivo })
    }
    // ORDEN: Frecuencia antes que las OC que la cruzan.
    puntos.sort((a, b) => ordenDeImportacion(a.ind.clave) - ordenDeImportacion(b.ind.clave))
    return { puntos, objetivos }
  }

  /** El cierre del destino: ABIERTO para poder declarar; se abre si falta. */
  const cierreAbiertoDe = async (destino: string): Promise<Cierre> => {
    const estado = await listarCierre(periodo, destino)
    if (estado.cierre) {
      if (estado.cierre.estado === 'CERRADO') {
        throw new Error(`El cierre de ${destino} en ${etiquetaPeriodo(periodo)} ya está CERRADO: no se le carga nada.`)
      }
      return estado.cierre
    }
    return abrirCierre(periodo, destino)
  }

  /** UN archivo en UN punto: MISMA cadena de parsers que la fila del cierre. */
  const importarUno = async (
    destino: string,
    ind: CierreIndicador,
    archivo: File
  ): Promise<{ ok: boolean; aviso: string }> => {
    const cierre = await cierreAbiertoDe(destino)
    let imp: Importado
    if (esExcelClave(ind.clave)) {
      const matriz = await leerMatrizXlsx(archivo)
      if (ind.clave === 'delivery' || ind.clave === 'delivery_red') {
        // DELIVERY: el mismo Excel de Mercadeo y de Red de sucursales.
        const r = deliveryDelMatriz(matriz)
        if (r.porcentaje === null) return { ok: false, aviso: r.resumen }
        imp = { tipo: 'th', r, nombre: archivo.name, ruta: '', creado: hoyISO() }
      } else {
        // ÓRDENES DE COMPRA: el cruce usa «Frecuencia de despacho» del
        // MISMO destino (la tanda lo carga primero).
        const desp = await leerCsvCierros(periodo, destino, 'frecuencia_despacho')
        if (!desp) {
          return {
            ok: false,
            aviso: 'Falta «Frecuencia de despacho» de este cierre: el cruce de OC la usa — cargala en la misma tanda.'
          }
        }
        const texto = textoDeCsv(new Uint8Array(await desp.blob.arrayBuffer()))
        const r =
          ind.clave === 'oc_abiertas'
            ? ocAbiertasDelMatriz(matriz, leerDespachosDelCsv(texto, periodo))
            : ocNoProgramadasDelMatriz(matriz, leerDespachosDelCsv(texto, periodo))
        if (r.porcentaje === null) return { ok: false, aviso: r.resumen }
        imp = { tipo: 'oc', r, nombre: archivo.name, ruta: '', creado: hoyISO() }
      }
    } else {
      const texto = textoDeCsv(new Uint8Array(await archivo.arrayBuffer()))
      const leido = importadoDeCsv(
        ind.clave,
        texto,
        periodo,
        { nombre: archivo.name, ruta: '', creado: hoyISO() },
        ind
      )
      // CON BANDAS INCOMPLETAS Rentabilidad guarda el archivo sin declarar.
      if (leido.r.porcentaje === null && leido.tipo !== 'rentabilidad') {
        return { ok: false, aviso: avisoDeSinDatos(leido) }
      }
      imp = leido
    }
    if (imp.r.porcentaje !== null) await guardarValor(cierre.id, ind.id, imp.r.porcentaje)
    try {
      await subirCsvCierros(periodo, destino, ind.clave, archivo)
    } catch {
      // El % declarado no se pierde por el bucket: se avisa igual.
      return {
        ok: true,
        aviso: 'El % quedó declarado, pero no se pudo guardar el archivo para descarga (bucket de Cierres).'
      }
    }
    return { ok: true, aviso: imp.r.porcentaje === null ? avisoDeSinDatos(imp) : resumenDeImportacion(imp) }
  }

  /** OBJETIVOS EN LAS VENTAS del destino: los tres archivos y su herencia. */
  const importarObjetivosDe = async (destino: string): Promise<{ ok: boolean; aviso: string }> => {
    const ind = (catalogos[destino] ?? []).find((x) => x.clave === 'objetivos_ventas')
    const elegidos = ventasElegidas[destino]
    if (!ind || !elegidos?.actual || !elegidos?.metas) return { ok: false, aviso: 'Faltan los archivos de ventas.' }
    const cierre = await cierreAbiertoDe(destino)
    const textoActual = textoDeCsv(new Uint8Array(await elegidos.actual.arrayBuffer()))
    const textoMetas = textoDeCsv(new Uint8Array(await elegidos.metas.arrayBuffer()))
    let textoAnterior = elegidos.anterior
      ? textoDeCsv(new Uint8Array(await elegidos.anterior.arrayBuffer()))
      : null
    if (!textoAnterior) {
      // Herencia: la «ventas actual» del cierre previo ES el mes anterior.
      const previo = await leerCsvCierros(
        periodoAnterior(periodo),
        destino,
        'objetivos_ventas',
        'ventas-actual.csv'
      )
      if (previo) textoAnterior = textoDeCsv(new Uint8Array(await previo.blob.arrayBuffer()))
    }
    if (!textoAnterior) {
      return { ok: false, aviso: 'Falta la ventas del mes anterior: cargala en esta primera carga.' }
    }
    const r = objetivosDeVentas(
      ventasDelCsv(textoActual),
      ventasDelCsv(textoAnterior),
      metasDelCsv(textoMetas),
      ponderacionDeConfig(ind.config)
    )
    if (r.porcentaje === null) return { ok: false, aviso: r.resumen }
    await guardarValor(cierre.id, ind.id, r.porcentaje)
    // CON NOMBRE FIJO: así la restauración y el próximo cierre la encuentran.
    const fijos: [File, string][] = [
      [elegidos.actual, 'ventas-actual.csv'],
      [elegidos.metas, 'metas.csv']
    ]
    if (elegidos.anterior) fijos.push([elegidos.anterior, 'ventas-anterior.csv'])
    let guardados = true
    for (const [f, nombre] of fijos) {
      try {
        await subirCsvCierros(periodo, destino, 'objetivos_ventas', new File([f], nombre, { type: 'text/csv' }))
      } catch {
        guardados = false
      }
    }
    // VENTAS NUEVAS: la caché de Metas por ventas ya no sirve.
    invalidarCacheMetas()
    // RED DE SUCURSALES · METAS POR VENTAS: lee ESTOS mismos archivos con
    // SU criterio (≥70 % de departamentos por tienda), así que se declara
    // en la MISMA tanda y el corte de Red no queda «Sin declarar» hasta que
    // alguien lo abra — el mismo trato que Delivery. Sólo si los archivos
    // entraron al bucket: si no, se leerían los VIEJOS y se declararía un
    // número que no corresponde.
    const extra = guardados ? ((await declararMetasDeRed())?.aviso ?? '') : ''
    return {
      ok: true,
      aviso:
        (guardados ? r.resumen : `${r.resumen} (el % quedó declarado, pero no se pudieron guardar los archivos.)`) +
        (extra ? ` ${extra}` : '')
    }
  }

  /**
   * RED DE SUCURSALES · METAS POR VENTAS: el punto de Red cuyo % sale de
   * los archivos de Compras. Se declara acá para que la tanda deje los DOS
   * cortes al día; si Red todavía no tiene cierre se ABRE (como el resto de
   * la tanda) y si no hay nada que calcular se avisa sin romper.
   */
  const declararMetasDeRed = async (): Promise<{ ok: boolean; aviso: string } | null> => {
    const ind = (catalogos['Red de sucursales'] ?? []).find((x) => x.clave === 'metas_ventas')
    if (!ind) return null
    const meta = await resultadoMetasDeCompras(periodo).catch(() => null)
    if (!meta) {
      return {
        ok: false,
        aviso: 'Metas por ventas (Red de sucursales): no se pudieron leer los archivos de Compras.'
      }
    }
    const porcentaje = meta.resultado.porcentaje
    if (porcentaje === null) {
      return { ok: false, aviso: `Metas por ventas (Red de sucursales): ${meta.resultado.resumen}` }
    }
    try {
      const cierre = await cierreAbiertoDe('Red de sucursales')
      await guardarValor(cierre.id, ind.id, porcentaje)
      return {
        ok: true,
        aviso: `Metas por ventas (Red de sucursales) → ${porcentaje} %: ${meta.resultado.resumen}`
      }
    } catch (e) {
      return {
        ok: false,
        aviso: e instanceof Error ? e.message : 'Metas por ventas: no se pudo declarar en Red de sucursales.'
      }
    }
  }

  /** LA TANDA: importa todo lo elegido y deja el resultado en la ventana. */
  const importarTodo = async () => {
    const { puntos, objetivos } = tandaActual()
    if (puntos.length === 0 && objetivos.length === 0) return
    setImportando('Preparando…')
    const nuevos: ResultadoTanda[] = []
    for (const p of puntos) {
      setImportando(`${p.destino} · ${p.ind.nombre}`)
      try {
        const r = await importarUno(p.destino, p.ind, p.archivo)
        nuevos.push({ departamento: p.destino, punto: p.ind.nombre, ...r })
      } catch (e) {
        nuevos.push({
          departamento: p.destino,
          punto: p.ind.nombre,
          ok: false,
          aviso: e instanceof Error ? e.message : 'No se pudo importar.'
        })
      }
    }
    for (const destino of objetivos) {
      setImportando(`${destino} · Objetivos en las ventas`)
      try {
        const r = await importarObjetivosDe(destino)
        nuevos.push({ departamento: destino, punto: 'Objetivos en las ventas', ...r })
      } catch (e) {
        nuevos.push({
          departamento: destino,
          punto: 'Objetivos en las ventas',
          ok: false,
          aviso: e instanceof Error ? e.message : 'No se pudieron leer los archivos de ventas.'
        })
      }
    }
    setResultados(nuevos)
    setImportando(null)
    // LA PANTALLA RECARGA: el corte actual se repinta con lo recién importado
    // y los demás cargan al cambiar de corte.
    onListo()
  }

  const { puntos, objetivos } = tandaActual()
  const total = puntos.length + objetivos.length

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!importando) onClose()
      }}
      wide
      title="Importar todo el cierre de KPI"
      footer={
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            {importando
              ? `Importando ${importando}…`
              : total > 0
                ? `${total} punto${total === 1 ? '' : 's'} con archivo${total === 1 ? '' : 's'} listo${total === 1 ? '' : 's'}`
                : 'Elegí los archivos de cada corte'}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={!!importando}>
              Cerrar
            </Button>
            <Button onClick={() => void importarTodo()} disabled={!!importando || total === 0}>
              <Upload className="h-4 w-4" /> Importar {total || ''}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-xs leading-relaxed text-slate-500">
          Elegí los archivos que faltan —de <b>cualquier corte</b>— y se importan todos de una: cada % queda
          declarado con su regla y el archivo se guarda como siempre. <b>Los que salen del mismo reporte van en
          un solo slot</b>: el archivo se elige una vez y se aplica a cada punto con <b>su criterio</b> (el
          listado de abajo lo dice). Un corte que todavía no existía se <b> abre</b> al importar; uno{' '}
          <b>cerrado</b> no se toca. Los puntos de API y los formularios se declaran en su propia pantalla.
        </p>

        {cargando ? (
          <SkeletonFilas n={4} />
        ) : slots.length === 0 ? (
          <p className="text-sm text-slate-500">No hay cierres cargados.</p>
        ) : (
          slots.map((slot) => {
            const obj = slot.puntos.find((p) => p.ind.clave === 'objetivos_ventas')
            if (obj) {
              const destino = obj.destino
              return (
                <section key={slot.id} className="space-y-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">{destino}</h4>
                    <p className="text-sm font-semibold text-slate-800">{obj.ind.nombre}</p>
                    <p className="text-[11px] text-slate-400">
                      Tres archivos: ventas del mes actual y metas (el mes anterior se hereda del cierre previo).
                    </p>
                    {comoObtenerDe(obj.ind.config) ? (
                      <p className="text-[11px] leading-tight text-slate-500">
                        <b className="font-semibold">Cómo obtenerlo:</b> {comoObtenerDe(obj.ind.config)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(['actual', 'metas', 'anterior'] as const).map((parte) => {
                      const etiquetas = {
                        actual: 'Ventas del mes',
                        metas: 'Metas',
                        anterior: 'Mes anterior (opcional)'
                      }
                      const elegido = ventasElegidas[destino]?.[parte]
                      return (
                        <label
                          key={parte}
                          className={cn(
                            'inline-flex max-w-[220px] cursor-pointer items-center gap-1 truncate rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors',
                            elegido
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                              : 'border-slate-300 bg-white text-slate-600 hover:border-primary hover:text-primary'
                          )}
                          title={elegido?.name ?? etiquetas[parte]}
                        >
                          <span className="truncate">{elegido ? elegido.name : etiquetas[parte]}</span>
                          <input
                            type="file"
                            accept=".csv,text/csv"
                            className="sr-only"
                            onChange={(e) => {
                              const f = e.target.files?.[0]
                              e.target.value = ''
                              if (f) {
                                setVentasElegidas((v) => ({ ...v, [destino]: { ...v[destino], [parte]: f } }))
                              }
                            }}
                          />
                        </label>
                      )
                    })}
                  </div>
                </section>
              )
            }

            const elegido = archivos[slot.id]
            const cortes = [...new Set(slot.puntos.map((p) => p.destino))]
            return (
              <section key={slot.id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800">{slot.titulo}</p>
                    <p className="text-[11px] text-slate-400">
                      {slot.esFamilia
                        ? `${aceptaPartes(slot.id) ? 'Una o varias partes del mismo reporte' : 'Un archivo'} para ${slot.puntos.length} puntos de ${cortes.length} ${cortes.length === 1 ? 'corte' : 'cortes'}: cada uno con su criterio.`
                        : tituloDeImportacion(slot.puntos[0].ind.clave)}
                    </p>
                    {/* CÓMO OBTENER EL REPORTE: la descripción que cargó el
                        Líder. En un slot suelta va acá; en una familia, en
                        cada punto (su exportación puede ser distinta). */}
                    {!slot.esFamilia && comoObtenerDe(slot.puntos[0].ind.config) ? (
                      <p className="text-[11px] leading-tight text-slate-500">
                        <b className="font-semibold">Cómo obtenerlo:</b>{' '}
                        {comoObtenerDe(slot.puntos[0].ind.config)}
                      </p>
                    ) : null}
                  </div>
                  <label
                    className={cn(
                      'inline-flex max-w-[240px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors',
                      elegido
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border-slate-300 bg-white text-slate-600 hover:border-primary hover:text-primary'
                    )}
                    title={
                      elegido?.name ??
                      (slot.puntos
                        .map((p) => comoObtenerDe(p.ind.config))
                        .filter(Boolean)
                        .join(' · ') || 'Elegir archivo')
                    }
                  >
                    <span className="truncate">
                      {elegido
                        ? elegido.name
                        : aceptaPartes(slot.id)
                          ? 'Elegir archivo(s)'
                          : 'Elegir archivo'}
                    </span>
                    <input
                      type="file"
                      accept={slot.excel ? '.xlsx' : '.csv,text/csv'}
                      multiple={aceptaPartes(slot.id)}
                      className="sr-only"
                      onChange={(e) => {
                        const elegidos = Array.from(e.target.files ?? [])
                        e.target.value = ''
                        if (elegidos.length === 0) return
                        // VARIAS PARTES: se unen acá mismo (cabecera única)
                        // y el slot guarda UN archivo combinado.
                        void combinarPartes(elegidos).then((f) =>
                          setArchivos((a) => ({ ...a, [slot.id]: f }))
                        )
                      }}
                    />
                  </label>
                </div>
                {/* LOS PUNTOS DEL SLOT con SU criterio: por qué el mismo
                    archivo da un número distinto en cada corte. Sólo para las
                    familias —los sueltos ya lo dicen en su subtítulo. */}
                {slot.esFamilia ? (
                  <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                    {slot.puntos.map((p) => (
                      <li
                        key={`${p.destino}|${p.ind.clave}`}
                        className="space-y-0.5"
                      >
                        <p className="flex flex-wrap gap-x-2 text-[11px] leading-tight">
                          <span className="font-semibold text-slate-600">
                            {p.destino} · {p.ind.nombre}
                          </span>
                          <span className="text-slate-400">{criterioDe(p.ind.clave)}</span>
                        </p>
                        {/* CÓMO OBTENERLO: la descripción del Líder, con la
                            exportación exacta de ESTE punto (en una familia
                            cada uno puede salir de un menú distinto). */}
                        {comoObtenerDe(p.ind.config) ? (
                          <p className="text-[10px] leading-tight text-slate-400">
                            <b className="font-semibold text-slate-500">Cómo obtenerlo:</b>{' '}
                            {comoObtenerDe(p.ind.config)}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            )
          })
        )}

        {/* EL RESULTADO DE LA TANDA: qué entró y qué no, punto por punto. */}
        {resultados.length > 0 ? (
          <section className="space-y-1">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Resultado de la tanda</h4>
            <ul className="space-y-1">
              {resultados.map((r, i) => (
                <li key={`${r.departamento}-${r.punto}-${i}`} className="rounded-lg border border-slate-200 p-2">
                  <p className={cn('text-xs font-bold', r.ok ? 'text-emerald-700' : 'text-red-600')}>
                    {r.ok ? '✓' : '✗'} {r.departamento} · {r.punto}
                  </p>
                  <p className="text-[11px] text-slate-500">{r.aviso}</p>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-400">
              Los cortes importados quedan guardados: al cambiar de corte se restauran con sus desgloses.
            </p>
          </section>
        ) : null}
      </div>
    </Modal>
  )
}

/**
 * CIERRES DE INDICADORES
 * ----------------------
 * El corte MENSUAL de indicadores de un departamento para el pago del bono:
 * se declaran los porcentajes de sus puntos, se cierra, y la nota sale hacia
 * los `bonos_pago` de ese período y departamento.
 *
 * LA REGLA (la misma en la base, en `cerrar_indicadores`): cada indicador
 * tiene un PESO —los del departamento suman 100— y un OBJETIVO; un punto
 * APRUEBA cuando el % declarado llega a su objetivo, y la NOTA es la suma de
 * los PESOS de los aprobados.
 *
 * Quién entra: LÍDER y EVALUADOR (`puedeEvaluar`, la misma cerradura que la
 * RLS). Los PESOS y OBJETIVOS los edita sólo el Líder.
 *
 * Empezamos con el departamento de Inventario, con sus seis puntos ya
 * precargados en el SQL.
 */
/** Un % que cambió: lo que muestra el modal y lo que se manda a la base. */
type CambioPendiente = {
  indicador_id: string
  porcentaje: number
  /** El % que tenía antes de tocarlo (para mostrar «0 → 5»). */
  antes: number | null
}

export function CierresPage() {
  const { profile } = useAuth()
  const rol = profile?.rol ?? 'SIN_ROL'
  /** Líder y Evaluador cargan y cierran: la misma cerradura que la RLS. */
  const puedeCerrar = puedeEvaluar(rol)
  /** El catálogo de pesos y objetivos es del Líder, como el resto de la config. */
  const puedeEditarPesos = rol === 'LIDER'

  /**
   * El período por defecto es el MES ANTERIOR al actual: el cierre se
   * labura sobre el mes que acaba de cerrar (diciembre → noviembre).
   * `periodosRecientes` arranca en el actual y retrocede, así que el
   * anterior siempre está en el selector.
   */
  const [periodo, setPeriodo] = useState(() => periodoAnterior(periodoDe(new Date(), 'MENSUAL')))
  const [departamentos, setDepartamentos] = useState<string[]>([])
  const [departamento, setDepartamento] = useState('')
  const [indicadores, setIndicadores] = useState<CierreIndicador[]>([])
  const [cierre, setCierre] = useState<Cierre | null>(null)
  /** Los promedios de los puntos con origen automático, por clave. */
  const [promedios, setPromedios] = useState<Record<string, PromedioAutomatico>>({})
  /**
   * Los reportes IMPORTADOS, por clave de punto: los conteos tal como
   * salieron al importar, el nombre del archivo y su ruta en el bucket
   * `cierres` ('' = el % se declaró pero el archivo no se guardó).
   */
  const [importes, setImportes] = useState<Record<string, Importado>>({})
  /** ¿Hay una consulta a la API de permisos en vuelo? */
  const [consultando, setConsultando] = useState(false)
  /** Los % declarados, por `indicador_id`. Crudo para poder escribir en el campo. */
  const [valores, setValores] = useState<Record<string, string>>({})
  /** Cuántos pagos PENDIENTES recibirían la nota (null = todavía no se sabe). */
  const [pagos, setPagos] = useState<number | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [abriendo, setAbriendo] = useState(false)
  const [cerrando, setCerrando] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  /**
   * MODIFICAR UN CERRADO: los % se editan EN MEMORIA (el trigger no deja
   * escribir en un cierre cerrado) y se guardan de una, con el comentario
   * que justifica el cambio de nota. Se entra desde el menú de acciones.
   */
  const [modificando, setModificando] = useState(false)
  /** Los % tal cual están GUARDADOS: contra esto se mide qué cambió. */
  const [valoresGuardados, setValoresGuardados] = useState<Record<string, string>>({})
  /** Las MODIFICACIONES registradas de este cierre: lo que lleva el papel. */
  const [cambios, setCambios] = useState<CierreCambio[]>([])
  /** El comentario obligatorio que acompaña al cambio de nota. */
  const [comentando, setComentando] = useState(false)
  /** El COMENTARIO DE CADA % modificado: indicador → texto. */
  const [comentarios, setComentarios] = useState<Record<string, string>>({})
  /** Los cambios que ve el modal: los MISMOS que se van a mandar. */
  const [cambiosSel, setCambiosSel] = useState<CambioPendiente[]>([])
  /** El PDF que firma Presidencia para el pago de ESTE corte (si está). */
  const [pdfPresidencia, setPdfPresidencia] = useState<{ nombre: string; ruta: string } | null>(null)
  const [subiendoPdf, setSubiendoPdf] = useState(false)
  const [guardandoCambio, setGuardandoCambio] = useState(false)
  const [editandoPesos, setEditandoPesos] = useState(false)
  /** Qué punto automático está DESPLEGADO mostrando su detalle por sucursal. */
  const [desplegado, setDesplegado] = useState<string | null>(null)
  /**
   * COMPRAS · Objetivos en las ventas: los TRES archivos elegidos en la
   * fila (mes anterior —sólo si no se hereda—, mes actual y metas).
   */
  const [ventasElegidas, setVentasElegidas] = useState<{
    anterior?: File
    actual?: File
    metas?: File
  }>({})
  /**
   * ¿Ya hay ventas del mes anterior disponibles (en éste o en el cierre
   * previo)? null = todavía no se miró; si es true, la fila NO muestra el
   * tercer archivo — se toma solo del cierre anterior.
   */
  const [ventasAnteriorListo, setVentasAnteriorListo] = useState<boolean | null>(null)
  /** Los datos tecleados en los formularios de Mercadeo, por GRUPO. */
  const [formularios, setFormularios] = useState<Record<string, CamposGrupo>>({})
  /**
   * Qué formulario está abierto y BAJO QUÉ fila: el panel aparece en el
   * punto donde se hizo clic —no siempre en el primero del grupo—, aunque
   * declare TODOS los indicadores de ese grupo.
   */
  const [formularioAbierto, setFormularioAbierto] = useState<{ grupo: string; bajo: string } | null>(null)
  /** ¿Hay un «Declarar» de formulario en vuelo? */
  const [guardandoForm, setGuardandoForm] = useState(false)
  /** Las capturas de Diseño y publicidad, por clave de indicador. */
  const [imagenes, setImagenes] = useState<Record<string, { nombre: string; ruta: string }[]>>({})
  /**
   * COMPRAS · La ventana «Distribución por comprador»: se abre desde un
   * botón de la cabecera (sólo con el cierre de Compras seleccionado).
   */
  const [distribucionComprador, setDistribucionComprador] = useState(false)
  /** La ventana de CARGA MASIVA: todos los archivos que faltan, de todos
   *  los cortes, en una sola tanda (ver `ImportacionMasiva`). */
  const [importacionAbierta, setImportacionAbierta] = useState(false)
  /** El desplegable «Acciones» de la cabecera está abierto. */
  const [accionesAbiertas, setAccionesAbiertas] = useState(false)

  // Clic FUERA del desplegable = cerrarlo (mismo criterio que los filtros
  // de columna del registro de GastoTrack).
  useEffect(() => {
    if (!accionesAbiertas) return
    const cerrarSiFuera = (e: MouseEvent) => {
      const destino = e.target as HTMLElement | null
      if (!destino?.closest('[data-cierres-acciones]')) setAccionesAbiertas(false)
    }
    document.addEventListener('click', cerrarSiFuera)
    return () => document.removeEventListener('click', cerrarSiFuera)
  }, [accionesAbiertas])
  /**
   * RED DE SUCURSALES · El DETALLE del cálculo de Metas por ventas
   * («X de Y sucursales cumplen · N de M pares en meta»): se muestra en
   * la fila del punto para que se vea que el número se calculó y con qué,
   * y no sólo el resultado.
   */
  const [detalleMetas, setDetalleMetas] = useState<string | null>(null)
  /**
   * RED DE SUCURSALES · Los datos de la página «Por sucursal» del PDF:
   * el resultado por TIENDA de Metas por ventas, las filas de Delivery y
   * el catálogo de sucursales. Se cargan al abrir el corte (el mismo
   * momento en que se cargan los promedios) para que imprimir no tenga
   * que esperar red.
   */
  const [metasRed, setMetasRed] = useState<ResultadoMetasSucursales | null>(null)
  const [deliveryRed, setDeliveryRed] = useState<ResultadoTH | null>(null)
  const [sucursalesCatalogo, setSucursalesCatalogo] = useState<string[]>([])
  /**
   * EL % POR SUCURSAL de los puntos que se cargan A MANO (Reporte de
   * monitores): clave del indicador → sucursal → lo que tecleó el Líder.
   * La lista la manda el catálogo; acá vive sólo lo escrito, que es lo que
   * se guarda como evidencia y de lo que sale el promedio del punto.
   */
  const [desgloses, setDesgloses] = useState<Record<string, PorcentajePorSucursal>>({})
  /**
   * COMPRAS · Los COMPRADORES, para sugerirlos al asignar el comprador de
   * un departamento en «Distribución por comprador». LA FUENTE: los
   * OCUPANTES del bono del cargo «Comprador/a» —la nómina cruzada con ese
   * cargo + los trabajadores que están ASIGNADOS A MANO al cargo (las
   * excepciones de Bonos), con sus excluidos fuera—. Ojo con la clave: el
   * `claveNormalizada('Comprador/a')` de Bonos es «compradora», así que se
   * busca por el NOMBRE del cargo, no por una clave inventada. Si no hay
   * permiso —RLS de bonos, sólo Líder y Gerente TH— o no existe el cargo,
   * la lista queda vacía y el campo sigue funcionando como texto libre.
   */
  const [compradoresNomina, setCompradoresNomina] = useState<string[]>([])

  useEffect(() => {
    if (departamento !== 'Compras') {
      setCompradoresNomina([])
      return
    }
    let vivo = true
    Promise.all([listarBonosCargo(), listarNominaLocal()])
      .then(([cargos, { filas }]) => {
        if (!vivo) return
        const cargo =
          cargos.find((c) => c.activo && c.cargo === 'Comprador/a') ??
          cargos.find((c) => c.clave === 'comprador')
        if (!cargo) {
          setCompradoresNomina([])
          return
        }
        // Los EXCLUIDOS del cargo no se sugieren: si el bono no los cuenta,
        // el cierre tampoco debería proponerlos. Los ASIGNADOS A MANO
        // (excepciones) sí: son los ocupantes que el bono declara.
        const nombres = ocupantesDeCargo(cargo, nominaDeTabla(filas))
          .filter((o) => !o.excluido)
          .map((o) => o.nombre)
        setCompradoresNomina([...new Set(nombres)].sort((a, b) => a.localeCompare(b, 'es')))
      })
      .catch(() => {
        // Sin cargo o sin nómina a mano: sólo se pierde la sugerencia.
        if (vivo) setCompradoresNomina([])
      })
    return () => {
      vivo = false
    }
  }, [departamento])

  /**
   * El `config` jsonb de los puntos que lo usan (bandas de Rentabilidad y
   * ponderación de Objetivos) JUNTO CON el objetivo y las bandas del
   * catálogo, como llave ESTABLE de dep del efecto de restauración: con
   * ella se relee el cierre sólo cuando cambia algo que mueve un % —
   * editar un peso no re-descarga los archivos, pero SÍ se relee el JSON
   * de Vigencia de los permisos cuando se baja la tolerancia del
   * objetivo, porque su regla la usa—. El catálogo se lee por REF para
   * no meter `indicadores` en las deps.
   */
  const indicadoresRef = useRef(indicadores)
  useEffect(() => {
    indicadoresRef.current = indicadores
  })
  const configsKey = JSON.stringify(
    indicadores
      .filter((x) => x.departamento === departamento)
      .map((x) => [x.clave, x.config, x.objetivo, x.banda_min, x.banda_max])
  )

  /** Al cambiar de corte se descartan los archivos de ventas elegidos. */
  useEffect(() => {
    setVentasElegidas({})
  }, [periodo, departamento])

  /** Los departamentos que tienen indicadores: con eso se elige el corte. */
  useEffect(() => {
    void listarDepartamentosCierre()
      .then((lista) => {
        setDepartamentos(lista)
        setDepartamento((actual) => actual || lista[0] || '')
      })
      .catch(() => {
        // Sin catálogo (bloque sin aplicar) no hay nada que cortar: se avisa
        // recién al cargar los indicadores, que es donde se nota.
        setDepartamentos([])
      })
  }, [])

  /**
   * EL BORRADOR de los formularios: lo tecleado mientras se declara se
   * guarda en el equipo y vuelve al recargar — un F5 NO lo pierde —. Se
   * carga de forma síncrona ANTES que la restauración (que es asíncrona),
   * y ésta mergea la evidencia DEBAJO de lo que esté tecleado.
   */
  useEffect(() => {
    if (!departamento) return
    try {
      const raw = localStorage.getItem(llaveBorrador(periodo, departamento))
      setFormularios(raw ? (JSON.parse(raw) as Record<string, CamposGrupo>) : {})
    } catch {
      setFormularios({})
    }
  }, [periodo, departamento])

  /** Cada cambio del formulario se vuelca al borrador del equipo. */
  useEffect(() => {
    if (!departamento) return
    try {
      localStorage.setItem(llaveBorrador(periodo, departamento), JSON.stringify(formularios))
    } catch {
      // Sin storage local el borrador vive sólo en la pantalla.
    }
  }, [formularios, periodo, departamento])

  /**
   * Los reportes YA importados de los puntos importables (y la respuesta de
   * la API): se bajan al abrir el corte para mostrar los conteos, el
   * desplegable y la descarga del MISMO archivo. Los conteos se
   * recalculan con la REGLA de cada punto — saldos, con la fecha de la
   * importación; devoluciones, con el último día del período—, así que no
   * se mueven con el correr de los días.
   *
   * Cada punto se restaura POR SEPARADO: un archivo ilegible (o una clave
   * sin parser) borra SÓLO ese punto —antes un solo error vaciaba TODO el
   * mapa y al recargar no volvía nada de lo importado.
   *
   * COMPRAS: `objetivos_ventas` se arma con HASTA TRES archivos de nombre
   * fijo (el mes anterior puede venir del cierre previo) y los dos puntos
   * de OC cruzan su Excel con el reporte de despachos guardado en
   * `frecuencia_despacho`. Las deps traen `configsKey` para re-leer
   * rentabilidad cuando cambian sus bandas.
   */
  useEffect(() => {
    if (!departamento) {
      setImportes({})
      setVentasAnteriorListo(null)
      setFormularios({})
      return
    }
    let vivo = true
    void (async () => {
      const mapa: Record<string, Importado> = {}

      /** El indicador completo de un punto, LEÍDO POR REF (catálogo ya cargado). */
      const indicadorDe = (clave: string): CierreIndicador | null =>
        indicadoresRef.current.find((x) => x.clave === clave && x.departamento === departamento) ?? null

      /** El `config` jsonb de un punto, LEÍDO POR REF (catálogo ya cargado). */
      const configDe = (clave: string): Record<string, unknown> | null => indicadorDe(clave)?.config ?? null

      /** El texto de un archivo de nombre fijo, o null si no está. */
      const textoFijo = async (
        periodoTexto: string,
        clave: string,
        nombre: string
      ): Promise<string | null> => {
        const a = await leerCsvCierros(periodoTexto, departamento, clave, nombre)
        if (!a) return null
        return textoDeCsv(new Uint8Array(await a.blob.arrayBuffer()))
      }

      /** Objetivos en las ventas: actual + metas + anterior (con herencia). */
      const restaurarObjetivos = async (): Promise<void> => {
        // EL MES ANTERIOR: primero el de éste período (primera carga), y si
        // no, el ACTUAL del cierre previo — así cada mes sólo se cargan dos.
        let anterior = await textoFijo(periodo, 'objetivos_ventas', 'ventas-anterior.csv')
        if (!anterior) anterior = await textoFijo(periodoAnterior(periodo), 'objetivos_ventas', 'ventas-actual.csv')
        if (vivo) setVentasAnteriorListo(anterior !== null)
        const actual = await leerCsvCierros(periodo, departamento, 'objetivos_ventas', 'ventas-actual.csv')
        if (!actual) return
        const metas = await textoFijo(periodo, 'objetivos_ventas', 'metas.csv')
        if (!metas || !anterior) return
        const textoActual = textoDeCsv(new Uint8Array(await actual.blob.arrayBuffer()))
        const r = objetivosDeVentas(
          ventasDelCsv(textoActual),
          ventasDelCsv(anterior),
          metasDelCsv(metas),
          ponderacionDeConfig(configDe('objetivos_ventas'))
        )
        if (r.porcentaje === null) return
        mapa.objetivos_ventas = {
          tipo: 'objetivos',
          r,
          nombre: actual.nombre,
          ruta: actual.ruta,
          creado: fechaLocalDe(actual.creado)
        }
      }

      /** La evidencia de CADA formulario, por grupo (la misma bajo cada clave). */
      const evidencia: Record<string, EvidenciaFormulario> = {}
      const restaurar = async (clave: string): Promise<void> => {
        try {
          if (clave === 'objetivos_ventas') {
            await restaurarObjetivos()
            return
          }
          // COMPARATIVA DE PRECIOS: es CSV, así que la lee el mismo camino
          // de texto que el resto (ver `importadoDeCsv`).
          if (clave === 'comparativa_precios') {
            const archivo = await leerCsvCierros(periodo, departamento, clave)
            if (!archivo) return
            const texto = textoDeCsv(new Uint8Array(await archivo.blob.arrayBuffer()))
            const r = comparativaPreciosDelCsv(texto, periodo)
            if (r.porcentaje === null) return
            mapa[clave] = {
              tipo: 'comparativa',
              r,
              nombre: archivo.nombre,
              ruta: archivo.ruta,
              creado: fechaLocalDe(archivo.creado)
            }
            return
          }
          if (clave === 'delivery' || clave === 'delivery_red') {
            const archivo = await leerCsvCierros(periodo, departamento, clave)
            if (!archivo || !/\.xlsx$/i.test(archivo.nombre)) return
            const r = deliveryDelMatriz(await leerMatrizXlsx(archivo.blob))
            if (r.porcentaje === null) return
            // tipo 'th': MISMA forma de resultado (total/cumplen/filas) y
            // MISMO panel de desglose que los puntos de Talento Humano.
            mapa[clave] = {
              tipo: 'th',
              r,
              nombre: archivo.nombre,
              ruta: archivo.ruta,
              creado: fechaLocalDe(archivo.creado)
            }
            return
          }
          // DISTRIBUCIÓN DE CARNES: el MISMO `.xlsx` de dos hojas que en
          // la importación —el archivo guardado en el bucket es el mismo.
          if (clave === 'distribucion_carnes') {
            const archivo = await leerCsvCierros(periodo, departamento, clave)
            if (!archivo || !/\.xlsx$/i.test(archivo.nombre)) return
            const r = distribucionCarnesDelXlsx(
              {
                porcentaje: await leerMatrizXlsx(archivo.blob, 'porcentaje'),
                distribucion: await leerMatrizXlsx(archivo.blob, 'distribucion')
              },
              periodo
            )
            if (r.porcentaje === null) return
            mapa[clave] = {
              tipo: 'carnes',
              r,
              nombre: archivo.nombre,
              ruta: archivo.ruta,
              creado: fechaLocalDe(archivo.creado)
            }
            return
          }
          if (clave === 'oc_abiertas' || clave === 'oc_no_programadas') {
            const archivo = await leerCsvCierros(periodo, departamento, clave)
            if (!archivo || !/\.xlsx$/i.test(archivo.nombre)) return
            // EL CRUCE: el reporte de despachos importado en Frecuencia.
            const desp = await leerCsvCierros(periodo, departamento, 'frecuencia_despacho')
            if (!desp) return
            const matriz = await leerMatrizXlsx(archivo.blob)
            const texto = textoDeCsv(new Uint8Array(await desp.blob.arrayBuffer()))
            const r =
              clave === 'oc_abiertas'
                ? ocAbiertasDelMatriz(matriz, leerDespachosDelCsv(texto, periodo))
                : ocNoProgramadasDelMatriz(matriz, leerDespachosDelCsv(texto, periodo))
            if (r.porcentaje === null) return
            mapa[clave] = {
              tipo: 'oc',
              r,
              nombre: archivo.nombre,
              ruta: archivo.ruta,
              creado: fechaLocalDe(archivo.creado)
            }
            return
          }
          const archivo = await leerCsvCierros(periodo, departamento, clave)
          if (!archivo) return
          const creado = fechaLocalDe(archivo.creado)
          const bytes = new Uint8Array(await archivo.blob.arrayBuffer())
          let imp: Importado
          if (/\.json$/i.test(archivo.nombre)) {
            const texto = new TextDecoder().decode(bytes)
            // EVIDENCIA DE UN FORMULARIO: los datos con los que se declaró.
            // Es lo que vuelve a llenar el panel al recargar y lo que guarda
            // el mes actual de Acuerdos y la deuda de Marca propia, que son
            // los que arrastran al período siguiente.
            if (esClaveDeFormulario(clave)) {
              const e = parsearEvidencia(texto)
              if (e) evidencia[GRUPO_DE_CLAVE[clave]] = e
              return
            }
            // Evidencia de la consulta a la API: la respuesta se guardó como
            // JSON al declarar el punto (permisos, rotación, ausentismo o
            // cobertura — el parser lo elige la clave).
            const r = parsearApi(clave, JSON.parse(texto), indicadorDe(clave))
            if (r.porcentaje === null) return
            imp = { tipo: 'th', r, nombre: archivo.nombre, ruta: archivo.ruta, creado }
          } else {
            // El resto son texto: CSV con la MISMA decodificación de la
            // importación (los reportes salen en Windows-1252). La cadena de
            // parsers es la MISMA que en la importación (ver `importadoDeCsv`).
            const texto = textoDeCsv(bytes)
            const leido = importadoDeCsv(clave, texto, periodo, {
              nombre: archivo.nombre,
              ruta: archivo.ruta,
              creado
            }, indicadorDe(clave))
            // Rentabilidad se restaura AUNQUE falten bandas: la tabla es el
            // espacio donde se definen, así que tiene que estar visible.
            if (leido.r.porcentaje === null && leido.tipo !== 'rentabilidad') return
            imp = leido
          }
          mapa[clave] = imp
        } catch {
          // Un archivo ilegible no borra lo demás: cada punto es
          // independiente y se vuelve a importar a mano si hace falta.
        }
      }
      await Promise.all(
        [...new Set([...CLAVES_IMPORTABLES, ...CLAVES_FAMILIAS, ...CLAVES_API, ...CLAVES_CON_EVIDENCIA])].map(
          restaurar
        )
      )

      // EL DESGLOSE POR SUCURSAL de los puntos que se cargan A MANO
      // (Reporte de monitores): su evidencia en el bucket. Se lee por las
      // claves de esa familia sin mirar el departamento: si una no aplica
      // acá no hay archivo y la lista queda vacía, que es lo mismo que no
      // restaurar nada.
      const mapaDesglose: Record<string, PorcentajePorSucursal> = {}
      await Promise.all(
        CLAVES_DESGLOSE_MANUAL.map(async (clave) => {
          try {
            const archivo = await leerCsvCierros(periodo, departamento, clave, 'desglose.json')
            if (!archivo) return
            const texto = new TextDecoder().decode(new Uint8Array(await archivo.blob.arrayBuffer()))
            const guardado = parsearDesglose(texto, periodo)
            if (guardado) mapaDesglose[clave] = guardado
          } catch {
            // Archivo ilegible o bucket sin aplicar: la lista queda vacía y
            // se vuelve a cargar a mano — no borra lo demás.
          }
        })
      )

      // RED DE SUCURSALES · Los DOS puntos cuyo % sale de afuera también
      // traen SU DESGLOSE, materializado acá para que su botón «Detalles»
      // exista como en los demás: la tabla por tienda de Metas (el MISMO
      // cálculo que da el %) y el Excel que importó Mercadeo para Delivery,
      // reparseado desde SU carpeta. Sin fuente no hay panel.
      if (departamento === 'Red de sucursales') {
        const meta = await resultadoMetasDeCompras(periodo).catch(() => null)
        if (meta) {
          mapa.metas_ventas = {
            tipo: 'metas',
            r: meta.resultado,
            nombre: 'ventas-actual.csv',
            ruta: '',
            creado: meta.creado
          }
        }
        try {
          // DELIVERY: si este cierre ya tiene SU Excel (la carga masiva lo
          // sube a las DOS carpetas), manda ése; si no, se reparsea el que
          // importó Mercadeo — es el mismo archivo.
          if (!mapa.delivery_red) {
            const del = await leerCsvCierros(periodo, 'Mercadeo', 'delivery')
            if (del && /\.xlsx$/i.test(del.nombre)) {
              const r = deliveryDelMatriz(await leerMatrizXlsx(del.blob))
              if (r.porcentaje !== null) {
                mapa.delivery_red = {
                  tipo: 'th',
                  r,
                  nombre: del.nombre,
                  ruta: del.ruta,
                  creado: fechaLocalDe(del.creado)
                }
              }
            }
          }
        } catch {
          // Archivo ilegible o carpeta vacía: Delivery queda con su
          // aclaración de fuente y sin panel (no se inventa un desglose).
        }
      }

      if (vivo) {
        setImportes(mapa)
        setDesgloses(mapaDesglose)
        // LOS FORMULARIOS se vuelven a llenar con lo que se declaró: deja
        // ver de dónde salió el % y rellena el «mes anterior» y la deuda
        // que se arrastran. REEMPLAZA el mapa porque el efecto corre al
        // cambiar de período —lo de arriba sería el mes viejo—.
        const nuevos: Record<string, CamposGrupo> = {}
        for (const [grupo, e] of Object.entries(evidencia)) {
          const g = GRUPOS_FORMULARIO[grupo]
          if (!g) continue
          const campos: CamposGrupo = {}
          if (e.tipo === 'crecimiento' && e.filas) {
            for (const [clave, f] of Object.entries(e.filas)) {
              // JUEGA Y GANA guarda SU dato: los concursos, no un crecimiento.
              campos[clave] =
                clave === CLAVE_JUEGA_GANA && typeof f.concursos === 'number'
                  ? { concursos: String(f.concursos) }
                  : { anterior: String(f.anterior), actual: String(f.actual) }
            }
          } else if (e.tipo === 'marca_propia' && e.marca) {
            campos[g.claves[0]] = {
              deudaAnterior: String(e.marca.deudaAnterior),
              incorporados: String(e.marca.incorporados),
              ausentes: String(e.marca.ausentes)
            }
          }
          nuevos[grupo] = campos
        }
        // LA EVIDENCIA va DEBAJO de lo tecleado: el borrador del equipo
        // manda (es lo que se está escribiendo ahora) y la evidencia sólo
        // completa lo que todavía no tiene datos.
        setFormularios((prev) => {
          const merged: Record<string, CamposGrupo> = { ...nuevos }
          for (const [g, campos] of Object.entries(prev)) {
            merged[g] = { ...(merged[g] ?? {}), ...campos }
          }
          return merged
        })
      }
    })()
    return () => {
      vivo = false
    }
  }, [periodo, departamento, configsKey])

  /**
   * SINCRONIZA el % GUARDADO con el RECALCULADO: un archivo importado
   * (o una respuesta de API) guardado con una regla o una config vieja
   * deja el número VIEJO en la base —la fila dice «No aprueba» mientras
   * el desglose, con la regla actual, muestra 100 %—. Manda el
   * recálculo: si difiere del guardado, se declara acá, sólo con el
   * cierre ABIERTO y del MISMO corte (un cerrado se congela con lo que
   * cerró).
   *
   * `valores` va en las deps a propósito: al escribir, el efecto corre
   * otra vez, encuentra los números iguales y no vuelve a tocar nada.
   *
   * DOS FRENSOS: mientras se está MODIFICANDO manda lo que se teclea (sin
   * esto, al escribir una cifra distinta del recálculo la devolvía a la
   * original en el acto), y los puntos que ya se MODIFICARON A MANO con
   * comentario no vuelven a ser pisados por el archivo.
   */
  useEffect(() => {
    if (modificando) return
    if (!cierre || cierre.estado !== 'ABIERTO') return
    if (cierre.periodo !== periodo || cierre.departamento !== departamento) return
    const modificados = new Set(cambios.flatMap((c) => c.valores.map((v) => v.indicador_id)))
    const aEscribir: Promise<void>[] = []
    for (const [clave, imp] of Object.entries(importes)) {
      const pct = imp.r.porcentaje
      if (pct === null) continue
      const ind = indicadoresRef.current.find((x) => x.clave === clave && x.departamento === departamento)
      if (!ind) continue
      if (modificados.has(ind.id)) continue
      const guardado = leerPorcentaje(valores[ind.id] ?? '')
      const recalculado = leerPorcentaje(String(pct))
      if (guardado === recalculado) continue
      // El estado local se mueve YA (es lo que pinta la fila) y el
      // guardado va en paralelo: si falla, a la próxima apertura se
      // vuelve a intentar — como la declaración automática de `cargar`.
      setValores((v) => ({ ...v, [ind.id]: String(recalculado) }))
      aEscribir.push(guardarValor(cierre.id, ind.id, recalculado).catch(() => undefined))
    }
    if (aEscribir.length) void Promise.all(aEscribir)
  }, [importes, cierre, valores, periodo, departamento, modificando, cambios])

  const cargar = useCallback(async (p: string, d: string) => {
    // Se cierra el formulario abierto: cambiar de período o de departamento
    // deja sin sentido el panel anterior (sus datos son del otro corte).
    setFormularioAbierto(null)
    if (!d) {
      setCierre(null)
      setIndicadores([])
      setValores({})
      setPdfPresidencia(null)
      setCargando(false)
      return
    }
    setCargando(true)
    setError(null)
    try {
      const [inds, estado, listaCambios, pdfFirmado] = await Promise.all([
        listarIndicadores(d),
        listarCierre(p, d),
        // LAS MODIFICACIONES DE ESTE CORTE: si un punto se cambió a mano
        // (con su comentario), ni el automático ni el recálculo del archivo
        // lo vuelven a pisar. Va en la MISMA tanda para que el efecto de
        // sincronización las tenga apenas aparezca el cierre.
        listarCambiosCierre(p, d).catch(() => [] as CierreCambio[]),
        // EL PDF QUE FIRMA PRESIDENCIA para el pago: si el bucket falla,
        // el corte se carga igual (sin la opción de «Ver»).
        pdfPresidenciaDe(p, d).catch(() => null)
      ])
      setIndicadores(inds)
      setCierre(estado.cierre)
      setCambios(listaCambios)
      setPdfPresidencia(pdfFirmado)
      const modificados = new Set<string>()
      for (const c of listaCambios) for (const v of c.valores) modificados.add(v.indicador_id)
      const crudo: Record<string, string> = {}
      for (const [id, valor] of Object.entries(estado.valores)) crudo[id] = String(valor)

      // LOS PROMEDIOS: los puntos con módulo + ítem no se declaran a mano.
      // EL CATÁLOGO DE SUCURSALES va en la MISMA tanda: la tabla «Por
      // sucursal» lo usa para nombrar las filas y para cruzar contra él los
      // nombres de las API («EUROMAXX (SAN DIEGO)» es «San Diego»). Antes
      // sólo lo cargaba Red de sucursales y en Talento Humano quedaba
      // vacío: sin oficiales contra qué comparar, el cruce no resolvía
      // NADA y las columnas de Rotación, Ausentismo, Cobertura y Permisos
      // salían todas en «—» en el papel.
      const [prom, catalogo] = await Promise.all([
        promediosDe(p, d),
        sucursalesPublicas()
          .then((lista) => lista.map((s) => s.nombre))
          .catch(() => [])
      ])
      setPromedios(prom)
      setSucursalesCatalogo(catalogo)
      if (estado.cierre?.estado === 'ABIERTO') {
        const aEscribir: Promise<void>[] = []
        for (const i of inds) {
          if (!i.modulo && !i.modulos?.length) continue
          // Lo que se cambió a MANO con comentario manda sobre el promedio.
          if (modificados.has(i.id)) continue
          const auto = prom[i.clave]?.promedio
          if (auto === undefined || auto === null) continue
          if (Number(crudo[i.id]) === auto) continue
          // Se declara SOLO: el valor queda en `cierre_valor` para que el
          // cierre sepa con qué se cerró, aunque después cambien las
          // evaluaciones. Si falla, la pantalla sigue con lo que había.
          crudo[i.id] = String(auto)
          aEscribir.push(guardarValor(estado.cierre.id, i.id, auto).catch(() => undefined))
        }
        if (aEscribir.length) await Promise.all(aEscribir)
      }

      // RED DE SUCURSALES · LOS DOS PUNTOS QUE SU NÚMERO SALE DE AFUERA:
      // DELIVERY (el % que declaró Mercadeo en «Servicio de Delivery») y
      // METAS POR VENTAS (la regla por tienda sobre los archivos de
      // Compras). Se toman solos en CADA carga —el MISMO patrón que los
      // promedios—: el valor queda en `cierre_valor` para que la nota sepa
      // con qué se cerró. El % NO se edita a mano en la fila (los dos
      // quedan como los automáticos, con su fuente en el título): si la
      // fuente no está, el punto queda «Sin declarar» y se arregla allá —
      // subiendo los archivos en Compras o declarando en Mercadeo.
      if (d === 'Red de sucursales') {
        const aEscribirExternos: Promise<void>[] = []

        const delivery = inds.find((x) => x.clave === 'delivery_red')
        if (delivery) {
          const valor = await valorDeOtroCierre(p, 'Mercadeo', 'delivery').catch(() => null)
          if (valor !== null && !modificados.has(delivery.id) && crudo[delivery.id] !== String(valor)) {
            crudo[delivery.id] = String(valor)
            if (estado.cierre?.estado === 'ABIERTO') {
              aEscribirExternos.push(guardarValor(estado.cierre.id, delivery.id, valor).catch(() => undefined))
            }
          }
        }

        const metas = inds.find((x) => x.clave === 'metas_ventas')
        if (metas) {
          const meta = await resultadoMetasDeCompras(p).catch(() => null)
          // El DETALLE va a la fila: con el número solo no se ve qué se
          // calculó (¿0 % porque ninguna tienda llegó, o porque faltan datos?).
          setDetalleMetas(meta?.resultado.resumen ?? null)
          // …y el resultado POR TIENDA queda para la página «Por sucursal».
          setMetasRed(meta?.resultado ?? null)
          const valor = meta?.resultado.porcentaje ?? null
          if (valor !== null && !modificados.has(metas.id) && crudo[metas.id] !== String(valor)) {
            crudo[metas.id] = String(valor)
            if (estado.cierre?.estado === 'ABIERTO') {
              aEscribirExternos.push(guardarValor(estado.cierre.id, metas.id, valor).catch(() => undefined))
            }
          }
        } else {
          setDetalleMetas(null)
          setMetasRed(null)
        }

        // DELIVERY · las FILAS por sucursal del MISMO Excel que le da el
        // % al punto: es la columna de la página «Por sucursal».
        setDeliveryRed(
          await leerCsvCierros(p, 'Mercadeo', 'delivery')
            .then(async (b) => (b ? deliveryDelMatriz(await leerMatrizXlsx(b.blob)) : null))
            .catch(() => null)
        )
        if (aEscribirExternos.length) await Promise.all(aEscribirExternos)
      } else {
        setDetalleMetas(null)
        setMetasRed(null)
        setDeliveryRed(null)
      }

      setValores(crudo)
      // EL PUNTO DE PARTIDA de «Modificar valores»: lo que está GUARDADO,
      // contra lo que se teclea se mide qué cambió (y se puede cancelar).
      setValoresGuardados({ ...crudo })
      setModificando(false)
      setComentarios({})

      // LAS CAPTURAS de Diseño y publicidad: con CERO el punto pasa, así
      // que hay que saber cuántas hay AL ABRIR, no sólo al subir. Los demás
      // departamentos no traen ese punto y no se pide nada.
      const conCapturas = inds
        .map((i) => GRUPO_DE_CLAVE[i.clave])
        .filter((g): g is string => !!g && GRUPOS_FORMULARIO[g].tipo === 'imagenes')
        .map((g) => GRUPOS_FORMULARIO[g].claves[0])
      if (conCapturas.length === 0) {
        setImagenes({})
      } else {
        try {
          const mapa: Record<string, { nombre: string; ruta: string }[]> = {}
          for (const clave of conCapturas) mapa[clave] = await listarImagenesCierros(p, d, clave)
          setImagenes(mapa)
        } catch {
          // Sin bucket (bloque sin aplicar) no se listan: el punto queda
          // viéndose sin capturas y se vuelve a pedir al subir la primera.
          setImagenes({})
        }
      }

      // Los pagos son un dato aparte: si la RPC no existe todavía (bloque
      // sin aplicar), la pantalla se sigue pudiendo usar para declarar.
      try {
        setPagos(await pagosPendientesDe(p, d))
      } catch {
        setPagos(null)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el cierre.')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void cargar(periodo, departamento)
  }, [periodo, departamento, cargar])

  /** La nota en vivo: la MISMA cuenta que hace la base al cerrar. */
  const numeros = Object.fromEntries(
    Object.entries(valores).map(([id, texto]) => [id, leerPorcentaje(texto) ?? Number.NaN])
  )
  const nota = notaDeCierre(indicadores, numeros)
  const cerrado = cierre?.estado === 'CERRADO'

  /**
   * IMPORTADOS · LA CONCILIACIÓN POR TIENDA: la cara que desarma SU punto
   * de conciliación y lo imprime con el detalle de SKU de cada tienda
   * (escaneados, conciliados, sobrantes, faltantes), el mismo que despliega
   * el botón «Detalles» en pantalla.
   *
   * Sólo para Importados y sólo si el punto trae desglose POR TIENDA: sin
   * evaluaciones con datos en el período no hay nada que imprimir y la hoja
   * no se abre (la tabla por sucursal sale igual, con esa celda en «—»).
   */
  function conciliacionDeImportados(): ConciliacionPorTienda | null {
    if (departamento !== 'Importados') return null
    const ind = indicadores.find((i) => i.clave === 'conciliacion_importados' && i.activo)
    const prom = ind ? promedios[ind.clave] : undefined
    if (!ind || !prom || !prom.sucursales?.length) return null
    // Un punto Cumple/No cumple (botes) no tiene SKU que desglosar y uno a
    // nivel de MÓDULO trae columnas de ítems: esa cara es de CONCILIACIÓN.
    if ((prom.tipoItem ?? 'CONCILIACION') !== 'CONCILIACION') return null
    return {
      objetivo: ind.objetivo,
      promedio: prom.promedio,
      evaluaciones: prom.evaluaciones,
      sku: prom.sku,
      tiendas: prom.sucursales.map((s) => ({
        sucursal: s.sucursal,
        evaluaciones: s.evaluaciones,
        promedio: s.promedio,
        sku: s.sku
      }))
    }
  }

  /**
   * LOS % POR SUCURSAL que van en la cara «Por sucursal» del PDF, ya como
   * números. De DOS orígenes: la carga a mano (Reporte de monitores) y el
   * importado con SU regla (Distribución de carnes, cuyo desglose ya viene
   * calculado contra la banda). Sin esto, esas columnas salían en «—».
   */
  function porTiendaDe(): Record<string, Record<string, number>> {
    const salida: Record<string, Record<string, number>> = {}

    // LA CARGA A MANO: sucursal → lo que tecleó el Líder.
    for (const [clave, porcentajes] of Object.entries(desgloses)) {
      if (!esDesgloseManual(clave)) continue
      const fila: Record<string, number> = {}
      for (const [sucursal, texto] of Object.entries(porcentajes)) {
        const n = leerPorcentaje(texto)
        if (n !== null) fila[sucursal] = n
      }
      if (Object.keys(fila).length > 0) salida[clave] = fila
    }

    // LOS IMPORTADOS CON SU REGLA: la tienda, su % después de la banda.
    const carnes = importes['distribucion_carnes']
    if (carnes?.tipo === 'carnes') {
      const fila: Record<string, number> = {}
      for (const s of carnes.r.sucursales) fila[s.sucursal] = s.porcentaje
      if (Object.keys(fila).length > 0) salida.distribucion_carnes = fila
    }

    return salida
  }

  /**
   * Los puntos importados que traen FILAS POR SUCURSAL (las API de
   * Talento Humano y el presupuesto): es lo que la tabla «Por sucursal»
   * lee para llenar sus columnas — sin esto, Rotación, Ausentismo,
   * Cobertura y Vigencia de permisos salían en «—» en el papel.
   */
  function importesThDe(registro: Record<string, Importado>): Record<string, ImportadoTh> {
    const salida: Record<string, ImportadoTh> = {}
    for (const [clave, imp] of Object.entries(registro)) {
      if (imp.tipo === 'th') salida[clave] = imp
    }
    return salida
  }

  /**
   * Los departamentos de UN punto importado, con su número y si cumple:
   * es lo que la tabla POR COMPRADOR agrupa. Cada tipo trae lo suyo —los
   * puntos que no tienen departamento (Frecuencia, OC, lo manual) no
   * dejan nada acá y su columna queda en «—».
   */
  function departamentosDe(clave: string): DepartamentoComprador[] {
    const imp = importes[clave]
    if (!imp) return []
    const indicador = indicadores.find((i) => i.clave === clave)
    if (imp.tipo === 'rentabilidad') {
      // Cada departamento contra SU banda: `cumple` ya viene juzgado.
      return imp.r.filas.map((f) => ({
        departamento: f.departamento,
        valor: f.utilidad,
        cumple: f.cumple
      }))
    }
    if (imp.tipo === 'objetivos') {
      // Binario por la subregla de METAS (el punto combina además el
      // crecimiento, que es un promedio entre departamentos).
      return imp.r.filas.map((f) => ({
        departamento: f.departamento,
        valor: null,
        cumple: f.alcanza === true
      }))
    }
    if (imp.tipo === 'devoluciones') {
      // Sin devoluciones vencidas (> 25 días) el departamento cumple.
      return imp.r.sucursales.map((s) => ({
        departamento: s.sucursal,
        valor: null,
        cumple: s.vencidas === 0
      }))
    }
    if (imp.tipo === 'comparativa') {
      // CON NÚMERO: su % total, juzgado con la MISMA regla del punto.
      return imp.r.filas.map((f) => ({
        departamento: f.departamento,
        valor: f.totalPorcentual,
        cumple:
          f.totalPorcentual !== null && !!indicador && alcanzaElPunto(indicador, f.totalPorcentual)
      }))
    }
    if (imp.tipo === 'frecuencia') {
      // POR DEPARTAMENTO: el MISMO par del punto (proveedor × sucursal,
      // con sus 4 despachos) atribuido a quien lleva el departamento que
      // pasó por él — un dep cumple si TODOS sus pares cumplen. Los pares
      // sin departamento o con recepción 0 no aportan.
      const porDep = new Map<string, { recibio: boolean; cumple: boolean }[]>()
      for (const p of imp.r.pares) {
        // `departamentos` es nuevo: un importado guardado con la versión
        // anterior no lo trae, y sin esto el armado del PDF se caía entero.
        for (const dep of p.departamentos ?? []) {
          const lista = porDep.get(dep) ?? []
          lista.push({ recibio: p.recibio, cumple: p.cumple })
          porDep.set(dep, lista)
        }
      }
      const salida: DepartamentoComprador[] = []
      for (const [departamento, pares] of porDep) {
        const evaluables = pares.filter((p) => p.recibio)
        if (evaluables.length === 0) continue // recepción 0 de todos: sin dato
        salida.push({ departamento, valor: null, cumple: evaluables.every((p) => p.cumple) })
      }
      return salida
    }
    return []
  }

  /**
   * EL PAPEL del corte: la tabla de la pantalla con cada columna como KPI,
   * más la nota. Si el corte está cerrado imprime la nota con la que cerró
   * (la que escribió la base en los pagos); si no, la que calcula la
   * pantalla, marcada como borrador — el papel nunca promete una nota que
   * todavía no existe.
   *
   * LA SEGUNDA PÁGINA (horizontal) es la tabla POR SUCURSAL (Red) o POR
   * COMPRADOR (Compras): se arma acá con los datos que el loader trajo
   * y sólo se manda si hay ALGUNA columna con desglose — en un cierre sin
   * datos el papel sale como siempre, en vez de una hoja llena de «—».
   */
  function imprimirResultado() {
    if (!cierre) return
    // Todo lo de abajo puede lanzar (un archivo importado con una forma
    // distinta, una clave sin datos): sin este envoltorio el error se
    // perdía en silencio y el botón no bajaba NADA sin decir por qué.
    try {
      const matriz = matrizPorSucursal({
        indicadores,
        valores,
        promedios,
        metas: metasRed,
        delivery: deliveryRed,
        sucursales: sucursalesEvaluadas(sucursalesCatalogo),
        // Las API de TH traen una fila por tienda: con esto sus columnas
        // dejan de salir vacías en el papel.
        importes: importesThDe(importes),
        // …y los % por tienda de Reporte de monitores y Distribución de carnes.
        porSucursal: porTiendaDe()
      })
      const conDesglose = matriz.columnas.some((c) => c.fuente !== 'manual')

      // EL PROMEDIO DE LOS PUNTOS TOTALES por tienda: la5ª celda del
      // Resumen del PDF. Sólo las sucursales que traen ALGÚN número —
      // promediar una que no tiene nada sería inventarle puntos.
      const conPuntos = matriz.filas.filter((f) => f.puntos !== null)
      const puntosPorSucursal =
        conPuntos.length > 0
          ? Math.round(
              (conPuntos.reduce((s, f) => s + (f.puntos ?? 0), 0) / conPuntos.length) * 100
            ) / 100
          : null

      // COMPRAS · LA OTRA CARA: la tabla POR COMPRADOR, con los MISMOS
      // resultados que ya se importaron y el mapa de «Distribución por
      // comprador». En los demás departamentos sale vacía y no se pinta.
      const porComprador = matrizPorComprador({
        indicadores,
        valores,
        compradores,
        porIndicador: {
          rentabilidad_deptos: departamentosDe('rentabilidad_deptos'),
          objetivos_ventas: departamentosDe('objetivos_ventas'),
          devoluciones_centro_depto: departamentosDe('devoluciones_centro_depto'),
          comparativa_precios: departamentosDe('comparativa_precios'),
          frecuencia_despacho: departamentosDe('frecuencia_despacho')
        }
      })
      const conComprador =
        porComprador.filas.length > 0 && porComprador.columnas.some((c) => c.fuente !== 'manual')

      // IMPORTADOS · LA OTRA CARA SUYA: la conciliación desarmada por
      // tienda, con el detalle de SKU que en pantalla está detrás de
      // «Detalles».
      const conciliacion = conciliacionDeImportados()

      descargarCierreKpi({
        departamento,
        periodo,
        estado: cierre.estado,
        nota,
        notaCerrada: cierre.nota,
        cerradoEn: cierre.cerrado_en,
        indicadores,
        valores,
        cambios,
        ...(conDesglose ? { porSucursal: matriz, puntosPorSucursal } : {}),
        ...(conComprador ? { porComprador } : {}),
        ...(conciliacion ? { conciliacion } : {})
      })
      // COMPRAS SIN LA SEGUNDA CARA: se dice, en vez de bajar un papel
      // que el usuario espera ver completo.
      if (departamento === 'Compras' && !conComprador) {
        avisar(
          'El PDF salió sin la hoja por comprador: no hay departamentos con datos importados en este corte.',
          'aviso'
        )
      }
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo armar el PDF del cierre.', 'error')
    }
  }

  /**
   * La clave del punto de CAPTURAS del grupo abierto, si el que está
   * abierto es el de imágenes. Vacío = no hay formulario de capturas en
   * pantalla (los otros grupos no suben archivos).
   */
  const grupoAbierto = formularioAbierto ? GRUPOS_FORMULARIO[formularioAbierto.grupo] : undefined
  const claveCapturas = grupoAbierto?.tipo === 'imagenes' ? grupoAbierto.claves[0] : ''

  /** Los puntos con ORIGEN AUTOMÁTICO: su % sale de las evaluaciones.
   *  Con `item` null el punto es el MÓDULO ENTERO; con `modulos` (array)
   *  abarca VARIOS módulos a la vez («Evaluación en sucursal»). */
  const esAutomatico = (i: CierreIndicador) => !!i.modulo || !!i.modulos?.length

  /** Qué dice la pantalla al lado (o en el title) de un punto automático. */
  const detalleAutomatico = (i: CierreIndicador): string => {
    const a = promedios[i.clave]
    if (!a) return 'Calculando el promedio…'
    if (a.items === 0) return 'Módulo o ítem no encontrado en el catálogo'
    if (a.promedio === null) return `Sin evaluaciones con datos en ${etiquetaPeriodo(periodo)}`
    // El número es el promedio de la LISTA de tiendas, así que se dice de
    // cuántas sale y con cuántas evaluaciones con datos (las en blanco o
    // «No aplica» no cuentan).
    const tiendas = a.sucursales?.length ?? 0
    const evaluaciones = `${a.evaluaciones} ${a.evaluaciones === 1 ? 'evaluación con datos' : 'evaluaciones con datos'}`
    if (tiendas === 0) return `Promedio de ${evaluaciones} en ${etiquetaPeriodo(periodo)}`
    return `Promedio de ${tiendas} ${tiendas === 1 ? 'sucursal' : 'sucursales'} · ${evaluaciones}`
  }

  /**
   * GUARDAR EL % POR SUCURSAL de un punto declarado a mano (Reporte de
   * monitores): el PROMEDIO de la lista se declara solo —es el número que
   * va a la nota— y la lista completa se sube como evidencia, para que al
   * recargar siga ahí.
   *
   * Sin ninguna carga el punto vuelve a «Sin declarar»: un 0 % no lo cargó
   * nadie y sería mentir con forma de número.
   */
  const guardarDesglose = async (
    indicador: CierreIndicador,
    porcentajes: PorcentajePorSucursal
  ): Promise<void> => {
    setDesgloses((m) => ({ ...m, [indicador.clave]: porcentajes }))
    const promedio = promedioDeDesglose(sucursalesCatalogo, porcentajes)
    await declarar(indicador, promedio === null ? '' : String(promedio))
    try {
      await subirJsonCierros(
        periodo,
        departamento,
        indicador.clave,
        serializarDesglose(periodo, porcentajes),
        'desglose.json'
      )
    } catch {
      avisar(
        'El % se declaró, pero no se pudieron guardar las sucursales: revisá que el bloque de Cierres del schema.sql esté aplicado.',
        'aviso'
      )
    }
  }

  /**
   * DECLARA el % de un punto: el estado local se mueve con cada tecla y se
   * persiste al salir del campo. Un cierre CERRADO no deja escribir — lo
   * corta el trigger de la base— y el error se avisa.
   */
  const declarar = async (indicador: CierreIndicador, texto: string) => {
    const anterior = valores[indicador.id]
    setValores((v) => ({ ...v, [indicador.id]: texto }))
    if (!cierre) return
    const numero = leerPorcentaje(texto)
    if (texto.trim() !== '' && numero === null) return // sigue escribiendo
    try {
      await guardarValor(cierre.id, indicador.id, numero)
    } catch (e) {
      setValores((v) => ({ ...v, [indicador.id]: anterior }))
      avisar(e instanceof Error ? e.message : 'No se pudo guardar el porcentaje.', 'error')
      await cargar(periodo, departamento)
    }
  }

  /**
   * IMPORTAR EL CSV de un punto: lee el reporte (UTF-8 o ANSI), declara el
   * % con la regla de ESE punto y guarda el archivo en el bucket `cierres`
   * como prueba.
   *
   * El % PRIMERO (es lo que va a la nota) y después el archivo: si la
   * subida falla (bucket sin aplicar) se avisa pero el valor declarado no
   * se pierde. El campo es de sólo lectura: el número queda pegado a este
   * resultado.
   *
   * COMPRAS: los dos puntos de Órdenes de compra suben un `.xlsx` y se
   * cruzan con el reporte de despachos que ya está guardado en
   * `frecuencia_despacho` (si no está, se avisa el orden de carga).
   * Rentabilidad se importa CON sus bandas actuales —si no hay ninguna
   * completa, el archivo se guarda igual para poder definirlas en el
   * desplegable, pero no se declara nada. LO MISMO con la de IMPORTADOS,
   * que juzga contra la banda del PUNTO (31–34).
   *
   * DELIVERY: el mismo `.xlsx` sirve a Mercadeo y a Red de sucursales.
   */
  const importarCsv = async (indicador: CierreIndicador, e: ChangeEvent<HTMLInputElement>) => {
    const elegidos = Array.from(e.target.files ?? [])
    e.target.value = '' // así se puede reimportar el mismo archivo
    if (elegidos.length === 0) return
    try {
      let imp: Importado
      // EL ARCHIVO QUE SE PARSEA Y SE GUARDA: con varias partes, el
      // combinado (una sola cabecera) — así la descarga posterior trae lo
      // mismo que se importó; con una, el original tal cual.
      const archivo = esExcelClave(indicador.clave)
        ? elegidos[0]
        : await combinarPartes(elegidos)
      if (esExcelClave(indicador.clave)) {
        const matriz = await leerMatrizXlsx(archivo)
        if (indicador.clave === 'delivery' || indicador.clave === 'delivery_red') {
          // DELIVERY: una fila por sucursal, sin ningún otro cruce.
          const r = deliveryDelMatriz(matriz)
          if (r.porcentaje === null) {
            avisar(r.resumen, 'aviso')
            return
          }
          // tipo 'th': MISMA forma de resultado (total/cumplen/filas) y
          // MISMO panel de desglose que los puntos de Talento Humano.
          imp = { tipo: 'th', r, nombre: archivo.name, ruta: '', creado: hoyISO() }
        } else if (indicador.clave === 'distribucion_carnes') {
          // DISTRIBUCIÓN DE CARNES: el `.xlsx` tiene DOS hojas — la de
          // porcentajes (cuánto sugiere cada segmento y cuántos PTOS paga)
          // y la de distribución (el % de cada tienda en cada segmento).
          const r = distribucionCarnesDelXlsx(
            {
              porcentaje: await leerMatrizXlsx(archivo, 'porcentaje'),
              distribucion: await leerMatrizXlsx(archivo, 'distribucion')
            },
            periodo
          )
          imp = { tipo: 'carnes', r, nombre: archivo.name, ruta: '', creado: hoyISO() }
        } else {
          // ÓRDENES DE COMPRA: EL CRUCE con el reporte de despachos que
          // ya está guardado en `frecuencia_despacho`.
          const desp = await leerCsvCierros(periodo, departamento, 'frecuencia_despacho')
          if (!desp) {
            avisar(
              'Este punto cruza las OC con el reporte de despachos: primero importá «Frecuencia de despacho».',
              'aviso'
            )
            return
          }
          const texto = textoDeCsv(new Uint8Array(await desp.blob.arrayBuffer()))
          const r =
            indicador.clave === 'oc_abiertas'
              ? ocAbiertasDelMatriz(matriz, leerDespachosDelCsv(texto, periodo))
              : ocNoProgramadasDelMatriz(matriz, leerDespachosDelCsv(texto, periodo))
          if (r.porcentaje === null) {
            avisar(r.resumen, 'aviso')
            return
          }
          imp = { tipo: 'oc', r, nombre: archivo.name, ruta: '', creado: hoyISO() }
        }
      } else {
        const texto = textoDeCsv(new Uint8Array(await archivo.arrayBuffer()))
        const leido = importadoDeCsv(
          indicador.clave,
          texto,
          periodo,
          { nombre: archivo.name, ruta: '', creado: hoyISO() },
          indicador
        )
        // CON BANDAS INCOMPLETAS Rentabilidad no declara, pero el archivo se
        // guarda: la tabla del desglose es donde se definen las bandas.
        if (leido.r.porcentaje === null && leido.tipo !== 'rentabilidad') {
          avisar(avisoDeSinDatos(leido), 'aviso')
          return
        }
        imp = leido
      }
      if (imp.r.porcentaje !== null) await declarar(indicador, String(imp.r.porcentaje))
      try {
        const subido = await subirCsvCierros(periodo, departamento, indicador.clave, archivo)
        imp = { ...imp, ruta: subido.ruta }
      } catch {
        avisar(
          'El % se declaró, pero no se pudo guardar el archivo para descarga: revisá que el bloque de Cierres del schema.sql esté aplicado.',
          'aviso'
        )
      }
      setImportes((m) => ({ ...m, [indicador.clave]: imp }))
      avisar(imp.r.porcentaje === null ? avisoDeSinDatos(imp) : resumenDeImportacion(imp))
    } catch (err) {
      avisar(err instanceof Error ? err.message : 'No se pudo leer el archivo.', 'error')
    }
  }

  /**
   * COMPRAS · Objetivos en las ventas: cada elección se guarda y, cuando
   * están los archivos que faltan, se calcula el punto. El MES ANTERIOR se
   * hereda del cierre previo (se subió como «ventas-actual» allá): hace
   * falta subirlo sólo en la PRIMERA carga.
   *
   * SI FALTA ALGO SE AVISA: antes la función se volvía en silencio y
   * elegir dos de los tres archivos parecía que no hacía nada.
   */
  const elegirVentas = async (
    parte: 'anterior' | 'actual' | 'metas',
    indicador: CierreIndicador,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    const elegidos = { ...ventasElegidas, [parte]: archivo }
    setVentasElegidas(elegidos)
    if (!elegidos.actual || !elegidos.metas) {
      const faltan = [
        ...(!elegidos.actual ? ['las ventas del mes actual'] : []),
        ...(!elegidos.metas ? ['el archivo de metas'] : [])
      ]
      avisar(`Elegido «${archivo.name}». Falta elegir ${faltan.join(' y ')} para calcular el punto.`, 'aviso')
      return
    }
    // El mes anterior lo resuelve `importarObjetivos`: primero el archivo
    // elegido acá y después el heredado del cierre previo (con su propio
    // aviso si tampoco está).
    await importarObjetivos(indicador, elegidos)
  }

  /** Junta los tres archivos de ventas, declara el % y los sube con nombre fijo. */
  const importarObjetivos = async (
    indicador: CierreIndicador,
    elegidos: { anterior?: File; actual?: File; metas?: File }
  ) => {
    try {
      const { actual, metas, anterior } = elegidos
      if (!actual || !metas) return
      const textoActual = textoDeCsv(new Uint8Array(await actual.arrayBuffer()))
      const textoMetas = textoDeCsv(new Uint8Array(await metas.arrayBuffer()))
      let textoAnterior: string | null = anterior
        ? textoDeCsv(new Uint8Array(await anterior.arrayBuffer()))
        : null
      if (!textoAnterior) {
        // Herencia: la «ventas actual» del cierre previo ES el mes anterior.
        const previo = await leerCsvCierros(
          periodoAnterior(periodo),
          departamento,
          'objetivos_ventas',
          'ventas-actual.csv'
        )
        if (previo) textoAnterior = textoDeCsv(new Uint8Array(await previo.blob.arrayBuffer()))
      }
      if (!textoAnterior) {
        avisar('No se encontró la ventas del mes anterior: cargala en esta primera carga.', 'aviso')
        return
      }
      const r = objetivosDeVentas(
        ventasDelCsv(textoActual),
        ventasDelCsv(textoAnterior),
        metasDelCsv(textoMetas),
        ponderacionDeConfig(indicador.config)
      )
      if (r.porcentaje === null) {
        avisar(r.resumen, 'aviso')
        return
      }
      await declarar(indicador, String(r.porcentaje))
      // SE GUARDAN CON NOMBRE FIJO: es como los vuelve a buscar la
      // restauración y como el próximo cierre encuentra la ventas actual.
      let imp: Importado = {
        tipo: 'objetivos',
        r,
        nombre: actual.name,
        ruta: '',
        creado: hoyISO()
      }
      try {
        const fijos: [File, string][] = [
          [actual, 'ventas-actual.csv'],
          [metas, 'metas.csv']
        ]
        if (anterior) fijos.push([anterior, 'ventas-anterior.csv'])
        for (const [f, nombre] of fijos) {
          const renombrado = new File([f], nombre, { type: 'text/csv' })
          const subido = await subirCsvCierros(periodo, departamento, 'objetivos_ventas', renombrado)
          if (nombre === 'ventas-actual.csv') imp = { ...imp, ruta: subido.ruta }
        }
        if (anterior) setVentasAnteriorListo(true)
      } catch {
        avisar(
          'El % se declaró, pero no se pudieron guardar los archivos: revisá que el bloque de Cierres del schema.sql esté aplicado.',
          'aviso'
        )
      }
      // VENTAS NUEVAS: la caché de Metas por ventas (la que usa Red de
      // sucursales) ya no sirve — se vuelve a leer el archivo subido.
      invalidarCacheMetas()
      setImportes((m) => ({ ...m, [indicador.clave]: imp }))
      avisar(r.resumen)
    } catch (err) {
      avisar(err instanceof Error ? err.message : 'No se pudieron leer los archivos de ventas.', 'error')
    }
  }

  /**
   * Los puntos que se declaran CONSULTANDO LA API de Talento Humano:
   * permisos, rotación, ausentismo o cobertura. Va por un proxy
   * same-origin (`/api/th-permisos` o `/api/th-evaluaciones`) porque la
   * API no acepta el header `API_KEY` en preflight —en el navegador sólo
   * deja pasar `token`, que devuelve 401—; la clave la inyecta el proxy
   * en dev y la edge function en producción.
   *
   * La RESPUESTA queda guardada como evidencia (`consulta.json`) en el
   * bucket: es lo que permite restaurar el desglose al recargar y
   * descargar lo que la API respondió en el momento de declarar.
   */
  const consultarApi = async (indicador: CierreIndicador) => {
    setConsultando(true)
    try {
      // En dev el cliente manda la clave al proxy same-origin (sin preflight,
      // así que el header `API_KEY` pasa); en prod la manda la edge function.
      const keyLocal = import.meta.env.DEV ? import.meta.env.VITE_TH_API_KEY || null : null
      const respuesta = await fetch(urlDeConsulta(indicador.clave, periodo), {
        cache: 'no-store',
        headers: keyLocal ? { API_KEY: keyLocal } : {}
      })
      if (!respuesta.ok) {
        const cuerpo = (await respuesta.json().catch(() => null)) as { message?: string; detail?: string } | null
        throw new Error(cuerpo?.message ?? cuerpo?.detail ?? `La API respondió ${respuesta.status}.`)
      }
      const datos = await respuesta.json()
      const r = parsearApi(indicador.clave, datos, indicador)
      if (r.porcentaje === null) {
        avisar(r.resumen, 'aviso')
        return
      }
      let imp: Importado = { tipo: 'th', r, nombre: 'consulta.json', ruta: '', creado: hoyISO() }
      await declarar(indicador, String(r.porcentaje))
      try {
        const subido = await subirJsonCierros(
          periodo,
          departamento,
          indicador.clave,
          JSON.stringify(datos)
        )
        imp = { ...imp, nombre: subido.nombre, ruta: subido.ruta }
      } catch {
        avisar(
          'El % se declaró, pero no se pudo guardar la respuesta de la API para volver a verla: revisá que el bloque de Cierres del schema.sql esté aplicado.',
          'aviso'
        )
      }
      setImportes((m) => ({ ...m, [indicador.clave]: imp }))
      avisar(r.resumen)
    } catch (err) {
      avisar(
        err instanceof Error
          ? `No se pudo consultar la API: ${err.message}`
          : 'No se pudo consultar la API.',
        'error'
      )
    } finally {
      setConsultando(false)
    }
  }

  /**
   * ABRIR O CERRAR el formulario de un grupo (Mercadeo).
   *
   * Al ABRIR se busca el PERÍODO ANTERIOR para arrastrar lo que corresponda:
   * en Acuerdos comerciales el mes ACTUAL declarado se vuelve el mes
   * ANTERIOR del mes siguiente, y en Marca propia la deuda cierra igual. La
   * primera vez no hay nada y se carga a mano —por eso el campo queda
   * vacío y no en cero—.
   */
  const abrirFormulario = async (grupo: string, bajo: string) => {
    // Clic en el punto que YA lo tenía abierto = cerrarlo; en otro punto
    // del mismo grupo, se mueve el panel ahí.
    if (formularioAbierto?.grupo === grupo && formularioAbierto.bajo === bajo) {
      setFormularioAbierto(null)
      return
    }
    setFormularioAbierto({ grupo, bajo })
    const g = GRUPOS_FORMULARIO[grupo]
    if (!g || g.tipo === 'imagenes') return
    const yaHay = formularios[grupo] ?? {}
    // Con algo ya tecleado no se pisa con lo del período pasado.
    if (Object.values(yaHay).some((fila) => Object.values(fila).some((v) => v.trim() !== ''))) return
    try {
      const previo = periodoAnterior(periodo)
      const siguiente: CamposGrupo = { ...yaHay }
      let arrastro = false
      for (const clave of g.claves) {
        const archivo = await leerCsvCierros(previo, departamento, clave)
        if (!archivo || !/\.json$/i.test(archivo.nombre)) continue
        const e = parsearEvidencia(new TextDecoder().decode(await archivo.blob.arrayBuffer()))
        if (!e) continue
        if (e.tipo === 'crecimiento' && e.filas?.[clave]) {
          // JUEGA Y GANA NO se arrastra: su meta son los días del mes que
          // viene, no el último dato — arrastrar el número viejo sería
          // declarar un concursos que no es del período.
          if (clave === CLAVE_JUEGA_GANA) continue
          siguiente[clave] = { ...siguiente[clave], anterior: String(e.filas[clave].actual) }
          arrastro = true
        } else if (e.tipo === 'marca_propia' && e.marca) {
          siguiente[clave] = { ...siguiente[clave], deudaAnterior: String(e.marca.deudaSiguiente) }
          arrastro = true
        }
      }
      if (arrastro) setFormularios((m) => ({ ...m, [grupo]: siguiente }))
    } catch {
      // Sin período anterior no se arrastra nada: el campo va a mano.
    }
  }

  /** Cada tecla en un campo del formulario abierto. */
  const campoFormulario = (grupo: string, clave: string, campo: string, valor: string) => {
    setFormularios((m) => ({
      ...m,
      [grupo]: { ...(m[grupo] ?? {}), [clave]: { ...(m[grupo]?.[clave] ?? {}), [campo]: valor } }
    }))
  }

  /**
   * DECLARA el grupo abierto: calcula el % con lo tecleado, lo escribe en
   * CADA indicador del grupo y sube la evidencia. Los de crecimiento se
   * declaran de UNA vez —Redes sociales son cinco indicadores y un solo
   * botón— y si falta un dato NO se declara NADA del grupo, para que no
   * quede un punto con % y los otros sin él.
   */
  const declararFormulario = async (grupo: string) => {
    const g = GRUPOS_FORMULARIO[grupo]
    if (!g || !cierre) return
    const campos = formularios[grupo] ?? {}
    const puntos = g.claves
      .map((clave) => indicadores.find((i) => i.clave === clave))
      .filter((i): i is CierreIndicador => !!i)
    if (puntos.length === 0) return

    setGuardandoForm(true)
    /** Si la evidencia no se pudo guardar, se avisa en el MISMO aviso final. */
    let evidenciaPendiente = false
    const guardarEvidencia = async (e: EvidenciaFormulario) => {
      if (g.tipo === 'imagenes') return
      const crudo = JSON.stringify(e)
      try {
        // La MISMA respuesta bajo cada clave del grupo: así al recargar
        // cualquier punto del grupo recupera todo el formulario, y desde
        // el período siguiente se lee el mes actual / la deuda.
        await Promise.all(g.claves.map((clave) => subirJsonCierros(periodo, departamento, clave, crudo)))
      } catch {
        evidenciaPendiente = true
      }
    }

    try {
      /* DISEÑO Y PUBLICIDAD: manda la CANTIDAD de capturas. */
      if (g.tipo === 'imagenes') {
        const i = puntos[0]
        const n = imagenes[i.clave]?.length ?? 0
        await declarar(i, String(porcentajeDeImagenes(n)))
        avisar(resumenDeImagenes(n))
        return
      }

      /* MARCA PROPIA: un solo número tecleado y la deuda que se arrastra. */
      if (g.tipo === 'marca_propia') {
        const i = puntos[0]
        const f = campos[i.clave] ?? {}
        if ((f.incorporados ?? '').trim() === '') {
          avisar('Falta indicar los SKU incorporados este mes: sin ese número no hay % que declarar.', 'aviso')
          return
        }
        const r = marcaPropia(
          numeroDeCampo(f.deudaAnterior ?? '') ?? 0,
          numeroDeCampo(f.incorporados ?? '') ?? 0,
          numeroDeCampo(f.ausentes ?? '') ?? 0
        )
        await declarar(i, String(r.porcentaje))
        await guardarEvidencia({
          tipo: 'marca_propia',
          periodo,
          marca: {
            deudaAnterior: r.deudaAnterior,
            debido: r.debido,
            incorporados: r.incorporados,
            ausentes: r.ausentes,
            porcentaje: r.porcentaje,
            deudaSiguiente: r.deudaSiguiente
          }
        })
        avisar(`${r.resumen}${evidenciaPendiente ? ' (no se pudo guardar la evidencia)' : ''}`)
        return
      }

      /* CRECIMIENTO: mes anterior contra mes actual, indicador por indicador. */
      const filas: Record<string, EvidenciaFila> = {}
      const detalles: string[] = []
      for (const i of puntos) {
        const f = campos[i.clave] ?? {}

        /* JUEGA Y GANA: la meta son los DÍAS del mes, no un crecimiento. */
        if (i.clave === CLAVE_JUEGA_GANA) {
          const dias = diasDelPeriodo(periodo)
          const concursos = numeroDeCampo(f.concursos ?? '')
          if (dias === null) {
            avisar(
              `No se pudieron calcular los días de ${etiquetaPeriodo(periodo)}: revisá el período del cierre.`,
              'aviso'
            )
            return
          }
          if (concursos === null) {
            avisar(
              `Falta la cantidad de concursos del mes de «${i.nombre}»: sin ese número no hay % que declarar.`,
              'aviso'
            )
            return
          }
          const r = juegaGana(concursos, dias)
          await declarar(i, String(r.porcentaje))
          filas[i.clave] = {
            anterior: 0,
            actual: r.concursos,
            crecimiento: null,
            porcentaje: r.porcentaje,
            concursos: r.concursos,
            dias: r.dias
          }
          detalles.push(`Juega y gana ${r.concursos}/${r.dias} días → ${r.porcentaje} %`)
          continue
        }

        const anterior = numeroDeCampo(f.anterior ?? '')
        const actual = numeroDeCampo(f.actual ?? '')
        if (anterior === null || actual === null) {
          avisar(`Falta el mes anterior o el mes actual de «${i.nombre}»: sin los dos no hay crecimiento.`, 'aviso')
          return
        }
        const r = porcentajeDeCrecimiento(anterior, actual, i.crecimiento_min ?? 0)
        if (r.porcentaje === null) {
          avisar(`«${i.nombre}»: ${r.resumen}`, 'aviso')
          return
        }
        await declarar(i, String(r.porcentaje))
        filas[i.clave] = { anterior, actual, crecimiento: r.crecimiento, porcentaje: r.porcentaje }
        const nombre = i.nombre.replace(/^[^·]*·\s*/, '')
        const crec = r.crecimiento ?? 0
        detalles.push(`${nombre} ${crec > 0 ? '+' : ''}${numeroEs(crec)} % → ${r.porcentaje} %`)
      }
      await guardarEvidencia({ tipo: 'crecimiento', periodo, filas })
      avisar(
        `${detalles.join(' · ')}${evidenciaPendiente ? ' (no se pudo guardar la evidencia del formulario)' : ''}`
      )
    } catch (err) {
      avisar(
        err instanceof Error ? `No se pudo declarar el punto: ${err.message}` : 'No se pudo declarar el punto.',
        'error'
      )
    } finally {
      setGuardandoForm(false)
    }
  }

  /** Sube capturas de Diseño y publicidad y declara el punto con CUÁNTAS hay. */
  const subirCapturas = async (e: ChangeEvent<HTMLInputElement>) => {
    // COPIA los archivos ANTES de limpiar el input: `value = ''` vacía la
    // MISMA FileList en vivo y, con la referencia ya limpia, el guard de
    // abajo devolvía sin subir NI avisar — «no cargaba nada».
    const archivos = Array.from(e.target.files ?? [])
    e.target.value = '' // así se puede volver a subir el mismo archivo
    if (archivos.length === 0 || !claveCapturas || !cierre) return
    setGuardandoForm(true)
    try {
      for (const archivo of archivos) {
        await subirImagenCierros(periodo, departamento, claveCapturas, archivo)
      }
      const lista = await listarImagenesCierros(periodo, departamento, claveCapturas)
      setImagenes((m) => ({ ...m, [claveCapturas]: lista }))
      // Subir una captura es REPORTAR UNA FALLA: el punto pasa con CERO.
      const i = indicadores.find((x) => x.clave === claveCapturas)
      if (i) await declarar(i, String(porcentajeDeImagenes(lista.length)))
      avisar(resumenDeImagenes(lista.length))
    } catch (err) {
      avisar(
        err instanceof Error ? `No se pudo subir la captura: ${err.message}` : 'No se pudo subir la captura.',
        'error'
      )
    } finally {
      setGuardandoForm(false)
    }
  }

  /** Quita una captura y recalcula el punto con las que quedan. */
  const borrarCaptura = async (ruta: string) => {
    if (!claveCapturas || !cierre) return
    setGuardandoForm(true)
    try {
      await borrarImagenCierros(ruta)
      const lista = await listarImagenesCierros(periodo, departamento, claveCapturas)
      setImagenes((m) => ({ ...m, [claveCapturas]: lista }))
      const i = indicadores.find((x) => x.clave === claveCapturas)
      if (i) await declarar(i, String(porcentajeDeImagenes(lista.length)))
      avisar(resumenDeImagenes(lista.length))
    } catch (err) {
      avisar(
        err instanceof Error ? `No se pudo quitar la captura: ${err.message}` : 'No se pudo quitar la captura.',
        'error'
      )
    } finally {
      setGuardandoForm(false)
    }
  }

  /** Abre una captura en otra pestaña para verla. */
  const verCaptura = async (ruta: string) => {
    try {
      await verImagenCierros(ruta)
    } catch (err) {
      avisar(err instanceof Error ? `No se pudo abrir la captura: ${err.message}` : 'No se pudo abrir la captura.', 'error')
    }
  }

  /**
   * El aviso de ARRASTRE del encabezado del panel: dice de dónde sale el
   * «mes anterior» de Acuerdos comerciales y la deuda de Marca propia —
   * que es lo que hace que el mes actual declarado se vuelva el mes
   * anterior del período que viene.
   */
  const notaDeFormulario = (grupo: string): string | undefined => {
    const g = GRUPOS_FORMULARIO[grupo]
    if (!g) return undefined
    if (g.tipo === 'imagenes') return 'El punto pasa con CERO capturas subidas.'
    const previo = etiquetaPeriodo(periodoAnterior(periodo))
    if (g.tipo === 'marca_propia') return `La deuda se arrastra de ${previo}.`
    return grupo === 'acuerdos'
      ? `El «mes anterior» se arrastra de ${previo}: la primera vez se carga a mano.`
      : undefined
  }

  /** Baja el MISMO archivo que se importó de un punto, con su nombre original. */
  const descargarCsv = async (clave: string) => {
    const imp = importes[clave]
    if (!imp?.ruta) return
    try {
      await descargarCsvCierros(imp.ruta, imp.nombre)
    } catch (err) {
      avisar(err instanceof Error ? err.message : 'No se pudo descargar el CSV.', 'error')
    }
  }

  /** Abre el corte del período y departamento. */
  const abrir = async () => {
    if (!departamento) return
    setAbriendo(true)
    try {
      await abrirCierre(periodo, departamento)
      await cargar(periodo, departamento)
      avisar(`Cierre de ${etiquetaPeriodo(periodo)} abierto.`)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo abrir el cierre.', 'error')
    } finally {
      setAbriendo(false)
    }
  }

  /**
   * EL CIERRE: antes de preguntar se cuenta cuántos pagos recibirían la nota
   * —si no hay ninguno, cerrar no tendría a quién pagarle— y se muestra la
   * nota que va a salir.
   */
  const pedirCierre = async () => {
    if (!cierre) return
    if (nota.faltantes > 0) {
      avisar(`Faltan ${nota.faltantes} indicador${nota.faltantes === 1 ? '' : 'es'} por declarar.`, 'aviso')
      return
    }
    if ((pagos ?? 0) === 0) {
      avisar('No hay pagos de bono pendientes para ese período y departamento: generálos en Bonos antes de cerrar.', 'aviso')
      return
    }
    setConfirmando(true)
  }

  const cerrar = async () => {
    // `cerrando` también es el candado contra el doble clic: la segunda
    // llamada llegaría a la base con el cierre ya cerrado.
    if (!cierre || cerrando) return
    setCerrando(true)
    try {
      const r = await cerrarCierre(periodo, departamento)
      setConfirmando(false)
      await cargar(periodo, departamento)
      avisar(`Cerrado con nota ${r.nota}. Se aplicó a ${r.pagos} pago${r.pagos === 1 ? '' : 's'}.`)
    } catch (e) {
      setConfirmando(false)
      avisar(e instanceof Error ? e.message : 'No se pudo cerrar el cierre.', 'error')
    } finally {
      setCerrando(false)
    }
  }

  /**
   * LOS CAMBIOS contra lo GUARDADO: sólo éstos se mandan a la base —un %
   * que se tecleó y se volvió a poner igual no es un cambio—. Tira si algún
   * punto quedó sin número: en un cerrado no se puede dejar sin declarar
   * (la RPC vuelve a cerrar con todos los indicadores cargados).
   */
  const cambiosPendientes = (): CambioPendiente[] => {
    const cambios: CambioPendiente[] = []
    for (const i of indicadores) {
      const texto = (valores[i.id] ?? '').trim()
      const previo = (valoresGuardados[i.id] ?? '').trim()
      if (texto === previo) continue
      const porcentaje = leerPorcentaje(texto)
      if (porcentaje === null) {
        throw new Error(`«${i.nombre}» quedó sin %: un cierre cerrado no admite puntos sin declarar.`)
      }
      cambios.push({ indicador_id: i.id, porcentaje, antes: leerPorcentaje(previo) })
    }
    return cambios
  }

  /** TODOS los cambios traen SU comentario, de al menos 10 caracteres. */
  const comentariosListos = (lista: CambioPendiente[]) =>
    lista.length > 0 && lista.every((c) => (comentarios[c.indicador_id] ?? '').trim().length >= 10)

  /** Pide EL COMENTARIO DE CADA CAMBIO antes de escribir. */
  const pedirModificacion = () => {
    let cambios: CambioPendiente[] = []
    try {
      cambios = cambiosPendientes()
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pueden preparar los cambios.', 'aviso')
      return
    }
    if (cambios.length === 0) {
      avisar('No cambiaste ningún % declarado.', 'aviso')
      return
    }
    // Los cambios se CONGELAN acá: el modal muestra exactamente lo que se
    // va a mandar — cada uno con SU comentario.
    setCambiosSel(cambios)
    setComentarios(Object.fromEntries(cambios.map((c) => [c.indicador_id, ''])))
    setComentando(true)
  }

  /**
   * MANDA LOS CAMBIOS, cada uno con SU comentario: la RPC recalcula la
   * nota con la MISMA cuenta que al cerrar, la vuelve a aplicar a los
   * pagos pendientes y deja UNA FILA POR VALOR en `cierre_cambio`.
   */
  const modificar = async () => {
    if (!cierre || guardandoCambio || cambiosSel.length === 0) return
    if (!comentariosListos(cambiosSel)) {
      avisar('Cada % modificado necesita su propio comentario (mínimo 10 caracteres).', 'aviso')
      return
    }
    setGuardandoCambio(true)
    try {
      const r = await modificarValoresCerrados(
        periodo,
        departamento,
        cambiosSel.map((c) => ({
          indicador_id: c.indicador_id,
          porcentaje: c.porcentaje,
          comentario: (comentarios[c.indicador_id] ?? '').trim()
        }))
      )
      setComentando(false)
      setModificando(false)
      await cargar(periodo, departamento)
      avisar(
        // En un ABIERTO todavía no hay nota que aplicar: los % quedaron
        // guardados con su comentario y la nota la congela el cierre.
        r.nota_nueva === null
          ? 'Valores modificados con su comentario: la nota se recalcula al cerrar.'
          : `Nota modificada: ${r.nota_anterior} → ${r.nota_nueva}. Se aplicó a ${r.pagos} pago${
              r.pagos === 1 ? '' : 's'
            } pendiente${r.pagos === 1 ? '' : 's'}.`
      )
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudieron modificar los valores.', 'error')
    } finally {
      setGuardandoCambio(false)
    }
  }

  /** Sube el PDF firmado por Presidencia de ESTE corte (uno por corte). */
  const subirPdfDePresidencia = async (archivo: File | undefined) => {
    if (!archivo || subiendoPdf) return
    setSubiendoPdf(true)
    try {
      const r = await subirPdfPresidencia(periodo, departamento, archivo)
      setPdfPresidencia(r)
      avisar(`PDF de Presidencia guardado para ${etiquetaPeriodo(periodo)}.`)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo subir el PDF de Presidencia.', 'error')
    } finally {
      setSubiendoPdf(false)
    }
  }

  /** Peso y objetivo de un punto: sólo el Líder, y sólo mientras edita. */
  const guardarPeso = async (
    indicador: CierreIndicador,
    campo: 'peso' | 'objetivo' | 'banda_min' | 'banda_max',
    texto: string
  ) => {
    const esBanda = campo === 'banda_min' || campo === 'banda_max'
    const limpio = texto.replace(',', '.').trim()
    // UNA BANDA VACÍA ES SIN BANDA: se borra (null) y no se guarda un cero
    // que dejaría al punto sin forma de aprobar nunca.
    if (esBanda && limpio === '') {
      const sinBanda = { ...indicador, [campo]: null } as CierreIndicador
      setIndicadores((lista) => lista.map((x) => (x.id === indicador.id ? sinBanda : x)))
      try {
        await guardarPesoObjetivo(sinBanda)
      } catch (e) {
        avisar(e instanceof Error ? e.message : 'No se pudo guardar la banda.', 'error')
        await cargar(periodo, departamento)
      }
      return
    }
    const numero = Number(limpio)
    const rotulo = esBanda ? 'La banda' : campo === 'peso' ? 'El peso' : 'El objetivo'
    if (!Number.isFinite(numero) || numero < 0 || numero > 100) {
      avisar(`${rotulo} va de 0 a 100.`, 'aviso')
      await cargar(periodo, departamento)
      return
    }
    const redondeado = Math.round(numero * 100) / 100
    const siguiente = { ...indicador, [campo]: redondeado } as CierreIndicador
    // LA BANDA VA DE MENOR A MAYOR: un extremo cruzado dejaría al punto
    // sin forma de aprobar (nada cae entre 95 y 80 si está al revés).
    if (esBanda) {
      const min = campo === 'banda_min' ? redondeado : siguiente.banda_min
      const max = campo === 'banda_max' ? redondeado : siguiente.banda_max
      if (min !== null && max !== null && min > max) {
        avisar(`La banda va de menor a mayor: ${min} – ${max}.`, 'aviso')
        await cargar(periodo, departamento)
        return
      }
    }
    setIndicadores((lista) => lista.map((x) => (x.id === indicador.id ? siguiente : x)))
    try {
      await guardarPesoObjetivo(siguiente)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar el peso.', 'error')
      // Se reviene recargando: es la única fuente de verdad.
      await cargar(periodo, departamento)
    }
  }

  /**
   * COMPRAS · Rentabilidad: guarda una banda de utilidad (mín o máx) de un
   * departamento en el `config` del catálogo y REDECLARA el punto con las
   * filas ya importadas — sin re-subir el CSV. Sólo el Líder, mientras el
   * cierre esté abierto.
   */
  const guardarBanda = async (
    indicador: CierreIndicador,
    departamento: string,
    campo: 'min' | 'max',
    texto: string
  ) => {
    const limpio = texto.replace(',', '.').trim()
    const numero = limpio === '' ? null : Number(limpio)
    if (numero !== null && (!Number.isFinite(numero) || numero < 0 || numero > 100)) {
      avisar('La banda va de 0 a 100.', 'aviso')
      return
    }
    const actuales = bandasDeConfig(indicador.config)
    const llave = llaveDeDepartamento(departamento)
    const previa = actuales[llave] ?? { min: null, max: null }
    const nueva: BandaRentabilidad = { ...previa, [campo]: numero }
    if (nueva.min !== null && nueva.max !== null && nueva.min > nueva.max) {
      avisar(`La banda va de menor a mayor: ${nueva.min} – ${nueva.max}.`, 'aviso')
      return
    }
    const config = { ...(indicador.config ?? {}), bandas: { ...actuales, [llave]: nueva } }
    setIndicadores((lista) => lista.map((x) => (x.id === indicador.id ? { ...x, config } : x)))
    try {
      await guardarConfig(indicador.id, config)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar la banda.', 'error')
      return
    }
    // SE REDECLARA con las filas que ya están en memoria: la banda cambia
    // el %, y el % es lo que va a la nota.
    const imp = importes[indicador.clave]
    if (imp?.tipo === 'rentabilidad') {
      const r = evaluarRentabilidad(imp.r.filas, bandasDeConfig(config), imp.r.excluidos)
      setImportes((m) => ({ ...m, [indicador.clave]: { ...imp, r } }))
      if (r.porcentaje !== null) await declarar(indicador, String(r.porcentaje))
      else avisar(r.resumen, 'aviso')
    }
  }

  /**
   * COMPRAS · El COMPRADOR que lleva un departamento: vive en el `config`
   * de Rentabilidad (`compradores`), el MISMO catálogo que las bandas, así
   * que las tres tablas por departamento (Rentabilidad, Objetivos y
   * Devoluciones) comparten un solo mapa. No mueve ningún % —sólo
   * identifica a quién le corresponde el departamento—, así que no hay
   * re-declaración. Sólo el Líder, mientras el cierre esté abierto.
   */
  const guardarComprador = async (depto: string, texto: string) => {
    const indicador = indicadores.find(
      (x) => x.clave === 'rentabilidad_deptos' && x.departamento === departamento
    )
    if (!indicador) return
    const limpio = texto.trim().replace(/\s+/g, ' ')
    const actuales = compradoresDeConfig(indicador.config)
    const llave = llaveDeDepartamento(depto)
    // Sin cambios no se toca el catálogo: el campo guarda con `onBlur` y
    // salir del campo sin escribir no tiene que reescribir el config.
    if ((actuales[llave] ?? '') === limpio) return
    const compradores = { ...actuales }
    if (limpio) compradores[llave] = limpio
    else delete compradores[llave]
    const config = { ...(indicador.config ?? {}), compradores }
    setIndicadores((lista) => lista.map((x) => (x.id === indicador.id ? { ...x, config } : x)))
    try {
      await guardarConfig(indicador.id, config)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar el comprador.', 'error')
      // Se revierte recargando: es la única fuente de verdad.
      await cargar(periodo, departamento)
    }
  }

  /**
   * COMPRAS · Objetivos en las ventas: cambia la PONDERACIÓN de las dos
   * sub-reglas (crecimiento y metas) y redeclara con las filas en memoria.
   * Sólo el Líder, mientras el cierre esté abierto.
   */
  const guardarPonderacion = async (
    indicador: CierreIndicador,
    ponderacion: PonderacionVentas
  ) => {
    const config = { ...(indicador.config ?? {}), crecimiento: ponderacion.crecimiento, metas: ponderacion.metas }
    setIndicadores((lista) => lista.map((x) => (x.id === indicador.id ? { ...x, config } : x)))
    try {
      await guardarConfig(indicador.id, config)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar la ponderación.', 'error')
      return
    }
    const imp = importes[indicador.clave]
    if (imp?.tipo === 'objetivos') {
      const r = evaluarObjetivos(imp.r.filas, ponderacion, imp.r.excluidos)
      setImportes((m) => ({ ...m, [indicador.clave]: { ...imp, r } }))
      if (r.porcentaje !== null) await declarar(indicador, String(r.porcentaje))
      else avisar(r.resumen, 'aviso')
    }
  }

  /**
   * ROTACIÓN y AUSENTISMO: la TOLERANCIA del punto (el % por debajo del
   * cual cada sucursal está bien) vive en su `config`. Al guardarla cambia
   * `configsKey`, que relee la respuesta de la API guardada y redeclara
   * con el umbral nuevo — sin volver a consultar—. Vacía = la de la
   * semilla (5 % y 2 %). Sólo el Líder, mientras el cierre esté abierto.
   */
  const guardarTolerancia = async (indicador: CierreIndicador, texto: string) => {
    const limpio = texto.replace(',', '.').trim()
    const numero = limpio === '' ? null : Number(limpio)
    if (numero !== null && (!Number.isFinite(numero) || numero < 0 || numero > 100)) {
      avisar('La tolerancia va de 0 a 100.', 'aviso')
      return
    }
    const config = { ...(indicador.config ?? {}), tolerancia: numero }
    setIndicadores((lista) => lista.map((x) => (x.id === indicador.id ? { ...x, config } : x)))
    try {
      await guardarConfig(indicador.id, config)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar la tolerancia.', 'error')
      // Se reviene recargando: es la única fuente de verdad.
      await cargar(periodo, departamento)
    }
  }

  /**
   * CÓMO OBTENER EL REPORTE de un punto: el texto libre que escribe el
   * Líder en «Pesos y objetivos» (menú, filtros, columnas). Va al `config`
   * del indicador, así que conserva bandas, compradores y tolerancia.
   * Sólo el Líder, mientras el cierre esté abierto.
   */
  const guardarComoObtenerDe = async (indicador: CierreIndicador, texto: string) => {
    const limpio = texto.trim()
    if (limpio === comoObtenerDe(indicador.config)) return
    const config = { ...(indicador.config ?? {}) }
    if (limpio) config.como_obtener = limpio
    else delete config.como_obtener
    const siguiente = { ...indicador, config: Object.keys(config).length > 0 ? config : null }
    setIndicadores((lista) => lista.map((x) => (x.id === indicador.id ? siguiente : x)))
    try {
      await guardarComoObtener(indicador, limpio)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar la descripción.', 'error')
      // Se reviene recargando: es la única fuente de verdad.
      await cargar(periodo, departamento)
    }
  }

  const periodos = periodosRecientes('MENSUAL')

  /**
   * COMPRAS · El mapa departamento → comprador, leído del `config` de
   * Rentabilidad (el catálogo que también guarda las bandas). Se deriva en
   * cada render: cambiar un comprador no mueve ningún %, no hay nada que
   * recalcular — sólo hay que volver a pintar la ventana de distribución.
   */
  const compradores = compradoresDeConfig(
    indicadores.find((x) => x.clave === 'rentabilidad_deptos' && x.departamento === departamento)?.config ?? null
  )

  /**
   * COMPRAS · Los departamentos que entran a «Distribución por
   * comprador»: la UNIÓN de lo que traen los tres desgloses (Rentabilidad,
   * Objetivos y Devoluciones por departamento) MÁS lo que ya está asignado
   * en el catálogo —dedupe por llave normalizada, ver `unirDepartamentos`—,
   * para que un comprador no desaparezca de la lista aunque este mes no se
   * haya importado un archivo.
   */
  const departamentosCompras = unirDepartamentos(
    compradores,
    importes.rentabilidad_deptos?.tipo === 'rentabilidad'
      ? importes.rentabilidad_deptos.r.filas.map((f) => f.departamento)
      : [],
    importes.objetivos_ventas?.tipo === 'objetivos'
      ? importes.objetivos_ventas.r.filas.map((f) => f.departamento)
      : [],
    importes.devoluciones_centro_depto?.tipo === 'devoluciones'
      ? importes.devoluciones_centro_depto.r.sucursales.map((s) => s.sucursal)
      : []
  )

  if (!departamentos.length && !cargando) {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          title="Sin indicadores cargados"
          subtitle="Todavía no hay ningún departamento con indicadores. Aplicá supabase/schema.sql (bloque cierres-indicadores.sql) para cargar los seis de Inventario."
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* EL CORTE — período, departamento y la acción del cierre: se cuelga
          de la BARRA DE NAVEGACIÓN por portal (no vive en la página): es el
          selector de QUÉ cierre se pinta y convive con el título. */}
      <PortalCabecera>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700"
            title="Período del cierre"
          >
            <span className="hidden text-[11px] font-bold uppercase tracking-wide text-slate-400 sm:inline">
              Período
            </span>
            <Select
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value)}
              aria-label="Período del cierre"
              className="w-auto min-h-0 border-0 bg-transparent px-0 py-0 text-xs font-bold text-slate-800 focus:border-transparent focus:bg-transparent focus:outline-none focus:ring-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary/40"
            >
              {periodos.map((p) => (
                <option key={p} value={p}>
                  {etiquetaPeriodo(p)}
                </option>
              ))}
            </Select>
          </label>
          <label
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700"
            title="Departamento del cierre"
          >
            <span className="hidden text-[11px] font-bold uppercase tracking-wide text-slate-400 sm:inline">
              Depto.
            </span>
            <Select
              value={departamento}
              onChange={(e) => setDepartamento(e.target.value)}
              aria-label="Departamento del cierre"
              className="w-auto min-h-0 border-0 bg-transparent px-0 py-0 text-xs font-bold text-slate-800 focus:border-transparent focus:bg-transparent focus:outline-none focus:ring-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary/40"
            >
              {departamentos.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {/* EL ESTADO SE QUEDA A LA VISTA: es contexto, no acción. */}
            {cierre ? (
              <>
                <Badge color={cerrado ? 2 : 1}>{cerrado ? 'Cerrado' : 'Abierto'}</Badge>
                {cerrado && cierre.cerrado_en ? (
                  <span className="hidden text-xs text-slate-500 lg:inline">
                    {fechaCorta(cierre.cerrado_en.slice(0, 10))} · nota {cierre.nota ?? '—'}
                  </span>
                ) : null}
              </>
            ) : null}

            {/* TODO LO ACCIONABLE, en UN desplegable «Acciones»: la barra
                queda en los dos selects + el estado + el menú. */}
            <div className="relative" data-cierres-acciones>
              <button
                type="button"
                onClick={() => setAccionesAbiertas((a) => !a)}
                aria-expanded={accionesAbiertas}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50"
              >
                Acciones
                <ChevronDown
                  className={cn('h-3.5 w-3.5 transition-transform', accionesAbiertas && 'rotate-180')}
                />
              </button>
              {accionesAbiertas ? (
                <div className="absolute right-0 top-full z-40 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                  {/* CARGA MASIVA: todos los archivos que faltan, de todos los
                      cortes, en UNA tanda — en vez de ir corte por corte. */}
                  <button
                    type="button"
                    onClick={() => {
                      setAccionesAbiertas(false)
                      setImportacionAbierta(true)
                    }}
                    title="Importar varios archivos de todos los cortes en una sola tanda"
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Upload className="h-4 w-4 shrink-0 text-slate-400" /> Importar todo
                  </button>
                  {/* COMPRAS · La identificación de quién lleva cada departamento
                      vive en su modal (en vez de una columna por tabla): sólo
                      con este corte seleccionado. */}
                  {departamento === 'Compras' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAccionesAbiertas(false)
                        setDistribucionComprador(true)
                      }}
                      title="Qué comprador lleva cada departamento"
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Users className="h-4 w-4 shrink-0 text-slate-400" /> Distribución por comprador
                    </button>
                  ) : null}
                  {/* EL PAPEL: la tabla del corte con cada columna como KPI y
                      la nota. Con el corte abierto sale marcado como borrador. */}
                  {cierre ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAccionesAbiertas(false)
                        void imprimirResultado()
                      }}
                      title={
                        cerrado
                          ? 'Descargar el resultado final del corte en PDF'
                          : 'Descargar el borrador del corte en PDF (todavía sin cerrar)'
                      }
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Printer className="h-4 w-4 shrink-0 text-slate-400" /> Imprimir resultado
                    </button>
                  ) : null}
                  {/* EL PDF QUE FIRMA PRESIDENCIA para el pago: uno por
                      corte, con nombre fijo. Subir (o cambiar) siempre;
                      «Ver» sólo si ya está. */}
                  {cierre && puedeCerrar ? (
                    <>
                      <div className="my-1.5 border-t border-slate-100" />
                      <label
                        className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50"
                        title="PDF firmado por Presidencia para el pago de este corte"
                      >
                        <Upload className="h-4 w-4 shrink-0 text-slate-400" />
                        {subiendoPdf
                          ? 'Subiendo…'
                          : pdfPresidencia
                            ? 'Cambiar PDF de Presidencia'
                            : 'Subir PDF de Presidencia'}
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) => {
                            const archivo = e.target.files?.[0]
                            e.target.value = ''
                            void subirPdfDePresidencia(archivo)
                          }}
                        />
                      </label>
                      {pdfPresidencia ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAccionesAbiertas(false)
                            // El helper es genérico: baja el archivo y lo abre en una pestaña.
                            void verImagenCierros(pdfPresidencia.ruta)
                          }}
                          title={`Abrir ${pdfPresidencia.nombre}`}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Download className="h-4 w-4 shrink-0 text-slate-400" /> Ver PDF de Presidencia
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {cierre && !cerrado && puedeCerrar ? (
                    <>
                      <div className="my-1.5 border-t border-slate-100" />
                      <button
                        type="button"
                        onClick={() => {
                          setAccionesAbiertas(false)
                          void pedirCierre()
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-primary-700 hover:bg-primary-50"
                      >
                        <Lock className="h-4 w-4 shrink-0" /> Cerrar y aplicar al bono
                      </button>
                    </>
                  ) : null}
                  {/* MODIFICAR LOS VALORES: con el cierre ABIERTO o
                      CERRADO —siempre con su comentario—, porque el papel
                      tiene que salir con lo que se modificó. */}
                  {cierre && puedeCerrar && !modificando ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAccionesAbiertas(false)
                        setModificando(true)
                      }}
                      title="Cambiar el % declarado de un punto: pide un comentario obligatorio y recalcula la nota"
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-4 w-4 shrink-0 text-slate-400" /> Modificar valores declarados
                    </button>
                  ) : null}
                  {!cierre && puedeCerrar ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAccionesAbiertas(false)
                        void abrir()
                      }}
                      disabled={abriendo || !departamento}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-primary-700 hover:bg-primary-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CalendarCheck className="h-4 w-4 shrink-0" /> Abrir cierre de {etiquetaPeriodo(periodo)}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </PortalCabecera>

      {/* COMPRAS · La ventana de distribución: resumen por comprador y la
          tabla asignable, con las sugerencias del bono «Comprador/a». */}
      <Modal
        open={distribucionComprador}
        onClose={() => setDistribucionComprador(false)}
        wide
        title="Distribución por comprador"
      >
        <DistribucionPorComprador
          departamentos={departamentosCompras}
          compradores={compradores}
          sugerencias={compradoresNomina}
          editable={puedeEditarPesos && !cerrado}
          onComprador={(dep, texto) => void guardarComprador(dep, texto)}
        />
      </Modal>

      {/* LA CARGA MASIVA de todos los cortes: recarga el actual al terminar
          y los demás se restauran al cambiar de corte. */}
      <ImportacionMasiva
        open={importacionAbierta}
        periodo={periodo}
        departamentos={departamentos}
        onClose={() => setImportacionAbierta(false)}
        onListo={() => void cargar(periodo, departamento)}
      />

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</div>
      ) : null}

      {cargando ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <SkeletonFilas n={6} />
        </div>
      ) : !cierre ? (
        <EmptyState
          title={`Sin cierre para ${etiquetaPeriodo(periodo)}`}
          subtitle={
            puedeCerrar
              ? 'Abrí el corte de ese período para declarar los porcentajes de cada punto.'
              : 'Todavía no se abrió el corte de ese período.'
          }
        />
      ) : (
        // LAS TARJETAS, VERTICALIZADAS A LA IZQUIERDA: la columna de
        // tarjetas ocupa 15rem y la tabla corre a su derecha (en móvil
        // todo sigue apilado, con las tarjetas en dos columnas).
        <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
          {/* NOTA EN VIVO: la misma cuenta que corre la base al cerrar. */}
          {/* PEGADAS al viewport en escritorio: con la tabla larga, las
              cifras siguen a la vista mientras se scrollea (bajo `lg` no
              aplica — ahí están apiladas arriba). */}
          <div className="grid grid-cols-2 gap-3 lg:sticky lg:top-16 lg:row-span-2 lg:grid-cols-1 lg:content-start">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="block text-xs font-semibold text-slate-500">Nota del cierre</span>
              <p
                className={cn(
                  'mt-1 text-2xl font-extrabold tabular-nums',
                  cerrado ? 'text-emerald-600' : 'text-primary-700'
                )}
              >
                {cerrado ? cierre.nota ?? '—' : nota.nota}
              </p>
              <p className="text-[11px] text-slate-500">suma de los puntos aprobados</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="block text-xs font-semibold text-slate-500">Puntos aprobados</span>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">
                {nota.aprobados} / {indicadores.length}
              </p>
              <p className="text-[11px] text-slate-500">declarado ≥ objetivo</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="block text-xs font-semibold text-slate-500">Sin declarar</span>
              <p
                className={cn(
                  'mt-1 text-2xl font-extrabold tabular-nums',
                  nota.faltantes ? 'text-amber-600' : 'text-slate-900'
                )}
              >
                {nota.faltantes}
              </p>
              <p className="text-[11px] text-slate-500">
                {nota.faltantes ? 'faltan para poder cerrar' : 'todo declarado'}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="block text-xs font-semibold text-slate-500">Pagos que reciben la nota</span>
              <p
                className={cn(
                  'mt-1 text-2xl font-extrabold tabular-nums',
                  pagos ? 'text-slate-900' : 'text-amber-600'
                )}
              >
                {pagos ?? '—'}
              </p>
              <p className="text-[11px] text-slate-500">pendientes en {etiquetaPeriodo(periodo)}</p>
            </div>
          </div>

          {/* Los pesos tienen que sumar 100: si no, la nota no significa nada. */}
          {nota.pesosTotal !== 100 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              Los pesos suman {nota.pesosTotal} y deberían sumar 100.{' '}
              {puedeEditarPesos ? 'Ajustalos con «Pesos y objetivos».' : 'Pedile al Líder que los ajuste.'}
            </div>
          ) : null}

          {/* MODIFICANDO UN CERRADO: los % se editan en memoria y se
              guardan de una, con el comentario obligatorio. Va ARRIBA de la
              tabla para que no se pierda al scrollear. */}
          {modificando ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
              <p className="min-w-0 text-xs leading-relaxed text-amber-900">
                <b>{cerrado ? 'Modificando un cierre cerrado.' : 'Modificando los valores declarados.'}</b> Cambiá el %
                de los puntos que haga falta —se guardan en memoria— y apretá <b>Guardar cambios</b>: ahí se pide el
                comentario que justifica el cambio.{' '}
                {cerrado
                  ? 'La nota se recalcula con la misma cuenta de siempre y se vuelve a aplicar a los pagos pendientes.'
                  : 'Con el cierre abierto la nota sigue en vivo y se congela recién al cerrar.'}
              </p>
              <div className="flex shrink-0 gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setModificando(false)
                    setValores({ ...valoresGuardados })
                    setComentarios({})
                  }}
                  disabled={guardandoCambio}
                >
                  Cancelar
                </Button>
                <Button onClick={pedirModificacion} disabled={guardandoCambio}>
                  Guardar cambios
                </Button>
              </div>
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="flex min-w-0 items-center gap-1.5">
                <h3 className="text-sm font-bold text-slate-800">Indicadores de {departamento}</h3>
                {/* EL CÓMO SE CALCULA LA NOTA: era un párrafo entero debajo
                    de la tabla; ahora vive en este ? (hover o foco). */}
                <span className="group relative inline-flex">
                  <button
                    type="button"
                    aria-label="¿Cómo se calcula la nota?"
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-300 text-[11px] font-bold text-slate-500 transition-colors hover:border-primary hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                  >
                    ?
                  </button>
                  <span className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1.5 w-80 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-600 opacity-0 shadow-xl transition-all group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                    La nota es la suma de los <b>pesos</b> de los puntos cuyo porcentaje declarado llega a su{' '}
                    <b>objetivo</b>. Los puntos marcados <b>Automático</b> no se declaran: salen sólo del promedio de
                    la conciliación de su ítem en las <b>sucursales</b> del período —cada tienda pesa lo mismo— y se
                    recalculan cada vez que se abre el corte. Los de <b>Importación CSV</b> se declaran sólo al
                    importar su reporte y el de <b>API</b> sólo al consultarla: su % no se edita a mano. Los de{' '}
                    <b>Formulario</b> (Mercadeo) se declaran con los DATOS del panel —mes anterior contra mes
                    actual, los SKU de marca propia o las capturas subidas— y el % lo calcula la misma regla. Al
                    cerrar, la nota se escribe en los pagos de bono <b>pendientes</b> de {departamento} en{' '}
                    {etiquetaPeriodo(periodo)} —con la misma regla de la nota mínima que usa Bonos— y los valores
                    quedan sin poder modificarse.
                  </span>
                </span>
              </div>
              {puedeEditarPesos && !cerrado ? (
                <Button variant="ghost" onClick={() => setEditandoPesos((v) => !v)}>
                  <Pencil className="h-4 w-4" /> {editandoPesos ? 'Listo' : 'Pesos y objetivos'}
                </Button>
              ) : null}
            </div>
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                  <th className="px-4 py-3">Punto</th>
                  <th className="px-4 py-3">Fuente</th>
                  <th className="px-4 py-3 text-right">Peso</th>
                  <th className="px-4 py-3 text-right">Objetivo o banda</th>
                  <th className="px-4 py-3 text-right">% declarado</th>
                  <th className="px-4 py-3">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {indicadores.map((i) => {
                  const grupoForm = GRUPO_DE_CLAVE[i.clave]
                  const gForm = grupoForm ? GRUPOS_FORMULARIO[grupoForm] : undefined
                  const esPrimeroDeGrupo = !!gForm && gForm.claves[0] === i.clave
                  // UNA FILA POR GRUPO: «Redes sociales» (y «Acuerdos
                  // comerciales») se listan UNA sola vez —los datos de cada
                  // métrica viven en el desglose, que se abre con el botón
                  // «Declarar» de la fila— y la fila resume al grupo: la
                  // SUMA de sus pesos y el PROMEDIO de sus %. Los miembros
                  // se listan uno por uno SÓLO en modo «Pesos y objetivos»,
                  // para poder repartir el peso de cada uno.
                  if (gForm && !esPrimeroDeGrupo && !editandoPesos) return null
                  const enGrupo = !!gForm && esPrimeroDeGrupo && !editandoPesos
                  const miembros = gForm
                    ? gForm.claves
                        .map((c) => indicadores.find((x) => x.clave === c))
                        .filter((x): x is CierreIndicador => !!x)
                    : [i]
                  // El panel se ancla en la ÚNICA fila visible del grupo (la
                  // primera); con la lista completa (modo edición), en la fila
                  // donde se hizo clic.
                  const esBajoEstaFila =
                    !!grupoForm &&
                    formularioAbierto?.grupo === grupoForm &&
                    (editandoPesos ? formularioAbierto.bajo === i.clave : esPrimeroDeGrupo)
                  // % Y RESULTADO: en la fila de grupo son de TODOS sus
                  // miembros —promedio, y «aprueba» sólo si aprueban todos—;
                  // en los demás, del punto tal cual.
                  const numeros = miembros.map((m) => leerPorcentaje(valores[m.id] ?? ''))
                  const todosDeclarados = numeros.length > 0 && numeros.every((n) => n !== null)
                  const crudo = enGrupo
                    ? todosDeclarados
                      ? String(Math.round((numeros.reduce((s, n) => s + (n ?? 0), 0) / numeros.length) * 100) / 100)
                      : ''
                    : (valores[i.id] ?? '')
                  const numero = leerPorcentaje(crudo)
                  // ¿Tiene BANDA cargada (los dos extremos)? Entonces aprueba
                  // por dentro del rango y no por el objetivo.
                  const conBanda = i.banda_min !== null && i.banda_max !== null
                  const aprobado = enGrupo
                    ? todosDeclarados && numeros.every((n, k) => n !== null && alcanzaElPunto(miembros[k], n))
                    : numero !== null && alcanzaElPunto(i, numero)
                  const sinDeclarar = enGrupo ? !todosDeclarados : numero === null
                  // LOS PRORRATEADOS SIN META (Reporte de monitores y
                  // Distribución de carnes): su resultado es EL APORTE —
                  //72 % de un peso de5 =3,6— y no «Aprobado / No aprueba»,
                  // que contra una meta inexistente no significa nada. Los
                  // que NO prorratean aportan el peso ENTERO.
                  const aporteFila =
                    !enGrupo && sinObjetivo(i) && numero !== null
                      ? Math.round(
                          Math.min(
                            Number(i.peso) || 0,
                            i.proporcional ? ((Number(i.peso) || 0) * numero) / 100 : Number(i.peso) || 0
                          ) * 100
                        ) / 100
                      : null
                  // La fila de grupo muestra la SUMA de los pesos y el nombre
                  // del grupo, sin la métrica («Redes sociales», no «· Cuentas
                  // alcanzadas»).
                  const pesoFila = enGrupo ? miembros.reduce((s, m) => s + m.peso, 0) : i.peso
                  const nombreFila = enGrupo ? i.nombre.split(' · ')[0] : i.nombre
                  // Estos puntos NO se teclean: su % queda pegado al
                  // resultado de la importación del archivo (ver `importarCsv`).
                  const importable = (CLAVES_IMPORTABLES as readonly string[]).includes(i.clave)
                  // Y éste se declara consultando una API: manda la FUENTE,
                  // no la clave (Almacén y logistica tiene «Vigencia de los
                  // permisos» declarado a mano con la misma clave).
                  const esApi = i.fuente === 'API'
                  // ¿Es uno de los dos puntos que su % SALE DE AFUERA
                  // (Red de sucursales: Delivery de Mercadeo, Metas de
                  // Compras)? Se muestra como un automático y NO lleva
                  // campo editable: la fuente manda.
                  const saleDeFuenteExterna = i.clave in FUENTES_EXTERNAS
                  // Y éstos se declaran con un FORMULARIO en la pantalla
                  // (Mercadeo): el % no se teclea, sale de los datos del
                  // panel — mes anterior contra mes actual, los SKU de
                  // marca propia o la cantidad de capturas. Van por la
                  // FUENTE, igual que los de API.
                  const esFormulario = i.fuente === 'FORMULARIO'
                  const imp = importes[i.clave]
                  const prom = promedios[i.clave]
                  const sucursalesDelPeriodo = prom?.sucursales ?? []
                  // El desglose de SKU es SÓLO de conciliación: un punto
                  // Cumple/No cumple (Gestión de botes) cuenta evaluaciones y
                  // no tiene SKU que desglosar. Si la RPC no manda
                  // `tipo_item` (versión vieja), se muestra como hasta ahora.
                  const esConciliacion = (prom?.tipoItem ?? 'CONCILIACION') === 'CONCILIACION'
                  // Un punto a NIVEL DE MÓDULO no tiene SKU: sus columnas son
                  // los ÍTEMS del módulo, con el % de cada uno. Hay DOS
                  // formas de llegar: `MODULO` (un módulo con `item` null, el
                  // de Importados) y `MODULOS` (un array de módulos: el de
                  // «Evaluación del CENDIS» de Almacén, «Evaluación en
                  // sucursal» de TH y «Gestión operativa» de Red). Las DOS
                  // traen `columnas` y `por_item`, así que se pintan igual.
                  const esModulo = prom?.tipoItem === 'MODULO' || prom?.tipoItem === 'MODULOS'
                  // QUÉ MUESTRA EL DETALLE de ese punto: por ÍTEM (una
                  // columna por ítem) o por EVALUACIÓN (una fila con fecha
                  // y puntaje). Lo decide el punto —ver `detalleDeModulo`—
                  // porque «Gestión operativa» tiene treinta ítems y no se
                  // leen, mientras «Evaluación del CENDIS» tiene tres.
                  const detalleModulo = detalleDeModulo(i, prom?.tipoItem ?? null)
                  const esPorItem = esModulo && detalleModulo === 'item'
                  const evalsDelPeriodo = prom?.por_evaluacion ?? []
                  const esPorEvaluacion = esModulo && detalleModulo === 'evaluaciones' && evalsDelPeriodo.length > 0
                  const columnasModulo = (prom?.columnas ?? []).filter((c) => typeof c === 'string' && c.length > 0)
                  const desplegada = esAutomatico(i) && desplegado === i.clave
                  // El DESGLOSE del resultado (importado o consultado), con
                  // el mismo estado (un detalle a la vez) y sólo si hay
                  // resultado que mostrar.
                  const desplegadoImportacion = !!imp && desplegado === i.clave
                  // EL DESGLOSE A MANO (Reporte de monitores): la lista de
                  // sucursales con un % por tienda. El PROMEDIO que sale de
                  // ahí es el que se declara al salir del campo — el mismo
                  // número que va a la nota.
                  const desplegadoManual = esDesgloseManual(i.clave) && desplegado === i.clave
                  const porcentajesManual = desgloses[i.clave] ?? {}
                  const promedioManual = promedioDeDesglose(sucursalesCatalogo, porcentajesManual)
                  const cuentaManual = cuentaDeDesglose(sucursalesCatalogo, porcentajesManual)
                  // VIGENCIA DE LOS PERMISOS es el único de Talento Humano
                  // con TOLERANCIA: su objetivo (o su banda) fija el mínimo
                  // de vigentes que aprueba —los demás siguen exigiendo la
                  // condición entera— y el pie del desglose lo tiene que
                  // decir, o explica una regla que no se aplicó.
                  const conToleranciaPermisos =
                    i.clave === 'permisos_vigencia' &&
                    (i.banda_min !== null && i.banda_max !== null ? i.banda_min : i.objetivo) < 100
                  // ROTACIÓN y AUSENTISMO llevan su TOLERANCIA en el
                  // `config`: el % por debajo del cual cada sucursal está
                  // bien (5 % y 2 % por defecto). Es lo único que se
                  // edita de esos puntos además del peso.
                  const tolerancia = toleranciaDe(i.clave, i.config)
                  // EVALUACIÓN EN SUCURSAL TAMBIÉN la lleva: es el mínimo
                  // desde el que prorratea en la cara «Por sucursal» (ahí
                  // se reparten los 25 de «Control del presupuesto»). Si
                  // todavía no trae, se carga acá.
                  const toleranciaEditable = tolerancia !== null || i.clave === 'evaluacion_sucursal'
                  const totalUnidades =
                    imp?.tipo === 'saldos'
                      ? Math.round(imp.r.localizaciones.reduce((s, l) => s + l.unidades, 0) * 100) / 100
                      : 0
                  // Se devuelven UNA o TRES filas: la del punto y, si está
                  // desplegado, la del detalle (por sucursal o por
                  // localización) — React acepta arreglos con key.
                  return [
                    <tr key={i.id} className="border-t border-slate-100">
                      <td className="px-4 py-3">
                        <span className="block font-semibold text-slate-800">{nombreFila}</span>
                        {/* RED DE SUCURSALES · Los DOS puntos cuyo número
                            se toma de afuera: se dice de dónde sale y —en
                            Metas por ventas— el DETALLE del cálculo
                            (sucursales cumplen X de Y), para que un 0 % se
                            lea como «ninguna tienda llegó» y no como
                            «no se calculó». */}
                        {i.clave === 'metas_ventas' && detalleMetas ? (
                          <span className="block text-[11px] text-slate-400">{detalleMetas}</span>
                        ) : FUENTES_EXTERNAS[i.clave] ? (
                          <span className="block text-[11px] text-slate-400">
                            {FUENTES_EXTERNAS[i.clave]}
                          </span>
                        ) : null}
                        {/* DESGLOSE A MANO: Reporte de monitores carga un
                            % POR TIENDA en la lista del catálogo. Su botón
                            es el mismo modelo del «Detalles», con la
                            etiqueta que dice qué hace — «Por sucursal», que
                            es lo que hay que cargar. */}
                        {esDesgloseManual(i.clave) ? (
                          <button
                            type="button"
                            onClick={() => setDesplegado((d) => (d === i.clave ? null : i.clave))}
                            aria-expanded={desplegado === i.clave}
                            aria-label={`Ver las sucursales de ${i.nombre}`}
                            title="Cargar el % de cada sucursal"
                            className="mt-1 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-primary-700 transition-colors hover:bg-primary-100"
                          >
                            <ChevronDown
                              className={cn('h-3.5 w-3.5 transition-transform', desplegado === i.clave && 'rotate-180')}
                            />
                            Por sucursal
                          </button>
                        ) : null}
                        {/* DEPLEGABLE del desglose: el mismo modelo del
                            «Detalles» de las conciliaciones — un botón en la
                            fila y la tabla debajo. Para TODO punto con
                            resultado (archivo o API): sin esto, el de
                            permisos se declaraba y no había forma de ver
                            los que no cumplen. */}
                        {imp ? (
                          <button
                            type="button"
                            onClick={() => setDesplegado((d) => (d === i.clave ? null : i.clave))}
                            aria-expanded={desplegado === i.clave}
                            aria-label={`Ver detalle de ${i.nombre}`}
                            title={
                              imp.tipo === 'saldos' || imp.tipo === 'rotacion'
                                ? 'Ver el detalle por localización'
                                : imp.tipo === 'cronograma'
                                  ? 'Ver la matriz por sucursal y semana'
                                  : imp.tipo === 'th'
                                    ? 'Ver sólo las filas que no cumplen'
                                    : 'Ver el detalle por sucursal'
                            }
                            className="mt-1 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-primary-700 transition-colors hover:bg-primary-100"
                          >
                            <ChevronDown
                              className={cn('h-3.5 w-3.5 transition-transform', desplegado === i.clave && 'rotate-180')}
                            />
                            {imp.tipo === 'saldos' || imp.tipo === 'rotacion'
                              ? 'Por localización'
                              : 'Detalles'}
                          </button>
                        ) : null}
                        {/* DESGLOSE DEL FORMULARIO: los puntos de grupo
                            (Redes sociales, Acuerdos) colapsaron a UNA fila
                            y sus datos viven en el panel —la fila lleva su
                            «Detalles», que abre el MISMO panel que el botón
                            «Declarar», igual que los demás puntos. */}
                        {esFormulario && !imp ? (
                          <button
                            type="button"
                            onClick={() => void abrirFormulario(grupoForm ?? '', i.clave)}
                            aria-expanded={esBajoEstaFila}
                            aria-label={`Ver detalle de ${nombreFila}`}
                            title="Ver los datos del formulario"
                            className="mt-1 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-primary-700 transition-colors hover:bg-primary-100"
                          >
                            <ChevronDown
                              className={cn('h-3.5 w-3.5 transition-transform', esBajoEstaFila && 'rotate-180')}
                            />
                            Detalles
                          </button>
                        ) : null}
                        {esAutomatico(i) ? (
                          <>
                            <span
                              className="mt-1 inline-block rounded-full bg-primary-50 px-2 py-0.5 text-[10px] font-bold text-primary-700"
                              title={`Se calcula de las evaluaciones · ${
                                i.modulos?.length
                                  ? i.modulos.join(' + ')
                                  : `${i.modulo}${i.item ? ` › ${i.item}` : ' (módulo entero)'}`
                              }`}
                            >
                              Automático
                            </span>
                            {/* DESPLEGAR: el promedio del período, desarmado
                                por sucursal —es el mismo número, partido por
                                tienda— para ver quién jala y quién no. */}
                            <button
                              type="button"
                              onClick={() => setDesplegado((d) => (d === i.clave ? null : i.clave))}
                              aria-expanded={desplegado === i.clave}
                              aria-label={`Ver detalle de ${i.nombre}`}
                              title="Ver el detalle del resultado"
                              className="mt-1 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-primary-700 transition-colors hover:bg-primary-100"
                            >
                              <ChevronDown
                                className={cn('h-3.5 w-3.5 transition-transform', desplegado === i.clave && 'rotate-180')}
                              />
                              Detalles
                            </button>
                          </>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        {/* Los puntos IMPORTABLES, los de API y los de
                            FORMULARIO no llevan tag: lo dicen su botón y la
                            línea de resultado. Los demás siguen rotulados. */}
                        {importable || esApi || esFormulario ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {cierre && !cerrado && puedeCerrar && importable && i.clave === 'objetivos_ventas' ? (
                                <div className="flex w-full flex-col gap-1">
                                  {ventasAnteriorListo !== true ? (
                                    <label
                                      className="inline-flex w-fit cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 transition-colors hover:bg-slate-50"
                                      title="Ventas del mes anterior (sólo la primera carga: después se toma del cierre anterior)"
                                    >
                                      Ventas del mes anterior
                                      <input
                                        type="file"
                                        accept=".csv,text/csv"
                                        className="sr-only"
                                        aria-label="Elegir las ventas del mes anterior"
                                        onChange={(e) => void elegirVentas('anterior', i, e)}
                                      />
                                    </label>
                                  ) : (
                                    <span className="text-[11px] font-semibold text-emerald-700">
                                      Mes anterior: heredado del cierre previo
                                    </span>
                                  )}
                                  <div className="flex flex-wrap gap-1.5">
                                    <label
                                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition-colors hover:bg-primary-700"
                                      title="Ventas del mes actual"
                                    >
                                      <Upload className="h-3 w-3" aria-hidden />
                                      Ventas del mes actual
                                      <input
                                        type="file"
                                        accept=".csv,text/csv"
                                        className="sr-only"
                                        aria-label="Elegir las ventas del mes actual"
                                        onChange={(e) => void elegirVentas('actual', i, e)}
                                      />
                                    </label>
                                    <label
                                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition-colors hover:bg-primary-700"
                                      title="El archivo de metas por departamento"
                                    >
                                      <Upload className="h-3 w-3" aria-hidden />
                                      Metas
                                      <input
                                        type="file"
                                        accept=".csv,text/csv"
                                        className="sr-only"
                                        aria-label="Elegir el archivo de metas"
                                        onChange={(e) => void elegirVentas('metas', i, e)}
                                      />
                                    </label>
                                  </div>
                                  {/* ESTADO DE LA CARGA: qué archivos ya se
                                      eligieron y qué falta — sin esto, elegir
                                      dos de los tres parecía que no hacía nada. */}
                                  <p className="text-[10px] font-semibold leading-tight text-slate-500">
                                    {[
                                      ventasElegidas.anterior || ventasAnteriorListo === true
                                        ? 'mes anterior ✓'
                                        : null,
                                      ventasElegidas.actual ? 'mes actual ✓' : null,
                                      ventasElegidas.metas ? 'metas ✓' : null
                                    ].filter(Boolean).join(' · ') || 'ningún archivo elegido'}
                                    {(() => {
                                      const faltan = [
                                        ...(!ventasElegidas.anterior && ventasAnteriorListo !== true
                                          ? ['mes anterior']
                                          : []),
                                        ...(!ventasElegidas.actual ? ['mes actual'] : []),
                                        ...(!ventasElegidas.metas ? ['metas'] : [])
                                      ]
                                      return faltan.length > 0 ? ` — falta: ${faltan.join(', ')}` : ''
                                    })()}
                                  </p>
                                </div>
                              ) : cierre && !cerrado && puedeCerrar && importable ? (
                                <label
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition-colors hover:bg-primary-700"
                                  title={
                                    comoObtenerDe(i.config)
                                      ? `${tituloDeImportacion(i.clave)} — ${comoObtenerDe(i.config)}`
                                      : tituloDeImportacion(i.clave)
                                  }
                                >
                                  <Upload className="h-3 w-3" aria-hidden />
                                  {esExcelClave(i.clave)
                                    ? 'Importar Excel'
                                    : aceptaPartes(i.clave)
                                      ? 'Importar CSV (1 o más)'
                                      : 'Importar CSV'}
                                  <input
                                    type="file"
                                    accept={esExcelClave(i.clave) ? '.xlsx' : '.csv,text/csv'}
                                    multiple={aceptaPartes(i.clave)}
                                    className="sr-only"
                                    aria-label={`Importar el archivo de ${i.nombre}`}
                                    onChange={(e) => void importarCsv(i, e)}
                                  />
                                </label>
                              ) : null}
                              {cierre && !cerrado && puedeCerrar && esApi ? (
                                <button
                                  type="button"
                                  onClick={() => void consultarApi(i)}
                                  disabled={consultando}
                                  title="Consultar la API de Talento Humano y declarar el punto"
                                  className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition-colors hover:bg-primary-700 disabled:opacity-60"
                                >
                                  <Upload className="h-3 w-3" aria-hidden />
                                  {consultando ? 'Consultando…' : 'Consultar API'}
                                </button>
                              ) : null}
                              {esFormulario ? (
                                <button
                                  type="button"
                                  onClick={() => void abrirFormulario(grupoForm ?? '', i.clave)}
                                  aria-expanded={esBajoEstaFila}
                                  title={
                                    cerrado
                                      ? 'Ver los datos con los que se declaró este punto'
                                      : 'Abrir el formulario del punto'
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition-colors hover:bg-primary-700"
                                >
                                  <Pencil className="h-3 w-3" aria-hidden />
                                  {esBajoEstaFila ? 'Cerrar' : cerrado ? 'Ver' : 'Declarar'}
                                </button>
                              ) : null}
                              {imp?.ruta ? (
                                <button
                                  type="button"
                                  onClick={() => void descargarCsv(i.clave)}
                                  title={`Descargar ${imp.nombre}`}
                                  aria-label={`Descargar el archivo importado de ${i.nombre}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 transition-colors hover:bg-slate-50"
                                >
                                  <Download className="h-3 w-3" aria-hidden />
                                  Descargar
                                </button>
                              ) : null}
                            </div>
                            {/* CÓMO OBTENER EL REPORTE: la descripción que
                                escribe el Líder en «Pesos y objetivos» —de
                                dónde se exporta y con qué filtros—. Se edita
                                ahí y se lee acá y en la carga masiva. */}
                            {editandoPesos && puedeEditarPesos && !cerrado ? (
                              <input
                                type="text"
                                defaultValue={comoObtenerDe(i.config)}
                                placeholder="Cómo obtener el reporte (menú, filtros…)"
                                aria-label={`Cómo obtener el reporte de ${i.nombre}`}
                                onBlur={(e) => void guardarComoObtenerDe(i, e.target.value)}
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-700 focus:border-primary focus:outline-none"
                              />
                            ) : comoObtenerDe(i.config) ? (
                              <p
                                className="text-[10px] leading-tight text-slate-400"
                                title="Cómo obtener este reporte (lo cargó el Líder en «Pesos y objetivos»)"
                              >
                                <b className="font-semibold text-slate-500">Cómo obtenerlo:</b>{' '}
                                {comoObtenerDe(i.config)}
                              </p>
                            ) : null}
                            {imp ? (
                              <p
                                className="text-[11px] leading-tight text-slate-500"
                                title={`Importado el ${fechaCorta(imp.creado)} · ${imp.nombre}`}
                              >
                                {imp.tipo === 'saldos' ? (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.rezagados}</b> de{' '}
                                    {imp.r.conFecha} registros no cumplen
                                    {imp.r.sinFecha > 0 ? ` · ${imp.r.sinFecha} sin fecha` : ''} ·{' '}
                                    {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'devoluciones' ? (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.vencidas}</b> de{' '}
                                    {imp.r.devoluciones} devoluciones pasan de 25 días · {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'rotacion' ? (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.vencidos}</b> de{' '}
                                    {imp.r.conStock} con stock fuera de tope · {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'cronograma' ? (
                                  <>
                                    <b className="font-bold text-slate-700">
                                      {imp.r.combinaciones - imp.r.cumplen}
                                    </b>{' '}
                                    de {imp.r.combinaciones} combinaciones no cumplen ·{' '}
                                    {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'th' ? (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.cumplen}</b> de{' '}
                                    {imp.r.total} cumplen · {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'rentabilidad' ? (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.cumplen}</b> de{' '}
                                    {imp.r.departamentos} departamentos en su banda · {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'objetivos' ? (
                                  <>
                                    Crecimiento <b className="font-bold text-slate-700">{imp.r.crecimiento.cumplen}</b>/
                                    {imp.r.crecimiento.evaluados} · Metas{' '}
                                    <b className="font-bold text-slate-700">{imp.r.metas.cumplen}</b>/
                                    {imp.r.metas.evaluados} · {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'frecuencia' ? (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.cumplen}</b> de{' '}
                                    {imp.r.evaluados} pares con 4 despachos · {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'oc' ? (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.incumplidas.length}</b> de{' '}
                                    {imp.r.oc} órdenes incumplen · {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'metas' ? (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.cumplen}</b> de{' '}
                                    {imp.r.sucursales} tiendas cumplen · {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'comparativa' ? (
                                  <>
                                    <b className="font-bold text-slate-700">
                                      {imp.r.porcentaje?.toLocaleString('es-VE', { maximumFractionDigits: 2 }) ?? '—'}
                                      %
                                    </b>{' '}
                                    promedio de {imp.r.departamentos} departamentos · {imp.r.mes} ·{' '}
                                    {fechaCorta(imp.creado)}
                                  </>
                                ) : imp.tipo === 'carnes' ? (
                                  <>
                                    <b className="font-bold text-slate-700">
                                      {imp.r.porcentaje ?? '—'}%
                                    </b>{' '}
                                    promedio de {imp.r.sucursales.length} sucursales ·{' '}
                                    {imp.r.segmentos.length} segmentos ({imp.r.totalPtos} puntos) ·{' '}
                                    {fechaCorta(imp.creado)}
                                  </>
                                ) : (
                                  <>
                                    <b className="font-bold text-slate-700">{imp.r.faltas}</b> de{' '}
                                    {imp.r.transferencias ?? imp.r.filas} transferencias abiertas ·{' '}
                                    {fechaCorta(imp.creado)}
                                  </>
                                )}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <Badge
                            color={
                              i.clave === 'delivery_red' || i.clave === 'metas_ventas'
                                ? 3
                                : i.fuente === 'EVALUACION'
                                  ? 5
                                  : i.fuente === 'MANUAL'
                                    ? 0
                                    : 3
                            }
                          >
                            {i.clave === 'delivery_red'
                              ? 'Del cierre de Mercadeo'
                              : i.clave === 'metas_ventas'
                                ? 'Del cierre de Compras'
                                : i.fuente === 'EVALUACION'
                                  ? 'Evaluación'
                                  : i.fuente === 'MANUAL'
                                    ? 'Declarado a mano'
                                    : i.fuente === 'API'
                                      ? 'Consulta a API'
                                      : 'Importación CSV'}
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {editandoPesos && puedeEditarPesos && !cerrado ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={0.5}
                            defaultValue={i.peso}
                            aria-label={`Peso de ${i.nombre}`}
                            onBlur={(e) => void guardarPeso(i, 'peso', e.target.value)}
                            className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-bold tabular-nums focus:border-primary focus:outline-none"
                          />
                        ) : (
                          <span className="font-bold text-slate-700">{pesoFila}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {editandoPesos && puedeEditarPesos && !cerrado ? (
                          <span className="flex flex-col items-end gap-1">
                            <input
                              type="number"
                              min={0.5}
                              max={100}
                              step={0.5}
                              defaultValue={i.objetivo}
                              aria-label={`Objetivo de ${i.nombre}`}
                              onBlur={(e) => void guardarPeso(i, 'objetivo', e.target.value)}
                              className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-bold tabular-nums focus:border-primary focus:outline-none"
                            />
                            {/* LA BANDA: sólo los puntos declarados a mano
                                (Rentabilidad). Los dos extremos juntos; uno
                                vacío = sin banda, manda el objetivo. */}
                            {i.fuente === 'MANUAL' ? (
                              <span className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step={0.5}
                                  defaultValue={i.banda_min ?? ''}
                                  placeholder="mín"
                                  aria-label={`Banda mínima de ${i.nombre}`}
                                  onBlur={(e) => void guardarPeso(i, 'banda_min', e.target.value)}
                                  className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right text-[11px] font-bold tabular-nums focus:border-primary focus:outline-none"
                                />
                                <span className="text-slate-400">–</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step={0.5}
                                  defaultValue={i.banda_max ?? ''}
                                  placeholder="máx"
                                  aria-label={`Banda máxima de ${i.nombre}`}
                                  onBlur={(e) => void guardarPeso(i, 'banda_max', e.target.value)}
                                  className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right text-[11px] font-bold tabular-nums focus:border-primary focus:outline-none"
                                />
                              </span>
                            ) : null}
                            {/* LA TOLERANCIA: Rotación y Ausentismo miden
                                un umbral POR SUCURSAL (por debajo de X %),
                                no el objetivo del punto. Vacía = la de la
                                semilla (5 % y 2 %). Evaluación en sucursal
                                la lleva también: es el mínimo desde el que
                                prorratea en la cara «Por sucursal» (sin
                                cargar, no hay mínimo). */}
                            {toleranciaEditable ? (
                              <span className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step={0.5}
                                  defaultValue={tolerancia ?? ''}
                                  placeholder="tol"
                                  aria-label={`Tolerancia de ${i.nombre}`}
                                  onBlur={(e) => void guardarTolerancia(i, e.target.value)}
                                  className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right text-[11px] font-bold tabular-nums focus:border-primary focus:outline-none"
                                />
                                <span className="whitespace-nowrap text-[11px] text-slate-400">
                                  % tolerancia
                                </span>
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="flex flex-col items-end">
                            <span
                              className="text-slate-600"
                              title={
                                conBanda
                                  ? 'Aprueba si el % declarado cae dentro de la banda.'
                                  : i.clave === CLAVE_JUEGA_GANA
                                    ? 'Un concurso por cada día del mes: 100 % sólo si hay tantos concursos como días.'
                                    : i.crecimiento_min !== null
                                      ? 'Crecimiento mínimo mensual: el % declarado es el crecimiento contra esta meta.'
                                      : '% mínimo para aprobar.'
                              }
                            >
                              {/* EN LOS PUNTOS DE CRECIMIENTO manda
                                  `crecimiento_min`, no `objetivo`: el % que se
                                  declara ya viene escalado contra esa meta, así
                                  que el objetivo es llegar al 100 %. JUEGA Y
                                  GANA es la excepción: su meta son los días del
                                  mes, que el sistema calcula solo. */}
                              {sinObjetivo(i)
                                ? i.proporcional
                                  ? 'Prorrateado'
                                  : 'Peso entero'
                                : conBanda
                                  ? `${i.banda_min}–${i.banda_max}%`
                                  : i.clave === CLAVE_JUEGA_GANA
                                    ? '1 concurso/día'
                                    : i.crecimiento_min !== null
                                      ? i.crecimiento_min > 0
                                        ? `+${i.crecimiento_min} % crec.`
                                        : 'Que no baje'
                                      : `${i.objetivo}%`}
                            </span>
                            {toleranciaEditable && tolerancia !== null ? (
                              <span
                                className="text-[11px] text-slate-400"
                                title={
                                  i.clave === 'evaluacion_sucursal'
                                    ? 'Mínimo desde el que prorratea sus puntos en la cara «Por sucursal».'
                                    : 'Tolerancia: todas las sucursales por debajo de este %.'
                                }
                              >
                                tol {tolerancia}%
                              </span>
                            ) : null}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {!modificando &&
                        (esAutomatico(i) ||
                          importable ||
                          esApi ||
                          esFormulario ||
                          saleDeFuenteExterna ||
                          esDesgloseManual(i.clave)) ? (
                          // SIN campo que tipear: el valor sale del promedio
                          // del período (automático), del resultado de la
                          // importación (CSV/Excel), de la consulta a la API,
                          // del FORMULARIO del punto, de SU FUENTE externa o
                          // —Reporte de monitores— del PROMEDIO de su lista
                          // por sucursal: es el que lee la nota y el que se
                          // congela al cerrar. EN MODO MODIFICAR esto se
                          // vuelve campo: se puede pisar a mano, con el
                          // comentario que lo justifica.
                          <span
                            className={cn(
                              'text-xs font-bold tabular-nums',
                              crudo ? 'text-slate-800' : 'text-slate-400'
                            )}
                            title={
                              esAutomatico(i)
                                ? detalleAutomatico(i)
                                : saleDeFuenteExterna
                                  ? `${
                                      i.clave === 'metas_ventas' && detalleMetas
                                        ? detalleMetas
                                        : FUENTES_EXTERNAS[i.clave]
                                    } — no se edita a mano.`
                                : esApi
                                  ? 'Se declara sólo al consultar la API: no se edita a mano.'
                                  : esFormulario
                                    ? 'Se declara con el formulario del punto: no se edita a mano.'
                                    : esDesgloseManual(i.clave)
                                      ? 'Se declara con el promedio de la lista por sucursal: no se edita a mano.'
                                      : 'Se declara sólo con la importación del CSV: no se edita a mano.'
                            }
                          >
                            {crudo || '—'}
                          </span>
                        ) : enGrupo ? (
                          // La fila de GRUPO es el PROMEDIO de sus miembros:
                          // no se teclea (se teclea en cada uno, con su
                          // formulario), así que acá no hay campo — con uno
                          // el número volvería al promedio apenas se tipea.
                          <span className="font-bold tabular-nums text-slate-800">{crudo || '—'}</span>
                        ) : cerrado && !modificando ? (
                          <span className="font-bold tabular-nums text-slate-800">{crudo || '—'}</span>
                        ) : (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={0.5}
                            inputMode="decimal"
                            value={crudo}
                            placeholder="—"
                            aria-label={`Porcentaje declarado de ${i.nombre}`}
                            onChange={(e) => {
                              const texto = e.target.value
                              setValores((v) => ({ ...v, [i.id]: texto }))
                            }}
                            onBlur={(e) => {
                              // En modo MODIFICAR el % vive sólo en MEMORIA:
                              // se manda de una con el comentario, porque el
                              // trigger no deja escribir en un cerrado.
                              if (!modificando) void declarar(i, e.target.value)
                            }}
                            disabled={!puedeCerrar}
                            className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-bold tabular-nums focus:border-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                          />
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {sinDeclarar ? (
                          <Badge color={0}>Sin declarar</Badge>
                        ) : aporteFila !== null ? (
                          <span
                            className={cn(
                              'text-xs font-bold tabular-nums',
                              aporteFila > 0 ? 'text-emerald-600' : 'text-red-600'
                            )}
                            title="Puntos que aporta al peso del KPI (prorrateado: no tiene meta que juzgar)."
                          >
                            {aporteFila}
                          </span>
                        ) : aprobado ? (
                          <Badge color={2}>Aprobado</Badge>
                        ) : (
                          <Badge color={4}>No aprueba</Badge>
                        )}
                      </td>
                    </tr>,
                    desplegada ? (
                      <tr key={`${i.id}-sucursales`} className="border-t border-slate-100 bg-slate-50">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="rounded-xl border border-slate-200 bg-white p-3">
                            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                              Detalle · {etiquetaPeriodo(periodo)}
                            </p>
                            {sucursalesDelPeriodo.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                Sin evaluaciones con datos del ítem en el período.
                              </p>
                            ) : esPorEvaluacion ? (
                              /* EL DETALLE POR EVALUACIÓN: sólo lo que pide
                                 «Gestión operativa» —sucursal, fecha,
                                 puntaje final y resultado—. Una fila por
                                 evaluación, no por sucursal: dos
                                 evaluaciones de la misma tienda son dos
                                 renglones (con su fecha cada una). */
                              <div className="-mx-1 overflow-x-auto px-1">
                                <table className="w-full min-w-[520px] text-xs">
                                  <thead>
                                    <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                      <th className="py-1 pr-4">Sucursal</th>
                                      <th className="py-1 pr-4">Fecha de evaluación</th>
                                      <th className="py-1 pr-4 text-right">Puntaje final</th>
                                      <th className="py-1 text-right">Resultado</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    <tr className="border-b-2 border-slate-300">
                                      <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
                                      <td className="py-1.5 pr-4 text-slate-600">
                                        {evalsDelPeriodo.length}{' '}
                                        {evalsDelPeriodo.length === 1 ? 'evaluación' : 'evaluaciones'}
                                      </td>
                                      <td className="py-1.5 pr-4 text-right font-black tabular-nums text-slate-900">
                                        {prom?.promedio ?? '—'}%
                                      </td>
                                      <td className="py-1.5 text-right">
                                        {prom?.promedio == null ? (
                                          <Badge color={0}>Sin datos</Badge>
                                        ) : prom.promedio >= i.objetivo ? (
                                          <Badge color={2}>Aprueba</Badge>
                                        ) : (
                                          <Badge color={4}>No aprueba</Badge>
                                        )}
                                      </td>
                                    </tr>
                                    {evalsDelPeriodo.map((e, k) => {
                                      const aprueba = e.puntaje >= i.objetivo
                                      return (
                                        <tr key={`${e.sucursal}-${e.fecha}-${k}`} className="border-t border-slate-100">
                                          <td className="py-1.5 pr-4 font-semibold text-slate-700">{e.sucursal}</td>
                                          <td className="py-1.5 pr-4 tabular-nums text-slate-600">
                                            {fechaCorta(e.fecha)}
                                          </td>
                                          <td
                                            className={cn(
                                              'py-1.5 pr-4 text-right font-bold tabular-nums',
                                              aprueba ? 'text-emerald-600' : 'text-red-600'
                                            )}
                                          >
                                            {e.puntaje}%
                                          </td>
                                          <td className="py-1.5 text-right">
                                            <Badge color={aprueba ? 2 : 4}>
                                              {aprueba ? 'Aprueba' : 'No aprueba'}
                                            </Badge>
                                          </td>
                                        </tr>
                                      )
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            ) : (
                              <div className="-mx-1 overflow-x-auto px-1">
                                <table className="w-full min-w-[700px] text-xs">
                                  <thead>
                                    <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                      <th className="py-1 pr-4">Sucursal</th>
                                      <th className="py-1 pr-4 text-right">Evaluaciones con datos</th>
                                      {/* Las cuatro columnas de SKU son de CONCILIACIÓN: en
                                          un punto Cumple/No cumple no hay SKU que contar,
                                          y `tipo_item` es lo que lo dice. Un punto a nivel
                                          de MÓDULO tampoco: sus columnas son los ÍTEMS del
                                          módulo, con el % de cada uno. */}
                                      {esConciliacion ? (
                                        <>
                                          <th className="py-1 pr-4 text-right">SKU escaneados</th>
                                          <th className="py-1 pr-4 text-right">Conciliados</th>
                                          <th className="py-1 pr-4 text-right">Sobrantes</th>
                                          <th className="py-1 pr-4 text-right">Faltantes</th>
                                        </>
                                      ) : null}
                                      {esPorItem
                                        ? columnasModulo.map((c) => (
                                            <th key={c} className="py-1 pr-4 text-right" title={c}>
                                              {c}
                                            </th>
                                          ))
                                        : null}
                                      <th className="py-1 pr-4 text-right">
                                        {esConciliacion ? 'Conciliación' : esPorItem ? 'Módulo' : '% que cumple'}
                                      </th>
                                      <th className="py-1 text-right">Resultado</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {/* EL TOTAL DEL PERÍODO, primero y con el
                                        MISMO número que muestra el punto: es el
                                        PROMEDIO SIMPLE de la lista de abajo
                                        —cada sucursal pesa lo mismo, aunque
                                        tenga una evaluación o cinco—, que es lo
                                        que pide el cierre. Los SKU, en cambio,
                                        son la SUMA de las tiendas. */}
                                    <tr className="border-b-2 border-slate-300">
                                      <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
                                      <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                        {prom?.evaluaciones ?? 0}
                                      </td>
                                      {esConciliacion ? (
                                        <>
                                          {celdaSku(prom?.sku?.escaneados)}
                                          {celdaSku(prom?.sku?.conciliados)}
                                          {celdaSku(prom?.sku?.sobrantes)}
                                          {celdaSku(prom?.sku?.faltantes)}
                                        </>
                                      ) : null}
                                      {esPorItem
                                        ? columnasModulo.map((c) => (
                                            <Fragment key={c}>{celdaModulo(prom?.por_item?.[c])}</Fragment>
                                          ))
                                        : null}
                                      <td className="py-1.5 pr-4 text-right font-black tabular-nums text-slate-900">
                                        {prom?.promedio ?? '—'}%
                                      </td>
                                      <td className="py-1.5 text-right">
                                        {prom?.promedio == null ? (
                                          <Badge color={0}>Sin datos</Badge>
                                        ) : prom.promedio >= i.objetivo ? (
                                          <Badge color={2}>Aprueba</Badge>
                                        ) : (
                                          <Badge color={4}>No aprueba</Badge>
                                        )}
                                      </td>
                                    </tr>
                                    {sucursalesDelPeriodo.map((s) => {
                                      const pct = s.promedio
                                      const apruebaDeLaSucursal = pct !== null && pct >= i.objetivo
                                      return (
                                        <tr key={s.id ?? s.sucursal} className="border-t border-slate-100">
                                          <td className="py-1.5 pr-4 font-semibold text-slate-700">{s.sucursal}</td>
                                          <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                            {s.evaluaciones}
                                          </td>
                                          {esConciliacion ? (
                                            <>
                                              {celdaSku(s.sku?.escaneados)}
                                              {celdaSku(s.sku?.conciliados)}
                                              {celdaSku(s.sku?.sobrantes)}
                                              {celdaSku(s.sku?.faltantes)}
                                            </>
                                          ) : null}
                                          {esPorItem
                                            ? columnasModulo.map((c) => (
                                                <Fragment key={c}>{celdaModulo(s.por_item?.[c])}</Fragment>
                                              ))
                                            : null}
                                          <td
                                            className={cn(
                                              'py-1.5 pr-4 text-right font-bold tabular-nums',
                                              pct === null
                                                ? 'text-slate-400'
                                                : apruebaDeLaSucursal
                                                  ? 'text-emerald-600'
                                                  : 'text-red-600'
                                            )}
                                          >
                                            {pct === null ? '—' : `${pct}%`}
                                          </td>
                                          <td className="py-1.5 text-right">
                                            {pct === null ? (
                                              <Badge color={0}>Sin datos</Badge>
                                            ) : apruebaDeLaSucursal ? (
                                              <Badge color={2}>Aprueba</Badge>
                                            ) : (
                                              <Badge color={4}>No aprueba</Badge>
                                            )}
                                          </td>
                                        </tr>
                                      )
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                            {esPorEvaluacion ? (
                              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                                Cada fila es una <b>evaluación</b> con su fecha y el{' '}
                                <b>puntaje final</b> que sacó el punto en ella —el que se compara
                                contra el objetivo de {i.objetivo} %. El <b>Total del período</b> es
                                el promedio por <b>sucursal</b>: cada tienda pesa lo mismo, aunque
                                tenga dos evaluaciones (cuenta una sola vez).
                              </p>
                            ) : (
                            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                              El total es el <b>promedio simple</b> de esta lista: cada sucursal pesa lo
                              mismo, aunque tenga una evaluación o cinco. Las evaluaciones{' '}
                              <b>sin información</b> del ítem —en blanco o marcadas «No aplica»— no entran:
                              si una tienda tiene dos evaluaciones y sólo una tiene datos, cuenta{' '}
                              <b>una</b>.
                            </p>
                            )}
                            {esPorEvaluacion ? null : esModulo ? (
                              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                                Cada columna es un <b>ítem del módulo</b>: el % que sacó en la
                                evaluación de esa unidad. Los ítems sin datos en el período (p. ej.
                                un «No aplica») no abren columna. La columna <b>Módulo</b> es el
                                puntaje del punto —nunca sale de estas columnas—:{' '}
                                {prom?.tipoItem === 'MODULOS'
                                  ? 'el promedio de los puntajes de los módulos de la lista.'
                                  : 'el promedio guardado en la evaluación.'}
                              </p>
                            ) : esConciliacion ? (
                              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                                Los SKU se <b>suman</b> entre tiendas (no se promedian). Conciliados +
                                sobrantes + faltantes puede dar menos que los escaneados: quedan los{' '}
                                <b>sin datos</b> (sin número cargado) y los <b>No Match</b> (sin
                                hablador), que no se pueden comparar.
                              </p>
                            ) : (
                              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                                Este punto no se declara: cuenta las <b>evaluaciones con datos</b> donde
                                el ítem <b>cumple</b> y promedia por sucursal —cada tienda pesa lo mismo—.
                              </p>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : null,
                    /* EL DESGLOSE del CSV importado: el mismo modelo del
                       detalle de arriba — el total primero y después cada
                       localización/sucursal con su resultado. Cada punto
                       tiene SU tabla. */
                    desplegadoImportacion && imp ? (
                      <tr key={`${i.id}-detalle`} className="border-t border-slate-100 bg-slate-50">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="rounded-xl border border-slate-200 bg-white p-3">
                            {imp.tipo === 'rentabilidad' ||
                            imp.tipo === 'objetivos' ||
                            imp.tipo === 'frecuencia' ||
                            imp.tipo === 'oc' ||
                            imp.tipo === 'metas' ||
                            imp.tipo === 'comparativa' ? null : (
                              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                {imp.tipo === 'saldos' || imp.tipo === 'rotacion'
                                  ? `Desglose por localización · ${fechaCorta(imp.creado)}`
                                  : imp.tipo === 'cronograma'
                                    ? `Desglose por sucursal y semana · ${fechaCorta(imp.creado)}`
                                    : `Desglose por sucursal · ${fechaCorta(imp.creado)}`}
                              </p>
                            )}
                            {imp.tipo === 'rentabilidad' ? (
                              <DetalleRentabilidad
                                r={imp.r}
                                creado={fechaCorta(imp.creado)}
                                editable={puedeEditarPesos && !cerrado}
                                onBanda={(dep, campo, texto) => void guardarBanda(i, dep, campo, texto)}
                              />
                            ) : imp.tipo === 'objetivos' ? (
                              <DetalleObjetivos
                                r={imp.r}
                                editable={puedeEditarPesos && !cerrado}
                                onPonderacion={(crecimiento, metas) =>
                                  void guardarPonderacion(i, { crecimiento, metas })
                                }
                              />
                            ) : imp.tipo === 'frecuencia' ? (
                              <DetalleFrecuencia r={imp.r} creado={fechaCorta(imp.creado)} />
                            ) : imp.tipo === 'oc' ? (
                              <DetalleOc
                                r={imp.r}
                                creado={fechaCorta(imp.creado)}
                                regla={i.clave === 'oc_abiertas' ? 'abiertas' : 'no_programadas'}
                              />
                            ) : imp.tipo === 'metas' ? (
                              <DetalleMetasPorTienda r={imp.r} creado={fechaCorta(imp.creado)} />
                            ) : imp.tipo === 'comparativa' ? (
                              <DetalleComparativa r={imp.r} creado={fechaCorta(imp.creado)} />
                            ) : imp.tipo === 'carnes' ? (
                              <DetalleCarnes r={imp.r} creado={fechaCorta(imp.creado)} />
                            ) : imp.tipo === 'saldos' ? (
                              <>
                            <div className="-mx-1 overflow-x-auto px-1">
                              <table className="w-full min-w-[640px] text-xs">
                                <thead>
                                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                    <th className="py-1 pr-4">Localización</th>
                                    <th className="py-1 pr-4 text-right">SKU en negativo</th>
                                    <th className="py-1 pr-4 text-right">Unidades en negativo</th>
                                    <th className="py-1 pr-4 text-right">Con fecha</th>
                                    <th className="py-1 pr-4 text-right">No cumplen</th>
                                    <th className="py-1 pr-4 text-right">Sin fecha</th>
                                    <th className="py-1 text-right">Resultado</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {/* EL TOTAL: los MISMOS números que muestra
                                      la línea de la fila (rezagados, con
                                      fecha, sin fecha) y el % declarado. */}
                                  <tr className="border-b-2 border-slate-300">
                                    <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
                                    <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                      {imp.r.negativos}
                                    </td>
                                    <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                      {nUnidades(totalUnidades)}
                                    </td>
                                    <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                      {imp.r.conFecha}
                                    </td>
                                    <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                      {imp.r.rezagados}
                                    </td>
                                    <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                      {imp.r.sinFecha}
                                    </td>
                                    <td className="py-1.5 text-right">
                                      {imp.r.porcentaje === null ? (
                                        <Badge color={0}>Sin datos</Badge>
                                      ) : imp.r.porcentaje >= i.objetivo ? (
                                        <Badge color={2}>Aprueba</Badge>
                                      ) : (
                                        <Badge color={4}>No aprueba</Badge>
                                      )}
                                    </td>
                                  </tr>
                                  {imp.r.localizaciones.map((l) => {
                                    const sinDatos = l.conFecha === 0
                                    const apruebaLocal = !sinDatos && l.rezagados === 0
                                    return (
                                      <tr key={l.localizacion} className="border-t border-slate-100">
                                        <td className="py-1.5 pr-4 font-semibold text-slate-700">
                                          {l.localizacion}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                          {l.skus}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                          {nUnidades(l.unidades)}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                          {l.conFecha}
                                        </td>
                                        <td
                                          className={cn(
                                            'py-1.5 pr-4 text-right font-bold tabular-nums',
                                            l.rezagados === 0 ? 'text-emerald-600' : 'text-red-600'
                                          )}
                                        >
                                          {l.rezagados}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                          {l.sinFecha}
                                        </td>
                                        <td className="py-1.5 text-right">
                                          {sinDatos ? (
                                            <Badge color={0}>Sin datos</Badge>
                                          ) : apruebaLocal ? (
                                            <Badge color={2}>Aprueba</Badge>
                                          ) : (
                                            <Badge color={4}>No aprueba</Badge>
                                          )}
                                        </td>
                                      </tr>
                                    )
                                  })}
                                </tbody>
                              </table>
                            </div>
                            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                              <b>No cumplen</b> son los negativos con la última recepción de hace{' '}
                              <b>más de 3 días</b>; los <b>sin fecha</b> quedan fuera del cálculo. El punto
                              es <b>binario</b>: 100 % sólo si en el total no hay ninguno que no cumpla.
                              Las localizaciones van de la que más unidades debe a la que menos.
                            </p>
                              </>
                            ) : imp.tipo === 'devoluciones' ? (
                              <>
                                <div className="-mx-1 overflow-x-auto px-1">
                                  <table className="w-full min-w-[640px] text-xs">
                                    <thead>
                                      <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                        {/* COMPRAS agrupa por DEPARTAMENTO, no
                                            por sucursal: el nombre de la columna
                                            dice lo que hay. */}
                                        <th className="py-1 pr-4">
                                          {i.clave === 'devoluciones_centro_depto' ? 'Departamento' : 'Sucursal'}
                                        </th>
                                        <th className="py-1 pr-4 text-right">Devoluciones</th>
                                        <th className="py-1 pr-4 text-right">Unidades devueltas</th>
                                        <th className="py-1 pr-4 text-right">Más de 25 días</th>
                                        <th className="py-1 pr-4 text-right">A tiempo</th>
                                        <th className="py-1 text-right">Resultado</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {/* EL TOTAL: los MISMOS números que
                                          muestra la línea de la fila. */}
                                      <tr className="border-b-2 border-slate-300">
                                        <td className="py-1.5 pr-4 font-black text-slate-900">
                                          Total del período
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.devoluciones}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {nUnidades(imp.r.unidades)}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.vencidas}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-black tabular-nums text-slate-900">
                                          {imp.r.devoluciones === 0
                                            ? '—'
                                            : `${Math.round((imp.r.aTiempo / imp.r.devoluciones) * 10000) / 100}%`}
                                        </td>
                                        <td className="py-1.5 text-right">
                                          {imp.r.porcentaje === null ? (
                                            <Badge color={0}>Sin datos</Badge>
                                          ) : imp.r.porcentaje >= i.objetivo ? (
                                            <Badge color={2}>Aprueba</Badge>
                                          ) : (
                                            <Badge color={4}>No aprueba</Badge>
                                          )}
                                        </td>
                                      </tr>
                                      {imp.r.sucursales.map((s) => (
                                        <tr key={s.sucursal} className="border-t border-slate-100">
                                          <td className="py-1.5 pr-4 font-semibold text-slate-700">
                                            {s.sucursal}
                                          </td>
                                          <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                            {s.devoluciones}
                                          </td>
                                          <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                            {nUnidades(s.unidades)}
                                          </td>
                                          <td
                                            className={cn(
                                              'py-1.5 pr-4 text-right font-bold tabular-nums',
                                              s.vencidas === 0 ? 'text-emerald-600' : 'text-red-600'
                                            )}
                                          >
                                            {s.vencidas}
                                          </td>
                                          <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-700">
                                            {s.pctATiempo === null ? '—' : `${s.pctATiempo}%`}
                                          </td>
                                          <td className="py-1.5 text-right">
                                            {s.vencidas === 0 && s.devoluciones > 0 ? (
                                              <Badge color={2}>Aprueba</Badge>
                                            ) : s.devoluciones === 0 ? (
                                              <Badge color={0}>Sin datos</Badge>
                                            ) : (
                                              <Badge color={4}>No aprueba</Badge>
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                                  Una <b>devolución</b> es un N° con sus renglones —les mide la edad la fecha
                                  más vieja del documento—. <b>Más de 25 días</b> se cuenta hasta el{' '}
                                  <b>último día del período</b>. El punto es <b>binario</b>: 100 % sólo si en
                                  el total no hay ninguna vencida. Las{' '}
                                  {i.clave === 'devoluciones_centro_depto' ? 'departamentos' : 'sucursales'} van
                                  de la que más vencidas tiene a la que menos.
                                </p>
                              </>
                            ) : imp.tipo === 'rotacion' ? (
                              <>
                                <div className="-mx-1 overflow-x-auto px-1">
                                  <table className="w-full min-w-[640px] text-xs">
                                    <thead>
                                      <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                        <th className="py-1 pr-4">Localización</th>
                                        <th className="py-1 pr-4 text-right">Con stock</th>
                                        <th className="py-1 pr-4 text-right">Con fecha</th>
                                        <th className="py-1 pr-4 text-right">Fuera de tope</th>
                                        <th className="py-1 pr-4 text-right">Sin fecha</th>
                                        <th className="py-1 text-right">Resultado</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {/* EL TOTAL: los MISMOS números que muestra
                                          la línea de la fila. */}
                                      <tr className="border-b-2 border-slate-300">
                                        <td className="py-1.5 pr-4 font-black text-slate-900">
                                          Total del período
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.conStock}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.conFecha}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.vencidos}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.sinFecha}
                                        </td>
                                        <td className="py-1.5 text-right">
                                          {imp.r.porcentaje === null ? (
                                            <Badge color={0}>Sin datos</Badge>
                                          ) : imp.r.porcentaje >= i.objetivo ? (
                                            <Badge color={2}>Aprueba</Badge>
                                          ) : (
                                            <Badge color={4}>No aprueba</Badge>
                                          )}
                                        </td>
                                      </tr>
                                      {imp.r.localizaciones.map((l) => (
                                        <tr key={l.localizacion} className="border-t border-slate-100">
                                          <td className="py-1.5 pr-4 font-semibold text-slate-700">
                                            {l.localizacion}
                                          </td>
                                          <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                            {l.conStock}
                                          </td>
                                          <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                            {l.conFecha}
                                          </td>
                                          <td
                                            className={cn(
                                              'py-1.5 pr-4 text-right font-bold tabular-nums',
                                              l.vencidos === 0 ? 'text-emerald-600' : 'text-red-600'
                                            )}
                                          >
                                            {l.vencidos}
                                          </td>
                                          <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                            {l.sinFecha}
                                          </td>
                                          <td className="py-1.5 text-right">
                                            {l.conFecha === 0 ? (
                                              <Badge color={0}>Sin datos</Badge>
                                            ) : l.vencidos === 0 ? (
                                              <Badge color={2}>Aprueba</Badge>
                                            ) : (
                                              <Badge color={4}>No aprueba</Badge>
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                                  {i.clave === 'rotacion_centro' ? (
                                    <>
                                      Sólo se miran los renglones con <b>Cantidad en Mano &gt; 0</b>: sin
                                      stock no hay rotación que medir. Su <b>Últ. Cant. Recibida</b> —la
                                      fecha de la última recepción— no puede pasarse de{' '}
                                      <b>14 días</b> hasta el <b>último día del período</b>. Las que{' '}
                                      <b>no traen fecha</b> también cuentan: la migración no les cargó la
                                      recepción y el stock está desde antes del <b>08/12/2025</b>, así
                                      que no se puede probar que esté al día — van aparte en la columna
                                      «Sin fecha». Se miden <b>sólo las localizaciones de Centro de
                                      Distribución</b> y quedan <b>fuera IMPORTADOS, SERVICIOS GENERALES
                                      y MERCADEO</b>: sus renglones ni se cuentan ni se juzgan. El punto
                                      es <b>binario</b>: 100 % sólo si ninguno se pasa. Las
                                      localizaciones van de la que más stock fuera de tope tiene a la
                                      que menos.
                                    </>
                                  ) : (
                                    <>
                                      Sólo se miran los renglones con <b>Cantidad en Mano &gt; 0</b>:
                                      sin stock no hay rotación que medir. Su <b>Últ. Cant. Recibida</b>
                                      —la fecha de la última recepción— no puede pasarse del{' '}
                                      <b>tope de su localización</b> hasta el <b>último día del
                                      período</b>: <b>30 días</b> en las sucursales y <b>90 en el Centro
                                      de Distribución</b> (es almacén, no góndola). Las que{' '}
                                      <b>no traen fecha</b> también cuentan: la migración no les cargó
                                      la recepción y el stock está desde antes del <b>08/12/2025</b>,
                                      así que no se puede probar que esté al día — van aparte en la
                                      columna «Sin fecha». El punto es <b>binario</b>: 100 % sólo si
                                      ninguno se pasa. Las localizaciones van de la que más stock
                                      fuera de tope tiene a la que menos.
                                    </>
                                  )}
                                </p>
                              </>
                            ) : imp.tipo === 'transferencias' ? (
                              <>
                                <div className="-mx-1 overflow-x-auto px-1">
                                  <table className="w-full min-w-[560px] text-xs">
                                    <thead>
                                      <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                        <th className="py-1 pr-4">Sucursal origen</th>
                                        <th className="py-1 pr-4 text-right">Transferencias</th>
                                        <th className="py-1 pr-4 text-right">Sin fecha de recepción</th>
                                        <th className="py-1 pr-4 text-right">Con fecha</th>
                                        <th className="py-1 text-right">Resultado</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {/* EL TOTAL: los MISMOS números que
                                          muestra la línea de la fila. */}
                                      <tr className="border-b-2 border-slate-300">
                                        <td className="py-1.5 pr-4 font-black text-slate-900">
                                          Total del período
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.transferencias ?? imp.r.filas}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.faltas}
                                        </td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.recibidas}
                                        </td>
                                        <td className="py-1.5 text-right">
                                          {imp.r.porcentaje === null ? (
                                            <Badge color={0}>Sin datos</Badge>
                                          ) : imp.r.porcentaje >= i.objetivo ? (
                                            <Badge color={2}>Aprueba</Badge>
                                          ) : (
                                            <Badge color={4}>No aprueba</Badge>
                                          )}
                                        </td>
                                      </tr>
                                      {imp.r.sucursales.map((s) => (
                                        <tr key={s.sucursal} className="border-t border-slate-100">
                                          <td className="py-1.5 pr-4 font-semibold text-slate-700">
                                            {s.sucursal}
                                          </td>
                                          <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                            {s.transferencias ?? s.filas}
                                          </td>
                                          <td
                                            className={cn(
                                              'py-1.5 pr-4 text-right font-bold tabular-nums',
                                              s.faltas === 0 ? 'text-emerald-600' : 'text-red-600'
                                            )}
                                          >
                                            {s.faltas}
                                          </td>
                                          <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                            {s.recibidas}
                                          </td>
                                          <td className="py-1.5 text-right">
                                            {s.faltas === 0 ? (
                                              <Badge color={2}>Aprueba</Badge>
                                            ) : (
                                              <Badge color={4}>No aprueba</Badge>
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                                  Una <b>transferencia</b> es un «N° Transferencia»: los renglones que
                                  comparten número son la <b>misma</b> transferencia (uno por artículo) y
                                  se cuentan <b>una sola vez</b>. Está <b>recibida</b> si algún renglón trae{' '}
                                  <b>Fecha Recepción</b>; si ningún renglón la trae, está <b>abierta</b> y
                                  es una <b>falta</b>. El punto es <b>binario</b>: 100 % sólo si no hay
                                  ninguna abierta. Las sucursales van de la que más faltas tiene a la que
                                  menos.
                                </p>
                              </>
                            ) : imp.tipo === 'th' ? (
                              /* Los puntos de Talento Humano: una fila por
                                 sucursal, área o permiso, con el valor que
                                 se miró y si pasó la regla. */
                              <>
                                <div className="-mx-1 overflow-x-auto px-1">
                                  <table className="w-full min-w-[560px] text-xs">
                                    <thead>
                                      <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                        <th className="py-1 pr-4">{imp.r.filas[0]?.nombre?.includes('·') ? 'Permiso' : 'Sucursal / área'}</th>
                                        <th className="py-1 pr-4 text-right">Valor</th>
                                        <th className="py-1 text-right">Resultado</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      <tr className="border-b-2 border-slate-300">
                                        <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
                                        <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                                          {imp.r.cumplen} de {imp.r.total}
                                        </td>
                                        <td className="py-1.5 text-right">
                                          {imp.r.porcentaje === null ? (
                                            <Badge color={0}>Sin datos</Badge>
                                          ) : imp.r.porcentaje >= i.objetivo ? (
                                            <Badge color={2}>Aprueba</Badge>
                                          ) : (
                                            <Badge color={4}>No aprueba</Badge>
                                          )}
                                        </td>
                                      </tr>
                                      {/* TODAS LAS FILAS: logrados y no
                                          logrados — el usuario necesita
                                          ver ambos; el badge por renglón
                                          dice quién pasa y quién no, y el
                                          total de arriba da el porqué. */}
                                      {imp.r.filas.length === 0 ? (
                                        <tr>
                                          <td colSpan={3} className="py-3 text-center text-xs font-semibold text-slate-500">
                                            Sin filas con datos en {etiquetaPeriodo(periodo)}.
                                          </td>
                                        </tr>
                                      ) : (
                                        imp.r.filas.map((f, idx) => (
                                          <tr key={`${f.nombre}-${idx}`} className="border-t border-slate-100">
                                            <td className="py-1.5 pr-4 font-semibold text-slate-700">{f.nombre}</td>
                                            <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                              {f.valor === null ? '—' : `${f.valor}%`}
                                            </td>
                                            <td className="py-1.5 text-right">
                                              {f.ok ? (
                                                <Badge color={2}>Cumple</Badge>
                                              ) : (
                                                <Badge color={4}>No cumple</Badge>
                                              )}
                                            </td>
                                          </tr>
                                        ))
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                                  {imp.r.resumen}{' '}
                                  {i.clave === 'delivery' || i.clave === 'delivery_red' ? (
                                    <>
                                      El punto es <b>promediado</b>: una sucursal está OK cuando su{' '}
                                      <b>alcance</b> (entregado ÷ meta) llega al <b>100 %</b>, el % es{' '}
                                      <b>OK ÷ total</b> y el peso se paga <b>proporcional</b> —con 12
                                      de 15 sucursales OK (80 %) y un peso de 15, aporta 12 puntos—.
                                      La fila <b>TOTAL</b> del archivo no se cuenta.
                                    </>
                                  ) : (
                                    <>
                                      El punto es <b>binario</b>:{' '}
                                      {conToleranciaPermisos ? (
                                        <>
                                          aprueba con los permisos <b>vigentes</b> que fije el mínimo
                                          del objetivo o la banda —está en el resumen—, aunque alguna
                                          fila siga vencida.
                                        </>
                                      ) : (
                                        <>
                                          100 % sólo si la condición se cumple <b>entera</b>; una
                                          sola fila fuera de la regla lo deja en 0 %.
                                        </>
                                      )}
                                    </>
                                  )}{' '}
                                  La lista muestra <b>todas</b> las filas: las que cumplen y las que no.
                                </p>
                              </>
                            ) : imp.tipo === 'cronograma' ? (
                              /* Matriz SUCURSAL × SEMANA: cada celda es el
                                 par «pere/noPere» de esa semana, en rojo lo
                                 que no llega al mínimo de 2 y 2 — con 15
                                 tiendas × 4 semanas la matriz entra entera
                                 y las fallas se ven de un vistazo. */
                              <>
                                <div className="-mx-1 overflow-x-auto px-1">
                                  <table className="w-full min-w-[640px] text-xs">
                                    <thead>
                                      <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                        <th className="py-1 pr-4">Sucursal</th>
                                        {imp.r.semanas.map((s) => (
                                          <th
                                            key={s.desde}
                                            className="py-1 pr-4 text-right"
                                            title={`${fechaCorta(s.desde)} – ${fechaCorta(s.hasta)}`}
                                          >
                                            {fechaCorta(s.desde).slice(0, 5)}–{fechaCorta(s.hasta).slice(0, 5)}
                                          </th>
                                        ))}
                                        <th className="py-1 text-right">Resultado</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      <tr className="border-b-2 border-slate-300">
                                        <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
                                        <td
                                          colSpan={imp.r.semanas.length}
                                          className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900"
                                        >
                                          {imp.r.cumplen} de {imp.r.combinaciones} combinaciones ·{' '}
                                          {imp.r.despachos} despachos
                                        </td>
                                        <td className="py-1.5 text-right">
                                          {imp.r.porcentaje === null ? (
                                            <Badge color={0}>Sin datos</Badge>
                                          ) : imp.r.porcentaje >= i.objetivo ? (
                                            <Badge color={2}>Aprueba</Badge>
                                          ) : (
                                            <Badge color={4}>No aprueba</Badge>
                                          )}
                                        </td>
                                      </tr>
                                      {imp.r.detalle.map((d) => (
                                        <tr key={d.sucursal} className="border-t border-slate-100">
                                          <td className="py-1.5 pr-4 font-semibold text-slate-700">
                                            {d.sucursal}
                                          </td>
                                          {d.semanas.map((s, idx) => (
                                            <td
                                              key={idx}
                                              title={`${s.pere} despachos de perecederos · ${s.noPere} de no perecederos`}
                                              className={cn(
                                                'py-1.5 pr-4 text-right tabular-nums',
                                                s.ok ? 'text-slate-600' : 'font-bold text-red-600'
                                              )}
                                            >
                                              {s.pere}/{s.noPere}
                                            </td>
                                          ))}
                                          <td className="py-1.5 text-right">
                                            {d.ok ? (
                                              <Badge color={2}>Cumple</Badge>
                                            ) : (
                                              <Badge color={4}>No cumple</Badge>
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                                  Cada celda es <b>despachos de perecederos / no perecederos</b> de esa
                                  sucursal en esa semana: hacen falta <b>2 y 2</b>. Un despacho es un{' '}
                                  <b>N° Transferencia</b> distinto y una transferencia mixta cuenta en los
                                  dos; los departamentos IMPORTADOS, SERVICIOS GENERALES y MERCADEO no
                                  cuentan. El punto es <b>binario</b>: 100 % sólo si todas las combinaciones
                                  cumplen. Las semanas son bloques de 7 días desde el inicio del período;
                                  los días sobrantes que no completan una semana no se evalúan.
                                </p>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null,
                    /* EL FORMULARIO de Mercadeo: el panel declara a TODO
                       el grupo —Redes sociales son cinco indicadores con
                       un solo panel— con los datos del punto donde se hizo
                       clic. No se teclea el %, se teclean los datos. */
                    esBajoEstaFila && grupoForm ? (
                      <tr key={`${i.id}-formulario`} className="border-t border-slate-100 bg-slate-50">
                        <td colSpan={6} className="px-4 py-3">
                          <FormularioCierre
                            grupo={grupoForm}
                            periodo={periodo}
                            indicadores={indicadores}
                            datos={formularios[grupoForm] ?? {}}
                            onCampo={(clave, campo, valor) => campoFormulario(grupoForm, clave, campo, valor)}
                            imagenes={imagenes[claveCapturas] ?? []}
                            onSubir={(e) => void subirCapturas(e)}
                            onBorrar={(ruta) => void borrarCaptura(ruta)}
                            onVer={(ruta) => void verCaptura(ruta)}
                            onDeclarar={() => void declararFormulario(grupoForm)}
                            guardando={guardandoForm}
                            cerrado={cerrado}
                            puedeCerrar={puedeCerrar}
                            nota={notaDeFormulario(grupoForm)}
                          />
                        </td>
                      </tr>
                    ) : null,
                    /* EL DESGLOSE A MANO: la lista de sucursales del
                       catálogo con un % por tienda. El PROMEDIO de las
                       cargadas es el del punto —se declara al salir del
                       campo— y las en blanco no cuentan. */
                    desplegadoManual ? (
                      <tr key={`${i.id}-manual`} className="border-t border-slate-100 bg-slate-50">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="rounded-xl border border-slate-200 bg-white p-3">
                            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                              {`Por sucursal · ${etiquetaPeriodo(periodo)}`}
                            </p>
                            {sucursalesCatalogo.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                No se pudo cargar la lista de sucursales: recargá la página para volver a
                                intentarlo.
                              </p>
                            ) : (
                              <>
                                <div className="-mx-1 overflow-x-auto px-1">
                                  <table className="w-full min-w-[420px] text-xs">
                                    <thead>
                                      <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                                        <th className="py-1 pr-4">Sucursal</th>
                                        <th className="py-1 pr-4 text-right">% de la tienda</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {/* EL PROMEDIO DEL PUNTO, primero: es
                                          el número que se declara y el que
                                          va a la nota. */}
                                      <tr className="border-b-2 border-slate-300">
                                        <td className="py-1.5 pr-4 font-black text-slate-900">
                                          Promedio del punto
                                        </td>
                                        <td className="py-1.5 text-right font-black tabular-nums text-slate-900">
                                          {promedioManual === null ? '—' : `${promedioManual}%`}
                                        </td>
                                      </tr>
                                      {/* Oficina Central no está: no es
                                          una tienda y no se le pide
                                          número (ver SUCURSALES_EXCLUIDAS). */}
                                      {sucursalesEvaluadas(sucursalesCatalogo).map((s) => (
                                        <tr key={s} className="border-t border-slate-100">
                                          <td className="py-1.5 pr-4 font-semibold text-slate-700">{s}</td>
                                          <td className="py-1.5 text-right">
                                            <input
                                              type="text"
                                              inputMode="decimal"
                                              value={porcentajesManual[s] ?? ''}
                                              disabled={cerrado}
                                              placeholder="—"
                                              aria-label={`Porcentaje de ${s}`}
                                              onChange={(e) =>
                                                setDesgloses((m) => ({
                                                  ...m,
                                                  [i.clave]: { ...(m[i.clave] ?? {}), [s]: e.target.value }
                                                }))
                                              }
                                              onBlur={() => void guardarDesglose(i, porcentajesManual)}
                                              className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums text-slate-800 transition-colors focus:border-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                                            />
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                                  El punto es <b>proporcional</b>: el promedio de las sucursales con número es
                                  el % del punto y el peso se paga <b>peso × % / 100</b> —con {i.peso} puntos,{' '}
                                  {promedioManual === null
                                    ? 'sin cargas el punto queda «Sin declarar»'
                                    : `un ${promedioManual} % aporta ${(
                                        (i.peso * promedioManual) /
                                        100
                                      ).toLocaleString('es-VE', { maximumFractionDigits: 2 })}`}
                                  . Las sucursales en blanco <b>no cuentan</b> en el promedio: van{' '}
                                  <b>
                                    {cuentaManual.conDato} de {sucursalesCatalogo.length}
                                  </b>{' '}
                                  con dato{cuentaManual.faltan > 0 ? `, faltan ${cuentaManual.faltan}` : ''}.
                                </p>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : null
                  ]
                })}
              </tbody>
            </table>
          </div>

      </div>
      )}

      <Confirmar
        open={confirmando}
        texto={`¿Cerrar el cierre de ${departamento} en ${etiquetaPeriodo(periodo)} con nota ${nota.nota}? Se escribirá en ${pagos ?? 0} pago(s) pendiente(s) de ese período y departamento, y los indicadores quedarán sin poder modificarse.`}
        textoConfirmar="Cerrar y aplicar"
        onConfirm={() => void cerrar()}
        onCancel={() => setConfirmando(false)}
      />

      {/* CADA CAMBIO CON SU COMENTARIO: sin el por qué de cada punto, no
          se escribe nada (lo mismo que exige la base, mínimo 10). */}
      <Modal
        open={comentando}
        onClose={() => setComentando(false)}
        title="Por qué cambia cada valor"
        footer={
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={() => setComentando(false)} disabled={guardandoCambio}>
              Cancelar
            </Button>
            <Button
              onClick={() => void modificar()}
              disabled={guardandoCambio || !comentariosListos(cambiosSel)}
            >
              {guardandoCambio
                ? 'Guardando…'
                : `Guardar ${cambiosSel.length} cambio${cambiosSel.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          Cada % que cambió lleva <b>su propio comentario</b> (mínimo 10 caracteres): es lo que queda en la historia
          del corte y en el papel. La nota se recalcula con la misma cuenta de siempre y, si el cierre está cerrado,
          se vuelve a aplicar a los pagos <b>pendientes</b> (los que ya se pagaron no se tocan).
        </p>
        <div className="mt-3 space-y-3">
          {cambiosSel.map((c) => {
            const ind = indicadores.find((x) => x.id === c.indicador_id)
            const comentario = comentarios[c.indicador_id] ?? ''
            const corto = comentario.trim().length > 0 && comentario.trim().length < 10
            return (
              <div key={c.indicador_id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800">{ind?.nombre ?? c.indicador_id}</p>
                  <p className="text-xs font-bold tabular-nums text-slate-600">
                    {c.antes ?? '—'} % → {c.porcentaje} %
                  </p>
                </div>
                <Field
                  label="Comentario (obligatorio)"
                  hint="Mínimo 10 caracteres: por qué cambia ESTE valor."
                  className="mt-2"
                >
                  <Textarea
                    value={comentario}
                    onChange={(e) => setComentarios((m) => ({ ...m, [c.indicador_id]: e.target.value }))}
                    rows={2}
                    placeholder="Por qué cambia…"
                    aria-label={`Comentario de ${ind?.nombre ?? c.indicador_id}`}
                    className="w-full resize-none text-xs"
                  />
                </Field>
                {corto ? (
                  <p className="mt-1 text-[11px] font-semibold text-amber-600">
                    Faltan {10 - comentario.trim().length} caracteres para el mínimo.
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>
      </Modal>
    </div>
  )
}

/** `2026-11-30T12:00` → `30/11/2026`. */
function fechaCorta(iso: string): string {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}
