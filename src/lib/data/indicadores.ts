import { supabase } from '../supabase'
import type { Evaluacion, Respuesta, Item, Foto, Modulo, Opcion, VistaEvaluacion, EstadoEvaluacion, Rol, SucursalOpcion, DepartamentoOpcion, InstanciaGrupo, SucursalModulo, TipoItem, SucursalPermiso } from '../types'
import { claveNormalizada } from './responsables'
import { aplicarPermisosChecklist, type ConfigOpciones } from '../permisosChecklist'
import {
  proporcionItem,
  puntajePonderado,
  promedioPuntajesModulos,
  conSeccionesPonderadas,
  incumplimientosPorResponsable,
  checksFallados,
  opcionCumplida,
  colaboradorCumple,
  colaboradoresQueCuentan,
  opcionesAplicablesColaborador,
  opcionesAplicablesUnidad,
  unidadCumple,
  checkMarcado,
  esSinHablador,
  pesoItem,
  puntosMarcadosPlano,
  redondear3,
  tieneRespuesta,
  valorPorResponsable,
  veredictoItem,
  type BinarioConPuntaje,
  type ValorCumple,
  type ValorChecklist,
  type ValorConciliacion,
  type ValorListaColaboradores,
  type ValorPlano,
  type ValorUnidadChecklist,
  type VeredictoItem
} from '../scoring'
import { lineasDeComentario, textoDeComentarios } from '../comentariosPunto'
import { quitarPathDeValor } from '../evidencias'

export interface FiltrosIndicadores {
  sucursal_ids: string[] | null
  /** Departamentos del filtro: las evaluaciones de departamento no tienen sucursal. */
  departamento_ids?: string[] | null
  desde?: string
  hasta?: string
  modulo_id?: string
  /**
   * Solo evaluaciones cerradas. Una que todavía está abierta no es un resultado:
   * sus respuestas están a medias y su `puntuacion` todavía no existe, así que
   * entra en los promedios como un cero disfrazado y en los contadores como una
   * hecha. Los listados (Historial, Mis evaluaciones) la necesitan a completa,
   * por eso el filtro es opt-in y no la norma.
   */
  soloCerradas?: boolean
  /**
   * Solo evaluaciones de sucursal. El dashboard de un módulo mide sucursales —
   * «Sucursales evaluadas», «Promedio del módulo por sucursal» —, así que una
   * evaluación de departamento ahí adentro no tiene dónde renderizarse y sólo
   * inflaba «Evaluaciones en el rango».
   */
  soloSucursales?: boolean
  /**
   * Solo evaluaciones de departamento: el corte contrario al anterior. El
   * Historial lo usa para su selector Sucursal/Departamento de la barra
   * superior —separar la lista en dos—, y el espejo se consigue con
   * `soloSucursales`. Se declara aparte de `departamento_ids` porque éste
   * acota a departamentos CONCRETOS y éste sólo pide la clase de unidad.
   */
  soloDepartamentos?: boolean
}

/**
 * Id de la UNIDAD de una evaluación: su sucursal o su departamento.
 *
 * Una evaluación mide una unidad y solo una. Las opciones marcadas por unidad
 * viven en dos tablas (`sucursal_opciones` y `departamento_opciones`), pero se
 * cargan juntas en una sola lista y las de departamento entran con su id en
 * `sucursal_id`: no pueden cruzarse porque son UUIDs de tablas distintas. Con
 * esta función el puntaje se calcula igual en los dos casos sin duplicar la
 * lógica de puntuación.
 */
export function unidadDe(ev: Pick<Evaluacion, 'sucursal_id' | 'departamento_id'>): string {
  return ev.departamento_id ?? ev.sucursal_id ?? ''
}

/** Junta las opciones marcadas de sucursales y de departamentos (ver `unidadDe`). */
function opcionesDeUnidades(sucursales: SucursalOpcion[], departamentos: DepartamentoOpcion[]): SucursalOpcion[] {
  if (!departamentos.length) return sucursales
  return [
    ...sucursales,
    ...departamentos.map((o) => ({
      id: o.id,
      sucursal_id: o.departamento_id,
      item_id: o.item_id,
      opcion_id: o.opcion_id,
      activa: o.activa,
      created_at: o.created_at
    }))
  ]
}

export interface ConjuntoDatos {
  evaluaciones: VistaEvaluacion[]
  respuestas: Respuesta[]
  items: Item[]
  modulos: Modulo[]
  fotos: Foto[]
  sucursalOpciones: SucursalOpcion[]
  /**
   * Permisos de las sucursales del conjunto. Alimentan los ítems CHECKLIST con
   * origen en permisos: sin ellos el ítem se recorta a vacío y no puntúa.
   * Opcional para no romper consumidores que sólo recalculan puntaje genérico.
   */
  sucursalPermisos?: SucursalPermiso[]
  instancias: InstanciaGrupo[]
}

export interface DetalleEvaluacion {
  evaluacion: VistaEvaluacion
  respuestas: Respuesta[]
  items: Item[]
  modulos: Modulo[]
  fotos: Foto[]
  sucursalOpciones: SucursalOpcion[]
  /** Permisos de la sucursal de la evaluación (ver `ConjuntoDatos.sucursalPermisos`). */
  sucursalPermisos?: SucursalPermiso[]
  instancias: InstanciaGrupo[]
}

/** Datos de perfil (nombre + última subida a la nube) de los ids indicados. */
export async function listarPerfilesSync(
  ids: string[]
): Promise<Record<string, { nombre: string; ultima_sync: string | null; rol: Rol }>> {
  const out: Record<string, { nombre: string; ultima_sync: string | null; rol: Rol }> = {}
  if (!ids.length) return out
  const { data } = await supabase.from('profiles').select('id,nombre,ultima_sync,rol').in('id', ids)
  for (const p of (data ?? []) as { id: string; nombre: string; ultima_sync: string | null; rol: Rol }[]) {
    out[p.id] = { nombre: p.nombre, ultima_sync: p.ultima_sync ?? null, rol: p.rol }
  }
  return out
}

const SELECT_EVALUACION = '*, sucursal:sucursales(id,nombre,shop_id,branch_id,direccion), departamento:departamentos_centralizados(id,nombre), aperturador:profiles!evaluaciones_aperturada_por_fkey(id,nombre)'

export async function obtenerEvaluacion(id: string): Promise<DetalleEvaluacion | null> {
  const { data: ev } = await supabase
    .from('evaluaciones')
    .select(SELECT_EVALUACION)
    .eq('id', id)
    .maybeSingle()
  if (!ev) return null
  const evaluacion = ev as VistaEvaluacion

  // El orden tiene que ser el del Promise.all: permisos antes que instancias.
  // Invertirlos deja `instancias` con filas de permisos y `sucursalPermisos` con
  // registros de sección: las secciones no encuentran sus instancias y el detalle
  // las oculta enteras.
  const [resp, itemsResp, mods, fotos, opcionesSuc, opcionesDep, permisos, instancias] = await Promise.all([
    supabase.from('respuestas').select('*').eq('evaluacion_id', id),
    (async () => {
      const rr = (await supabase.from('respuestas').select('item_id').eq('evaluacion_id', id)).data ?? []
      const itemIds = Array.from(new Set((rr as { item_id: string }[]).map((r) => r.item_id)))
      if (!itemIds.length) return [] as Item[]
      const it = ((await supabase.from('items').select('*').in('id', itemIds)).data ?? []) as Item[]
      const padresIds = Array.from(new Set(it.map((i) => i.padre_id).filter((p): p is string => !!p)))
      if (!padresIds.length) return it
      const padres = ((await supabase.from('items').select('*').in('id', padresIds)).data ?? []) as Item[]
      return [...it, ...padres]
    })(),
    supabase.from('modulos').select('*').order('orden'),
    supabase.from('fotos').select('*').eq('evaluacion_id', id),
    // Las opciones marcadas por unidad: se consultan solo las de la unidad de
    // la evaluación (sucursal O departamento); la otra tabla no aplica.
    evaluacion.sucursal_id
      ? supabase.from('sucursal_opciones').select('*').eq('sucursal_id', evaluacion.sucursal_id).eq('activa', true)
      : Promise.resolve({ data: [] }),
    evaluacion.departamento_id
      ? supabase.from('departamento_opciones').select('*').eq('departamento_id', evaluacion.departamento_id).eq('activa', true)
      : Promise.resolve({ data: [] }),
    // Permisos de la sucursal: sólo existen para sucursales, no para departamentos.
    evaluacion.sucursal_id
      ? supabase.from('sucursal_permisos').select('*').eq('sucursal_id', evaluacion.sucursal_id)
      : Promise.resolve({ data: [] }),
    supabase.from('instancias_grupo').select('*').eq('evaluacion_id', id).order('orden')
  ])

  // EL TIPO CON EL QUE SE CONTESTÓ. `items.tipo` es UNA fila compartida por
  // todas las evaluaciones: si alguien cambia el tipo de un ítem ya creado,
  // las respuestas viejas quedan con un valor que el tipo nuevo no sabe
  // leer y la pantalla las mostraba vacías — parecía que se había borrado
  // todo, cuando los datos seguían ahí. Cada respuesta se lee con el tipo
  // con el que se contestó; `tipo` null (filas anteriores a este campo)
  // manda el del ítem, como hasta ahora.
  const tipoContestado = new Map<string, string>()
  for (const r of (resp.data ?? []) as { item_id: string; tipo?: string | null }[]) {
    if (r.tipo) tipoContestado.set(r.item_id, r.tipo)
  }
  const items = ((itemsResp ?? []) as Item[]).map((it) => {
    const t = tipoContestado.get(it.id)
    return t && t !== it.tipo ? { ...it, tipo: t as TipoItem } : it
  })
  const modulos = ((mods.data ?? []) as Modulo[]).filter((m) => items.some((i) => i.modulo_id === m.id))

  return {
    evaluacion,
    respuestas: (resp.data ?? []) as Respuesta[],
    items,
    modulos,
    fotos: (fotos.data ?? []) as Foto[],
    sucursalOpciones: opcionesDeUnidades(
      (opcionesSuc.data ?? []) as SucursalOpcion[],
      (opcionesDep.data ?? []) as DepartamentoOpcion[]
    ),
    sucursalPermisos: (permisos.data ?? []) as SucursalPermiso[],
    instancias: (instancias.data ?? []) as InstanciaGrupo[]
  }
}

/**
 * Ítems que componen un módulo dentro de una lista completa: los respondedidos más sus
 * contenedores (grupos CONTENEDOR que no generan respuestas). Incluir los contenedores es
 * necesario para conservar instancias (p. ej. placas de vehículos), cuyo item_id apunta al
 * contenedor y no a ítems individuales, al filtrar por módulo.
 */
export function itemsDelModulo(todosItems: Item[], moduloId: string): Item[] {
  const ids = new Set<string>()
  for (const i of todosItems) {
    if (i.modulo_id !== moduloId) continue
    ids.add(i.id)
    if (i.padre_id) ids.add(i.padre_id)
  }
  return todosItems.filter((i) => ids.has(i.id))
}

/**
 * Módulos que tienen algo respondido en esta evaluación, en el orden en que
 * salen en el PDF.
 *
 * Es lo mismo que deja `detalle.modulos`, pero sin traer respuestas ni fotos:
 * el selector de qué exportar tiene que ofrecer los módulos *antes* de que el
 * usuario elija, y en las pantallas de listado la evaluación todavía no está
 * cargada. Por eso van en tandas: una evaluación larga pasa de los 100 ids y la
 * petición se corta.
 */
export async function modulosRespondidos(evaluacionId: string): Promise<Modulo[]> {
  const { data: resp } = await supabase
    .from('respuestas')
    .select('item_id')
    .eq('evaluacion_id', evaluacionId)
  const itemIds = Array.from(new Set((resp ?? []).map((r) => (r as { item_id: string }).item_id).filter(Boolean)))
  if (!itemIds.length) return []
  const moduloIds = new Set<string>()
  for (let i = 0; i < itemIds.length; i += 100) {
    const tanda = itemIds.slice(i, i + 100)
    const { data: items } = await supabase.from('items').select('id, modulo_id').in('id', tanda)
    for (const item of items ?? []) {
      const moduloId = (item as { modulo_id: string | null }).modulo_id
      if (moduloId) moduloIds.add(moduloId)
    }
  }
  if (!moduloIds.size) return []
  const { data: mods } = await supabase.from('modulos').select('*').in('id', Array.from(moduloIds))
  return ((mods ?? []) as Modulo[]).sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre))
}

/**
 * Filas por página al traer tablas grandes y ids por tanda al buscar ítems.
 *
 * Son dos límites distintos y por eso dos constantes: `.range()` se corta contra
 * el máximo de filas que devuelve PostgREST (1000 por defecto en Supabase, y el
 * tope es del proyecto, no de la consulta), mientras que `.in('id', ...)` se
 * corta por longitud de URL — de ahí que `modulosRespondidos` ya fuera de 100 en
 * 100.
 */
const FILAS_POR_PAGINA = 1000
const IDS_POR_TANDA = 100

