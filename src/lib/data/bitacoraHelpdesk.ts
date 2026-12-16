import { supabase } from '../supabase'

/**
 * LA BITÁCORA DE ACTIVIDAD DE MÉTRICAS DEV
 * ----------------------------------------
 * Todo lo que se fue registrando en el módulo, ordenado por DÍA: los casos
 * que se abrieron, lo que se escribió en su chat (comentarios, notas
 * internas y los globos del Sistema que anuncian un cambio de estado), y
 * los proyectos con sus hitos.
 *
 * NO hay tabla nueva: son las CUATRO que ya existen y que de todos modos
 * lee el equipo (`helpdesk_ticket`, `helpdesk_mensaje`, `dev_proyecto` y
 * `dev_hito`, todas con `using (es_equipo_dev())`). Lo que NO se puede
 * reconstruir acá es lo que no se guardó con fecha propia —un cambio de
 * estado sin mensaje del Sistema, un hito marcado como listo—: eso no
 * tiene `created_at` de cambio y no aparece.
 *
 * Los cálulos (agrupar, filtrar, etiquetar el día) son PUROS y están
 * probados en `bitacoraHelpdesk.test.ts`.
 */

/** Qué registró la actividad. */
export type TipoActividad = 'caso' | 'comentario' | 'nota' | 'sistema' | 'proyecto' | 'hito'

export const ETIQUETA_TIPO: Record<TipoActividad, string> = {
  caso: 'Caso',
  comentario: 'Comentario',
  nota: 'Nota interna',
  sistema: 'Sistema',
  proyecto: 'Proyecto',
  hito: 'Hito'
}

/** Un renglón de la bitácora. */
export interface ActividadBitacora {
  /** ISO con hora (`created_at` de la tabla de origen). */
  cuando: string
  tipo: TipoActividad
  /** Quién lo hizo (autor del mensaje, reportero); vacío si no lo guarda. */
  quien: string
  /** Una línea que se lee sola. */
  texto: string
  /** El código del caso o proyecto al que apunta. */
  codigo: string
}

/** Un día con SU actividad, de la más reciente a la más vieja. */
export interface DiaBitacora {
  /** `YYYY-MM-DD` en la zona de la persona. */
  fecha: string
  actividades: ActividadBitacora[]
}

/**
 * Cuánto se trae por tabla: la bitácora es el REGISTRO, no el archivo
 * completo. Es el tope que PostgREST devuelve igual (`max-rows`), así que
 * ir más alto no cambiaría nada — y si un día hace falta más, se amplía
 * acá y nada más. El FILTRO DE FECHAS va al servidor, no al navegador:
 * así un rango viejo llega a la historia aunque supere este tope.
 */
const LIMITE = 1000

/** El rango del filtro: `YYYY-MM-DD` en la ZONA de la persona, o vacío. */
export interface RangoBitacora {
  desde: string
  hasta: string
}

export const RANGO_VACIO: RangoBitacora = { desde: '', hasta: '' }

/**
 * Los dos instantes del rango, en UTC, para comparar contra `created_at`
 * (timestamptz):
 *
 *  - `desde`: las 00:00 LOCALES de ese día.
 *  - `hasta`: **INCLUSIVO** — el día entero entra—, así que se le suma un
 *    día y se compara con `<`. Si no, el31 a las 23:59 quedaría fuera.
 *
 * Lo que escribe la pantalla es un DÍA de la persona, no un instante: la
 * conversión se hace con `new Date('…T00:00:00')`, que se interpreta en
 * la zona local (sin `Z` ni offset).
 */
export function instantesDelRango(rango: RangoBitacora): { gte: string | null; lt: string | null } {
  const inicio = new Date(`${rango.desde}T00:00:00`)
  const fin = new Date(`${rango.hasta}T00:00:00`)
  const gte = rango.desde && !Number.isNaN(inicio.getTime()) ? inicio.toISOString() : null
  const lt =
    rango.hasta && !Number.isNaN(fin.getTime())
      ? new Date(fin.getTime() + 86_400_000).toISOString()
      : null
  return { gte, lt }
}

