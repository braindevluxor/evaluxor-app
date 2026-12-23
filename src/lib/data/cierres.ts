import { supabase } from '../supabase'

/**
 * CIERRES DE INDICADORES
 * ----------------------
 * El corte mensual de indicadores de un departamento para el pago del bono.
 * La regla vive en la base (`cerrar_indicadores`, en `schema.sql`) porque es
 * la que escribe la nota en `bonos_pago`; acá está la MISMA cuenta para
 * previsualizarla mientras se declara, punto por punto.
 *
 * LA REGLA: cada indicador tiene un PESO (los del departamento suman 100) y
 * un OBJETIVO; un punto APRUEBA cuando el % declarado llega a su objetivo, y
 * la NOTA es la suma de los PESOS de los aprobados.
 */

/** Una fila del catálogo de indicadores de un departamento. */
export interface CierreIndicador {
  id: string
  departamento: string
  /** Clave corta y estable: es la que usa la pantalla para cruzar valores. */
  clave: string
  nombre: string
  /** De dónde sale el número: una evaluación del período, una importación
   *  de CSV o de un Excel (los dos puntos de Órdenes de compra y Delivery),
   *  una consulta a una API, un FORMULARIO de la pantalla (los de
   *  Mercadeo) o tecleado a mano (los puntos con banda, como Rentabilidad). */
  fuente: 'EVALUACION' | 'CSV' | 'MANUAL' | 'EXCEL' | 'API' | 'FORMULARIO'
  /**
   * ORIGEN AUTOMÁTICO: con `modulo` + `item` cargados, el % de este punto NO
   * se declara a mano — sale del promedio de la conciliación de ese ítem en
   * las evaluaciones del período (ver `promediosDe`). Vacío = se declara.
   */
  modulo: string | null
  item: string | null
  /**
   * MÓDULOS DE UN PUNTO QUE ABARCA VARIOS: «Evaluación en sucursal» de
   * Talento Humano son DOS módulos (Talento Humano Sucursal y Seguridad
   * Laboral (Adm)). Cuando está cargado, la RPC puntúa cada módulo de la
   * lista en cada evaluación y promedia. `modulo`/`item` siguen mandando
   * para el punto de un solo módulo (el de CENDIS).
   */
  modulos: string[] | null
  /** Peso del punto en la nota (los del departamento suman 100). */
  peso: number
  /** % mínimo que hay que declarar para que apruebe. */
  objetivo: number
  /**
   * BANDA DEL %: si los DOS extremos están cargados, el punto aprueba cuando
   * el % declarado CAE DENTRO del rango, en vez de por el objetivo. Con uno
   * sólo —o con ninguno— manda `objetivo`, así que un punto sin banda no
   * cambia de regla. La MISMA regla vive en `cerrar_indicadores`.
   * Van con el mismo nombre que en la base: el listado no mapea columnas.
   */
  banda_min: number | null
  banda_max: number | null
  /**
   * SÓLO LOS SKU DE ESTE DEPARTAMENTO entran en la conciliación: la
   * muestra No Perecedero trae SKU de varios departamentos (COSMETICOS,
   * COMESTIBLES, IMPORTADOS…) y cada KPI cuenta los suyos. Vacío = todos.
   * Lo aplica `cierre_promedios`.
   */
  sku_departamento: string | null
  /**
   * PUNTO PROPORCIONAL: en vez de aportar su peso COMPLETO al llegar al
   * objetivo, aporta peso × %/100 —un peso 9 con 85% aporta 7,65—, y sólo
   * si llega al objetivo (si no, 0). La MISMA regla vive en
   * `cerrar_indicadores`; sólo la marcan los puntos que la necesitan.
   */
  proporcional: boolean
  /**
   * CONFIG LIBRE DEL PUNTO, en JSON (columna `config` de la base): lo que
   * un indicador necesita guardar además de peso/objetivo. Hoy lo usan
   * varios puntos: Rentabilidad (`bandas`: la banda de utilidad de cada
   * departamento del reporte y `compradores`), Objetivos en las ventas
   * (`crecimiento`/`metas`: la ponderación), Rotación y Ausentismo
   * (`tolerancia`) y CUALQUIER punto importable (`como_obtener`: cómo
   * exportar el reporte, ver `comoObtenerDe`). null = defaults.
   */
  config: Record<string, unknown> | null
  /**
   * CRECIMIENTO MÍNIMO MENSUAL de los puntos que se declaran con un
   * formulario de crecimiento (Redes sociales, Acuerdos comerciales): el %
   * que se declara es `crecimiento ÷ crecimiento_min × 100` con tope en
   * 100, así que `objetivo` sigue valiendo 100 y ESTE es el número a
   * alcanzar. `0` = «que no baje» (Recaudación) y `null` = no aplica. Van
   * con el mismo nombre que en la base: el listado no mapea columnas.
   */
  crecimiento_min: number | null
  orden: number
  activo: boolean
}

/**
 * Los SKU de un punto de conciliación, en las CINCO cubetas de
 * `desgloseSku` (`scoring.ts`): entre todas suman TODO lo escaneado, así el
 * número que muestra la pantalla y el de la base son el mismo.
 */