/**
 * Trae TODAS las filas de una consulta, paginando con `.range()`.
 *
 * PostgREST devuelve como máximo el `max-rows` del proyecto y **corta en
 * silencio**: no avisa, no hay error, sólo menos filas de las que pediste. Eso
 * rompía el historial: `consultarEvaluaciones` junta las respuestas de todo el
 * rango en una sola consulta, así que con un rango de meses eso supera el tope y
 * el puntaje en curso se calculaba con un subconjunto —y, como la consulta no
 * tenía orden, con un subconjunto distinto en cada recarga. El detalle no se
 * cortaba porque pide una evaluación cada vez, y por eso los dos números no
 * coincidían.
 *
 * `pagina` arma la cadena completa (filtros, `.order()` y `.range()`). El orden
 * por una columna única garantiza que las páginas no se pisen ni se salten filas.
 */
async function traerTodo<T>(
  pagina: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null }>
): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += FILAS_POR_PAGINA) {
    const { data } = await pagina(desde, desde + FILAS_POR_PAGINA - 1)
    const lote = (data ?? []) as T[]
    filas.push(...lote)
    if (lote.length < FILAS_POR_PAGINA) return filas
  }
}

/**
 * Ítems con alguna respuesta, más sus contenedores padre.
 *
 * Los padres no generan respuestas pero sí puntúan como grupo, así que tienen
 * que estar en la lista: si falta una sección, cada hijo pesa por su cuenta y el
 * número que se ve en el historial no es el que queda al cerrar.
 *
 * Se calcula de las MISMAS filas de respuestas que van a alimentar el puntaje.
 * Antes se volvían a pedir en una segunda consulta: los dos pedidos podían caer
 * en cortes distintos del máximo de filas y dejar respuestas sin ítem.
 */
async function traerItemsRespondidos(respuestas: { item_id: string }[]): Promise<Item[]> {
  const itemIds = Array.from(new Set(respuestas.map((r) => r.item_id)))
  if (!itemIds.length) return []
  const it: Item[] = []
  for (let i = 0; i < itemIds.length; i += IDS_POR_TANDA) {
    const tanda = itemIds.slice(i, i + IDS_POR_TANDA)
    const { data } = await supabase.from('items').select('*').in('id', tanda)
    it.push(...((data ?? []) as Item[]))
  }
  const padresIds = Array.from(new Set(it.map((i) => i.padre_id).filter((p): p is string => !!p)))
  if (!padresIds.length) return it
  const padres: Item[] = []
  for (let i = 0; i < padresIds.length; i += IDS_POR_TANDA) {
    const tanda = padresIds.slice(i, i + IDS_POR_TANDA)
    const { data } = await supabase.from('items').select('*').in('id', tanda)
    padres.push(...((data ?? []) as Item[]))
  }
  return [...it, ...padres]
}

export async function consultarEvaluaciones(f: FiltrosIndicadores): Promise<ConjuntoDatos> {
  let query = supabase
    .from('evaluaciones')
    .select(SELECT_EVALUACION)
    .order('fecha', { ascending: false })

  const sucursales = f.sucursal_ids && f.sucursal_ids.length ? f.sucursal_ids : null
  const departamentos = f.departamento_ids && f.departamento_ids.length ? f.departamento_ids : null
  if (sucursales) query = query.in('sucursal_id', sucursales)
  if (departamentos) query = query.in('departamento_id', departamentos)
  if (f.soloCerradas) query = query.eq('estado', 'CERRADA')
  if (f.soloSucursales) query = query.is('departamento_id', null)
  // Espejo de `soloSucursales`: una evaluación de DEPARTAMENTO es la que no
  // tiene sucursal (`sucursal_id` en null) y lleva `departamento_id`; la de
  // sucursal es al revés. Un `.not(...)` acá traería justo las sucursales.
  if (f.soloDepartamentos) query = query.is('sucursal_id', null)
  if (f.desde) query = query.gte('fecha', f.desde)
  if (f.hasta) query = query.lte('fecha', f.hasta)

  const { data: evals, error } = await query
  // Un error de PostgREST no trae filas: ignorarlo hacía que cualquier falla
  // (permiso, columna que ya no existe, red) se leyera en pantalla como «aún
  // no hay datos», que es un falso. Se propaga y cada pantalla decide qué decir.
  if (error) throw new Error(`No se pudieron leer las evaluaciones: ${error.message}`)
  const evaluaciones = (evals ?? []) as VistaEvaluacion[]
  const vacio: ConjuntoDatos = { evaluaciones: [], respuestas: [], items: [], modulos: [], fotos: [], sucursalOpciones: [], instancias: [] }
  if (!evaluaciones.length) return vacio

  const ids = evaluaciones.map((e) => e.id)
  const sucursalIds = Array.from(new Set(evaluaciones.map((e) => e.sucursal_id).filter((s): s is string => !!s)))
  const departamentoIds = Array.from(new Set(evaluaciones.map((e) => e.departamento_id).filter((d): d is string => !!d)))

  const [respuestas, fot, mods, opcionesSuc, opcionesDep, instancias, permisos] = await Promise.all([
    // Paginado y ordenado: el rango puede traer más filas que el máximo que
    // devuelve PostgREST, y sin orden el corte cae en un subconjunto distinto
    // cada vez (el puntaje "bailaba" de una recarga a otra).
    traerTodo<Respuesta>((desde, hasta) =>
      supabase.from('respuestas').select('*').in('evaluacion_id', ids).order('id').range(desde, hasta)
    ),
    traerTodo<Foto>((desde, hasta) =>
      supabase
        .from('fotos')
        .select('*')
        .in('evaluacion_id', ids)
        .order('created_at', { ascending: false })
        .order('id')
        .range(desde, hasta)
    ),
    supabase.from('modulos').select('*').order('orden'),
    sucursalIds.length
      ? supabase.from('sucursal_opciones').select('*').in('sucursal_id', sucursalIds).eq('activa', true)
      : Promise.resolve({ data: [] }),
    departamentoIds.length
      ? supabase.from('departamento_opciones').select('*').in('departamento_id', departamentoIds).eq('activa', true)
      : Promise.resolve({ data: [] }),
    traerTodo<InstanciaGrupo>((desde, hasta) =>
      supabase.from('instancias_grupo').select('*').in('evaluacion_id', ids).order('orden').order('id').range(desde, hasta)
    ),
    // Permisos de todas las sucursales del rango: una sola petición porque los
    // ítems CHECKLIST con origen en permisos se recalcularán por evaluación.
    sucursalIds.length
      ? supabase.from('sucursal_permisos').select('*').in('sucursal_id', sucursalIds)
      : Promise.resolve({ data: [] })
  ])

  // Los ítems salen de las MISMAS respuestas que van al puntaje: pedirlos otra
  // vez era una segunda consulta que podía caer en un corte distinto.
  const todosItems = await traerItemsRespondidos(respuestas)
  const todosModulos = (mods.data ?? []) as Modulo[]
  const sucursalOpciones = opcionesDeUnidades(
    (opcionesSuc.data ?? []) as SucursalOpcion[],
    (opcionesDep.data ?? []) as DepartamentoOpcion[]
  )
  const sucursalPermisos = (permisos.data ?? []) as SucursalPermiso[]
  const evaluacionesActualizadas = conPuntajesRecalculados(evaluaciones, respuestas, todosItems, sucursalOpciones, sucursalPermisos)
  // Ítems del rango: los respondidos MÁS sus contenedores padre, como en
  // `obtenerEvaluacion`. Dejarlos afuera rompe el puntaje: una sección pesa como
  // grupo con su propio puntaje, así que si no está en la lista cada hijo pesa
  // por su cuenta y el número que se ve en el historial no es el que queda al
  // cerrar (ni el que imprime el PDF).
  const items = todosItems

  if (f.modulo_id) {
    // El módulo se compone de ítems respondidos + sus contenedores (grupos sin respuestas).
    // Incluir los contenedores es necesario para conservar instancias (p. ej. placas de vehículos),
    // cuyo item_id apunta al contenedor y no a ítems individuales.
    const itemsModulo = itemsDelModulo(todosItems, f.modulo_id)
    const idsItemsModulo = new Set(itemsModulo.map((i) => i.id))
    const respModulo = respuestas.filter((r) => idsItemsModulo.has(r.item_id))
    return {
      evaluaciones: evaluacionesActualizadas,
      respuestas: respModulo,
      items: itemsModulo,
      modulos: todosModulos.filter((m) => m.id === f.modulo_id),
      fotos: fot.filter((f2) => idsItemsModulo.has(f2.item_id)),
      sucursalOpciones,
      sucursalPermisos,
      instancias: instancias.filter((ins) => idsItemsModulo.has(ins.item_id))
    }
  }

  return {
    evaluaciones: evaluacionesActualizadas,
    respuestas,
    items,
    modulos: todosModulos.filter((m) => items.some((i) => i.modulo_id === m.id)),
    fotos: fot.filter((f2) => items.some((i) => i.id === f2.item_id)),
    sucursalOpciones,
    sucursalPermisos,
    instancias
  }
}

export interface ResumenEvaluacion {
  puntaje: number | null
  itemsBinarios: number
  itemsBinariosOk: number
}

export function puntajeModuloDeRespuestas(
  respuestas: Pick<Respuesta, 'item_id' | 'valor'>[],
  items: Item[],
  moduloId: string,
  sucursalId: string,
  sucursalOpciones: SucursalOpcion[] = [],
  sucursalPermisos: SucursalPermiso[] = []
): number | null {
  const itemDe = new Map(items.map((item) => [item.id, item]))
  const binarios: { item: Item; cumple: number }[] = []
  const conf: ConfigOpciones = { sucursalOpciones, sucursalPermisos }
  for (const respuesta of respuestas) {
    const item = itemDe.get(respuesta.item_id)
    if (!item || item.modulo_id !== moduloId) continue
    const cumple = proporcionItem(aplicarOpcionesSucursal(item, sucursalId, conf), respuesta.valor)
    if (cumple === null) continue
    binarios.push({ item, cumple })
  }
  if (!binarios.length) return null
  return puntajePonderado(conSeccionesPonderadas(items, binarios))
}

/**
 * Deja un ítem con las opciones que le corresponden a la unidad: primero las
 * que se generan desde sus permisos (si el ítem tiene origen en permisos) y
 * después, sólo si no pasó por ahí, el recorte a las marcadas a mano.
 *
 * `unidadId` es el id de la sucursal o del departamento de la evaluación (ver
 * `unidadDe`); la lista de opciones marcadas puede traer las dos clases porque
 * las de departamento entran con su id en `sucursal_id`.
 *
 * Exportado para el seguimiento por evaluación (`seguimientoEvaluaciones.ts`):
 * una nota calculada sin pasar por acá saldría distinta de la que pinta el
 * detalle, porque el recorte de opciones cambia cuánto pesa cada punto.
 */
export function aplicarOpcionesSucursal(item: Item, unidadId: string, conf: ConfigOpciones): Item {
  if (item.tipo !== 'CHECKLIST') return item
  const conPermisos = aplicarPermisosChecklist(item, unidadId, conf)
  if (conPermisos !== item) return conPermisos
  const sucursalOpciones = conf.sucursalOpciones ?? []
  if (!item.opciones?.length) return item
  const ids = sucursalOpciones.filter((o) => o.sucursal_id === unidadId && o.item_id === item.id).map((o) => o.opcion_id)
  if (!ids.length) return item
  return { ...item, opciones: item.opciones.filter((o) => ids.includes(o.id)) }
}

export function resumirEvaluacion(
  ev: Evaluacion,
  resps: Respuesta[],
  items: Item[],
  sucursalOpciones: SucursalOpcion[] = [],
  sucursalPermisos: SucursalPermiso[] = []
): ResumenEvaluacion {
  const conf: ConfigOpciones = { sucursalOpciones, sucursalPermisos }
  const rr = resps
    .filter((r) => r.evaluacion_id === ev.id)
    .map((r) => {
      const item = items.find((i) => i.id === r.item_id)
      return item ? { item: aplicarOpcionesSucursal(item, unidadDe(ev), conf), valor: r.valor } : null
    })
    .filter((x): x is { item: Item; valor: unknown } => !!x)

  const binarios = rr
    .map((r) => ({ item: r.item, cumple: proporcionItem(r.item, r.valor) }))
    .filter((b): b is { item: Item; cumple: number } => b.cumple !== null)
  const moduloIds = [...new Set(binarios.map((binario) => binario.item.modulo_id))]
  const puntajesModulo = moduloIds.map((moduloId) => {
    const binariosModulo = binarios.filter((binario) => binario.item.modulo_id === moduloId)
    const itemsModulo = items.filter((item) => item.modulo_id === moduloId)
    return puntajePonderado(conSeccionesPonderadas(itemsModulo, binariosModulo))
  })
  const puntaje = promedioPuntajesModulos(puntajesModulo) ?? ev.puntuacion

  return { puntaje, itemsBinarios: binarios.length, itemsBinariosOk: binarios.filter((b) => b.cumple === 1).length }
}

/** Usa el mismo puntaje recalculado que el detalle, no el valor histórico almacenado al cerrar. */
export function conPuntajesRecalculados(
  evaluaciones: VistaEvaluacion[],
  respuestas: Respuesta[],
  items: Item[],
  sucursalOpciones: SucursalOpcion[] = [],
  sucursalPermisos: SucursalPermiso[] = []
): VistaEvaluacion[] {
  return evaluaciones.map((evaluacion) => ({
    ...evaluacion,
    puntuacion: resumirEvaluacion(evaluacion, respuestas, items, sucursalOpciones, sucursalPermisos).puntaje
  }))
}

/** Puntaje en curso de una evaluación a partir de sus respuestas (mismas reglas que al cerrar):
 *  muestra el avance mientras los evaluadores responden. `respondidos` = ítems puntuables con respuesta. */