/** `YYYY-MM-DD` en la zona de la persona (no en UTC: es un día, no un instante). */
export function fechaDe(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** `HH:MM` en la zona de la persona. */
export function horaDe(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre'
]

/**
 * El encabezado del día: «Hoy», «Ayer» o la fecha larga. `hoy` en
 * `YYYY-MM-DD` —la misma con la que se agrupa—, para que el test no
 * dependa del reloj.
 */
export function tituloDelDia(fecha: string, hoy: string): string {
  if (!fecha) return ''
  if (fecha === hoy) return 'Hoy'
  const ayer = new Date(`${hoy}T12:00:00`)
  ayer.setDate(ayer.getDate() - 1)
  const ayerIso = `${ayer.getFullYear()}-${String(ayer.getMonth() + 1).padStart(2, '0')}-${String(ayer.getDate()).padStart(2, '0')}`
  if (fecha === ayerIso) return 'Ayer'
  const [a, m, d] = fecha.split('-').map(Number)
  if (!a || !m || !d || m > 12) return fecha
  return `${DIAS[new Date(a, m - 1, d).getDay()]} ${d} de ${MESES[m - 1]}`
}

/**
 * La actividad de TODO el módulo, de la más reciente a la más vieja.
 * Las cuatro tablas se piden juntas; cada una viene ordenada por su
 * `created_at`, pero el cruce hay que ordenarlo acá.
 */
export async function listarBitacoraHelpdesk(
  rango: RangoBitacora = RANGO_VACIO
): Promise<ActividadBitacora[]> {
  const { gte, lt } = instantesDelRango(rango)

  let qCasos = supabase
    .from('helpdesk_ticket')
    .select('codigo, titulo, reportado_nombre, created_at')
    .order('created_at', { ascending: false })
  let qMensajes = supabase
    .from('helpdesk_mensaje')
    .select('codigo_ticket, sender_type, sender_name, texto, es_nota_interna, created_at')
    .order('created_at', { ascending: false })
  let qProyectos = supabase
    .from('dev_proyecto')
    .select('codigo, nombre, created_at')
    .order('created_at', { ascending: false })
  let qHitos = supabase
    .from('dev_hito')
    .select('proyecto_codigo, nombre, created_at')
    .order('created_at', { ascending: false })

  // El MISMO rango en las cuatro tablas: `created_at` es timestamptz en
  // todas, y va al SERVIDOR para que un rango viejo llegue a la historia
  // aunque supere el tope de filas.
  if (gte) {
    qCasos = qCasos.gte('created_at', gte)
    qMensajes = qMensajes.gte('created_at', gte)
    qProyectos = qProyectos.gte('created_at', gte)
    qHitos = qHitos.gte('created_at', gte)
  }
  if (lt) {
    qCasos = qCasos.lt('created_at', lt)
    qMensajes = qMensajes.lt('created_at', lt)
    qProyectos = qProyectos.lt('created_at', lt)
    qHitos = qHitos.lt('created_at', lt)
  }

  const [casos, mensajes, proyectos, hitos] = await Promise.all([
    qCasos.limit(LIMITE),
    qMensajes.limit(LIMITE),
    qProyectos.limit(LIMITE),
    qHitos.limit(LIMITE)
  ])
  if (casos.error) throw casos.error
  if (mensajes.error) throw mensajes.error
  if (proyectos.error) throw proyectos.error
  if (hitos.error) throw hitos.error

  const salida: ActividadBitacora[] = []

  for (const f of (casos.data ?? []) as {
    codigo: string
    titulo: string
    reportado_nombre: string | null
    created_at: string
  }[]) {
    salida.push({
      cuando: f.created_at,
      tipo: 'caso',
      quien: f.reportado_nombre ?? '',
      texto: `${f.codigo}: ${f.titulo}`,
      codigo: f.codigo
    })
  }

  for (const f of (mensajes.data ?? []) as {
    codigo_ticket: string
    sender_type: string
    sender_name: string
    texto: string
    es_nota_interna: boolean
    created_at: string
  }[]) {
    const tipo: TipoActividad =
      f.sender_type === 'system' ? 'sistema' : f.es_nota_interna ? 'nota' : 'comentario'
    salida.push({
      cuando: f.created_at,
      tipo,
      quien: f.sender_name,
      texto: f.texto,
      codigo: f.codigo_ticket
    })
  }

  for (const f of (proyectos.data ?? []) as {
    codigo: string
    nombre: string
    created_at: string
  }[]) {
    salida.push({
      cuando: f.created_at,
      tipo: 'proyecto',
      quien: '',
      texto: `${f.codigo}: ${f.nombre}`,
      codigo: f.codigo
    })
  }

  for (const f of (hitos.data ?? []) as {
    proyecto_codigo: string
    nombre: string
    created_at: string
  }[]) {
    salida.push({
      cuando: f.created_at,
      tipo: 'hito',
      quien: '',
      texto: `${f.proyecto_codigo}: ${f.nombre}`,
      codigo: f.proyecto_codigo
    })
  }

  return salida.sort((a, b) => b.cuando.localeCompare(a.cuando))
}

/** Agrupa por DÍA (zona de la persona), del más reciente al más viejo. */
export function agruparPorDia(actividades: ActividadBitacora[]): DiaBitacora[] {
  const mapa = new Map<string, ActividadBitacora[]>()
  for (const a of actividades) {
    const fecha = fechaDe(a.cuando)
    if (!fecha) continue
    const lista = mapa.get(fecha) ?? []
    lista.push(a)
    mapa.set(fecha, lista)
  }
  return [...mapa.entries()]
    .map(([fecha, lista]) => ({
      fecha,
      // Dentro del día, de la más reciente a la más vieja: `listar` ya
      // lo trae así, pero el filtro de la pantalla puede reordenar.
      actividades: lista.slice().sort((a, b) => b.cuando.localeCompare(a.cuando))
    }))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
}

/** Lo que muestra la pantalla para filtrar: todo, o sólo un tipo. */
export function filtrarActividad(
  actividades: ActividadBitacora[],
  filtro: { tipo: TipoActividad | 'Todos'; texto: string }
): ActividadBitacora[] {
  const texto = filtro.texto.trim().toLowerCase()
  return actividades.filter((a) => {
    if (filtro.tipo !== 'Todos' && a.tipo !== filtro.tipo) return false
    if (!texto) return true
    return (
      a.texto.toLowerCase().includes(texto) ||
      a.quien.toLowerCase().includes(texto) ||
      a.codigo.toLowerCase().includes(texto)
    )
  })
}