export interface SkuConciliacion {
  /** Todo lo escaneado (en el período o en la tienda). */
  escaneados: number
  /** Cuadran: física = teórica. */
  conciliados: number
  /** Física por debajo de la teórica. */
  faltantes: number
  /** Física por encima de la teórica. */
  sobrantes: number
  /** Teórica o física sin número (no se pueden comparar). */
  sinDatos: number
  /** Marcado «sin hablador»: no hay precio en la góndola que comparar. */
  noMatch: number
}

/** El promedio de un punto con origen automático en un período. */
export interface PromedioAutomatico {
  /** (Match / Total SKU) × 100 por tienda y, en total, el PROMEDIO SIMPLE de
   *  esa lista (cada sucursal pesa lo mismo); null si no hay ninguna. */
  promedio: number | null
  /** Cuántos ítems del catálogo matchean el módulo + ítem (0 = no está). */
  items: number
  /** Evaluaciones del período CON información del ítem: las en blanco o
   *  marcadas «No aplica» no cuentan (una tienda con dos evaluaciones y una
   *  sola con datos cuenta UNA). */
  evaluaciones: number
  /**
   * De qué tipo es el ítem que alimenta el punto: `CONCILIACION` (promedia
   * Match / Total SKU y trae el desglose) o `CUMPLE_NO_CUMPLE` (cuenta las
   * evaluaciones donde cumple; no hay SKU que desglosar). `null` = el ítem
   * no está en el catálogo. Si la RPC no lo manda (versión vieja), la
   * pantalla muestra el desglose como hasta ahora.
   *
   * Los puntos a nivel de MÓDULO traen `MODULO` (un módulo con `item` null)
   * o `MODULOS` (un array de módulos, como «Evaluación del CENDIS»): las
   * dos formas traen `columnas`/`por_item` y la pantalla las pinta igual.
   */
  tipoItem: string | null
  /**
   * SÓLO para `tipoItem === 'MODULO'` o `'MODULOS'`: las COLUMNAS de la
   * tabla de desglose en vez de las de SKU —los ítems de los módulos del
   * punto que sí tienen datos en el período, en su orden—, y el % de cada
   * uno en el total del período.
   */
  columnas?: string[]
  por_item?: Record<string, number | null>
  /**
   * SÓLO para `tipoItem === 'MODULOS'`: UNA FILA POR EVALUACIÓN con su
   * fecha y el puntaje que sacó el punto en ella. Es el desglose que
   * «Gestión operativa» pide en vez de las columnas por ítem —su módulo
   * tiene treinta— y el único que puede traer la FECHA, que la lista por
   * sucursal no tiene.
   */
  por_evaluacion?: { sucursal: string; fecha: string; puntaje: number }[]
  /** Los SKU SUMADOS de todas las tiendas (los conteos sí se suman). */
  sku: SkuConciliacion
  /**
   * EL MISMO promedio, desarmado POR SUCURSAL: es lo que despliega la
   * pantalla para ver quién jala y quién no. Las evaluaciones de departamento
   * (sin sucursal) vienen como «Departamento centralizado», para que el
   * listado cuente exactamente las mismas que el promedio del período.
   */
  sucursales: {
    id: string | null
    sucursal: string
    promedio: number | null
    evaluaciones: number
    /** Los SKU de ESA tienda, en las cinco cubetas. */
    sku: SkuConciliacion
    /** Sólo en `MODULO`: el % de cada ítem del módulo en ESTA unidad. */
    por_item?: Record<string, number | null>
  }[]
}

/** El corte de un período y departamento. */
export interface Cierre {
  id: string
  /** `2026-11`, el mismo formato que `bonos_pago.periodo`. */
  periodo: string
  departamento: string
  estado: 'ABIERTO' | 'CERRADO'
  /** La nota con la que se cerró (null mientras está abierto). */
  nota: number | null
  cerrado_en: string | null
}

/** Lo que dice la pantalla mientras se declara. */
export interface NotaCierre {
  /** Suma de los pesos de los puntos aprobados (0 a 100). */
  nota: number
  aprobados: number
  /** Indicadores activos que todavía no tienen porcentaje. */
  faltantes: number
  /** Suma de los pesos: tiene que dar 100 para que la nota tenga sentido. */
  pesosTotal: number
}

/**
 * LA REGLA, en el cliente: suma de los PESOS de los puntos cuyo porcentaje
 * declarado llega a su objetivo. Es la misma que corre la base al cerrar —
 * si alguna vez difieren, manda la base, que es la que escribe la nota.
 */
/**
 * ¿El % declarado APRUEBA el punto?
 *
 * Una sola regla para los dos lados (la pantalla y `cerrar_indicadores`):
 *
 *  - CON BANDA —los dos extremos cargados—: aprueba si el % CAE DENTRO del
 *    rango (Rentabilidad de Importados: ni el mínimo ni el máximo se salen).
 *  - SIN BANDA —o con un extremo sólo—: aprueba si llega al OBJETIVO, la
 *    regla de siempre. Un extremo solo no es banda, para que un dato a
 *    medias no deje al punto sin forma de aprobar.
 */