export function puntajeEnCurso(
  ev: Evaluacion,
  resps: Respuesta[],
  items: Item[],
  sucursalOpciones: SucursalOpcion[] = [],
  sucursalPermisos: SucursalPermiso[] = []
): { puntaje: number | null; respondidos: number } {
  const r = resumirEvaluacion(ev, resps, items, sucursalOpciones, sucursalPermisos)
  return { puntaje: r.puntaje, respondidos: r.itemsBinarios }
}

export interface PuntajeModulo {
  modulo_id: string
  nombre: string
  puntaje: number | null
  evaluaciones: number
}

export function puntajePorModulo(
  datos: ConjuntoDatos
): PuntajeModulo[] {
  const sucursalDeEval = new Map(datos.evaluaciones.map((e) => [e.id, unidadDe(e)]))
  const acum = new Map<string, { modulo_id: string; nombre: string; binarios: { item: Item; cumple: number }[]; evals: Set<string> }>()
  for (const r of datos.respuestas) {
    const item = datos.items.find((i) => i.id === r.item_id)
    if (!item) continue
    const sucursalId = sucursalDeEval.get(r.evaluacion_id)
    const bin = proporcionItem(sucursalId ? aplicarOpcionesSucursal(item, sucursalId, datos) : item, r.valor)
    if (bin === null) continue
    const nombre = datos.modulos.find((mm) => mm.id === item.modulo_id)?.nombre ?? 'Módulo'
    let a = acum.get(item.modulo_id)
    if (!a) {
      a = { modulo_id: item.modulo_id, nombre, binarios: [], evals: new Set() }
      acum.set(item.modulo_id, a)
    }
    a.binarios.push({ item, cumple: bin })
    a.evals.add(r.evaluacion_id)
  }
  return Array.from(acum.values())
    .map(({ modulo_id, nombre, binarios, evals }) => {
      const conSecciones = conSeccionesPonderadas(datos.items, binarios)
      return {
        modulo_id,
        nombre,
        puntaje: puntajePonderado(conSecciones),
        evaluaciones: evals.size
      }
    })
    .sort((a, b) => (b.puntaje ?? 0) - (a.puntaje ?? 0))
}

export interface MedidorModulo {
  modulo_id: string
  nombre: string
  /** Promedio del puntaje (0-100) de la última evaluación de cada UNIDAD (sucursal o departamento) que midió el módulo, o null si no hay datos. */
  promedio: number | null
  /** Sucursales que entraron al promedio. */
  sucursales: number
  /** Departamentos que entraron al promedio. Se cuentan aparte porque el rótulo de abajo no puede decir "sucursales" si lo que hay son departamentos. */
  departamentos: number
  /** Sucursales con el módulo activo sin evaluación con puntaje (o sin ítems del módulo respondidos) en el rango. */
  sinDatos: number
}

/** Puntaje ponderado de un módulo dentro de una evaluación puntual. */
function puntajeModuloEnEvaluacion(
  datos: ConjuntoDatos,
  ev: Evaluacion,
  moduloId: string,
  respuestasDe: Map<string, Respuesta[]>,
  itemDe: Map<string, Item>
): number | null {
  return puntajeModuloDeRespuestas(
    respuestasDe.get(ev.id) ?? [],
    [...itemDe.values()],
    moduloId,
    unidadDe(ev),
    datos.sucursalOpciones,
    datos.sucursalPermisos
  )
}

/**
 * Promedio de la última evaluación de cada sucursal que tenga el módulo activo
 * (`sucursal_modulos.activa`, dentro de las sucursales visibles). Solo se
 * consideran evaluaciones ya puntuadas (`puntuacion != null`); de cada sucursal
 * se toma la más reciente (por fecha, desempate por created_at) que haya medido
 * el módulo. Si el módulo no tiene sucursales configuradas, se usan las
 * sucursales con datos del módulo en el rango, para evitar relojes en blanco.
 */
/**
 * Sucursales evaluadas del módulo: solo cuentan las sucursales que tienen el
 * módulo habilitado (`sucursal_modulos.activa`; sin filas activas para la
 * sucursal aplican todos los módulos) Y cuya evaluación en el rango tiene
 * respuestas de ítems de ese módulo. Sin respuestas del módulo no cuenta.
 */
export function sucursalesConModuloEvaluado(
  datos: ConjuntoDatos,
  moduloId: string,
  sucursalModulos: SucursalModulo[]
): number {
  // Módulos activos por sucursal según la configuración.
  const activosPorSucursal = new Map<string, Set<string>>()
  for (const sm of sucursalModulos) {
    if (!sm.activa) continue
    const arr = activosPorSucursal.get(sm.sucursal_id) ?? new Set<string>()
    arr.add(sm.modulo_id)
    activosPorSucursal.set(sm.sucursal_id, arr)
  }
  const habilitado = (sucursalId: string): boolean => {
    const ids = activosPorSucursal.get(sucursalId)
    // Sin filas activas para esa sucursal => aplican TODOS los módulos.
    if (ids === undefined || ids.size === 0) return true
    return ids.has(moduloId)
  }
  // Evaluaciones que tienen al menos una respuesta de ítems del módulo.
  const idsItemsModulo = new Set(datos.items.filter((i) => i.modulo_id === moduloId).map((i) => i.id))
  const conRespuestas = new Set<string>()
  for (const r of datos.respuestas) {
    if (!idsItemsModulo.has(r.item_id)) continue
    conRespuestas.add(r.evaluacion_id)
  }
  const resultado = new Set<string>()
  for (const e of datos.evaluaciones) {
    // Este indicador cuenta SUCURSALES: una evaluación de departamento no tiene
    // sucursal y se cuenta en su propia vía.
    if (!e.sucursal_id) continue
    if (!conRespuestas.has(e.id)) continue
    if (!habilitado(e.sucursal_id)) continue
    resultado.add(e.sucursal_id)
  }
  return resultado.size
}

/**
 * Ídem para departamentos, que es lo que mide un módulo como Flota Vehicular.
 *
 * Van aparte de `sucursalesConModuloEvaluado` porque no hay `sucursal_modulos`
 * que consultear: los departamentos no se "configuran" por sucursal, así que no
 * existe el caso «habilitado y sin datos». O midieron el módulo o no aparecen.
 */
export function departamentosConModuloEvaluado(datos: ConjuntoDatos, moduloId: string): number {
  const idsItemsModulo = new Set(datos.items.filter((i) => i.modulo_id === moduloId).map((i) => i.id))
  const conRespuestas = new Set<string>()
  for (const r of datos.respuestas) {
    if (!idsItemsModulo.has(r.item_id)) continue
    conRespuestas.add(r.evaluacion_id)
  }
  const resultado = new Set<string>()
  for (const e of datos.evaluaciones) {
    if (!e.departamento_id) continue
    if (!conRespuestas.has(e.id)) continue
    resultado.add(e.departamento_id)
  }
  return resultado.size
}

/**
 * Un reloj por módulo activo.
 *
 * Cada evaluación mide su **unidad** —la sucursal o el departamento, ver
 * `unidadDe`— y de cada unidad se toma la evaluación más reciente que haya
 * medido el módulo. Las sucursales pasan por `sucursal_modulos`: si el módulo
 * no está activo en una sucursal, esa sucursal no cuenta.
 *
 * Los departamentos no tienen `sucursal_modulos`, así que no pueden estar
 * "configurados y sin datos": o midieron el módulo o no aparecen. Por eso
 * entran siempre que midan. Sin esto, un módulo que sólo se evalúa por
 * departamento —Flota Vehicular, por ejemplo— quedaba en blanco aunque tuviera
 * evaluaciones encima.
 *
 * Se cuentan por separado porque el rótulo debajo no puede decir "sucursales"
 * si lo que entró al promedio fue un departamento.
 */
export function medidoresPorModulo(
  datos: ConjuntoDatos,
  modulos: { id: string; nombre: string }[],
  sucursalesVisibles: { id: string }[],
  sucursalModulos: SucursalModulo[],
  departamentosVisibles: { id: string }[] = []
): MedidorModulo[] {
  const visibles = new Set(sucursalesVisibles.map((s) => s.id))
  const visiblesDep = new Set(departamentosVisibles.map((d) => d.id))
  const itemDe = new Map<string, Item>()
  const moduloDeItem = new Map<string, string>()
  for (const i of datos.items) {
    itemDe.set(i.id, i)
    moduloDeItem.set(i.id, i.modulo_id)
  }
  const respuestasDe = new Map<string, Respuesta[]>()
  for (const r of datos.respuestas) {
    const arr = respuestasDe.get(r.evaluacion_id) ?? []
    arr.push(r)
    respuestasDe.set(r.evaluacion_id, arr)
  }
  const evalsPorUnidad = new Map<string, Evaluacion[]>()
  const esDepartamento = new Set<string>()
  for (const e of datos.evaluaciones) {
    if (e.puntuacion == null) continue
    const unidad = unidadDe(e)
    if (!unidad) continue
    if (e.departamento_id) esDepartamento.add(unidad)
    const arr = evalsPorUnidad.get(unidad) ?? []
    arr.push(e)
    evalsPorUnidad.set(unidad, arr)
  }
  for (const arr of evalsPorUnidad.values()) {
    arr.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.created_at.localeCompare(a.created_at))
  }
  const activosPorModulo = new Map<string, string[]>()
  for (const sm of sucursalModulos) {
    if (!sm.activa || !visibles.has(sm.sucursal_id)) continue
    const arr = activosPorModulo.get(sm.modulo_id) ?? []
    arr.push(sm.sucursal_id)
    activosPorModulo.set(sm.modulo_id, arr)
  }
  const evaluaModulo = (evId: string, moduloId: string): boolean =>
    (respuestasDe.get(evId) ?? []).some((r) => moduloDeItem.get(r.item_id) === moduloId)

  return modulos.map((m) => {
    const miembros = activosPorModulo.get(m.id) ?? []
    // Sin configuración de sucursales para el módulo: no se puede adivinar qué
    // sucursales aplican, así que entran las que lo midieron.
    if (!miembros.length) {
      for (const [unidad, arr] of evalsPorUnidad) {
        if (esDepartamento.has(unidad)) continue
        if (!visibles.has(unidad)) continue
        if (arr.some((ev) => evaluaModulo(ev.id, m.id))) miembros.push(unidad)
      }
    }
    // Los departamentos entran aunque haya configuración de sucursales: no hay
    // `sucursal_modulos` que los deje afuera, y dejarlos fuera era lo que
    // apagaba el reloj de un módulo evaluado sólo por departamento.
    for (const [unidad, arr] of evalsPorUnidad) {
      if (!esDepartamento.has(unidad)) continue
      if (!visiblesDep.has(unidad)) continue
      if (arr.some((ev) => evaluaModulo(ev.id, m.id))) miembros.push(unidad)
    }
    let suma = 0
    let conDatos = 0
    let sucursales = 0
    let departamentos = 0
    let sinDatos = 0
    for (const unidad of new Set(miembros)) {
      const arr = evalsPorUnidad.get(unidad)
      let puntaje: number | null = null
      if (arr) {
        for (const ev of arr) {
          const p = puntajeModuloEnEvaluacion(datos, ev, m.id, respuestasDe, itemDe)
          if (p != null) {
            puntaje = p
            break
          }
        }
      }
      if (puntaje == null) {
        sinDatos++
        continue
      }
      suma += puntaje
      conDatos++
      if (esDepartamento.has(unidad)) departamentos++
      else sucursales++
    }
    return {
      modulo_id: m.id,
      nombre: m.nombre,
      promedio: conDatos ? Math.round((suma / conDatos) * 100) / 100 : null,
      sucursales,
      departamentos,
      sinDatos
    }
  })
}

export interface ResumenOpcionChecklist {
  id: string
  etiqueta: string
  tipo_respuesta: 'CHECK' | 'RANGO' | null
  minimo: number | null
  unidad: string | null
  /** Nº de muestras puntuables en las que la opción estuvo presente (esperada). */
  veces: number
  /** De esas veces, en cuántas quedó cumplida. */
  cumplida: number
}

export interface ResumenConciliacion {
  /** Productos escaneados puntuables (con teórica > 0 y física ingresada). */
  total: number
  /** Productos donde la cantidad física coincide con la teórica. */
  conciliados: number
  /** % de productos sin coincidir (tasa de descuadre agregada). null si no hay productos. */
  tasaDescuadre: number | null
}

export interface ResumenItemModulo {
  item: Item
  /** Peso del ítem en el módulo (0 si no tiene peso configurado). */
  peso: number
  /** Nº total de respuestas guardadas para el ítem en el rango. */
  respondidas: number
  /** Nº de respuestas puntuables (entran al puntaje). */
  muestras: number
  /** Suma de proporciones (0..1 por muestra). Para binarios = nº de muestras que cumplen. */
  ok: number
  /** Proporción promedio 0..1 (ok / muestras). null si no hay muestras. */
  promedio: number | null
  /** Solo LISTA_COLABORADORES: total de trabajadores revisados que entran en el puntaje y cuántos cumplen. */
  colaboradores?: { total: number; ok: number }
  /** Solo UNIDAD_CHECKLIST: total de unidades evaluadas y cuántas cumplen. */
  unidades?: { total: number; ok: number }
  /** Solo CONCILIACION: desglose de productos escaneados y conciliados. */
  conciliacion?: ResumenConciliacion
  /** Solo CHECKLIST: cumplimiento por opción a lo largo de las muestras. */
  opciones?: ResumenOpcionChecklist[]
}

