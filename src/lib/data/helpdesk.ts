import { supabase } from '../supabase'
import { formatearFechaHora, desdeAhora } from '../tiempo'
import { ETIQUETAS_ROL } from '../roles'

/**
 * LA MESA DE AYUDA (HELPDESK TI): LOS CASOS Y SU CHAT
 * ---------------------------------------------------
 * Tres tablas (ver `helpdesk.sql` en schema.sql):
 *
 *  - `helpdesk_ticket`: el caso. Su `codigo` (HD-1043…) lo genera una
 *    SECUENCIA en la base y es la primary key — así la numeración no se
 *    repite aunque dos sucursales creen a la vez.
 *  - `helpdesk_mensaje`: el chat (mensajes del equipo Dev y del sistema;
 *    las NOTAS INTERNAS sólo las lee el equipo Dev —lo decide el RLS—).
 *  - `helpdesk_tecnico`: el equipo de GUARDIA, elegido por el Líder o el
 *    DEVELOPER desde la nómina. Es distinto de la LISTA DE ASIGNACIÓN
 *    (`listarCandidatosHelpdesk`): ésa son los USUARIOS con rol
 *    DEVELOPER.
 *
 * Quién escribe qué lo decide la base: casos y mensajes los crean SÓLO
 * Líder y DEVELOPER (`es_equipo_dev()`) — las sucursales ya no reportan
 * ni leen: es el tablero del equipo—, ASIGNAR es de ese mismo par
 * (`es_gerente_dev()`, además en un disparador) y el equipo de guardia
 * lo administra igual. Ésta capa sólo traduce la forma de la pantalla ↔
 * la de las tablas.
 */

/**
 * El ESTADO de un caso: lo define el catálogo `helpdesk_estado`, que los
 * Devs crean y borran desde la pantalla — ya no es una lista fija. El
 * ticket guarda el nombre (text), así que renombrar o borrar un estado
 * no toca los casos existentes.
 */
export type EstadoHelpdesk = string
export type PrioridadHelpdesk = 'Baja' | 'Media' | 'Alta' | 'Crítica'

export interface MensajeHelpdesk {
  id: string
  senderType: 'branch' | 'it' | 'system'
  senderName: string
  /** El cuerpo del globo (con `[Adjunto: …]` ya escrito, como pinta la pantalla). */
  text: string
  /** 'HH:MM', derivado de `created_at` (la pantalla lo pinta al final del globo). */
  timestamp: string
  /** Nota interna: la sucursal no la ve (lo decide el RLS). */
  isInternal?: boolean
}

/** El caso con la forma EXACTA que consume la pantalla. */
export interface TicketHelpdesk {
  /** 'HD-1043' (primary key). */
  id: string
  title: string
  description: string
  reporterName: string
  category: string
  /** La subcategoría elegida al crear (vacío = sin subcategoría). */
  subcategoriaNombre: string
  priority: PrioridadHelpdesk
  status: EstadoHelpdesk
  /** El RESPONSABLE: id del Dev que responde por el caso (o el DNI viejo). */
  assignedTo: string | null
  /** La LISTA de Devs que atienden el caso — pueden ser los dos. */
  devsAsignados: string[]
  resolutionMinutes: number | null
  /** Fecha corta "29/09 18:40" para el encabezado del detalle. */
  createdAt: string
  /** Fecha ISO completa de creación: es la que agrupa el gráfico de curvas. */
  creadoIso: string
  /** Relativo ("hace 5 min") para la lista. */
  updatedAt: string
  /** El proyecto al que cuelga la solicitud (opcional). */
  proyectoId: string | null
  /** La lista de mensajes: sólo con detalle abierto (la columna de la
   *  tabla NO usa ésta, sino `comentarios`, que sí trae la lista). */
  messages: MensajeHelpdesk[]
  /**
   * CUÁNTOS comentarios tiene el caso: lo trae la lista en la misma
   * consulta (un `count`), sin bajar el chat entero — antes la columna
   * mostraba0 porque `messages` sólo se llenaba al abrir el detalle.
   */
  comentarios: number
}

/** Un atendedor de casos, con la forma de la pantalla (avatar y color). */
export interface TecnicoHelpdesk {
  id: string
  name: string
  role: string
  avatar: string
  color: string
  /**
   * La identidad con la que se GUARDA la asignación: el DNI si viene de la
   * nómina (equipo de guardia) o el `usuarioId` si es un USUARIO con rol
   * DEVELOPER —los usuarios no tienen DNI—. Nunca los dos.
   */
  dni: number | null
  /** `profiles.id` cuando el atendedor es un usuario con rol DEVELOPER. */
  usuarioId?: string | null
}