export function alcanzaElPunto(
  indicador: Pick<CierreIndicador, 'objetivo' | 'banda_min' | 'banda_max'>,
  porcentaje: number
): boolean {
  const { banda_min: min, banda_max: max } = indicador
  if (min === null || max === null) return porcentaje >= indicador.objetivo
  return porcentaje >= min && porcentaje <= max
}

/**
 * ¿Este punto NO tiene meta que alcanzar? Son los PRORRATEADOS A SECAS —
 * Reporte de monitores y Distribución de carnes: su % ES el aporte
 * (72 % de un peso de 5 = 3,6), así que no existe «aprueba / no aprueba»
 * ni hay banda contra la que juzgar.
 *
 * La marca en la base es `objetivo = 0` sin banda: con eso la nota sigue
 * prorrateando bien (`alcanzaElPunto` con0 siempre es true) y la pantalla
 * y el papel dejan de mostrar una meta que el punto no tiene.
 */
export function sinObjetivo(
  indicador: Pick<CierreIndicador, 'objetivo' | 'banda_min' | 'banda_max'>
): boolean {
  return indicador.objetivo === 0 && indicador.banda_min === null && indicador.banda_max === null
}

/**
 * El porcentaje escrito en un campo: 0 a 100 o vacío.
 *
 * Va con `notaDeCierre` porque es la OTRA mitad de la misma cuenta: ella
 * recibe números y ésta convierte lo que se teclea (o lo que dejó una
 * importación) en ese número. Vacío o inválido = null, que en la nota cuenta
 * como «sin declarar» y no como un cero que desaprobaría por accidente.
 */
export function leerPorcentaje(texto: string): number | null {
  const t = texto.trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0 || n > 100) return null
  return Math.round(n * 100) / 100
}

export function notaDeCierre(
  indicadores: readonly CierreIndicador[],
  valores: Record<string, number>
): NotaCierre {
  const activos = indicadores.filter((i) => i.activo)
  let nota = 0
  let aprobados = 0
  let faltantes = 0
  for (const i of activos) {
    // La clave es el ID del indicador: es la misma con la que la pantalla
    // guarda los valores (viene de `cierre_valor.indicador_id`).
    const valor = valores[i.id]
    // Vacío o inválido = SIN DECLARAR, no "declaró cero": un campo en blanco
    // no puede aprobar ni desaprobar un punto por accidente.
    if (valor === undefined || valor === null || Number.isNaN(valor)) {
      faltantes += 1
      continue
    }
    if (alcanzaElPunto(i, valor)) {
      // Los puntos PROPORCIONALES aportan peso × %/100 en vez del peso
      // completo: un punto de peso 9 que saca 85% aporta 7,65. Si no
      // aprueba, 0 —igual que el resto. Y SIEMPRE topeado al peso: 114 %
      // sobre un peso de 5 aporta 5, no 5,7.
      const peso = Number(i.peso) || 0
      nota += i.proporcional ? Math.min(peso, (peso * valor) / 100) : peso
      aprobados += 1
    }
  }
  return {
    nota: Math.round(nota * 100) / 100,
    aprobados,
    faltantes,
    pesosTotal: Math.round(activos.reduce((s, i) => s + (Number(i.peso) || 0), 0) * 100) / 100
  }
}

/** Los departamentos que tienen indicadores cargados (para el selector). */
export async function listarDepartamentosCierre(): Promise<string[]> {
  const { data, error } = await supabase
    .from('cierre_indicador')
    .select('departamento')
    .eq('activo', true)
    .order('departamento')
  if (error) throw error
  return [...new Set((data ?? []).map((f) => (f as { departamento: string }).departamento))]
}

/** El catálogo de un departamento, en su orden. */
export async function listarIndicadores(departamento: string): Promise<CierreIndicador[]> {
  const { data, error } = await supabase
    .from('cierre_indicador')
    .select(
      'id, departamento, clave, nombre, fuente, modulo, item, modulos, peso, objetivo, banda_min, banda_max, sku_departamento, proporcional, config, crecimiento_min, orden, activo'
    )
    .eq('departamento', departamento)
    .eq('activo', true)
    .order('orden')
  if (error) throw error
  return (data ?? []) as CierreIndicador[]
}

/**
 * Los indicadores con origen AUTOMÁTICO que apuntan a un ítem, por el mismo
 * nombre de módulo + texto con el que los empareja la base.
 */
export interface UsoEnCierreKpi {
  departamento: string
  clave: string
  nombre: string
}

/** `claveItemEnCierre(módulo, texto)` → los indicadores que lo usan. */
export type UsosCierreKpi = Map<string, UsoEnCierreKpi[]>

/** La MISMA llave con la que la RPC empareja: módulo + texto del ítem. */
export function claveItemEnCierre(modulo: string, item: string): string {
  return `${modulo} ${item}`
}