interface AcumuladoOpcion {
  id: string
  etiqueta: string
  tipo_respuesta: 'CHECK' | 'RANGO' | null
  minimo: number | null
  unidad: string | null
  veces: number
  cumplida: number
}

interface AcumuladoItem {
  respondidas: number
  muestras: number
  ok: number
  colabTotal: number
  colabOk: number
  unidTotal: number
  unidOk: number
  concTotal: number
  concOk: number
  opciones: Map<string, AcumuladoOpcion>
}

function nuevoAcumulado(): AcumuladoItem {
  return {
    respondidas: 0,
    muestras: 0,
    ok: 0,
    colabTotal: 0,
    colabOk: 0,
    unidTotal: 0,
    unidOk: 0,
    concTotal: 0,
    concOk: 0,
    opciones: new Map()
  }
}

/**
 * Resume por ítem el desempeño de un módulo en el rango: para cada ítem del
 * módulo (secciones CONTENEDOR excluidas) computa el nº de muestras puntuables,
 * el cumplimiento promedio y un desglose según el tipo de ítem (opciones de
 * checklist, productos de conciliación, colaboradores o unidades) para elegir
 * el gráfico más idóneo. `catalogoItems` aporta la estructura del módulo
 * (aunque no haya respuestas en el rango) y por defecto usa los ítems de `datos`.
 */
export function resumenItemsModulo(
  datos: ConjuntoDatos,
  moduloId: string,
  catalogoItems: Item[] = datos.items
): ResumenItemModulo[] {
  const sucursalDeEval = new Map<string, string>()
  for (const e of datos.evaluaciones) sucursalDeEval.set(e.id, unidadDe(e))

  const acum = new Map<string, AcumuladoItem>()
  const itemDe = new Map<string, Item>()
  for (const i of datos.items) itemDe.set(i.id, i)

  for (const r of datos.respuestas) {
    const item = itemDe.get(r.item_id)
    if (!item || item.modulo_id !== moduloId) continue
    const sucursalId = sucursalDeEval.get(r.evaluacion_id)
    const it = sucursalId ? aplicarOpcionesSucursal(item, sucursalId, datos) : item
    const p = proporcionItem(it, r.valor)

    let a = acum.get(item.id)
    if (!a) {
      a = nuevoAcumulado()
      acum.set(item.id, a)
    }
    // Solo cuentan las respuestas con contenido: una fila guardada vacía (ítem abierto
    // sin contestar) no es una respuesta y no debe inflar "n respuestas" del ítem.
    if (tieneRespuesta(it, r.valor)) a.respondidas++

    if (it.tipo === 'CHECKLIST') {
      const v = r.valor as ValorChecklist | null
      const informativos = v?.informativos ?? []
      const relevantes = ((it.opciones ?? []) as Opcion[]).filter((o) => !informativos.includes(o.id))
      // Las opciones solo se cuentan dentro de muestras puntuables (mismo umbral que el scoring).
      if (p === null) continue
      a.muestras++
      a.ok += p
      for (const o of relevantes) {
        const eo = a.opciones.get(o.id) ?? {
          id: o.id,
          etiqueta: o.etiqueta,
          tipo_respuesta: o.tipo_respuesta ?? null,
          minimo: (o.minimo ?? null) as number | null,
          unidad: (o.unidad ?? null) as string | null,
          veces: 0,
          cumplida: 0
        }
        eo.veces++
        if (opcionCumplida(o, v, o.id)) eo.cumplida++
        a.opciones.set(o.id, eo)
      }
      continue
    }

    if (it.tipo === 'LISTA_COLABORADORES') {
      const v = r.valor as ValorListaColaboradores | null
      const aplican = colaboradoresQueCuentan(v?.colaboradores)
      const opts = (it.opciones ?? []) as { id: string }[]
      if (!opts.length || !aplican.length || p === null) continue
      a.muestras++
      a.ok += p
      for (const c of aplican.filter((colaborador) => opcionesAplicablesColaborador(colaborador, opts).length > 0)) {
        a.colabTotal++
        if (colaboradorCumple(c, opts)) a.colabOk++
      }
      continue
    }

    if (it.tipo === 'UNIDAD_CHECKLIST') {
      const v = r.valor as ValorUnidadChecklist | null
      const unidades = v?.unidades ?? []
      const opts = (it.opciones ?? []) as { id: string }[]
      if (!opts.length || !unidades.length || p === null) continue
      a.muestras++
      a.ok += p
      for (const u of unidades) {
        // Una unidad con todos sus puntos «no aplica» no tiene nada que cumplir:
        // no cuenta como evaluada (el mismo criterio que los trabajadores sin
        // puntos aplicables).
        if (!opcionesAplicablesUnidad(u, opts).length) continue
        a.unidTotal++
        if (unidadCumple(u, opts)) a.unidOk++
      }
      continue
    }

    if (it.tipo === 'CONCILIACION') {
      const v = r.valor as ValorConciliacion | null
      // Los sin hablador entran aunque no tengan precio físico: son No Match y
      // sacarlos del total habría hecho que empeorar la tasa en lugar de bajarla.
      const validos = (v?.productos ?? []).filter(
        (pro) => esSinHablador(pro) || (typeof pro.teorica === 'number' && typeof pro.fisica === 'number' && pro.teorica > 0)
      )
      if (!validos.length) continue
      a.muestras++
      a.ok += p ?? 0
      for (const pro of validos) {
        a.concTotal++
        if (!esSinHablador(pro) && pro.fisica === pro.teorica) a.concOk++
      }
      continue
    }

    if (p === null) continue
    a.muestras++
    a.ok += p
  }

  const ordenDeOpcion = (item: Item, id: string): number => {
    const idx = ((item.opciones ?? []) as { id: string }[]).findIndex((o) => o.id === id)
    return idx === -1 ? 99 : idx
  }

  const baseDeCatalogo = catalogoItems.length ? catalogoItems : datos.items
  return baseDeCatalogo
    .filter((i) => i.modulo_id === moduloId && i.activo && i.tipo !== 'CONTENEDOR')
    .sort((x, y) => x.orden - y.orden)
    .map((item) => {
      const a = acum.get(item.id) ?? nuevoAcumulado()
      const promedio = a.muestras ? redondear3(a.ok / a.muestras) : null
      const base: ResumenItemModulo = {
        item,
        peso: pesoItem(item),
        respondidas: a.respondidas,
        muestras: a.muestras,
        ok: redondear3(a.ok),
        promedio
      }
      if (item.tipo === 'LISTA_COLABORADORES') {
        base.colaboradores = { total: a.colabTotal, ok: a.colabOk }
      } else if (item.tipo === 'UNIDAD_CHECKLIST') {
        base.unidades = { total: a.unidTotal, ok: a.unidOk }
      } else if (item.tipo === 'CONCILIACION') {
        base.conciliacion = {
          total: a.concTotal,
          conciliados: a.concOk,
          tasaDescuadre: a.concTotal ? Math.round(((a.concTotal - a.concOk) / a.concTotal) * 10000) / 100 : null
        }
      } else if (item.tipo === 'CHECKLIST') {
        base.opciones = Array.from(a.opciones.values()).sort(
          (x, y) => ordenDeOpcion(item, x.id) - ordenDeOpcion(item, y.id)
        )
      }
      return base
    })
}

export interface BarraModulo {
  /** Id de la unidad o placa (etiqueta de la instancia). */
  clave: string
  /** Nombre para mostrar (sucursal, departamento o placa). */
  etiqueta: string
  /** Puntaje ponderado (0-100) agrupando las respuestas del rango. null si no hay datos. */
  puntaje: number | null
  /** Evaluaciones del rango que aportan datos al grupo. */
  muestras: number
  /**
   * Clase de unidad que mide el módulo. No es cosmético: un módulo como Flota
   * Vehicular sólo lo evalúan departamentos, y el gráfico necesita distinguirlo
   * para separar las barras y para que el clic abra el drilldown correcto.
   * `'placa'` sólo aparece en los módulos de vehículos, donde la unidad de
   * análisis es cada vehículo y no una unidad del organigrama.
   */
  unidad: 'sucursal' | 'departamento' | 'placa'
}

/**
 * Barras para el gráfico general del módulo: promedio ponderado por unidad
 * —sucursales y departamentos, en ese orden y cada grupo ordenado por sí mismo—
 * o por placa en el caso de módulos de vehículos (secciones con api 'vehiculos',
 * donde la unidad de análisis es cada placa/instancia en lugar de una unidad
 * del organigrama).
 *
 * Los departamentos se emiten aparte y no mezclados: un módulo como Flota
 * Vehicular sólo lo evalúan departamentos, y mezclar las dos clases en un solo
 * ranking oculta que la mitad de las barras no son tiendas.
 */
export function barrasModulo(
  datos: ConjuntoDatos,
  moduloId: string,
  sucursalesVisibles: { id: string; nombre: string }[],
  porPlaca: boolean,
  departamentosVisibles: { id: string; nombre: string }[] = []
): { grupo: 'unidad' | 'placa'; barras: BarraModulo[] } {
  const sucursalDeEval = new Map<string, string>()
  for (const e of datos.evaluaciones) sucursalDeEval.set(e.id, unidadDe(e))
  const itemDe = new Map<string, Item>()
  for (const i of datos.items) itemDe.set(i.id, i)
  const acum = (clave: string) =>
    agrupado.get(clave) ?? { binarios: [] as { item: Item; cumple: number }[], evals: new Set<string>() }

  const agrupado = new Map<string, { binarios: { item: Item; cumple: number }[]; evals: Set<string> }>()

  if (!porPlaca) {
    // Promedio por unidad: agrupa todas las respuestas del módulo en el rango.
    // `sucursalDeEval` es en realidad la unidad (sucursal o departamento).
    for (const r of datos.respuestas) {
      const item = itemDe.get(r.item_id)
      if (!item || item.modulo_id !== moduloId) continue
      const suc = sucursalDeEval.get(r.evaluacion_id)
      if (!suc) continue
      const bin = proporcionItem(aplicarOpcionesSucursal(item, suc, datos), r.valor)
      if (bin === null) continue
      const e = acum(suc)
      e.binarios.push({ item, cumple: bin })
      e.evals.add(r.evaluacion_id)
      agrupado.set(suc, e)
    }
    const deUnidad = (
      u: { id: string; nombre: string },
      clase: 'sucursal' | 'departamento'
    ): BarraModulo => {
      const e = agrupado.get(u.id)
      return {
        clave: u.id,
        etiqueta: u.nombre,
        puntaje: e?.binarios.length ? puntajePonderado(conSeccionesPonderadas(datos.items, e.binarios)) : null,
        muestras: e?.evals.size ?? 0,
        unidad: clase
      }
    }
    // Sucursales primero y departamentos después: dos grupos consecutivos y
    // ordenados cada uno, no un ranking mezclado.
    const barras = [
      ...ordenarBarras(sucursalesVisibles.map((s) => deUnidad(s, 'sucursal'))),
      ...ordenarBarras(departamentosVisibles.map((d) => deUnidad(d, 'departamento')))
    ]
    return { grupo: 'unidad', barras }
  }

  // Promedio por placa: agrupa por etiqueta de instancia (placa) dentro del rango.
  const etiquetaDeInstancia = new Map<string, string>()
  for (const i of datos.instancias) etiquetaDeInstancia.set(i.id, i.etiqueta)

  for (const r of datos.respuestas) {
    const item = itemDe.get(r.item_id)
    if (!item || item.modulo_id !== moduloId || !r.instancia_id) continue
    const placa = etiquetaDeInstancia.get(r.instancia_id)
    if (!placa) continue
    const suc = sucursalDeEval.get(r.evaluacion_id)
    const bin = proporcionItem(suc ? aplicarOpcionesSucursal(item, suc, datos) : item, r.valor)
    if (bin === null) continue
    const e = acum(placa)
    e.binarios.push({ item, cumple: bin })
    e.evals.add(r.evaluacion_id)
    agrupado.set(placa, e)
  }
  // Incluye placas registradas aunque no tengan respuestas (barra sin datos).
  for (const i of datos.instancias) {
    const padre = itemDe.get(i.item_id)
    if (!padre || padre.modulo_id !== moduloId) continue
    if (!agrupado.has(i.etiqueta)) agrupado.set(i.etiqueta, { binarios: [], evals: new Set<string>() })
  }

  const barras = Array.from(agrupado.entries()).map(([placa, e]) => ({
    clave: placa,
    etiqueta: placa,
    puntaje: e.binarios.length ? puntajePonderado(conSeccionesPonderadas(datos.items, e.binarios)) : null,
    muestras: e.evals.size,
    unidad: 'placa' as const
  }))
  return { grupo: 'placa', barras: ordenarBarras(barras) }
}

function ordenarBarras(barras: BarraModulo[]): BarraModulo[] {
  return [...barras].sort(
    (a, b) => (b.puntaje ?? -1) - (a.puntaje ?? -1) || a.etiqueta.localeCompare(b.etiqueta, 'es')
  )
}

export interface FilaUnidadModulo {
  /** Id de la unidad de la fila: sucursal o departamento (ver `unidadDe`). */
  unidad_id: string
  nombre: string
  /** Clave = nombre del módulo; valor = puntaje ponderado en el rango (0-100) o null si no hay respuestas. */
  porModulo: Record<string, number | null>
}

