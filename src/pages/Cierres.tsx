import { Fragment, useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { CalendarCheck, ChevronDown, Download, Lock, Pencil, Upload } from 'lucide-react'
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
  type ResultadoCronograma,
  type ResultadoDevoluciones25,
  type ResultadoRotacion,
  type ResultadoSaldosNegativos,
  type ResultadoTransferencias
} from '../lib/cierresCsv'
import {
  bandasDeConfig,
  evaluarObjetivos,
  evaluarRentabilidad,
  frecuenciaDespachoDelCsv,
  leerDespachosDelCsv,
  metasDelCsv,
  ocAbiertasDelMatriz,
  ocNoProgramadasDelMatriz,
  objetivosDeVentas,
  ponderacionDeConfig,
  periodoAnterior,
  rentabilidadDelCsv,
  ventasDelCsv,
  llaveDeDepartamento,
  type BandaRentabilidad,
  type PonderacionVentas,
  type ResultadoFrecuencia,
  type ResultadoObjetivos,
  type ResultadoOc,
  type ResultadoRentabilidad
} from '../lib/cierresCompras'
import { leerMatrizXlsx } from '../lib/xlsxLectura'
import {
  ausentismoDeLaApi,
  permisosDeLaApi,
  plantillaDeLaApi,
  presupuestoDelCsv,
  rotacionDeLaApi,
  toleranciaDe,
  type ResultadoTH
} from '../lib/cierresTalento'
import { etiquetaPeriodo, periodosRecientes, periodoDe } from '../lib/data/bonos'
import {
  alcanzaElPunto,
  abrirCierre,
  cerrarCierre,
  descargarCsvCierros,
  guardarConfig,
  guardarPesoObjetivo,
  guardarValor,
  leerCsvCierros,
  listarCierre,
  listarDepartamentosCierre,
  listarIndicadores,
  notaDeCierre,
  pagosPendientesDe,
  promediosDe,
  subirCsvCierros,
  subirJsonCierros,
  type Cierre,
  type CierreIndicador,
  type PromedioAutomatico
} from '../lib/data/cierres'
import {
  DetalleFrecuencia,
  DetalleObjetivos,
  DetalleOc,
  DetalleRentabilidad
} from './CierresCompras'
import { Badge, Button, Confirmar, EmptyState, Select, SkeletonFilas, cn } from '../components/ui'

/** El porcentaje escrito en un campo: 0 a 100 o vacío. */
function leerPorcentaje(texto: string): number | null {
  const t = texto.trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0 || n > 100) return null
  return Math.round(n * 100) / 100
}

/** `2026-12-01T14:30:00+00:00` → `2026-12-01` (fecha LOCAL); vacío o inválido → hoy. */
function fechaLocalDe(iso: string): string {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return hoyISO()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** `3116.707` → `3.116,71`: las unidades en negativo, sin símbolo. */
function nUnidades(n: number): string {
  return new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 }).format(n)
}

/**
 * Los puntos que se declaran IMPORTANDO UN ARCHIVO (y no tecleando):
 * casi todos CSV; los dos de Órdenes de compra de Compras traen un
 * `.xlsx` con las OC (se leen con `leerMatrizXlsx`). Los tres que eran
 * Excel de Talento Humano pasaron a la API (ver `CLAVES_API`).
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
  'oc_no_programadas'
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

/** Los puntos cuyo archivo es un `.xlsx` (los dos de Órdenes de compra). */
const CLAVES_EXCEL = ['oc_abiertas', 'oc_no_programadas'] as const