/**
 * LOS ÍTEMS QUE ALIMENTAN UN CÁLCULO AUTOMÁTICO DEL CIERRE DE KPI.
 *
 * POR QUÉ EXISTE: `cierre_indicador` apunta al ítem por NOMBRE DE MÓDULO +
 * TEXTO del ítem (la RPC compara `m.nombre = … and i.texto = …`), así que
 * cambiarle el nombre o el tipo a ese ítem no rompe nada en el momento, pero
 * el punto deja de encontrarlo y el cierre sale mal — en silencio. La
 * pantalla de Ítems usa este mapa para marcar esos ítems y avisarlo antes de
 * que alguien los toque.
 *
 * Nunca lanza: si no hay permiso (la RLS de `cierre_indicador` deja leer a
 * Líder, Evaluador y a quien pueda editar ítems) o la tabla todavía no
 * existe, devuelve el mapa vacío — no se pinta el aviso y nada más se rompe.
 */
export async function usosEnCierreKpi(): Promise<UsosCierreKpi> {
  try {
    const { data, error } = await supabase
      .from('cierre_indicador')
      .select('departamento, clave, nombre, modulo, item, modulos')
      .eq('activo', true)
      // El punto de «Evaluación en sucursal» no tiene `modulo`: tiene un
      // ARRAY `modulos`. Sin traerlo, ese punto queda sin el aviso.
      .or('modulo.not.is.null,modulos.not.is.null')
    if (error) throw error
    const filas = (data ?? []) as {
      departamento: string
      clave: string
      nombre: string
      modulo: string | null
      item: string | null
      modulos: string[] | null
    }[]
    const mapa: UsosCierreKpi = new Map()
    const meter = (llave: string, f: (typeof filas)[number]) => {
      const lista = mapa.get(llave) ?? []
      lista.push({ departamento: f.departamento, clave: f.clave, nombre: f.nombre })
      mapa.set(llave, lista)
    }
    // Los puntos que apuntan a un ÍTEM: se marcan por su texto.
    const porItem = filas.filter((f) => !!f.item)
    for (const f of porItem) if (f.modulo) meter(claveItemEnCierre(f.modulo, f.item as string), f)
    // Los que apuntan al MÓDULO ENTERO (`item` null): ahí alimenta el punto
    // CADA ÍTEM del módulo, así que se marca la llave de todos. Y los que
    // traen un ARRAY `modulos` («Evaluación en sucursal») alimentan el
    // punto con los ítems de TODOS esos módulos.
    const nombresModulos = new Set<string>()
    for (const f of filas) {
      if (f.item) continue
      if (f.modulo) nombresModulos.add(f.modulo)
      for (const m of f.modulos ?? []) nombresModulos.add(m)
    }
    if (nombresModulos.size) {
      const { data: items } = await supabase
        .from('items')
        .select('texto, modulos(nombre)')
        .in('modulos.nombre', [...nombresModulos])
      for (const it of (items ?? []) as { texto: string; modulos: { nombre: string }[] }[]) {
        const modulo = it.modulos?.[0]?.nombre
        if (!modulo) continue
        for (const f of filas) {
          if (f.item) continue
          const apunta = f.modulo === modulo || (f.modulos ?? []).includes(modulo)
          if (apunta) meter(claveItemEnCierre(modulo, it.texto), f)
        }
      }
    }
    return mapa
  } catch {
    return new Map()
  }
}

/**
 * Los PROMEDIOS de los puntos con origen automático: para cada uno, el
 * (Match / Total SKU) × 100 de su ítem por sucursal y, en total, el PROMEDIO
 * SIMPLE de esa lista de tiendas —cada una pesa lo mismo—, de las
 * evaluaciones cuya FECHA cae en el período. Va por RPC porque la RLS de
 * evaluaciones deja a cada uno viendo sólo las suyas y el número tiene que
 * ser el mismo para el que cierra.
 *
 * Vacío si la RPC todavía no existe (bloque sin aplicar): la pantalla sigue
 * sirviendo para declarar los puntos manuales.
 */
export async function promediosDe(
  periodo: string,
  departamento: string
): Promise<Record<string, PromedioAutomatico>> {
  try {
    const { data, error } = await supabase.rpc('cierre_promedios', {
      p_periodo: periodo,
      p_departamento: departamento
    })
    if (error) throw error
    // LA RPC MANDA `tipo_item` (snake_case, como la columna de la base) y la
    // pantalla lo lee como `tipoItem`. Sin este mapeo el campo llegaba
    // `undefined` y `esConciliacion` caía siempre al default «CONCILIACION»:
    // un punto de MÓDULO se pintaba con las columnas de SKU (todas en 0) en
    // vez de con las de sus ítems. Se mapea acá, en el único punto por donde
    // entra la respuesta de la RPC.
    const crudo = (data ?? {}) as Record<string, Record<string, unknown>>
    const salida: Record<string, PromedioAutomatico> = {}
    for (const [clave, fila] of Object.entries(crudo)) {
      const { tipo_item, ...resto } = fila
      salida[clave] = { ...resto, tipoItem: (tipo_item as string | null) ?? null } as PromedioAutomatico
    }
    return salida
  } catch {
    return {}
  }
}