const COLORES = ['bg-blue-600', 'bg-emerald-600', 'bg-violet-600', 'bg-amber-600', 'bg-rose-600']

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean)
  if (!partes.length) return '?'
  return (partes[0][0] + (partes[1]?.[0] ?? '')).toUpperCase()
}

function horaCorta(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })
}

type FilaTicket = {
  codigo: string
  titulo: string
  descripcion: string | null
  reportado_nombre: string | null
  categoria: string
  subcategoria_nombre: string | null
  subcategoria_id: string | null
  prioridad: PrioridadHelpdesk
  estado: EstadoHelpdesk
  tecnico_dni: number | null
  /** El RESPONSABLE: el usuario con rol DEVELOPER (si no es de la nómina). */
  tecnico_usuario: string | null
  /** La LISTA de Devs que atienden el caso (pueden ser los dos). */
  devs_asignados: string[] | null
  resolucion_minutos: number | null
  proyecto_id: string | null
  created_at: string
  updated_at: string
  /** El CONTEO de sus mensajes, que trae la lista (ver `COLS_TICKET`). */
  mensajes?: { count: number }[]
}

type FilaMensaje = {
  id: string
  sender_type: MensajeHelpdesk['senderType']
  sender_name: string
  texto: string
  es_nota_interna: boolean
  adjunto: string | null
  created_at: string
}

function aTicket(
  f: FilaTicket,
  messages: MensajeHelpdesk[] = [],
  comentarios = messages.length
): TicketHelpdesk {
  return {
    id: f.codigo,
    title: f.titulo,
    description: f.descripcion ?? '',
    proyectoId: f.proyecto_id,
    subcategoriaNombre: f.subcategoria_nombre ?? '',
    reporterName: f.reportado_nombre ?? '',
    category: f.categoria,
    priority: f.prioridad,
    status: f.estado,
    // El RESPONSABLE: el usuario con rol DEVELOPER o, en casos viejos, el
    // DNI de la nómina.
    assignedTo: f.tecnico_usuario ?? (f.tecnico_dni != null ? String(f.tecnico_dni) : null),
    // La LISTA de Devs del caso (pueden ser los dos): si la fila no
    // tiene lista pero sí responsable, se deriva de él — así los casos
    // viejos siguen apareciendo en su filtro.
    devsAsignados: f.devs_asignados?.length
      ? f.devs_asignados
      : f.tecnico_usuario
        ? [f.tecnico_usuario]
        : [],
    resolutionMinutes: f.resolucion_minutos,
    createdAt: formatearFechaHora(f.created_at),
    creadoIso: f.created_at,
    updatedAt: desdeAhora(f.updated_at),
    messages,
    comentarios
  }
}

function aMensaje(f: FilaMensaje): MensajeHelpdesk {
  return {
    id: f.id,
    senderType: f.sender_type,
    senderName: f.sender_name,
    text: f.texto,
    timestamp: horaCorta(f.created_at),
    isInternal: f.es_nota_interna || undefined
  }
}

const COLS_TICKET =
  'codigo, titulo, descripcion, reportado_nombre, categoria, subcategoria_nombre, subcategoria_id, prioridad, estado, tecnico_dni, tecnico_usuario, devs_asignados, resolucion_minutos, proyecto_id, created_at, updated_at, mensajes:helpdesk_mensaje(count)'

/** Todos los casos, del más reciente al más viejo (como los pinta la lista). */
export async function listarTicketsHelpdesk(): Promise<TicketHelpdesk[]> {
  const { data, error } = await supabase
    .from('helpdesk_ticket')
    .select(COLS_TICKET)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((f) => {
    // El CONTEO de comentarios: la lista NO trae el chat entero (es mucho
    // texto), sólo cuántos hay — la columna de la tabla se alimenta de
    // acá, que antes mostraba0 porque `messages` venía vacío.
    const conteo = (f as FilaTicket).mensajes?.[0]?.count ?? 0
    return aTicket(f as FilaTicket, [], conteo)
  })
}