export interface MatrizUnidadModulo {
  unidades: FilaUnidadModulo[]
  modulos: { modulo_id: string; nombre: string }[]
}

/** Fila del gráfico de sucursales: la misma matriz con el campo histórico `sucursal_id`. */
export type FilaSucursalModulo = Omit<FilaUnidadModulo, 'unidad_id'> & { sucursal_id: string }

export interface MatrizSucursalModulo {
  sucursales: FilaSucursalModulo[]
  modulos: { modulo_id: string; nombre: string }[]
}

/**
 * Puntaje (ponderación) por unidad × módulo a partir de los ítems binarios
 * respondidos en el rango. La unidad puede ser una sucursal o un departamento:
 * las opciones marcadas de las dos tablas vienen juntas en `sucursalOpciones`
 * (ver `unidadDe`), así que el cálculo es el mismo y solo cambia la lista de
 * filas que se le pasa.
 */
export function puntajePorUnidadModulo(
  datos: ConjuntoDatos,
  unidades: { id: string; nombre: string }[]
): MatrizUnidadModulo {
  const unidadDeEval = new Map(datos.evaluaciones.map((e) => [e.id, unidadDe(e)]))
  const modulos = datos.modulos.map((m) => ({ modulo_id: m.id, nombre: m.nombre }))
  const acum = new Map<string, { binarios: { item: Item; cumple: number }[] }>()
  for (const r of datos.respuestas) {
    const item = datos.items.find((i) => i.id === r.item_id)
    if (!item) continue
    const unidadId = unidadDeEval.get(r.evaluacion_id)
    if (!unidadId) continue
    const bin = proporcionItem(aplicarOpcionesSucursal(item, unidadId, datos), r.valor)
    if (bin === null) continue
    const key = `${unidadId}|${item.modulo_id}`
    let a = acum.get(key)
    if (!a) {
      a = { binarios: [] }
      acum.set(key, a)
    }
    a.binarios.push({ item, cumple: bin })
  }
  return {
    modulos,
    unidades: unidades.map((u) => {
      const porModulo: Record<string, number | null> = {}
      for (const m of modulos) {
        const a = acum.get(`${u.id}|${m.modulo_id}`)
        porModulo[m.nombre] = a && a.binarios.length ? puntajePonderado(conSeccionesPonderadas(datos.items, a.binarios)) : null
      }
      return { unidad_id: u.id, nombre: u.nombre, porModulo }
    })
  }
}

/** Puntaje (ponderación) por sucursal × módulo a partir de los ítems binarios respondidos en el rango. */
export function puntajePorSucursalModulo(
  datos: ConjuntoDatos,
  sucursales: { id: string; nombre: string }[]
): MatrizSucursalModulo {
  const m = puntajePorUnidadModulo(datos, sucursales)
  return {
    modulos: m.modulos,
    sucursales: m.unidades.map((u) => ({ sucursal_id: u.unidad_id, nombre: u.nombre, porModulo: u.porModulo }))
  }
}

/**
 * Promedio por unidad en el rango, agrupando por el campo que corresponde:
 * `sucursal_id` para las de tienda, `departamento_id` para las de área.
 *
 * Ambos cortes son la misma pregunta con otra llave, así que viven en una sola
 * función: el promedio de las evaluaciones de cada unidad y cuántas evaluaciones
 * la respaldan (una unidad con 40 ítems no pesa igual que una con 1).
 */
function promedioPorUnidad(
  datos: ConjuntoDatos,
  todas: { id: string; nombre: string }[] | undefined,
  por: 'sucursal' | 'departamento'
): { unidad_id: string; nombre: string; puntaje: number | null; completadas: number }[] {
  const mapa = new Map<string, { unidad_id: string; puntajes: number[]; completadas: number; nombre: string }>()
  for (const t of todas ?? []) {
    mapa.set(t.id, { unidad_id: t.id, puntajes: [], completadas: 0, nombre: t.nombre })
  }
  for (const ev of datos.evaluaciones) {
    // Cada evaluación aporta a su tienda o a su área, nunca a las dos a la vez.
    const id = por === 'sucursal' ? ev.sucursal_id : ev.departamento_id
    if (!id) continue
    const { puntaje } = resumirEvaluacion(ev, datos.respuestas, datos.items, datos.sucursalOpciones, datos.sucursalPermisos)
    const u = mapa.get(id)
    if (u) {
      if (puntaje != null) u.puntajes.push(puntaje)
      u.completadas++
    } else {
      mapa.set(id, {
        unidad_id: id,
        puntajes: puntaje != null ? [puntaje] : [],
        completadas: 1,
        nombre: (por === 'sucursal' ? ev.sucursal?.nombre : ev.departamento?.nombre) ?? id
      })
    }
  }
  return Array.from(mapa.values())
    .map((u) => ({
      unidad_id: u.unidad_id,
      nombre: u.nombre,
      puntaje: u.puntajes.length ? Math.round((u.puntajes.reduce((a, b) => a + b, 0) / u.puntajes.length) * 100) / 100 : null,
      completadas: u.completadas
    }))
    .sort((a, b) => (b.puntaje ?? -1) - (a.puntaje ?? -1) || a.nombre.localeCompare(b.nombre))
}

export function rankingSucursales(
  datos: ConjuntoDatos,
  todas?: { id: string; nombre: string }[]
): { sucursal_id: string; nombre: string; puntaje: number | null; completadas: number }[] {
  return promedioPorUnidad(datos, todas, 'sucursal').map((u) => ({
    sucursal_id: u.unidad_id,
    nombre: u.nombre,
    puntaje: u.puntaje,
    completadas: u.completadas
  }))
}

/** Ídem, pero agrupando las evaluaciones de departamento por su área. */
export function rankingDepartamentos(
  datos: ConjuntoDatos,
  todas?: { id: string; nombre: string }[]
): { departamento_id: string; nombre: string; puntaje: number | null; completadas: number }[] {
  return promedioPorUnidad(datos, todas, 'departamento').map((u) => ({
    departamento_id: u.unidad_id,
    nombre: u.nombre,
    puntaje: u.puntaje,
    completadas: u.completadas
  }))
}

export interface SerieMes {
  /** Clave 'YYYY-MM' del mes (útil para filtrar evaluaciones en un drilldown). */
  key: string
  mes: string
  puntaje: number | null
  completadas: number
}

export function evolucionMensual(datos: ConjuntoDatos): SerieMes[] {
  const porMes = new Map<string, { puntajes: number[]; completadas: number }>()
  for (const ev of datos.evaluaciones) {
    const key = ev.fecha.slice(0, 7)
    const { puntaje } = resumirEvaluacion(ev, datos.respuestas, datos.items, datos.sucursalOpciones, datos.sucursalPermisos)
    const m = porMes.get(key)
    if (m) {
      if (puntaje != null) m.puntajes.push(puntaje)
      m.completadas++
    } else {
      porMes.set(key, { puntajes: puntaje != null ? [puntaje] : [], completadas: 1 })
    }
  }
  const espanol = new Intl.DateTimeFormat('es', { month: 'short', year: '2-digit' })
  return Array.from(porMes.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, v]) => {
      const fecha = new Date(key + '-01T12:00:00')
      return {
        key,
        mes: espanol.format(fecha),
        puntaje: v.puntajes.length ? Math.round((v.puntajes.reduce((a, b) => a + b, 0) / v.puntajes.length) * 100) / 100 : null,
        completadas: v.completadas
      }
    })
}

/**
 * Ítems incumplidos en el rango: cuántas respuestas cerraron un ítem en 0,
 * sin recortar a los peores ni repartir por módulo.
 *
 * Antes el KPI de la barra azul salía de `peoresItems`, que devuelve sólo los
 * 10 peores ítems: el número que se mostraba era la suma de esos 10 y no el
 * total del rango, así que un rango con 200 fallas en 40 ítems mostraba las
 * de los 10 primeros.
 */
export function incumplimientosEnRango(datos: ConjuntoDatos): number {
  const sucursalDeEval = new Map(datos.evaluaciones.map((e) => [e.id, unidadDe(e)]))
  const porItem = new Map(datos.items.map((i) => [i.id, i]))
  let n = 0
  for (const r of datos.respuestas) {
    const item = porItem.get(r.item_id)
    if (!item) continue
    const sucursalId = sucursalDeEval.get(r.evaluacion_id)
    const v = proporcionItem(sucursalId ? aplicarOpcionesSucursal(item, sucursalId, datos) : item, r.valor)
    if (v === 0) n++
  }
  return n
}

export function peoresItems(datos: ConjuntoDatos): { item_id: string; texto: string; modulo_id: string; ok: number; total: number; ratio: number }[] {
  const sucursalDeEval = new Map(datos.evaluaciones.map((e) => [e.id, unidadDe(e)]))
  const porItem = new Map<string, { item_id: string; texto: string; modulo_id: string; ok: number; total: number }>()
  for (const r of datos.respuestas) {
    const item = datos.items.find((i) => i.id === r.item_id)
    if (!item) continue
    const sucursalId = sucursalDeEval.get(r.evaluacion_id)
    const v = proporcionItem(sucursalId ? aplicarOpcionesSucursal(item, sucursalId, datos) : item, r.valor)
    if (v === null) continue
    const e = porItem.get(r.item_id)
    if (e) {
      e.total++
      e.ok += v
    } else {
      porItem.set(r.item_id, {
        item_id: r.item_id,
        texto: item.texto,
        modulo_id: item.modulo_id,
        ok: v,
        total: 1
      })
    }
  }
  return Array.from(porItem.values())
    .map((x) => ({ ...x, ratio: x.total ? x.ok / x.total : 0 }))
    .sort((a, b) => a.ratio - b.ratio)
    .slice(0, 10)
}

/**
 * Top de cargos por PEOR porcentaje de resultado en el rango, ya ordenado y
 * cortado para el panel del dashboard.
 *
 * Mide lo logrado sobre lo que se le pudo medir al cargo (`notaDe`), no la suma
 * de fallas: con el mismo criterio de «puntos no cumplidos» un cargo que se
 * evalúa 40 veces siempre aparecía primero aunque acertara casi todo, y el
 * panel prometía "incidencias" sin decir qué tan bien o mal salió.
 *
 * Reutiliza `seguimientoResponsables`, que ya reparte los pesos con la MISMA
 * fórmula que la página de seguimiento por cargo y el «Puntaje por responsable»
 * de EvaluacionDetalle (un 87% acá es el mismo 87% de ahí) y que deja las filas
 * de menor a mayor nota, con las que nunca se midieron al final.
 */
export function rankingResponsables(datos: ConjuntoDatos, limite = 20): FilaSeguimientoCargo[] {
  return seguimientoResponsables(datos).filas.slice(0, limite)
}

/**
 * Un ítem que le salió mal a UN cargo, en una evaluación concreta: de qué
 * módulo, de qué unidad y qué fecha.
 */
export interface HallazgoResponsable {
  evaluacion_id: string
  fecha: string
  unidad: string
  modulo: string
  /** Id y texto: el id agrupa (dos ítems pueden llamarse igual) y el texto se muestra. */
  item_id: string
  item: string
  /**
   * Los checks concretos que fallaron en esa respuesta y se le atribuyeron a
   * ESTE cargo. Vacío en los ítems que no son de checks: un CUMPLE_NO_CUMPLE no
   * tiene nada más que el ítem entero, y repetir «el ítem falló» sería
   * tautológico. Para una lista de chequeo es la parte que importa: decir
   * «Checklist de higiene — 3» no explica nada, «sin EPP completo — 3 veces»
   * sí.
   */
  checks: string[]
}

/** Un ítem agrupado: cuántas veces le falló este cargo, qué checks concretos y en qué unidades. */
export interface ResumenItemFalla {
  item_id: string
  item: string
  modulo: string
  /** Evaluaciones distintas en las que le falló. */
  veces: number
  /** Los checks concretos que fallaron y en cuántas evaluaciones. Vacío si el ítem no es de checks. */
  checks: { texto: string; veces: number }[]
  /** En qué unidades pasó, con cuántas veces cada una. */
  unidades: { nombre: string; veces: number }[]
  /** Fecha de la última vez: el histórico es de todo, pero la fila tiene que decir si sigue pasando. */
  ultima: string | null
}

/**
 * Los hallazgos de un cargo, agregados por ítem.
 *
 * El detalle venía listando un renglón por evaluación, que con un histórico
 * largo es una pila de cientos de líneas donde nadie cuenta a mano cuántas veces
 * se cayó lo mismo. Acá se agrupa: un renglón por ítem, con las veces, los
 * checks concretos y las unidades.
 *
 * Se agrupa por `item_id` y no por el texto: dos ítems distintos pueden llamarse
 * igual y partirían el conteo en dos mitades que suman menos que el total.
 */
