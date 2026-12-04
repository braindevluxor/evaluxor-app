import { supabase } from '../supabase'

/**
 * LEGALES: LOS CASOS LEGALES DE LA EMPRESA CON SUS TRABAJADORES
 * --------------------------------------------------------------
 * Una sola tabla (`legales_caso`, bloque `legales.sql` en schema.sql) con
 * numeración `LEG-…` de SECUENCIA y UNA cerradura: `puede_legales()` (Líder
 * y Gerente de Talento Humano, con el veto por persona de la vista
 * `legales` por delante).
 *
 * El selector de trabajadores va contra la RPC `listar_trabajadores_equipo`
 * (la misma que el picker de Gran Cosecha y la inspección de vehículo): busca
 * por nombre, apellido, sucursal o cédula en la nómina espejo y baja lo
 * mínimo. Esa RPC NO trae el cargo a propósito, así que el cargo del
 * trabajador al momento del caso se escribe a mano.
 *
 * Las fechas viajan como `YYYY-MM-DD` (lo que entiende un `<input type="date">`
 * y lo que devuelve Postgres de una columna `date`), y los CÁLCULOS de días
 * son puros — están probados aparte en `legales.test.ts`.
 */

export type EstadoCasoLegal = 'Abierto' | 'En trámite' | 'Cerrado'

export type TipoCasoLegal =
  | 'Demanda laboral'
  | 'Accidente laboral'
  | 'Daños y perjuicios'
  | 'Cobranza'
  | 'Administrativo'
  | 'Penal'
  | 'Consultoría'
  | 'Otro'

/** El caso con la forma exacta que consume la pantalla. */
export interface CasoLegal {
  /** 'LEG-1' (primary key). */
  codigo: string
  trabajadorNacionalidad: string
  trabajadorDni: number
  trabajadorNombre: string
  /** Denormalizada al crear: el caso no depende de que la nómina siga igual. */
  sucursalNombre: string
  cargo: string
  tipo: TipoCasoLegal
  estado: EstadoCasoLegal
  /** `YYYY-MM-DD`. */
  fechaInicio: string
  /** `YYYY-MM-DD` o null: el próximo paso (audiencia, contestación, plazo). */
  proximaAudiencia: string | null
  abogado: string
  entidad: string
  descripcion: string
  /** Sólo con `estado = 'Cerrado'` (lo exige el check de la base). */
  resultado: string | null
  creadoEn: string
  actualizadoEn: string
}

/** Lo que el formulario manda para crear o editar un caso. */
export interface CasoLegalDatos {
  /** Presente = editar el caso con ese código. */
  codigo?: string
  trabajadorNacionalidad: string
  trabajadorDni: number
  trabajadorNombre: string
  sucursalNombre: string
  cargo: string
  tipo: TipoCasoLegal
  estado: EstadoCasoLegal
  fechaInicio: string
  proximaAudiencia: string | null
  abogado: string
  entidad: string
  descripcion: string
  resultado: string | null
}

/** Una opción del selector de trabajadores (lo que devuelve la RPC). */
export interface TrabajadorOpcion {
  nacionalidad: string
  dni: number
  nombre: string
  sucursal: string | null
}

export const TIPOS_CASO_LEGAL: TipoCasoLegal[] = [
  'Demanda laboral',
  'Accidente laboral',
  'Daños y perjuicios',
  'Cobranza',
  'Administrativo',
  'Penal',
  'Consultoría',
  'Otro'
]

export const ESTADOS_CASO_LEGAL: EstadoCasoLegal[] = ['Abierto', 'En trámite', 'Cerrado']

/** Hoy en `YYYY-MM-DD`, en la zona de la persona (no en UTC). */
export function hoyIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Días de calendario de `desde` a `hasta` (negativo si `hasta` viene antes). */
export function diasEntre(desde: string, hasta: string): number {
  const a = Date.parse(`${desde}T00:00:00Z`)
  const b = Date.parse(`${hasta}T00:00:00Z`)
  if (Number.isNaN(a) || Number.isNaN(b)) return 0
  return Math.round((b - a) / 86_400_000)
}

/**
 * Lo que la BASE también valida (`legales_fechas` y
 * `legales_cerrado_con_resultado`): devolver el mensaje acá es que el error
 * llegue escrito en vez del literal de Postgres. `null` = se puede guardar.
 */
export function errorDeCaso(datos: CasoLegalDatos): string | null {
  if (!datos.trabajadorNombre.trim()) return 'Elegí al trabajador del caso.'
  if (datos.fechaInicio && datos.proximaAudiencia && datos.proximaAudiencia < datos.fechaInicio) {
    return 'La próxima audiencia no puede ser anterior a la fecha de inicio.'
  }
  if (datos.estado === 'Cerrado' && !datos.resultado?.trim()) {
    return 'Para cerrar el caso, contá cómo terminó.'
  }
  return null
}

/** Los casos que pasan el filtro de estado y de texto (código o trabajador). */
export function filtrarCasos(
  casos: CasoLegal[],
  filtros: { estado: EstadoCasoLegal | 'Todos'; texto: string }
): CasoLegal[] {
  const texto = filtros.texto.trim().toLowerCase()
  return casos.filter((c) => {
    if (filtros.estado !== 'Todos' && c.estado !== filtros.estado) return false
    if (!texto) return true
    return (
      c.trabajadorNombre.toLowerCase().includes(texto) ||
      c.codigo.toLowerCase().includes(texto) ||
      String(c.trabajadorDni).includes(texto) ||
      c.tipo.toLowerCase().includes(texto)
    )
  })
}