/**
 * Peso y objetivo de un punto: lo edita sólo el Líder (RLS
 * `cierre_indicador_gestion`), desde la pantalla de Cierres.
 */
export async function guardarPesoObjetivo(
  indicador: Pick<CierreIndicador, 'id' | 'peso' | 'objetivo' | 'banda_min' | 'banda_max'>
): Promise<void> {
  const { error } = await supabase
    .from('cierre_indicador')
    .update({
      peso: indicador.peso,
      objetivo: indicador.objetivo,
      banda_min: indicador.banda_min,
      banda_max: indicador.banda_max,
      updated_at: new Date().toISOString()
    })
    .eq('id', indicador.id)
  if (error) throw error
}

/**
 * La CONFIG LIBRE de un punto (columna `config` jsonb): la banda por
 * departamento de Rentabilidad y la ponderación de Objetivos en las
 * ventas. Mismo candado que pesos y objetivos — sólo el Líder.
 */
export async function guardarConfig(
  indicadorId: string,
  config: Record<string, unknown> | null
): Promise<void> {
  const { error } = await supabase
    .from('cierre_indicador')
    .update({ config, updated_at: new Date().toISOString() })
    .eq('id', indicadorId)
  if (error) throw error
}

/**
 * La DESCRIPCIÓN de cómo obtener el reporte de un punto, guardada en su
 * `config` (`como_obtener`): la escribe el Líder desde «Pesos y objetivos»
 * para que quien importa sepa qué exportar, de dónde y con qué filtros —
 * «AppSheet → Reportes → Disponibilidad, sólo sucursales, sin IMPORTADOS».
 *
 * Vacío = no hay descripción escrita: NO se inventa una (la de la ventana
 * de carga masiva es `tituloDeImportacion`, que nombra el reporte pero no
 * explica cómo sacarlo).
 */
export function comoObtenerDe(config: Record<string, unknown> | null): string {
  const texto = config?.como_obtener
  return typeof texto === 'string' ? texto.trim() : ''
}

/**
 * Guarda (o borra, con texto vacío) esa descripción. Conserva las OTRAS
 * claves del `config` —bandas, compradores, tolerancia, ponderación— y deja
 * `config` en null si no queda nada adentro, así no se arrastra un JSON
 * vacío. Mismo candado que el resto del catálogo: sólo el Líder.
 */
export async function guardarComoObtener(
  indicador: Pick<CierreIndicador, 'id' | 'config'>,
  texto: string
): Promise<void> {
  const limpio = texto.trim()
  const config: Record<string, unknown> = { ...(indicador.config ?? {}) }
  if (limpio) config.como_obtener = limpio
  else delete config.como_obtener
  await guardarConfig(indicador.id, Object.keys(config).length > 0 ? config : null)
}

/**
 * El cierre de un período y departamento: la cabecera con sus valores.
 * `cierre` null = todavía no se abrió ese corte.
 */
export async function listarCierre(
  periodo: string,
  departamento: string
): Promise<{ cierre: Cierre | null; valores: Record<string, number> }> {
  const { data, error } = await supabase
    .from('cierre')
    .select('*, valores:cierre_valor(indicador_id, porcentaje)')
    .eq('periodo', periodo)
    .eq('departamento', departamento)
    .maybeSingle()
  if (error) throw error
  if (!data) return { cierre: null, valores: {} }
  const fila = data as Cierre & { valores: { indicador_id: string; porcentaje: number }[] | null }
  const valores: Record<string, number> = {}
  for (const v of fila.valores ?? []) valores[v.indicador_id] = Number(v.porcentaje)
  const cierre: Cierre = {
    id: fila.id,
    periodo: fila.periodo,
    departamento: fila.departamento,
    estado: fila.estado,
    nota: fila.nota,
    cerrado_en: fila.cerrado_en
  }
  return { cierre, valores }
}

/**
 * El % declarado de un punto de OTRO cierre del MISMO período: la fuente
 * de «Delivery» de Red de sucursales, que toma su número del cierre de
 * Mercadeo (punto «Servicio de Delivery»). `null` = no existe ese cierre o
 * ese punto todavía no declaró.
 */
export async function valorDeOtroCierre(
  periodo: string,
  departamento: string,
  clave: string
): Promise<number | null> {
  try {
    const [indicadores, estado] = await Promise.all([
      listarIndicadores(departamento),
      listarCierre(periodo, departamento)
    ])
    const indicador = indicadores.find((x) => x.clave === clave)
    if (!indicador || !estado.cierre) return null
    const valor = estado.valores[indicador.id]
    return valor === undefined ? null : valor
  } catch {
    return null
  }
}

/** Abre el corte de un período y departamento (una fila por pareja). */
export async function abrirCierre(periodo: string, departamento: string): Promise<Cierre> {
  const { data, error } = await supabase
    .from('cierre')
    .upsert({ periodo, departamento }, { onConflict: 'periodo,departamento' })
    .select()
    .single()
  if (error) throw error
  return data as Cierre
}

/**
 * El % declarado de un punto. `null` lo borra (vuelve a «sin declarar»).
 * Un cierre CERRADO no deja escribir: lo corta el trigger `cierre_cerrado`.
 */