export function resumirFallasPorItem(hallazgos: HallazgoResponsable[]): ResumenItemFalla[] {
  const mapa = new Map<
    string,
    ResumenItemFalla & { porCheck: Map<string, number>; porUnidad: Map<string, number> }
  >()

  for (const h of hallazgos) {
    const r = mapa.get(h.item_id) ?? {
      item_id: h.item_id,
      item: h.item,
      modulo: h.modulo,
      veces: 0,
      checks: [] as { texto: string; veces: number }[],
      unidades: [] as { nombre: string; veces: number }[],
      ultima: null as string | null,
      porCheck: new Map<string, number>(),
      porUnidad: new Map<string, number>()
    }
    r.veces += 1
    for (const c of h.checks) r.porCheck.set(c, (r.porCheck.get(c) ?? 0) + 1)
    r.porUnidad.set(h.unidad, (r.porUnidad.get(h.unidad) ?? 0) + 1)
    if (!r.ultima || h.fecha > r.ultima) r.ultima = h.fecha
    mapa.set(h.item_id, r)
  }

  return Array.from(mapa.values())
    .map((r) => ({
      item_id: r.item_id,
      item: r.item,
      modulo: r.modulo,
      veces: r.veces,
      // El check que más se repite arriba: es el hábito que hay que corregir.
      checks: Array.from(r.porCheck.entries())
        .map(([texto, veces]) => ({ texto, veces }))
        .sort((a, b) => b.veces - a.veces || a.texto.localeCompare(b.texto)),
      unidades: Array.from(r.porUnidad.entries())
        .map(([nombre, veces]) => ({ nombre, veces }))
        .sort((a, b) => b.veces - a.veces || a.nombre.localeCompare(b.nombre)),
      ultima: r.ultima
    }))
    // Lo que más veces se cae arriba, que es lo primero que se puede corregir.
    .sort((a, b) => b.veces - a.veces || a.item.localeCompare(b.item))
}

/**
 * Lo que se le pudo medir a un cargo en un alcance (la fila entera o la celda
 * de una sucursal). De estos dos números sale la nota, y de nada más.
 */
export interface BaseNota {
  /** Puntos de los ítems que le tocaban y logró. */
  logrado: number
  /** Puntos de los ítems que le tocaban, cumpla o no: el denominador. */
  posible: number
}

/**
 * La nota en % sobre lo que se le pudo medir, redondeada a entero.
 *
 * Devuelve `null` y no `0`: un cargo al que nunca se le evaluó un ítem con peso
 * no tiene nota mala, tiene ninguna. Pintarlo de 0% lo mandaría al rojo más
 * fuerte por no haber sido evaluado, que dice exactamente lo contrario de lo
 * que pasa. En una matriz donde se compara celda con celda el entero es lo
 * único que se lee de un vistazo; los decimales viven en el detalle.
 */
export function notaDe(logrado: number, posible: number): number | null {
  return posible > 0 ? Math.round((logrado / posible) * 100) : null
}

/** Para ordenar notas de menor a mayor: sin nota va al final, nunca al frente. */
function sinNotaAlFinal(nota: number | null): number {
  return nota == null ? Number.MAX_SAFE_INTEGER : nota
}

export interface FilaSeguimientoCargo {
  /** Clave normalizada: es con la que se vuelve a pedir el detalle (`hallazgosDeCargo`). */
  clave: string
  /** Nombre tal como aparece en los ítems; la primera forma vista gana. */
  cargo: string
  /** Nota sobre todo el histórico; `null` si nunca se le midió nada. */
  nota: number | null
  /**
   * Logrado y posible acumulados, en crudo. La nota de una fila con varias
   * sucursales se pondera con éstos: promediar los porcentajes de las celdas
   * daría otro número (una sucursal con 1 ítem pesaría igual que otra con 40) y
   * no cerraría con el total de la columna.
   */
  logrado: number
  posible: number
  /**
   * Puntos no cumplidos. La matriz ya no los muestra, pero siguen definiendo si
   * el cargo quedó limpio y siguen siendo la materia prima del detalle que se
   * abre al pulsar la celda.
   */
  puntos: number
  /** Evaluaciones distintas en las que se lo midió (o en las que acumó). */
  evaluaciones: number
  /** Unidades (sucursales o departamentos) en las que aparece. */
  unidades: number
  /** Fecha de la última evaluación en la que apareció: el histórico es de todo, pero la fila tiene que decir si sigue pasando. */
  ultima: string | null
  /** Base de la nota por unidad: `unidad_id` → {logrado, posible}. Sin entrada = sin nota en esa columna. */
  porUnidad: Record<string, BaseNota>
}

export interface SeguimientoResponsables {
  /** Unidades con al menos algo medido, la nota más baja primero: lo peor queda a la izquierda. */
  unidades: { id: string; nombre: string; puntos: number; tipo: 'sucursal' | 'departamento' }[]
  filas: FilaSeguimientoCargo[]
  /** Nota global, ponderada, de todos los cargos juntos: es la de la franja de KPIs. */
  nota: number | null
  /** Puntos no cumplidos en todo el histórico. */
  puntos: number
}

/**
 * El seguimiento por cargo: qué nota sacó cada cargo y en qué sucursal, sobre
 * TODO el histórico (no recorta por fechas: así se ve quién rinde, no quién
 * rindió el mes pasado).
 *
 * Tres detalles que no son cosméticos:
 *
 * · Se agrupa por `claveNormalizada`, no por el texto crudo. «Encargado de
 *   turno» y «encargado de Turno» son el mismo cargo y si se agruparan por
 *   texto la fila se partiría en dos mitades que sumadas no coinciden con
 *   ningún total.
 * · La unidad sale de `unidadDe`, igual que en el resto de los indicadores:
 *   una evaluación de departamento no tiene sucursal y meter su `null` en la
 *   matriz la dejaría sin celda, con el puntaje contado en la fila pero en
 *   ninguna columna.
 * · La nota sale de `valorPorResponsable`, el mismo reparto de pesos que usa el
 *   resto de la app: así un 87% acá es el mismo 87% del «Puntaje por
 *   responsable» de EvaluacionDetalle. Inventar una fórmula propia daría dos
 *   notas distintas para el mismo cargo en la misma evaluación.
 *
 * Cada respuesta se lee dos veces —una para la nota y otra para las fallas—
 * porque no son la misma pregunta: la nota necesita también las respuestas que
 * salieron BIEN (que es donde está el puntaje), y el detalle necesita sólo las
 * que fallaron.
 */
export function seguimientoResponsables(datos: ConjuntoDatos): SeguimientoResponsables {
  const evalDe = new Map(datos.evaluaciones.map((e) => [e.id, e]))
  const itemDe = new Map(datos.items.map((i) => [i.id, i]))
  const unidades = new Map<
    string,
    { nombre: string; logrado: number; posible: number; puntos: number; tipo: 'sucursal' | 'departamento' }
  >()
  const cargos = new Map<
    string,
    {
      nombre: string
      logrado: number
      posible: number
      puntos: number
      evaluaciones: Set<string>
      unidades: Set<string>
      ultima: string | null
      porUnidad: Map<string, BaseNota>
    }
  >()

  for (const r of datos.respuestas) {
    const ev = evalDe.get(r.evaluacion_id)
    const item = itemDe.get(r.item_id)
    if (!ev || !item) continue
    const unidadId = unidadDe(ev)
    const itemAplicado = aplicarOpcionesSucursal(item, unidadId, datos)

    const notas = valorPorResponsable([itemAplicado], [r])
    const incs = incumplimientosPorResponsable(itemAplicado, r.valor)
    if (!notas.length && !incs.length) continue

    const nombreUnidad = ev.sucursal?.nombre ?? ev.departamento?.nombre ?? 'Sin unidad'
    // Sólo las unidades donde algo se midió: una sucursal en la que sólo hubo
    // fallas sin base medible no tiene nota, y una columna entera de «—» es
    // ruido, no información.
    const obtenerUnidad = (): { nombre: string; logrado: number; posible: number; puntos: number } | undefined => {
      const existente = unidades.get(unidadId)
      if (existente) return existente
      if (!notas.length) return undefined
      // El tipo de la unidad: la alerta de seguimiento se guarda contra la FK
      // que corresponde (sucursales o departamentos), y este es el único lugar
      // que sabe cuál es. No cambia con la evaluación: es el id el que decide.
      const nueva = {
        nombre: nombreUnidad,
        logrado: 0,
        posible: 0,
        puntos: 0,
        tipo: ev.departamento_id ? ('departamento' as const) : ('sucursal' as const)
      }
      unidades.set(unidadId, nueva)
      return nueva
    }

    const u = obtenerUnidad()

    for (const n of notas) {
      const clave = claveNormalizada(n.responsable)
      if (!clave) continue
      const c = cargos.get(clave) ?? {
        nombre: n.responsable,
        logrado: 0,
        posible: 0,
        puntos: 0,
        evaluaciones: new Set<string>(),
        unidades: new Set<string>(),
        ultima: null,
        porUnidad: new Map<string, BaseNota>()
      }
      c.logrado += n.logrado
      c.posible += n.posible
      c.evaluaciones.add(ev.id)
      c.unidades.add(unidadId)
      if (!c.ultima || ev.fecha > c.ultima) c.ultima = ev.fecha
      const p = c.porUnidad.get(unidadId) ?? { logrado: 0, posible: 0 }
      p.logrado += n.logrado
      p.posible += n.posible
      c.porUnidad.set(unidadId, p)
      cargos.set(clave, c)

      if (u) {
        u.logrado += n.logrado
        u.posible += n.posible
      }
    }

    for (const a of incs) {
      const clave = claveNormalizada(a.responsable)
      if (!clave) continue
      const c = cargos.get(clave) ?? {
        nombre: a.responsable,
        logrado: 0,
        posible: 0,
        puntos: 0,
        evaluaciones: new Set<string>(),
        unidades: new Set<string>(),
        ultima: null,
        porUnidad: new Map<string, BaseNota>()
      }
      c.puntos += a.puntos
      // Un cargo puede aparecer sólo por una falla (ítem sin peso): se anota
      // igual para que la fila exista y el detalle se pueda abrir desde su
      // total, aunque su nota quede en «—».
      c.evaluaciones.add(ev.id)
      c.unidades.add(unidadId)
      if (!c.ultima || ev.fecha > c.ultima) c.ultima = ev.fecha
      cargos.set(clave, c)

      // Los puntos sólo desempatan entre unidades: si la columna no existe es
      // porque ahí no se midió nada y no hay nada que desempatar.
      const uExistente = unidades.get(unidadId)
      if (uExistente) uExistente.puntos += a.puntos
    }
  }

  const filas: FilaSeguimientoCargo[] = Array.from(cargos.entries())
    .map(([clave, c]) => ({
      clave,
      cargo: c.nombre,
      nota: notaDe(c.logrado, c.posible),
      logrado: c.logrado,
      posible: c.posible,
      puntos: c.puntos,
      evaluaciones: c.evaluaciones.size,
      unidades: c.unidades.size,
      ultima: c.ultima,
      porUnidad: Object.fromEntries(c.porUnidad)
    }))
    // Lo peor primero: nota más baja arriba y, entre notas iguales, el que
    // acumula más puntos. Sin nota cierra la lista, no la abre.
    .sort(
      (a, b) =>
        sinNotaAlFinal(a.nota) - sinNotaAlFinal(b.nota) ||
        b.puntos - a.puntos ||
        a.cargo.localeCompare(b.cargo, 'es')
    )

  const listaUnidades = Array.from(unidades.entries())
    .sort(
      ([, a], [, b]) =>
        sinNotaAlFinal(notaDe(a.logrado, a.posible)) - sinNotaAlFinal(notaDe(b.logrado, b.posible)) ||
        b.puntos - a.puntos ||
        a.nombre.localeCompare(b.nombre, 'es')
    )
    .map(([id, u]) => ({ id, nombre: u.nombre, puntos: u.puntos, tipo: u.tipo }))

  const logrado = filas.reduce((a, f) => a + f.logrado, 0)
  const posible = filas.reduce((a, f) => a + f.posible, 0)
  const puntos = filas.reduce((a, f) => a + f.puntos, 0)

  return {
    unidades: listaUnidades,
    filas,
    nota: notaDe(logrado, posible),
    puntos
  }
}

/**
 * Los ítems que le salió mal a UN cargo, uno por uno: en qué evaluación, de qué
 * unidad, en qué módulo, y qué checks concretos.
 *
 * `cargo` puede venir con cualquier forma («encargado de turno»): se compara con
 * la misma clave normalizada con la que se agrupó, si no el detalle de una fila
 * saldría vacío.
 */
export function hallazgosDeCargo(
  datos: ConjuntoDatos,
  cargo: string,
  unidadId?: string
): HallazgoResponsable[] {
  const clave = claveNormalizada(cargo)
  if (!clave) return []
  const itemDe = new Map(datos.items.map((i) => [i.id, i]))
  const moduloDe = new Map(datos.modulos.map((m) => [m.id, m.nombre]))
  const respuestasPorEval = new Map<string, Respuesta[]>()
  for (const r of datos.respuestas) {
    const arr = respuestasPorEval.get(r.evaluacion_id) ?? []
    arr.push(r)
    respuestasPorEval.set(r.evaluacion_id, arr)
  }

  const salida: HallazgoResponsable[] = []
  for (const ev of datos.evaluaciones) {
    if (unidadId && unidadDe(ev) !== unidadId) continue
    const unidadIdReal = unidadDe(ev)
    for (const r of respuestasPorEval.get(ev.id) ?? []) {
      const item = itemDe.get(r.item_id)
      if (!item) continue
      const itemAplicado = aplicarOpcionesSucursal(item, unidadIdReal, datos)
      const incs = incumplimientosPorResponsable(itemAplicado, r.valor)
      const propio = incs.find((a) => claveNormalizada(a.responsable) === clave)
      if (!propio) continue
      salida.push({
        evaluacion_id: ev.id,
        fecha: ev.fecha,
        unidad: ev.sucursal?.nombre ?? ev.departamento?.nombre ?? 'Sin unidad',
        modulo: moduloDe.get(item.modulo_id) ?? 'Sin módulo',
        item_id: item.id,
        item: item.texto,
        // `incumplimientosPorResponsable` decide QUÉ evaluaciones son fallas de
        // este cargo —es el mismo criterio con el que se agrupó la matriz— pero
        // sólo cuenta: no nombra nada. Los checks concretos salen del mismo
        // criterio de atribución, y se le pasa el nombre tal como lo escribió
        // el evaluador EN ESTA respuesta porque el scoring busca por texto
        // exacto y la clave normalizada no le sirve.
        checks: checksFallados(propio.responsable, itemAplicado, r.valor)
      })
    }
  }

  return salida.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.item.localeCompare(b.item))
}