/** El chat de UN caso, en orden. Se pide al abrir el detalle. */
export async function listarMensajesHelpdesk(codigo: string): Promise<MensajeHelpdesk[]> {
  const { data, error } = await supabase
    .from('helpdesk_mensaje')
    .select('id, sender_type, sender_name, texto, es_nota_interna, adjunto, created_at')
    .eq('codigo_ticket', codigo)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []).map((f) => aMensaje(f as FilaMensaje))
}

/**
 * Crea el caso con su primer mensaje (la descripción), como lo arma la
 * pantalla. El `codigo` lo pone la base (secuencia) y se devuelve el caso
 * ya mapeado, con ese mensaje adentro.
 */
export async function crearTicketHelpdesk(datos: {
  titulo: string
  descripcion: string
  reporterName: string
  categoria: string
  /** La subcategoría elegida (opcional). */
  subcategoriaId?: string | null
  subcategoriaNombre?: string
  /** El proyecto al que cuelga (opcional). */
  proyectoId?: string | null
  prioridad: PrioridadHelpdesk
  /**
   * El estado con el que se ABRE (una entrada del catálogo). Sin él manda
   * el default de la base (`'Abierto'`), que es además lo que preselecciona
   * la pantalla.
   */
  estado?: EstadoHelpdesk
}): Promise<TicketHelpdesk> {
  const usuario = (await supabase.auth.getUser()).data.user
  const { data, error } = await supabase
    .from('helpdesk_ticket')
    .insert({
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      reportado_por: usuario?.id ?? null,
      reportado_nombre: datos.reporterName,
      categoria: datos.categoria,
      subcategoria_id: datos.subcategoriaId ?? null,
      subcategoria_nombre: datos.subcategoriaNombre ?? '',
      prioridad: datos.prioridad,
      // El estado lo elige quien abre: vacío, el default de la base.
      ...(datos.estado ? { estado: datos.estado } : {}),
      proyecto_id: datos.proyectoId ?? null
    })
    .select(COLS_TICKET)
    .single()
  if (error) throw error
  const ticket = aTicket(data as FilaTicket)
  // SIN DESCRIPCIÓN no hay primer mensaje: la descripción es OPCIONAL en el
  // alta, y el registro no debe abrir con un renglón en blanco.
  if (!datos.descripcion.trim()) return { ...ticket, messages: [] }
  const primerMensaje: MensajeHelpdesk = {
    id: `local-${Date.now()}`,
    // Los casos NO tienen sucursales: el que abre escribe desde el
    // equipo Dev (`it`), con su nombre como firma.
    senderType: 'it',
    senderName: datos.reporterName,
    text: datos.descripcion,
    timestamp: new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })
  }
  const { data: m, error: e2 } = await supabase
    .from('helpdesk_mensaje')
    .insert({
      codigo_ticket: ticket.id,
      sender_type: 'it',
      sender_name: primerMensaje.senderName,
      texto: primerMensaje.text
    })
    .select('id')
    .single()
  if (e2) throw e2
  primerMensaje.id = m.id
  return { ...ticket, messages: [primerMensaje] }
}

/**
 * Un mensaje del chat: lo escribe la SUCURSAL (`branch`) o TI (`it`, que
 * además puede pasar el estado a "En Progreso" en el mismo movimiento —
 * el auto-move de la pantalla).
 */
export async function enviarMensajeHelpdesk(
  codigo: string,
  mensaje: {
    senderType: 'branch' | 'it'
    senderName: string
    text: string
    isInternal?: boolean
    adjunto?: string | null
    /** El estado al que la respuesta de TI mueve el caso (auto-move). */
    cambiarA?: EstadoHelpdesk
  }
): Promise<void> {
  if (mensaje.cambiarA) {
    const { error } = await supabase
      .from('helpdesk_ticket')
      .update({ estado: mensaje.cambiarA })
      .eq('codigo', codigo)
    if (error) throw error
  }
  const { error } = await supabase.from('helpdesk_mensaje').insert({
    codigo_ticket: codigo,
    sender_type: mensaje.senderType,
    sender_name: mensaje.senderName,
    texto: mensaje.text,
    es_nota_interna: mensaje.isInternal ?? false,
    adjunto: mensaje.adjunto ?? null
  })
  if (error) throw error
}

/**
 * La gesti�n de TI sobre el caso —estado, prioridad, técnico—: UN update
 * + el mensaje de sistema que explica el cambio (el mismo texto que arma
 * la pantalla). Sólo el Líder puede llamarla (RLS).
 */
