/**
 * PROYECTOS DE MÉTRICAS DEV — `dev_proyecto` + `dev_hito`.
 *
 * El tablero tiene DOS cosas: los CASOS (helpdesk, las solicitudes) y los
 * PROYECTOS con su checklist de HITOS. El avance NO se teclea: se CALCULA
 * de los hitos —`listos ÷ total × 100`—, y un proyecto sin hitos no tiene
 * avance (null, no 0: un plan vacío no está «al 0 %», está sin plan).
 *
 * Una solicitud puede colgar de un proyecto (`helpdesk_ticket.proyecto_id`,
 * opcional); el detalle del proyecto lista sus casos.
 *
 * Todo lo escribe el equipo Dev (RLS `es_equipo_dev()`): Líder y
 * DEVELOPER. La forma es la de la pantalla: `codigo`, fechas `YYYY-MM-DD`.
 */
import { supabase } from '../supabase'

export type EstadoProyecto = 'Planificado' | 'En Curso' | 'Pausado' | 'Terminado'
export type PrioridadProyecto = 'Baja' | 'Media' | 'Alta' | 'Crítica'

export const ESTADOS_PROYECTO: EstadoProyecto[] = ['Planificado', 'En Curso', 'Pausado', 'Terminado']
export const PRIORIDADES_PROYECTO: PrioridadProyecto[] = ['Baja', 'Media', 'Alta', 'Crítica']

/** Un renglón del checklist del proyecto. */
export interface HitoProyecto {
  id: string
  nombre: string
  orden: number
  listo: boolean
}

export interface Proyecto {
  /** 'DP-1' (primary key, sale de una secuencia). */
  codigo: string
  nombre: string
  descripcion: string
  estado: EstadoProyecto
  prioridad: PrioridadProyecto
  responsableUsuario: string | null
  responsableNombre: string
  /** 'YYYY-MM-DD' o null. */
  fechaInicio: string | null
  fechaFin: string | null
  hitos: HitoProyecto[]
  /** `listos ÷ total × 100` (2 decimales); null = sin hitos. */
  avance: number | null
  hitosListos: number
  /** Fecha ISO de creación. */
  creado: string
}

/** El avance de un proyecto: `listos ÷ total × 100`; sin hitos, null. */
export function avanceDe(
  hitos: readonly { listo: boolean }[]
): { porcentaje: number | null; listos: number; total: number } {
  const total = hitos.length
  const listos = hitos.filter((h) => h.listo).length
  return {
    porcentaje: total === 0 ? null : Math.round((listos / total) * 10000) / 100,
    listos,
    total
  }
}

type FilaProyecto = {
  codigo: string
  nombre: string
  descripcion: string | null
  estado: EstadoProyecto
  prioridad: PrioridadProyecto
  responsable_usuario: string | null
  responsable_nombre: string | null
  fecha_inicio: string | null
  fecha_fin: string | null
  created_at: string
}

type FilaHito = {
  id: string
  proyecto_codigo: string
  nombre: string
  orden: number
  listo: boolean
}

const COLS_PROYECTO =
  'codigo, nombre, descripcion, estado, prioridad, responsable_usuario, responsable_nombre, fecha_inicio, fecha_fin, created_at'

function aProyecto(f: FilaProyecto, hitos: HitoProyecto[]): Proyecto {
  const a = avanceDe(hitos)
  return {
    codigo: f.codigo,
    nombre: f.nombre,
    descripcion: f.descripcion ?? '',
    estado: f.estado,
    prioridad: f.prioridad,
    responsableUsuario: f.responsable_usuario,
    responsableNombre: f.responsable_nombre ?? '',
    fechaInicio: f.fecha_inicio,
    fechaFin: f.fecha_fin,
    hitos,
    avance: a.porcentaje,
    hitosListos: a.listos,
    creado: f.created_at
  }
}

/** Los proyectos con SUS hitos, del más nuevo al más viejo. */
export async function listarProyectos(): Promise<Proyecto[]> {
  const [proyectos, hitos] = await Promise.all([
    supabase.from('dev_proyecto').select(COLS_PROYECTO).order('created_at', { ascending: false }),
    supabase.from('dev_hito').select('id, proyecto_codigo, nombre, orden, listo').order('orden')
  ])
  if (proyectos.error) throw proyectos.error
  if (hitos.error) throw hitos.error
  const porProyecto = new Map<string, HitoProyecto[]>()
  for (const h of (hitos.data ?? []) as FilaHito[]) {
    const lista = porProyecto.get(h.proyecto_codigo) ?? []
    lista.push({ id: h.id, nombre: h.nombre, orden: h.orden, listo: h.listo })
    porProyecto.set(h.proyecto_codigo, lista)
  }
  return ((proyectos.data ?? []) as FilaProyecto[]).map((f) =>
    aProyecto(f, porProyecto.get(f.codigo) ?? [])
  )
}