export async function guardarValor(
  cierreId: string,
  indicadorId: string,
  porcentaje: number | null
): Promise<void> {
  if (porcentaje === null) {
    const { error } = await supabase
      .from('cierre_valor')
      .delete()
      .eq('cierre_id', cierreId)
      .eq('indicador_id', indicadorId)
    if (error) throw error
    return
  }
  const { error } = await supabase
    .from('cierre_valor')
    .upsert(
      { cierre_id: cierreId, indicador_id: indicadorId, porcentaje, updated_at: new Date().toISOString() },
      { onConflict: 'cierre_id,indicador_id' }
    )
  if (error) throw error
}

/**
 * Cuántos pagos PENDIENTES de ese período y departamento recibirían la nota.
 * Se pregunta ANTES de cerrar para poder avisar; va por RPC porque la RLS de
 * bonos (`puede_bonos`) no deja leer esa tabla a un EVALUADOR, que sí cierra.
 */
export async function pagosPendientesDe(periodo: string, departamento: string): Promise<number> {
  const { data, error } = await supabase.rpc('cierre_pagos_pendientes', {
    p_periodo: periodo,
    p_departamento: departamento
  })
  if (error) throw error
  return Number(data ?? 0)
}

/**
 * EL CIERRE: calcula la nota en la base, la escribe en los pagos PENDIENTES
 * de ese período y departamento y recién ahí marca la fila como CERRADA —
 * todo en una transacción. Si falta un indicador o no hay pagos, la base
 * tira el error y no se cierra nada.
 */
export async function cerrarCierre(
  periodo: string,
  departamento: string
): Promise<{ nota: number; pagos: number }> {
  const { data, error } = await supabase.rpc('cerrar_indicadores', {
    p_periodo: periodo,
    p_departamento: departamento
  })
  if (error) throw new Error(mensajeDeError(error.message))
  const r = (data ?? {}) as { nota?: number; pagos?: number }
  return { nota: Number(r.nota ?? 0), pagos: Number(r.pagos ?? 0) }
}

/**
 * MODIFICAR LOS % DECLARADOS de un corte.
 *
 * Es la ÚNICA puerta para tocar un valor, y viene con dos condiciones:
 * CADA % va con SU COMENTARIO (mínimo 10 caracteres: el por qué de ese
 * cambio) y todo se hace de una — la RPC recalcula la nota con la MISMA
 * cuenta que al cerrar, la vuelve a aplicar a los pagos PENDIENTES y
 * deja UNA FILA en `cierre_cambio` POR VALOR: qué punto, de cuánto a
 * cuánto, con qué comentario, quién y cuándo.
 *
 * Devuelve la nota vieja, la nueva, a cuántos pagos se aplicó y el estado
 * del cierre (en un ABIERTO las notas vienen en null: todavía no hay
 * nota aplicada).
 */
export async function modificarValoresCerrados(
  periodo: string,
  departamento: string,
  valores: { indicador_id: string; porcentaje: number; comentario: string }[]
): Promise<{ nota_anterior: number | null; nota_nueva: number | null; pagos: number; estado: string }> {
  const { data, error } = await supabase.rpc('cierre_modificar_valores', {
    p_periodo: periodo,
    p_departamento: departamento,
    p_valores: valores
  })
  if (error) throw new Error(mensajeDeError(error.message))
  const r = (data ?? {}) as {
    nota_anterior?: number | null
    nota_nueva?: number | null
    pagos?: number
    estado?: string
  }
  return {
    // En un cierre ABIERTO las dos notas vienen en null: todavía no hay
    // nota aplicada (la calcula la pantalla y se congela al cerrar).
    nota_anterior: r.nota_anterior == null ? null : Number(r.nota_anterior),
    nota_nueva: r.nota_nueva == null ? null : Number(r.nota_nueva),
    pagos: Number(r.pagos ?? 0),
    estado: String(r.estado ?? '')
  }
}

/** Lo que trae una MODIFICACIÓN registrada: el por qué y los números. */
export interface CierreCambio {
  comentario: string
  nota_anterior: number | null
  nota_nueva: number | null
  /** `[{indicador_id, antes, despues}]`: qué punto y de cuánto a cuánto. */
  valores: { indicador_id: string; antes: number | null; despues: number }[]
  created_at: string
}

/**
 * Las MODIFICACIONES de un cierre, de la más reciente a la más vieja.
 * Es lo que lleva el papel al imprimir: el corte cerrado no cambia en
 * silencio.
 */
export async function listarCambiosCierre(
  periodo: string,
  departamento: string
): Promise<CierreCambio[]> {
  const { data, error } = await supabase
    .from('cierre')
    .select(
      'cambios:cierre_cambio(comentario, nota_anterior, nota_nueva, valores, created_at)'
    )
    .eq('periodo', periodo)
    .eq('departamento', departamento)
    .maybeSingle()
  if (error) throw error
  const fila = data as { cambios: CierreCambio[] | null } | null
  return (fila?.cambios ?? []).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
}