export function porEvaluador(datos: ConjuntoDatos): { evaluador_id: string; nombre: string; puntaje: number | null; evaluaciones: number }[] {
  const porE = new Map<string, { nombre: string; puntajes: number[]; n: number }>()
  for (const ev of datos.evaluaciones) {
    const { puntaje } = resumirEvaluacion(ev, datos.respuestas, datos.items, datos.sucursalOpciones, datos.sucursalPermisos)
    const key = ev.aperturada_por || ev.id
    const e = porE.get(key)
    if (e) {
      if (puntaje != null) e.puntajes.push(puntaje)
      e.n++
    } else {
      porE.set(key, { nombre: ev.aperturador?.nombre ?? 'Sin nombre', puntajes: puntaje != null ? [puntaje] : [], n: 1 })
    }
  }
  return Array.from(porE.values()).map((e) => ({
    evaluador_id: '',
    nombre: e.nombre,
    puntaje: e.puntajes.length ? Math.round((e.puntajes.reduce((a, b) => a + b, 0) / e.puntajes.length) * 100) / 100 : null,
    evaluaciones: e.n
  }))
}

export function matrizModuloSucursal(
  datos: ConjuntoDatos
): { sucursal: string; filas: { modulo: string; puntaje: number | null }[] }[] {
  const sucursales = Array.from(new Set(datos.evaluaciones.map((e) => e.sucursal_id).filter((s): s is string => !!s)))
  const modulos = datos.modulos
  const celdas: Record<string, Record<string, { binarios: BinarioConPuntaje[] }>> = {}
  const nombresSuc: Record<string, string> = {}
  for (const ev of datos.evaluaciones) {
    // La matriz es por sucursal: las evaluaciones de departamento no tienen
    // columna acá.
    if (!ev.sucursal_id) continue
    nombresSuc[ev.sucursal_id] = ev.sucursal?.nombre ?? ev.sucursal_id
    for (const r of datos.respuestas.filter((x) => x.evaluacion_id === ev.id)) {
      const item = datos.items.find((i) => i.id === r.item_id)
      if (!item) continue
      const bin = proporcionItem(aplicarOpcionesSucursal(item, ev.sucursal_id, datos), r.valor)
      if (bin === null) continue
      const c = celdas[ev.sucursal_id]?.[item.modulo_id] ?? { binarios: [] }
      c.binarios.push({ item, cumple: bin })
      if (!celdas[ev.sucursal_id]) celdas[ev.sucursal_id] = {}
      celdas[ev.sucursal_id][item.modulo_id] = c
    }
  }
  return sucursales.map((suc) => ({
    sucursal: nombresSuc[suc],
    filas: modulos.map((m) => {
      const c = celdas[suc]?.[m.id]
      return {
        modulo: m.nombre,
        puntaje: c ? puntajePonderado(conSeccionesPonderadas(datos.items, c.binarios)) : null
      }
    })
  }))
}

/**
 * Borrar UNA foto de una evaluación desde el detalle (Sólo el Líder: el
 * permiso real es el RLS `fotos_delete` + `evidencias_delete`).
 *
 * La foto vive en TRES lados y hay que sacarla de los tres, si no vuelve a
 * aparecer en el próximo reload:
 *
 *  1. `respuestas.valor` — los paths guardados adentro del ítem (evidencias,
 *     productos escaneados…). Se reescribe el valor SIN ese path; la RLS
 *     `respuestas_update` deja pasar al Líder.
 *  2. la tabla `fotos` — la fila que registra el subido.
 *  3. el archivo del bucket `evidencias`.
 *
 * El orden importa: primero lo que la pantalla LEE (valor y tabla), y al
 * final el archivo — si el paso 3 falla queda un huérfano en storage, que es
 * el mismo criterio que `eliminarEvaluacion`. Si falla un paso antes, la foto
 * sigue visible y se reintenta.
 */
export async function eliminarFotoDeEvaluacion(evaluacionId: string, path: string): Promise<void> {
  const { data: respuestas, error: eLeer } = await supabase
    .from('respuestas')
    .select('id, valor')
    .eq('evaluacion_id', evaluacionId)
  if (eLeer) throw new Error(eLeer.message)
  for (const r of (respuestas ?? []) as { id: string; valor: unknown }[]) {
    const sinFoto = quitarPathDeValor(r.valor, path)
    if (sinFoto === r.valor) continue // este valor no la traía
    const { error } = await supabase.from('respuestas').update({ valor: sinFoto }).eq('id', r.id)
    if (error) throw new Error(error.message)
  }

  const { error: eFila } = await supabase
    .from('fotos')
    .delete()
    .eq('evaluacion_id', evaluacionId)
    .eq('path', path)
  if (eFila) throw new Error(eFila.message)

  await supabase.storage.from('evidencias').remove([path]).catch(() => null)
}

export async function eliminarEvaluacion(id: string): Promise<void> {
  const { data: fotos } = await supabase.from('fotos').select('path').eq('evaluacion_id', id)
  const paths = ((fotos ?? []) as { path: string }[]).map((f) => f.path)
  const { error } = await supabase.from('evaluaciones').delete().eq('id', id)
  if (error) throw new Error(error.message)
  if (paths.length) {
    // Se eliminan los archivos del bucket; si falla, solo quedan huérfanos en storage.
    await supabase.storage.from('evidencias').remove(paths).catch(() => null)
  }
}

export async function listarEvaluacionesActivas(): Promise<VistaEvaluacion[]> {
  const { data } = await supabase
    .from('evaluaciones')
    .select(SELECT_EVALUACION)
    .eq('estado', 'ACTIVA')
  return (data ?? []) as VistaEvaluacion[]
}

export async function listarRespuestasEvaluacion(evaluacionId: string): Promise<{ item_id: string; instancia_id: string | null; valor: unknown; respondido_por: string }[]> {
  const { data } = await supabase
    .from('respuestas')
    .select('item_id, instancia_id, valor, respondido_por')
    .eq('evaluacion_id', evaluacionId)
  return (data ?? []) as { item_id: string; instancia_id: string | null; valor: unknown; respondido_por: string }[]
}

export async function listarInstanciasEvaluacion(evaluacionId: string): Promise<InstanciaGrupo[]> {
  const { data } = await supabase
    .from('instancias_grupo')
    .select('*')
    .eq('evaluacion_id', evaluacionId)
    .order('orden')
  return (data ?? []) as InstanciaGrupo[]
}

export async function crearEvaluacion(args: {
  /** Unidad de la evaluación: sucursal O departamento (exactamente una de las dos). */
  sucursal_id?: string | null
  departamento_id?: string | null
  fecha: string
  estado: EstadoEvaluacion
  aperturada_por: string
}): Promise<void> {
  if (!args.sucursal_id && !args.departamento_id) {
    throw new Error('Falta la unidad de la evaluación: hay que indicar la sucursal o el departamento.')
  }
  const { error } = await supabase.from('evaluaciones').insert({
    offline_uuid: crypto.randomUUID(),
    sucursal_id: args.sucursal_id ?? null,
    departamento_id: args.departamento_id ?? null,
    fecha: args.fecha,
    estado: args.estado,
    aperturada_por: args.aperturada_por,
    abierta_en: args.estado === 'ACTIVA' ? new Date().toISOString() : null
  })
  if (error) throw new Error(mensajeDeErrorEvaluacion(error))
}

/** Mensajes amigables para los errores que el usuario puede provocar al aperturar. */
function mensajeDeErrorEvaluacion(error: { code?: string; message: string }): string {
  if (error.code === '23505') return 'Ya existe una evaluación para esa unidad y fecha.'
  if (error.code === '23514') return 'Una evaluación pertenece a una sola unidad: sucursal o departamento.'
  return error.message
}

/**
 * Pasa la evaluación a ACTIVA. Sirve para abrir una PROGRAMADA y también para
 * reabrir una CERRADA: en ambos casos se limpia `cerrada_en`. No se borra el
 * `puntuacion` ni el `comentario_general` del cierre anterior; quedan como están
 * hasta que el Líder vuelva a cerrarla (ahí se recalculan).
 * Las RLS ya dan escritura sobre respuestas/instancias/fotos cuando la
 * evaluación está ACTIVA, así que al reabrir los evaluadores recuperan permisos.
 */