/** ¿Este punto se importa de un Excel y no de un CSV? */
function esExcelClave(clave: string): boolean {
  return (CLAVES_EXCEL as readonly string[]).includes(clave)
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
      return 'Importar el Reporte de disponibilidad de inventario (Centro de Distribución)'
    case 'cronograma_despachos':
      return 'Importar el CSV de Pedidos y despachos desde almacén'
    case 'rentabilidad_deptos':
      return 'Importar el CSV de rentabilidad por departamento'
    case 'objetivos_ventas':
      return 'Importar las ventas y las metas del mes'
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

/**
 * El resultado de importar o restaurar un CSV de cierre: la MISMA cadena de
 * parsers para los DOS caminos (la importación y la restauración al abrir),
 * que antes estaba duplicada —de ahí salió el bug de `presupuesto`, que
 * sólo existía en la importación.
 *
 * `config` sólo lo usa Rentabilidad de Compras (su banda por departamento);
 * el resto de los puntos andan sin él. Devuelve el resultado AUNQUE el % salga
 * null: el que importa avisa con `avisoDeSinDatos` y el que restaura
 * simplemente lo salta.
 */
function importadoDeCsv(
  clave: string,
  texto: string,
  periodo: string,
  archivo: { nombre: string; ruta: string; creado: string },
  config?: Record<string, unknown> | null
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
      r: rentabilidadDelCsv(texto, bandasDeConfig(config ?? null)),
      nombre,
      ruta,
      creado
    }
  if (clave === 'frecuencia_despacho')
    return { tipo: 'frecuencia', r: frecuenciaDespachoDelCsv(texto, periodo), nombre, ruta, creado }
  // Sin clave conocida: Saldos Negativos, el punto por defecto de siempre.
  return { tipo: 'saldos', r: saldosNegativosDelCsv(texto, creado), nombre, ruta, creado }
}

/** Qué avisar cuando el archivo no da de dónde calcular el % del punto. */
function avisoDeSinDatos(imp: Importado): string {
  if (imp.tipo === 'th') return imp.r.resumen
  if (imp.tipo === 'rentabilidad') return imp.r.resumen
  if (imp.tipo === 'objetivos') return imp.r.resumen
  if (imp.tipo === 'frecuencia') return imp.r.resumen
  if (imp.tipo === 'oc') return imp.r.resumen
  if (imp.tipo === 'devoluciones') return 'El archivo no trae devoluciones: no hay de dónde calcular el punto.'
  if (imp.tipo === 'transferencias') return 'El archivo no trae transferencias: no hay de dónde calcular el punto.'
  if (imp.tipo === 'rotacion') return 'El archivo no trae stock con fecha de última recepción: no hay de dónde calcular el punto.'
  if (imp.tipo === 'cronograma') return 'El archivo no trae despachos en el período: no hay de dónde calcular el punto.'
  return 'El archivo no trae negativos con fecha de última recepción: no hay de dónde calcular el punto.'
}