export async function actualizarTicketHelpdesk(
  codigo: string,
  cambios: {
    estado?: EstadoHelpdesk
    prioridad?: PrioridadHelpdesk
    tecnicoDni?: number | null
    tecnicoUsuario?: string | null
    tecnicoNombre?: string | null
    /** La LISTA de Devs del caso (siempre junto al responsable). */
    devsAsignados?: string[]
    /** QUIÉN SOLICITA el caso: se puede corregir después. */
    reportadoNombre?: string
    resolucionMinutos?: number | null
  },
  mensajeSistema: string
): Promise<void> {
  const campos: Record<string, unknown> = {}
  if (cambios.estado !== undefined) campos.estado = cambios.estado
  if (cambios.prioridad !== undefined) campos.prioridad = cambios.prioridad
  if (cambios.tecnicoDni !== undefined) campos.tecnico_dni = cambios.tecnicoDni
  if (cambios.tecnicoUsuario !== undefined) campos.tecnico_usuario = cambios.tecnicoUsuario
  if (cambios.tecnicoNombre !== undefined) campos.tecnico_nombre = cambios.tecnicoNombre
  if (cambios.devsAsignados !== undefined) campos.devs_asignados = cambios.devsAsignados
  if (cambios.reportadoNombre !== undefined) campos.reportado_nombre = cambios.reportadoNombre
  if (cambios.resolucionMinutos !== undefined) campos.resolucion_minutos = cambios.resolucionMinutos
  if (Object.keys(campos).length) {
    const { error } = await supabase.from('helpdesk_ticket').update(campos).eq('codigo', codigo)
    if (error) throw error
  }
  const { error } = await supabase.from('helpdesk_mensaje').insert({
    codigo_ticket: codigo,
    sender_type: 'system',
    sender_name: 'Sistema HelpDesk',
    texto: mensajeSistema
  })
  if (error) throw error
}

/**
 * ELIMINA un caso para siempre: sus mensajes caen en cascada
 * (`codigo_ticket … on delete cascade`) y el vínculo con un proyecto no
 * se toca —se borra el CASO, no el proyecto—. Lo permite la RLS `for all`
 * del equipo (`es_equipo_dev()`).
 */
export async function borrarTicketHelpdesk(codigo: string): Promise<void> {
  const { error } = await supabase.from('helpdesk_ticket').delete().eq('codigo', codigo)
  if (error) throw error
}

/** El equipo TI: sólo los activos, con la forma de la pantalla. */
export async function listarTecnicosHelpdesk(): Promise<TecnicoHelpdesk[]> {  const { data, error } = await supabase
    .from('helpdesk_tecnico')
    .select('dni, nacionalidad, nombre, especialidad')
    .eq('activo', true)
    .order('nombre')
  if (error) throw error
  return (data ?? []).map((t, i) => ({
    id: String(t.dni),
    name: t.nombre,
    role: t.especialidad || 'Métricas Dev',
    avatar: iniciales(t.nombre),
    color: COLORES[i % COLORES.length],
    dni: t.dni
  }))
}

/**
 * La LISTA DE ASIGNACIÓN: los USUARIOS con rol DEVELOPER.
 *
 * Se leen de `profiles` —cualquier sesión puede leerla (RLS
 * `profiles_select`)— y sólo los ACTIVOS: a un usuario apagado no se le
 * asigna un caso. La forma es la MISMA que la del equipo de guardia para
 * que la pantalla use un solo tipo de objeto, con `usuarioId` como
 * identidad (los usuarios no tienen DNI) y `dni` en null.
 */
export async function listarCandidatosHelpdesk(): Promise<TecnicoHelpdesk[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, nombre, usuario, activo')
    .eq('rol', 'DEVELOPER')
    .eq('activo', true)
    .order('nombre')
  if (error) throw error
  return (data ?? []).map((p, i) => {
    const nombre = p.nombre?.trim() || p.usuario
    return {
      id: String(p.id),
      name: nombre,
      role: ETIQUETAS_ROL.DEVELOPER,
      avatar: iniciales(nombre),
      color: COLORES[i % COLORES.length],
      dni: null,
      usuarioId: p.id,
    }
  })
}

/**
 * Agrega un técnico desde la nómina (el Líder busca por nombre y lo suma).
 * Re-elegir al mismo lo REACTIVA con la especialidad nueva.
 */