export interface ResumenCasos {
  abiertos: number
  enTramite: number
  cerrados: number
  /** Con `proxima_audiencia` todavía sin vencer y el caso sin cerrar. */
  audienciasPendientes: number
  /** Con `proxima_audiencia` pasada y el caso SIN cerrar: hay que mover. */
  audienciasVencidas: number
}

/** Los contadores del encabezado. `hoy` en `YYYY-MM-DD` (ver `hoyIso`). */
export function resumenDeCasos(casos: CasoLegal[], hoy: string): ResumenCasos {
  const r: ResumenCasos = {
    abiertos: 0,
    enTramite: 0,
    cerrados: 0,
    audienciasPendientes: 0,
    audienciasVencidas: 0
  }
  for (const c of casos) {
    if (c.estado === 'Abierto') r.abiertos++
    else if (c.estado === 'En trámite') r.enTramite++
    else r.cerrados++
    if (c.estado !== 'Cerrado' && c.proximaAudiencia) {
      if (c.proximaAudiencia < hoy) r.audienciasVencidas++
      else r.audienciasPendientes++
    }
  }
  return r
}

const COLS =
  'codigo, trabajador_nacionalidad, trabajador_dni, trabajador_nombre, sucursal_nombre, cargo, tipo, estado, fecha_inicio, proxima_audiencia, abogado, entidad, descripcion, resultado, created_at, updated_at'

type FilaCaso = {
  codigo: string
  trabajador_nacionalidad: string
  trabajador_dni: number
  trabajador_nombre: string
  sucursal_nombre: string
  cargo: string
  tipo: TipoCasoLegal
  estado: EstadoCasoLegal
  fecha_inicio: string
  proxima_audiencia: string | null
  abogado: string
  entidad: string
  descripcion: string
  resultado: string | null
  created_at: string
  updated_at: string
}

function aCaso(f: FilaCaso): CasoLegal {
  return {
    codigo: f.codigo,
    trabajadorNacionalidad: f.trabajador_nacionalidad,
    trabajadorDni: f.trabajador_dni,
    trabajadorNombre: f.trabajador_nombre,
    sucursalNombre: f.sucursal_nombre,
    cargo: f.cargo,
    tipo: f.tipo,
    estado: f.estado,
    fechaInicio: f.fecha_inicio,
    proximaAudiencia: f.proxima_audiencia,
    abogado: f.abogado,
    entidad: f.entidad,
    descripcion: f.descripcion,
    resultado: f.resultado,
    creadoEn: f.created_at,
    actualizadoEn: f.updated_at
  }
}

/** Todos los casos: los abiertos primero y dentro de ellos el más reciente. */
export async function listarCasosLegales(): Promise<CasoLegal[]> {
  const { data, error } = await supabase
    .from('legales_caso')
    .select(COLS)
    .order('estado', { ascending: true })
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((f) => aCaso(f as FilaCaso))
}

/**
 * Crea o edita. La validación es la MISMA que hace la base (`errorDeCaso`)
 * y el sello de `updated_at` lo pone el trigger `legales_sella`.
 */
export async function guardarCasoLegales(datos: CasoLegalDatos): Promise<void> {
  const invalido = errorDeCaso(datos)
  if (invalido) throw new Error(invalido)
  const fila = {
    trabajador_nacionalidad: datos.trabajadorNacionalidad,
    trabajador_dni: datos.trabajadorDni,
    trabajador_nombre: datos.trabajadorNombre.trim(),
    sucursal_nombre: datos.sucursalNombre.trim(),
    cargo: datos.cargo.trim(),
    tipo: datos.tipo,
    estado: datos.estado,
    fecha_inicio: datos.fechaInicio,
    proxima_audiencia: datos.proximaAudiencia || null,
    abogado: datos.abogado.trim(),
    entidad: datos.entidad.trim(),
    descripcion: datos.descripcion.trim(),
    resultado: datos.resultado?.trim() || null
  }
  if (datos.codigo) {
    const { error } = await supabase.from('legales_caso').update(fila).eq('codigo', datos.codigo)
    if (error) throw error
    return
  }
  const usuario = (await supabase.auth.getUser()).data.user
  const { error } = await supabase
    .from('legales_caso')
    .insert({ ...fila, registrado_por: usuario?.id ?? null })
  if (error) throw error
}

/**
 * El selector de trabajadores: la RPC de la nómina (busca desde el primer
 * carácter, con límite del lado del servidor). El texto vacío no manda nada
 * — así el picker pide escribir antes de buscar, en vez de tirar la nómina
 * entera al navegador.
 */
export async function buscarTrabajadoresLegales(texto: string): Promise<TrabajadorOpcion[]> {
  const consulta = texto.trim()
  if (!consulta) return []
  const { data, error } = await supabase.rpc('listar_trabajadores_equipo', { p_texto: consulta })
  if (error) throw error
  const filas = (data ?? []) as {
    nacionalidad: string
    dni: number
    name: string | null
    lastname: string | null
    sucursal: string | null
  }[]
  return filas.map((f) => ({
    nacionalidad: f.nacionalidad,
    dni: f.dni,
    nombre: [f.name, f.lastname].filter(Boolean).join(' ').trim() || String(f.dni),
    sucursal: f.sucursal
  }))
}