export async function abrirEvaluacion(id: string): Promise<void> {
  const { error } = await supabase
    .from('evaluaciones')
    .update({ estado: 'ACTIVA', abierta_en: new Date().toISOString(), cerrada_en: null })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

export async function cerrarEvaluacion(id: string, puntuacion: number | null, comentario: string | null): Promise<void> {
  const { error } = await supabase
    .from('evaluaciones')
    .update({ estado: 'CERRADA', cerrada_en: new Date().toISOString(), puntuacion, comentario_general: comentario })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

/* --- Drilldown: datos filtrados para el modal al hacer clic en un gráfico --- */

/** Alcance del drilldown: qué evaluaciones y qué respuestas incluir. */
export type AlcanceDrilldown = {
  sucursal_id?: string
  /** Unidad de departamento: filtra las evaluaciones de ese departamento. */
  departamento_id?: string
  modulo_id?: string
  item_id?: string
  /** Solo evaluaciones donde el ítem quedó sin cumplir (proporción < 1). */
  soloNoCumple?: boolean
  evaluador_id?: string
  /** 'YYYY-MM'. */
  mes?: string
  /** Pista/placa (etiqueta de una instancia) del módulo de vehículos. */
  instancia_etiqueta?: string
}

export interface FilaDrilldownEval {
  id: string
  fecha: string
  sucursal: string
  estado: EstadoEvaluacion
  /** Puntaje global de la evaluación (0-100), o null si quedó sin cerrar. */
  puntaje: number | null
  /** Puntaje del elemento clickeado dentro de esa evaluación (módulo o ítem, 0-100). */
  puntajeScope: number | null
  /** Nº de respuestas puntuables dentro del alcance para esa evaluación. */
  muestras: number
  aperturador: string | null
}

export interface DetalleRespuestaEval {
  item_id: string
  texto: string
  /** Nombre del módulo, tal como lo muestra la pantalla. */
  modulo: string | null
  /** Id del módulo: el nombre puede repetirse entre catálogos. */
  modulo_id: string
  tipo: TipoItem
  peso: number
  /** 0..1 o null si la respuesta no puntúa. */
  proporcion: number | null
  cumple: boolean | null
  /**
   * Mismo veredicto que el filtro del detalle: separa «No aplica» de «Sin
   * veredicto», que `cumple` deja juntos en null.
   */
  veredicto: VeredictoItem
  resumen: string
  /** Comentarios que el evaluador dejó en las evidencias, unidos en una línea. */
  comentarios: string
  instancia: string | null
  fotos: number
  /** Quién respondió (id de perfil); se muestra con el nombre del perfil. */
  respondido_por: string | null
}

/**
 * Resume el valor de una respuesta en una línea legible, según el tipo de ítem.
 * Devuelve la proporción (0..1) y un texto corto del contenido cargado.
 */
export function resumenDeRespuesta(item: Item, valor: unknown): { proporcion: number | null; resumen: string } {
  const p = proporcionItem(item, valor)
  switch (item.tipo) {
    case 'CUMPLE_NO_CUMPLE': {
      const v = valor as ValorCumple | null
      const estado = v?.value == null ? 'Sin responder' : v.value ? 'Cumple' : 'No cumple'
      const info = v?.informativo ? ' · No aplica' : ''
      return { proporcion: p, resumen: `${estado}${info}` }
    }
    case 'CHECKLIST': {
      const v = valor as ValorChecklist | null
      const opts = (item.opciones ?? []) as Opcion[]
      const sel = v?.selected ?? []
      const labels = sel.map((id) => {
        const o = opts.find((x) => x.id === id)
        if (o?.tipo_respuesta === 'RANGO') return `${o.etiqueta}: ${v?.valores?.[id] ?? '—'}${o.unidad ? ` ${o.unidad}` : ''}`
        return o?.etiqueta ?? id
      })
      if (p === null) {
        if (v?.informativos?.length) return { proporcion: p, resumen: `No aplica en ${v.informativos.length} opción(es)` }
        return { proporcion: p, resumen: 'Sin opciones marcadas' }
      }
      // Con doble check, las marcas de presencia sin validar se anuncian aparte:
      // el resumen diría "0 de 5" sin explicar que el evaluador ya estuvo ahí.
      const soloExiste = (v?.existe ?? []).filter((id) => !sel.includes(id) && !v?.informativos?.includes(id))
      return {
        proporcion: p,
        resumen: `${sel.length} de ${opts.length} opciones${labels.length ? ` · ${labels.join(' · ')}` : ''}${soloExiste.length ? ` · ${soloExiste.length} presente(s) sin validar` : ''}`
      }
    }
    case 'LISTA_COLABORADORES': {
      const v = valor as ValorListaColaboradores | null
      const cols = v?.colaboradores ?? []
      if (!cols.length) return { proporcion: p, resumen: 'Sin trabajadores' }
      const opts = (item.opciones ?? []) as Opcion[]
      const enCuenta = cols.filter((c) => c.aplica)
      const enPuntaje = colaboradoresQueCuentan(cols)
      const conChecksAplicables = enPuntaje.filter((c) => opcionesAplicablesColaborador(c, opts).length > 0)
      const cumplen = conChecksAplicables.filter((c) => colaboradorCumple(c, opts)).length
      const sinPuntos = enCuenta.length - conChecksAplicables.length
      // Los que el evaluador no llegó a mirar se anuncian aparte: si no, el
      // tablero compone "3 de 3 cumplen" sin decir que eran veinte en la lista.
      const sinRevisar = enCuenta.length - enPuntaje.length
      return { proporcion: p, resumen: `${cumplen}/${conChecksAplicables.length} trabajadores cumplen${sinRevisar ? ` · ${sinRevisar} sin revisar` : ''}${sinPuntos ? ` · ${sinPuntos} sin puntos aplicables` : ''}${cols.some((c) => !c.aplica) ? ` · ${cols.length - enCuenta.length} excluido(s)` : ''}` }
    }
    case 'UNIDAD_CHECKLIST': {
      const v = valor as ValorUnidadChecklist | null
      const unids = v?.unidades ?? []
      if (!unids.length) return { proporcion: p, resumen: 'Sin unidades' }
      const opts = (item.opciones ?? []) as Opcion[]
      // Las unidades con todos sus puntos «no aplica» quedan fuera del puntaje:
      // no son ni completas ni incompletas (mismo criterio que el detalle).
      const enCuenta = unids.filter((u) => opcionesAplicablesUnidad(u, opts).length > 0)
      const cumplen = enCuenta.filter((u) => unidadCumple(u, opts)).length
      // Los puntos marcados «no aplica» se anuncian aparte: si no, el resumen
      // contaría como faltantes puntos que el evaluador descartó a propósito.
      const noAplica = unids.reduce((n, u) => n + (u.informativos ?? []).filter((id) => opts.some((o) => o.id === id)).length, 0)
      // Con doble check, los puntos que sólo tienen la presencia no puntúan. Se
      // cuentan aparte para que el resumen no se lea como si nadie los hubiera mirado.
      const sinValidar = unids.reduce(
        (n, u) => n + opcionesAplicablesUnidad(u, opts).filter((o) => !checkMarcado(u, o.id) && (u.existe ?? []).includes(o.id)).length,
        0
      )
      if (!enCuenta.length) return { proporcion: p, resumen: 'Sin puntos aplicables' }
      return {
        proporcion: p,
        resumen: `${cumplen}/${enCuenta.length} unidades completas${noAplica ? ` · ${noAplica} no aplica` : ''}${sinValidar ? ` · ${sinValidar} presente(s) sin validar` : ''}`
      }
    }
    case 'PLANO_XY': {
      const v = valor as ValorPlano | null
      const pts = v?.puntos ?? []
      const marcados = puntosMarcadosPlano(v)
      const cumplen = marcados.filter((x) => x.cumple === true).length
      if (!pts.length) return { proporcion: p, resumen: 'Sin plano cargado' }
      if (!marcados.length) return { proporcion: p, resumen: `${pts.length} punto(s) sin veredicto` }
      return { proporcion: p, resumen: `${cumplen}/${marcados.length} puntos cumplen · ${pts.length} marcado(s)${v?.informativo ? ' · No aplica' : ''}` }
    }
    case 'CONCILIACION': {
      const v = valor as ValorConciliacion | null
      // Mismo criterio que el resumen del módulo: el sin hablador cuenta en el
      // total y nunca en los conciliados.
      const validos = (v?.productos ?? []).filter(
        (pro) => esSinHablador(pro) || (typeof pro.teorica === 'number' && typeof pro.fisica === 'number' && pro.teorica > 0)
      )
      if (!validos.length) {
        return { proporcion: p, resumen: v?.productos?.length ? `${v.productos.length} producto(s) escaneados` : 'Sin productos escaneados' }
      }
      const conc = validos.filter((pro) => !esSinHablador(pro) && pro.fisica === pro.teorica).length
      const tasa = Math.round(((validos.length - conc) / validos.length) * 100)
      return { proporcion: p, resumen: `${conc}/${validos.length} productos conciliados · descuadre ${tasa}%` }
    }
    default:
      return { proporcion: p, resumen: p != null ? `${Math.round(p * 100)}% de cumplimiento` : 'Sin responder' }
  }
}

/**
 * Comentarios que el evaluador escribió junto a las fotos de evidencia. Sólo
 * el arreglo de evidencias del tipo CUMPLE trae `comentario`; en los
 * CHECKLIST la misma llave es un objeto por opción —sin comentarios—, así
 * que cualquier otra forma no aporta nada.
 */
function comentariosDeRespuesta(valor: unknown): string {
  const evidencias = (valor as { evidencias?: unknown } | null)?.evidencias
  if (!Array.isArray(evidencias)) return ''
  return evidencias
    .map((evidencia: { comentario?: string | null }) => evidencia.comentario?.trim() ?? '')
    .filter(Boolean)
    .join(' · ')
}

/**
 * Comentarios por punto de las listas (check list, unidad check list y listado
 * de trabajadores).
 *
 * En el CHECKLIST viven en `comentarios` (id de la opción → texto). En
 * UNIDAD_CHECKLIST hay uno por unidad y en LISTA_COLABORADORES uno por
 * trabajador: se juntan todos con el nombre del punto (y de la unidad o del
 * trabajador) delante, para que en la planilla se sepa de qué se está hablando.
 *
 * Los puntos marcados «no aplica» quedan afuera: no entran al puntaje y su
 * comentario no es un hallazgo.
 */
function comentariosDePuntos(valor: unknown, opciones: Opcion[]): string {
  const v = valor as {
    comentarios?: Record<string, string>
    informativos?: string[]
    unidades?: { codigo?: string; comentarios?: Record<string, string>; informativos?: string[] }[]
    colaboradores?: { lastname?: string; name?: string; noAplica?: string[]; comentarios?: Record<string, string> }[]
  } | null
  if (!v) return ''
  const partes: string[] = []
  const delItem = textoDeComentarios(lineasDeComentario(v.comentarios, opciones, v.informativos))
  if (delItem) partes.push(delItem)
  for (const unidad of v.unidades ?? []) {
    const texto = textoDeComentarios(lineasDeComentario(unidad.comentarios, opciones, unidad.informativos))
    if (texto) partes.push(`${unidad.codigo ?? 'Unidad'}: ${texto}`)
  }
  for (const colaborador of v.colaboradores ?? []) {
    const texto = textoDeComentarios(lineasDeComentario(colaborador.comentarios, opciones, colaborador.noAplica))
    if (texto) partes.push(`${`${colaborador.lastname ?? ''} ${colaborador.name ?? ''}`.trim()}: ${texto}`)
  }
  return partes.join(' · ')
}

/** Todos los comentarios de una respuesta: los de la evidencia y los de los puntos. */
function comentariosDeFila(valor: unknown, item: Item): string {
  return [comentariosDeRespuesta(valor), comentariosDePuntos(valor, item.opciones ?? [])]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Evaluaciones del conjunto (ya acotado por rango/sucursal desde la consulta)
 * que caen dentro del alcance clickeado, con el puntaje global y el puntaje del
 * elemento al que se hizo clic. Ordenadas por fecha descendente.
 */
export function renglonesDrilldown(datos: ConjuntoDatos, f: AlcanceDrilldown = {}): FilaDrilldownEval[] {
  const itemDe = new Map<string, Item>()
  for (const i of datos.items) itemDe.set(i.id, i)
  const respuestasPorEval = new Map<string, Respuesta[]>()
  for (const r of datos.respuestas) {
    const arr = respuestasPorEval.get(r.evaluacion_id) ?? []
    arr.push(r)
    respuestasPorEval.set(r.evaluacion_id, arr)
  }
  const instanciaEtiqueta = new Map<string, string>()
  for (const ins of datos.instancias) instanciaEtiqueta.set(ins.id, ins.etiqueta)

  const filas: FilaDrilldownEval[] = []
  for (const ev of datos.evaluaciones) {
    if (f.sucursal_id && ev.sucursal_id !== f.sucursal_id) continue
    if (f.departamento_id && ev.departamento_id !== f.departamento_id) continue
    if (f.evaluador_id && (ev.aperturada_por || ev.id) !== f.evaluador_id) continue
    if (f.mes && ev.fecha.slice(0, 7) !== f.mes) continue

    const resp = respuestasPorEval.get(ev.id) ?? []
    let muestras = 0
    let okItem = 0
    let itemVisto = false
    for (const r of resp) {
      const item = itemDe.get(r.item_id)
      if (!item) continue
      if (f.modulo_id && item.modulo_id !== f.modulo_id) continue
      if (f.item_id && item.id !== f.item_id) continue
      if (f.instancia_etiqueta) {
        const etiq = r.instancia_id ? instanciaEtiqueta.get(r.instancia_id) : null
        if (etiq !== f.instancia_etiqueta) continue
      }
      const p = proporcionItem(aplicarOpcionesSucursal(item, unidadDe(ev), datos), r.valor)
      if (p === null) continue
      muestras++
      if (f.item_id) {
        itemVisto = true
        okItem = p
      }
    }
    if (f.item_id && !itemVisto) continue
    if (f.item_id && f.soloNoCumple && okItem >= 1) continue
    if (!f.item_id && f.modulo_id && muestras === 0) continue

    let puntajeScope: number | null = null
    if (f.modulo_id) {
      puntajeScope = puntajeModuloEnEvaluacion(datos, ev, f.modulo_id, respuestasPorEval, itemDe)
    } else if (f.item_id) {
      puntajeScope = Math.round(okItem * 100)
    }

    filas.push({
      id: ev.id,
      fecha: ev.fecha,
      sucursal: ev.sucursal?.nombre ?? ev.departamento?.nombre ?? '—',
      estado: ev.estado,
      puntaje: ev.puntuacion,
      puntajeScope,
      muestras,
      aperturador: ev.aperturador?.nombre ?? null
    })
  }
  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.sucursal.localeCompare(b.sucursal, 'es'))
}

/**
 * Detalle de respuestas de una evaluación dentro del alcance (para el segundo
 * paso del modal): cada fila con el ítem, su contenido resumido y si cumple.
 */
export function detalleDeEvaluacion(datos: ConjuntoDatos, evaluacionId: string, f: AlcanceDrilldown = {}): DetalleRespuestaEval[] {
  const ev = datos.evaluaciones.find((e) => e.id === evaluacionId)
  const itemDe = new Map<string, Item>()
  for (const i of datos.items) itemDe.set(i.id, i)
  const moduloIndex = new Map<string, number>()
  datos.modulos.forEach((m, i) => moduloIndex.set(m.id, i))
  const instanciaEtiqueta = new Map<string, string>()
  for (const ins of datos.instancias) instanciaEtiqueta.set(ins.id, ins.etiqueta)
  const fotoPor = new Map<string, number>()
  for (const fot of datos.fotos) {
    const k = `${fot.evaluacion_id}|${fot.item_id}|${fot.instancia_id ?? ''}`
    fotoPor.set(k, (fotoPor.get(k) ?? 0) + 1)
  }

  const filas: DetalleRespuestaEval[] = []
  for (const r of datos.respuestas) {
    if (r.evaluacion_id !== evaluacionId) continue
    const item = itemDe.get(r.item_id)
    if (!item) continue
    if (f.modulo_id && item.modulo_id !== f.modulo_id) continue
    if (f.item_id && item.id !== f.item_id) continue
    if (f.instancia_etiqueta) {
      const etiq = r.instancia_id ? instanciaEtiqueta.get(r.instancia_id) : null
      if (etiq !== f.instancia_etiqueta) continue
    }
    const aplicado = aplicarOpcionesSucursal(item, ev ? unidadDe(ev) : '', datos)
    const { proporcion, resumen } = resumenDeRespuesta(aplicado, r.valor)
    filas.push({
      item_id: item.id,
      texto: item.texto,
      modulo: datos.modulos.find((m) => m.id === item.modulo_id)?.nombre ?? null,
      modulo_id: item.modulo_id,
      tipo: item.tipo,
      peso: pesoItem(item),
      proporcion,
      cumple: proporcion == null ? null : proporcion >= 1,
      veredicto: veredictoItem(aplicado, r.valor),
      resumen,
      comentarios: comentariosDeFila(r.valor, aplicado),
      instancia: r.instancia_id ? instanciaEtiqueta.get(r.instancia_id) ?? null : null,
      fotos: fotoPor.get(`${evaluacionId}|${item.id}|${r.instancia_id ?? ''}`) ?? 0,
      respondido_por: r.respondido_por
    })
  }

  const ordenIndex = (a: DetalleRespuestaEval) => {
    const item = itemDe.get(a.item_id)
    return (moduloIndex.get(item?.modulo_id ?? '') ?? 99) * 1000 + (item?.orden ?? 99)
  }
  return filas.sort(
    (a, b) => ordenIndex(a) - ordenIndex(b) || (a.instancia ?? '').localeCompare(b.instancia ?? '', 'es') || a.texto.localeCompare(b.texto, 'es')
  )
}