/** El mensaje de la base, sin el prefijo técnico que a veces trae PostgREST. */
function mensajeDeError(mensaje: string): string {
  const limpio = mensaje.replace(/^[^\s]+\([^)]*\):\s*/, '').trim()
  return limpio || 'No se pudo cerrar el cierre.'
}

/* --- Los CSV importados (bucket PRIVADO `cierres`) ------------------------ */

/** `2026-11 / Inventario / saldos_negativos` → `2026-11/inventario/saldos_negativos`. */
function carpetaCsv(periodo: string, departamento: string, indicador: string): string {
  const depto = departamento
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${periodo}/${depto}/${indicador}`
}

/**
 * Sube el reporte importado tal cual salió del sistema: el nombre original
 * se conserva (es el que se descarga después) y un reimportado con el
 * MISMO nombre lo reemplaza. `upsert` porque el bucket es privado y la
 * política `cierres_gestion` cubre insert Y update.
 */
export async function subirCsvCierros(
  periodo: string,
  departamento: string,
  indicador: string,
  archivo: File
): Promise<{ nombre: string; ruta: string }> {
  const ruta = `${carpetaCsv(periodo, departamento, indicador)}/${archivo.name}`
  const { error } = await supabase.storage
    .from('cierres')
    .upload(ruta, archivo, { upsert: true, contentType: 'text/csv' })
  if (error) throw error
  return { nombre: archivo.name, ruta }
}

/**
 * El reporte importado MÁS RECIENTE del punto: nombre, ruta, contenido y
 * CUÁNDO se importó (`updated_at` del objeto — es la fecha con la que se
 * recalculan los conteos al abrir, para que no cambien con el correr de los
 * días). `null` = todavía no se importó nada.
 *
 * Con `nombre` se busca UN ARCHIVO CONCRETO de la carpeta —lo usa
 * «Objetivos en las ventas», que guarda tres archivos con nombre fijo
 * (`ventas-anterior.csv`, `ventas-actual.csv`, `metas.csv`) y necesita
 * bajar cada uno por su nombre; sin `nombre` sigue siendo el más reciente
 * como siempre.
 *
 * Devuelve el BLOB crudo y no texto: quien restaura decide cómo leerlo
 * (CSV con respaldo a Windows-1252, .xlsx como matriz, .json como
 * respuesta de API) —decodificar acá a ciegas rompía los Excel.
 */
export async function leerCsvCierros(
  periodo: string,
  departamento: string,
  indicador: string,
  nombre?: string
): Promise<{ nombre: string; ruta: string; blob: Blob; creado: string } | null> {
  const carpeta = carpetaCsv(periodo, departamento, indicador)
  const { data: filas, error } = await supabase.storage
    .from('cierres')
    .list(carpeta, { limit: 50, sortBy: { column: 'updated_at', order: 'desc' } })
  if (error) throw error
  const archivo = nombre ? filas?.find((f) => f.name === nombre) : filas?.[0]
  if (!archivo) return null
  const ruta = `${carpeta}/${archivo.name}`
  const { data: blob, error: alBajar } = await supabase.storage.from('cierres').download(ruta)
  if (alBajar) throw alBajar
  return {
    nombre: archivo.name,
    ruta,
    blob,
    creado: archivo.updated_at || archivo.created_at || ''
  }
}

/**
 * La RESPUESTA de una consulta a una API, guardada como evidencia: es el
 * archivo que sostiene el % declarado y el que permite restaurar el
 * desplegable (sólo las filas que no cumplen) después de recargar — un
 * punto de API no trae archivo propio. `consulta.json` se reemplaza en
 * cada consulta.
 *
 * `nombre` lo cambia quien guarda OTRA cosa que una respuesta: el desglose
 * por sucursal de Reporte de monitores usa `desglose.json` para no pisar
 * la evidencia de una consulta.
 */
export async function subirJsonCierros(
  periodo: string,
  departamento: string,
  indicador: string,
  contenido: string,
  nombre = 'consulta.json'
): Promise<{ nombre: string; ruta: string }> {
  const ruta = `${carpetaCsv(periodo, departamento, indicador)}/${nombre}`
  const { error } = await supabase.storage
    .from('cierres')
    .upload(ruta, contenido, { upsert: true, contentType: 'application/json' })
  if (error) throw error
  return { nombre, ruta }
}

/** Baja el reporte importado al equipo del usuario, con su nombre original. */
export async function descargarCsvCierros(ruta: string, nombre: string): Promise<void> {
  const { data, error } = await supabase.storage.from('cierres').download(ruta)
  if (error) throw error
  const url = URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  URL.revokeObjectURL(url)
}

/* --- LAS CAPTURAS de Diseño y publicidad (bucket `cierres`) --------------- */

/**
 * Sube una captura al folder del punto. El nombre original manda —es el que
 * se descarga después— y un re-subido con el MISMO nombre lo reemplaza
 * (`upsert`, igual que los CSV). `contentType` va explícito: el bucket no
 * infiere el tipo de un File del navegador.
 */
export async function subirImagenCierros(
  periodo: string,
  departamento: string,
  indicador: string,
  archivo: File
): Promise<{ nombre: string; ruta: string }> {
  const ruta = `${carpetaCsv(periodo, departamento, indicador)}/${archivo.name}`
  const { error } = await supabase.storage
    .from('cierres')
    .upload(ruta, archivo, { upsert: true, contentType: archivo.type || 'image/png' })
  if (error) throw error
  return { nombre: archivo.name, ruta }
}

/**
 * Las capturas ya subidas al punto, de más reciente a más antigua. Es lo
 * que permite que el % vuelva a ser el de siempre al recargar: con CERO
 * capturas el punto pasa, con al menos una no.
 *
 * Sólo devuelve ARCHIVOS: Supabase también lista los prefijos (carpetas) y
 * mezclarlos haría aparecer una captura que no existe.
 */
export async function listarImagenesCierros(
  periodo: string,
  departamento: string,
  indicador: string
): Promise<{ nombre: string; ruta: string }[]> {
  const carpeta = carpetaCsv(periodo, departamento, indicador)
  const { data, error } = await supabase.storage
    .from('cierres')
    .list(carpeta, { limit: 200, sortBy: { column: 'created_at', order: 'desc' } })
  if (error) throw error
  return (data ?? [])
    .filter((f) => f.name && !f.name.startsWith('.'))
    .map((f) => ({ nombre: f.name, ruta: `${carpeta}/${f.name}` }))
}

/** Quita una captura del punto. */
export async function borrarImagenCierros(ruta: string): Promise<void> {
  const { error } = await supabase.storage.from('cierres').remove([ruta])
  if (error) throw error
}

/**
 * Abre una captura en una pestaña nueva para VERLA.
 *
 * La pestaña se abre ANTES de bajar el archivo y después se le pone la
 * imagen: un `window.open` que viene después de un `await` lo come el
 * bloqueador de ventanas emergentes y se quedaría una pestaña en blanco.
 * La URL temporal se revoca cuando ya se asignó —el navegador ya tiene el
 * binario—, así que no se acumulan objetos en el mapa.
 */
export async function verImagenCierros(ruta: string): Promise<void> {
  const ventana = window.open('', '_blank')
  try {
    const { data, error } = await supabase.storage.from('cierres').download(ruta)
    if (error) throw error
    const url = URL.createObjectURL(data)
    if (ventana) {
      ventana.location.href = url
      setTimeout(() => URL.revokeObjectURL(url), 120_000)
      return
    }
    // Sin pestaña (bloqueada): al menos se baja el archivo.
    const a = document.createElement('a')
    a.href = url
    a.download = ruta.split('/').pop() || 'captura'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    if (ventana) ventana.close()
    throw e
  }
}

/* --- El PDF que firma PRESIDENCIA para el pago (mismo bucket) ------------ */

/** El nombre FIJO del archivo: uno por corte, y un re-subido lo reemplaza. */
const PDF_PRESIDENCIA = 'presidencia.pdf'

/** `2026-11/talento-humano/presidencia.pdf`: la ruta del PDF del corte. */
function rutaPdfPresidencia(periodo: string, departamento: string): string {
  // La carpeta es la MISMA que la de los CSV del corte (mismo slug), con
  // el nombre fijo en el lugar del indicador.
  return carpetaCsv(periodo, departamento, PDF_PRESIDENCIA)
}

/**
 * SUBE EL PDF FIRMADO POR PRESIDENCIA de ese corte: es el documento con el
 * que se paga, así que va con nombre fijo — un re-subido lo reemplaza (el
 * bucket es privado y `cierres_gestion` cubre insert y update).
 */
export async function subirPdfPresidencia(
  periodo: string,
  departamento: string,
  archivo: File
): Promise<{ nombre: string; ruta: string }> {
  const esPdf = archivo.type === 'application/pdf' || archivo.name.toLowerCase().endsWith('.pdf')
  if (!esPdf) throw new Error('El archivo tiene que ser un PDF.')
  const ruta = rutaPdfPresidencia(periodo, departamento)
  const { error } = await supabase.storage
    .from('cierres')
    .upload(ruta, archivo, { upsert: true, contentType: 'application/pdf' })
  if (error) throw error
  return { nombre: PDF_PRESIDENCIA, ruta }
}

/**
 * EL PDF DE PRESIDENCIA de ese corte, si ya está. `null` = todavía no lo
 * subieron (la pantalla sólo entonces ofrece «Ver»).
 */
export async function pdfPresidenciaDe(
  periodo: string,
  departamento: string
): Promise<{ nombre: string; ruta: string } | null> {
  const ruta = rutaPdfPresidencia(periodo, departamento)
  const carpeta = ruta.split('/').slice(0, -1).join('/')
  const { data, error } = await supabase.storage
    .from('cierres')
    .list(carpeta, { limit: 10, sortBy: { column: 'updated_at', order: 'desc' } })
  if (error) throw error
  if (!(data ?? []).some((f) => f.name === PDF_PRESIDENCIA)) return null
  return { nombre: PDF_PRESIDENCIA, ruta }
}