export async function agregarTecnicoHelpdesk(t: {
  dni: number
  nacionalidad?: string
  nombre: string
  especialidad?: string
}): Promise<void> {
  const { error } = await supabase.from('helpdesk_tecnico').upsert(
    {
      dni: t.dni,
      nacionalidad: t.nacionalidad ?? 'V',
      nombre: t.nombre,
      especialidad: t.especialidad?.trim() || 'Métricas Dev',
      activo: true
    },
    { onConflict: 'nacionalidad,dni' }
  )
  if (error) throw error
}

/** Saca un técnico del equipo (los casos viejos conservan su nombre). */
export async function quitarTecnicoHelpdesk(dni: number): Promise<void> {
  const { error } = await supabase.from('helpdesk_tecnico').delete().eq('dni', dni)
  if (error) throw error
}

/* --- SUBCATEGORÍAS (las crean los Devs) ------------------------------- */

/** Una subcategoría del catálogo, bajo una de las TRES categorías. */
export interface SubcategoriaHelpdesk {
  id: string
  categoria: string
  nombre: string
}

/** El catálogo entero, ordenado por categoría y nombre. */
export async function listarSubcategorias(): Promise<SubcategoriaHelpdesk[]> {
  const { data, error } = await supabase
    .from('helpdesk_subcategoria')
    .select('id, categoria, nombre')
    .order('categoria')
    .order('nombre')
  if (error) throw error
  return (data ?? []) as SubcategoriaHelpdesk[]
}

/**
 * Agrega una subcategoría a una categoría. El `unique (categoria, nombre)`
 * es lo que evita repetidas: si ya existe, el error sube tal cual para que
 * la pantalla lo traduzca.
 */
export async function agregarSubcategoria(categoria: string, nombre: string): Promise<SubcategoriaHelpdesk> {
  const { data, error } = await supabase
    .from('helpdesk_subcategoria')
    .insert({ categoria, nombre: nombre.trim() })
    .select('id, categoria, nombre')
    .single()
  if (error) throw error
  return data as SubcategoriaHelpdesk
}

/**
 * Quita una subcategoría: sus casos NO —`subcategoria_id` es
 * `on delete set null`— conservan el nombre denormalizado.
 */
export async function borrarSubcategoria(id: string): Promise<void> {
  const { error } = await supabase.from('helpdesk_subcategoria').delete().eq('id', id)
  if (error) throw error
}

/* --- CATÁLOGOS: ESTADOS Y CONCEPTOS (los crean los Devs) --------------- */

/**
 * Una fila de los DOS catálogos del tablero: los estados de un caso y sus
 * conceptos (categorías). El ticket guarda el NOMBRE y no el id, así que
 * renombrar algo no rompe el histórico.
 */
export interface CatalogoHelpdesk {
  id: string
  nombre: string
  orden: number
}

/** Las tablas que son catálogo (`helpdesk_estado` / `helpdesk_categoria`). */
type TablaCatalogo = 'helpdesk_estado' | 'helpdesk_categoria'

/** El catálogo ACTIVO, en su orden — es lo que ofrece la pantalla. */
async function listarCatalogo(tabla: TablaCatalogo): Promise<CatalogoHelpdesk[]> {
  const { data, error } = await supabase
    .from(tabla)
    .select('id, nombre, orden')
    .eq('activo', true)
    .order('orden')
    .order('nombre')
  if (error) throw error
  return (data ?? []) as CatalogoHelpdesk[]
}

/** Los estados disponibles para un caso. */
export function listarEstadosHelpdesk(): Promise<CatalogoHelpdesk[]> {
  return listarCatalogo('helpdesk_estado')
}

/** Los conceptos (categorías) disponibles para un caso. */
export function listarCategoriasHelpdesk(): Promise<CatalogoHelpdesk[]> {
  return listarCatalogo('helpdesk_categoria')
}

/**
 * Agrega una fila a un catálogo. El `unique (nombre)` evita repetidas: si
 * ya existe, el error sube tal cual para que la pantalla lo traduzca.
 */
async function crearEnCatalogo(tabla: TablaCatalogo, nombre: string): Promise<CatalogoHelpdesk> {
  const limpio = nombre.trim()
  if (!limpio) throw new Error('Escribí un nombre.')
  const orden = await siguienteOrden(tabla)
  const { data, error } = await supabase
    .from(tabla)
    .insert({ nombre: limpio, orden })
    .select('id, nombre, orden')
    .single()
  if (error) throw error
  return data as CatalogoHelpdesk
}