/** Los campos del formulario; `hitos` sólo se usa al CREAR. */
export interface DatosProyecto {
  nombre: string
  descripcion: string
  estado: EstadoProyecto
  prioridad: PrioridadProyecto
  responsableUsuario: string | null
  responsableNombre: string
  /** 'YYYY-MM-DD' o null. */
  fechaInicio: string | null
  fechaFin: string | null
  /** Los nombres del checklist, en orden (sólo al crear). */
  hitos: string[]
}

/** Crea el proyecto y su checklist inicial; devuelve el código ('DP-1'). */
export async function crearProyecto(datos: DatosProyecto): Promise<string> {
  const { data, error } = await supabase
    .from('dev_proyecto')
    .insert({
      nombre: datos.nombre,
      descripcion: datos.descripcion,
      estado: datos.estado,
      prioridad: datos.prioridad,
      responsable_usuario: datos.responsableUsuario,
      responsable_nombre: datos.responsableNombre,
      fecha_inicio: datos.fechaInicio,
      fecha_fin: datos.fechaFin
    })
    .select('codigo')
    .single()
  if (error) throw error
  const codigo = String((data as { codigo: string }).codigo)
  const filas = datos.hitos
    .map((nombre, i) => ({ proyecto_codigo: codigo, nombre: nombre.trim(), orden: i }))
    .filter((f) => f.nombre !== '')
  if (filas.length > 0) {
    const { error: errH } = await supabase.from('dev_hito').insert(filas)
    if (errH) throw errH
  }
  return codigo
}

/** Edita los datos básicos (los hitos se tocan aparte, desde el detalle). */
export async function editarProyecto(codigo: string, datos: Omit<DatosProyecto, 'hitos'>): Promise<void> {
  const { error } = await supabase
    .from('dev_proyecto')
    .update({
      nombre: datos.nombre,
      descripcion: datos.descripcion,
      estado: datos.estado,
      prioridad: datos.prioridad,
      responsable_usuario: datos.responsableUsuario,
      responsable_nombre: datos.responsableNombre,
      fecha_inicio: datos.fechaInicio,
      fecha_fin: datos.fechaFin,
      updated_at: new Date().toISOString()
    })
    .eq('codigo', codigo)
  if (error) throw error
}

/**
 * Borra el proyecto. Sus casos NO: `proyecto_id` es `on delete set null`,
 * así que las solicitudes quedan en el tablero, sin proyecto.
 */
export async function borrarProyecto(codigo: string): Promise<void> {
  const { error } = await supabase.from('dev_proyecto').delete().eq('codigo', codigo)
  if (error) throw error
}

/** Agrega un hito al checklist (el `orden` lo pasa la pantalla: el último + 1). */
export async function agregarHito(proyecto: string, nombre: string, orden: number): Promise<void> {
  const { error } = await supabase
    .from('dev_hito')
    .insert({ proyecto_codigo: proyecto, nombre: nombre.trim(), orden })
  if (error) throw error
}

/** Marca / desmarca un hito como listo. */
export async function alternarHito(id: string, listo: boolean): Promise<void> {
  const { error } = await supabase.from('dev_hito').update({ listo }).eq('id', id)
  if (error) throw error
}

/** Quita un hito del checklist. */
export async function borrarHito(id: string): Promise<void> {
  const { error } = await supabase.from('dev_hito').delete().eq('id', id)
  if (error) throw error
}

export interface ResponsableDev {
  id: string
  nombre: string
}

/**
 * El selector de RESPONSABLE: los usuarios del equipo Dev (Líder y
 * DEVELOPER) activos — `profiles_select` deja leerlo a cualquier sesión,
 * igual que la lista de asignación de los casos.
 */
export async function responsablesDev(): Promise<ResponsableDev[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, nombre, usuario, activo')
    .in('rol', ['LIDER', 'DEVELOPER'])
    .eq('activo', true)
    .order('nombre')
  if (error) throw error
  return (data ?? []).map((p) => ({
    id: p.id,
    nombre: p.nombre?.trim() || p.usuario
  }))
}