/** El aviso de la importación, con la cuenta de SU punto. */
function resumenDeImportacion(imp: Importado): string {
  if (imp.tipo === 'th') return imp.r.resumen
  // Los puntos de Compras ya traen su resumen armado por el parser.
  if (imp.tipo === 'rentabilidad') return imp.r.resumen
  if (imp.tipo === 'objetivos') return imp.r.resumen
  if (imp.tipo === 'frecuencia') return imp.r.resumen
  if (imp.tipo === 'oc') return imp.r.resumen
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

      const restaurar = async (clave: string): Promise<void> => {
        try {
          if (clave === 'objetivos_ventas') {
            await restaurarObjetivos()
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
            // Evidencia de la consulta a la API: la respuesta se guardó como
            // JSON al declarar el punto (permisos, rotación, ausentismo o
            // cobertura — el parser lo elige la clave).
            const r = parsearApi(clave, JSON.parse(new TextDecoder().decode(bytes)), indicadorDe(clave))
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
            }, configDe(clave))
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
      await Promise.all([...CLAVES_IMPORTABLES, ...CLAVES_API].map(restaurar))
      if (vivo) setImportes(mapa)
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
   */
  useEffect(() => {
    if (!cierre || cierre.estado !== 'ABIERTO') return
    if (cierre.periodo !== periodo || cierre.departamento !== departamento) return
    const aEscribir: Promise<void>[] = []
    for (const [clave, imp] of Object.entries(importes)) {
      const pct = imp.r.porcentaje
      if (pct === null) continue
      const ind = indicadoresRef.current.find((x) => x.clave === clave && x.departamento === departamento)
      if (!ind) continue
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
  }, [importes, cierre, valores, periodo, departamento])

  const cargar = useCallback(async (p: string, d: string) => {
    if (!d) {
      setCierre(null)
      setIndicadores([])
      setValores({})
      setCargando(false)
      return
    }
    setCargando(true)
    setError(null)
    try {
      const [inds, estado] = await Promise.all([listarIndicadores(d), listarCierre(p, d)])
      setIndicadores(inds)
      setCierre(estado.cierre)
      const crudo: Record<string, string> = {}
      for (const [id, valor] of Object.entries(estado.valores)) crudo[id] = String(valor)

      // LOS PROMEDIOS: los puntos con módulo + ítem no se declaran a mano.
      const prom = await promediosDe(p, d)
      setPromedios(prom)
      if (estado.cierre?.estado === 'ABIERTO') {
        const aEscribir: Promise<void>[] = []
        for (const i of inds) {
          if (!i.modulo && !i.modulos?.length) continue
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
      setValores(crudo)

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
   * Declara el % de un punto: el estado local se mueve con cada tecla y se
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
   * desplegable, pero no se declara nada.
   */
  const importarCsv = async (indicador: CierreIndicador, e: ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0]
    e.target.value = '' // así se puede reimportar el mismo archivo
    if (!archivo) return
    try {
      let imp: Importado
      if (esExcelClave(indicador.clave)) {
        const matriz = await leerMatrizXlsx(archivo)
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
      } else {
        const texto = textoDeCsv(new Uint8Array(await archivo.arrayBuffer()))
        const leido = importadoDeCsv(
          indicador.clave,
          texto,
          periodo,
          { nombre: archivo.name, ruta: '', creado: hoyISO() },
          indicador.config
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

  const periodos = periodosRecientes('MENSUAL')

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
              className="w-auto min-h-0 border-0 bg-transparent px-0 py-0 text-xs font-bold text-slate-800 focus:ring-0"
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
              className="w-auto min-h-0 border-0 bg-transparent px-0 py-0 text-xs font-bold text-slate-800 focus:ring-0"
            >
              {departamentos.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {cierre ? (
              <>
                <Badge color={cerrado ? 2 : 1}>{cerrado ? 'Cerrado' : 'Abierto'}</Badge>
                {cerrado && cierre.cerrado_en ? (
                  <span className="hidden text-xs text-slate-500 lg:inline">
                    {fechaCorta(cierre.cerrado_en.slice(0, 10))} · nota {cierre.nota ?? '—'}
                  </span>
                ) : null}
                {!cerrado && puedeCerrar ? (
                  <Button onClick={() => void pedirCierre()}>
                    <Lock className="h-4 w-4" /> Cerrar y aplicar al bono
                  </Button>
                ) : null}
              </>
            ) : puedeCerrar ? (
              <Button onClick={() => void abrir()} disabled={abriendo || !departamento}>
                <CalendarCheck className="h-4 w-4" /> Abrir cierre de {etiquetaPeriodo(periodo)}
              </Button>
            ) : null}
          </div>
        </div>
      </PortalCabecera>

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
        <>
          {/* NOTA EN VIVO: la misma cuenta que corre la base al cerrar. */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <h3 className="text-sm font-bold text-slate-800">Indicadores de {departamento}</h3>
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
                  const crudo = valores[i.id] ?? ''
                  const numero = leerPorcentaje(crudo)
                  // ¿Tiene BANDA cargada (los dos extremos)? Entonces aprueba
                  // por dentro del rango y no por el objetivo.
                  const conBanda = i.banda_min !== null && i.banda_max !== null
                  const aprobado = numero !== null && alcanzaElPunto(i, numero)
                  const sinDeclarar = numero === null
                  // Estos puntos NO se teclean: su % queda pegado al
                  // resultado de la importación del archivo (ver `importarCsv`).
                  const importable = (CLAVES_IMPORTABLES as readonly string[]).includes(i.clave)
                  // Y éste se declara consultando una API: manda la FUENTE,
                  // no la clave (Almacén y logistica tiene «Vigencia de los
                  // permisos» declarado a mano con la misma clave).
                  const esApi = i.fuente === 'API'
                  const imp = importes[i.clave]
                  const prom = promedios[i.clave]
                  const sucursalesDelPeriodo = prom?.sucursales ?? []
                  // El desglose de SKU es SÓLO de conciliación: un punto
                  // Cumple/No cumple (Gestión de botes) cuenta evaluaciones y
                  // no tiene SKU que desglosar. Si la RPC no manda
                  // `tipo_item` (versión vieja), se muestra como hasta ahora.
                  const esConciliacion = (prom?.tipoItem ?? 'CONCILIACION') === 'CONCILIACION'
                  // Un punto a NIVEL DE MÓDULO no tiene SKU: sus columnas son
                  // los ÍTEMS del módulo, con el % de cada uno.
                  const esModulo = prom?.tipoItem === 'MODULO'
                  const columnasModulo = (prom?.columnas ?? []).filter((c) => typeof c === 'string' && c.length > 0)
                  const desplegada = esAutomatico(i) && desplegado === i.clave
                  // El DESGLOSE del resultado (importado o consultado), con
                  // el mismo estado (un detalle a la vez) y sólo si hay
                  // resultado que mostrar.
                  const desplegadoImportacion = !!imp && desplegado === i.clave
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
                  const toleranciaEditable = tolerancia !== null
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
                        <span className="block font-semibold text-slate-800">{i.nombre}</span>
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
                        {/* Los puntos IMPORTABLES y los de API no llevan
                            tag: lo dicen su botón y la línea de resultado.
                            Los demás siguen rotulados. */}
                        {importable || esApi ? (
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
                                  title={tituloDeImportacion(i.clave)}
                                >
                                  <Upload className="h-3 w-3" aria-hidden />
                                  {esExcelClave(i.clave) ? 'Importar Excel' : 'Importar CSV'}
                                  <input
                                    type="file"
                                    accept={esExcelClave(i.clave) ? '.xlsx' : '.csv,text/csv'}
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
                          <Badge color={i.fuente === 'EVALUACION' ? 5 : i.fuente === 'MANUAL' ? 0 : 3}>
                            {i.fuente === 'EVALUACION'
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
                          <span className="font-bold text-slate-700">{i.peso}</span>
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
                                semilla (5 % y 2 %). */}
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
                                  : '% mínimo para aprobar.'
                              }
                            >
                              {conBanda ? `${i.banda_min}–${i.banda_max}%` : `${i.objetivo}%`}
                            </span>
                            {toleranciaEditable ? (
                              <span
                                className="text-[11px] text-slate-400"
                                title="Tolerancia: todas las sucursales por debajo de este %."
                              >
                                tol {tolerancia}%
                              </span>
                            ) : null}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {esAutomatico(i) || importable || esApi ? (
                          // SIN campo que tipear: el valor sale del promedio
                          // del período (automático), del resultado de la
                          // importación (CSV/Excel) o de la consulta a la API
                          // — es el que lee la nota y el que se congela al
                          // cerrar. El de permisos NO se teclea: el cálculo
                          // vive en la API.
                          <span
                            className={cn(
                              'text-xs font-bold tabular-nums',
                              crudo ? 'text-slate-800' : 'text-slate-400'
                            )}
                            title={
                              esAutomatico(i)
                                ? detalleAutomatico(i)
                                : esApi
                                  ? 'Se declara sólo al consultar la API: no se edita a mano.'
                                  : 'Se declara sólo con la importación del CSV: no se edita a mano.'
                            }
                          >
                            {crudo || '—'}
                          </span>
                        ) : cerrado ? (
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
                            onBlur={(e) => void declarar(i, e.target.value)}
                            disabled={!puedeCerrar}
                            className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-bold tabular-nums focus:border-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                          />
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {sinDeclarar ? (
                          <Badge color={0}>Sin declarar</Badge>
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
                                      {esModulo
                                        ? columnasModulo.map((c) => (
                                            <th key={c} className="py-1 pr-4 text-right" title={c}>
                                              {c}
                                            </th>
                                          ))
                                        : null}
                                      <th className="py-1 pr-4 text-right">
                                        {esConciliacion ? 'Conciliación' : esModulo ? 'Módulo' : '% que cumple'}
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
                                      {esModulo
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
                                          {esModulo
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
                            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                              El total es el <b>promedio simple</b> de esta lista: cada sucursal pesa lo
                              mismo, aunque tenga una evaluación o cinco. Las evaluaciones{' '}
                              <b>sin información</b> del ítem —en blanco o marcadas «No aplica»— no entran:
                              si una tienda tiene dos evaluaciones y sólo una tiene datos, cuenta{' '}
                              <b>una</b>.
                            </p>
                            {esModulo ? (
                              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                                Cada columna es un <b>ítem del módulo</b>: el % que sacó en la evaluación
                                de esa unidad. La columna <b>Módulo</b> es el puntaje del punto, que sale
                                del <b>promedio</b> guardado en la evaluación —no de estas columnas—.
                                Los ítems sin datos en el período (p. ej. un «No aplica») no abren
                                columna.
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
                            imp.tipo === 'oc' ? null : (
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
                                        <th className="py-1 pr-4">Sucursal</th>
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
                                  el total no hay ninguna vencida. Las sucursales van de la que más vencidas
                                  tiene a la que menos.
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
                                      {/* SÓLO LAS QUE NO CUMPLEN: con 127
                                          permisos, la lista entera era
                                          ruido — lo accionable es el
                                          renglón que falla. El total de
                                          arriba sigue diciendo el porqué. */}
                                      {imp.r.filas.some((f) => !f.ok)
                                        ? imp.r.filas
                                            .filter((f) => !f.ok)
                                            .map((f, idx) => (
                                              <tr key={`${f.nombre}-${idx}`} className="border-t border-slate-100">
                                                <td className="py-1.5 pr-4 font-semibold text-slate-700">{f.nombre}</td>
                                                <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                                  {f.valor === null ? '—' : `${f.valor}%`}
                                                </td>
                                                <td className="py-1.5 text-right">
                                                  <Badge color={4}>No cumple</Badge>
                                                </td>
                                              </tr>
                                            ))
                                        : (
                                          <tr>
                                            <td colSpan={3} className="py-3 text-center text-xs font-semibold text-emerald-700">
                                              Las {imp.r.total} filas cumplen todas: nada que corregir.
                                            </td>
                                          </tr>
                                        )}
                                    </tbody>
                                  </table>
                                </div>
                                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                                  {imp.r.resumen} El punto es <b>binario</b>:{' '}
                                  {conToleranciaPermisos ? (
                                    <>
                                      aprueba con los permisos <b>vigentes</b> que fije el mínimo del
                                      objetivo o la banda —está en el resumen—, aunque alguna fila siga
                                      vencida.
                                    </>
                                  ) : (
                                    <>
                                      100 % sólo si la condición se cumple <b>entera</b>; una sola fila
                                      fuera de la regla lo deja en 0 %.
                                    </>
                                  )}{' '}
                                  En la lista sólo se muestran las filas que <b>no cumplen</b>.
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
                    ) : null
                  ]
                })}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            La nota es la suma de los <b>pesos</b> de los puntos cuyo porcentaje declarado llega a su{' '}
            <b>objetivo</b>. Los puntos marcados <b>Automático</b> no se declaran: salen sólo del promedio de
            la conciliación de su ítem en las <b>sucursales</b> del período —cada tienda pesa lo mismo— y se
            recalculan cada vez que se abre el corte. Los de <b>Importación CSV</b> se declaran sólo al
            importar su reporte y el de <b>API</b> sólo al consultarla: su % no se edita a mano. Al cerrar,
            la nota se escribe en los pagos de bono{' '}
            <b>pendientes</b> de {departamento} en{' '}
            {etiquetaPeriodo(periodo)} —con la misma regla de la nota mínima que usa Bonos— y los valores
            quedan sin poder modificarse.
          </p>
        </>
      )}

      <Confirmar
        open={confirmando}
        texto={`¿Cerrar el cierre de ${departamento} en ${etiquetaPeriodo(periodo)} con nota ${nota.nota}? Se escribirá en ${pagos ?? 0} pago(s) pendiente(s) de ese período y departamento, y los indicadores quedarán sin poder modificarse.`}
        textoConfirmar="Cerrar y aplicar"
        onConfirm={() => void cerrar()}
        onCancel={() => setConfirmando(false)}
      />
    </div>
  )
}

/** `2026-11-30T12:00` → `30/11/2026`. */
function fechaCorta(iso: string): string {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}