/** El `orden` que le toca al siguiente: el último + 1. */
async function siguienteOrden(tabla: TablaCatalogo): Promise<number> {
  const { data, error } = await supabase
    .from(tabla)
    .select('orden')
    .order('orden', { ascending: false })
    .limit(1)
  if (error) throw error
  const ultimo = (data?.[0] as { orden: number } | undefined)?.orden
  return (ultimo ?? 0) + 1
}

export function crearEstadoHelpdesk(nombre: string): Promise<CatalogoHelpdesk> {
  return crearEnCatalogo('helpdesk_estado', nombre)
}

export function crearCategoriaHelpdesk(nombre: string): Promise<CatalogoHelpdesk> {
  return crearEnCatalogo('helpdesk_categoria', nombre)
}

/**
 * Renombra un estado o concepto. El caso guarda el NOMBRE y no el id, así
 * que el cambio se ARRASTRA a los casos que lo traen: sin eso se quedarían
 * con un nombre que ya no está en el catálogo (la fila lo seguiría
 * mostrando y el filtro ya no lo ofrecería).
 *
 * El `unique (nombre)` manda PRIMERO: si el nombre ya existe, la base
 * rechaza el rename ANTES de tocar un solo caso.
 */
async function renombrarEnCatalogo(
  tabla: TablaCatalogo,
  id: string,
  nombre: string,
  enUso: { tabla: 'helpdesk_ticket'; columna: 'estado' | 'categoria' }
): Promise<CatalogoHelpdesk> {
  const limpio = nombre.trim()
  if (!limpio) throw new Error('Escribí un nombre.')

  const { data: fila, error: alLeer } = await supabase
    .from(tabla)
    .select('nombre')
    .eq('id', id)
    .single()
  if (alLeer) throw alLeer
  const anterior = (fila as { nombre: string }).nombre

  const { data, error } = await supabase
    .from(tabla)
    .update({ nombre: limpio })
    .eq('id', id)
    .select('id, nombre, orden')
    .single()
  if (error) throw error

  if (anterior !== limpio) {
    const { error: alArrastrar } = await supabase
      .from(enUso.tabla)
      .update({ [enUso.columna]: limpio })
      .eq(enUso.columna, anterior)
    if (alArrastrar) throw alArrastrar
  }

  return data as CatalogoHelpdesk
}

export function actualizarCategoriaHelpdesk(id: string, nombre: string): Promise<CatalogoHelpdesk> {
  return renombrarEnCatalogo('helpdesk_categoria', id, nombre, {
    tabla: 'helpdesk_ticket',
    columna: 'categoria'
  })
}

export function actualizarEstadoHelpdesk(id: string, nombre: string): Promise<CatalogoHelpdesk> {
  return renombrarEnCatalogo('helpdesk_estado', id, nombre, {
    tabla: 'helpdesk_ticket',
    columna: 'estado'
  })
}

/**
 * Borra un estado o concepto, PERO sólo si ningún caso lo está usando —
 * un estado que se borra con casos quedaba en el papel con un nombre que
 * ya nadie puede elegir. El error sube con el mensaje para que la
 * pantalla lo avise.
 */
async function borrarDeCatalogo(
  tabla: TablaCatalogo,
  id: string,
  enUso: { tabla: 'helpdesk_ticket'; columna: 'estado' | 'categoria' }
): Promise<void> {
  const { data: fila, error: alLeer } = await supabase
    .from(tabla)
    .select('nombre')
    .eq('id', id)
    .single()
  if (alLeer) throw alLeer
  const nombre = (fila as { nombre: string }).nombre

  const { count, error: alContar } = await supabase
    .from(enUso.tabla)
    .select('*', { count: 'exact', head: true })
    .eq(enUso.columna, nombre)
  if (alContar) throw alContar
  if ((count ?? 0) > 0) {
    throw new Error(
      `No se puede borrar «${nombre}»: ${count} caso(s) lo tienen. Cambialos de estado primero.`
    )
  }

  const { error } = await supabase.from(tabla).delete().eq('id', id)
  if (error) throw error
}

export function borrarEstadoHelpdesk(id: string): Promise<void> {
  return borrarDeCatalogo('helpdesk_estado', id, {
    tabla: 'helpdesk_ticket',
    columna: 'estado'
  })
}

export function borrarCategoriaHelpdesk(id: string): Promise<void> {
  return borrarDeCatalogo('helpdesk_categoria', id, {
    tabla: 'helpdesk_ticket',
    columna: 'categoria'
  })
}
