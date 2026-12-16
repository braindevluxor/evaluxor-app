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
 * por nombre, apellido, sucursal o cédula en la nómina espejo —aceptando
 * VARIAS PALABRAS, para que «maria perez» encuentre a «María Eugenia Pérez
 * González»— y baja lo mínimo, **con el cargo** (`role_name`) para que el
 * formulario lo cargue solo al elegir a la persona.
 *
 * El campo sigue siendo EDITABLE: el cargo de la nómina es el de HOY y el
 * caso puede ser de hace dos años.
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
  /** El número de expediente EXTERNO (juzgado/despacho); vacío si no tiene. */
  expediente: string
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
  /** El número de expediente externo; vacío si el caso no tiene. */
  expediente: string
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
  /** El cargo ACTUAL en la nómina (`role_name`); vacío si la API no lo trae. */
  cargo: string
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

/* --- EL DASHBOARD Y EL CALENDARIO ----------------------------------------
   Los MISMOS casos de la lista, REAGRUPADOS para las dos vistas nuevas:
   no se guarda nada distinto, todo se deriva de la tabla que ya existe
   (por eso no hay RPC ni SQL nuevo). Los cálculos son puros y están
   probados en `legales.test.ts`. */

/** Los casos por TIPO, de mayor a menor — la dona del dashboard. */
export function casosPorTipo(casos: CasoLegal[]): { tipo: TipoCasoLegal; cantidad: number }[] {
  const mapa = new Map<TipoCasoLegal, number>()
  for (const c of casos) mapa.set(c.tipo, (mapa.get(c.tipo) ?? 0) + 1)
  return [...mapa.entries()]
    .map(([tipo, cantidad]) => ({ tipo, cantidad }))
    .sort((a, b) => b.cantidad - a.cantidad || a.tipo.localeCompare(b.tipo))
}

/**
 * Los casos iniciados en cada MES (`YYYY-MM`), del MÁS RECIENTE al más
 * viejo: las barras del dashboard (la pantalla lo da vuelta para que el
 * eje X lea de izquierda a derecha).
 */
export function casosPorMes(casos: CasoLegal[]): { mes: string; cantidad: number }[] {
  const mapa = new Map<string, number>()
  for (const c of casos) {
    const mes = c.fechaInicio.slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(mes)) continue
    mapa.set(mes, (mapa.get(mes) ?? 0) + 1)
  }
  return [...mapa.entries()]
    .map(([mes, cantidad]) => ({ mes, cantidad }))
    .sort((a, b) => b.mes.localeCompare(a.mes))
}

/**
 * Las audiencias en orden de MARCHA, que es como se miran: primero las
 * VENCIDAS (de la más vieja a la más nueva — éas hay que mover) y después
 * las futuras (de la más cercana a la más lejana).
 *
 * Los casos CERRADOS quedan afuera: ya no tienen próximo paso que seguir
 * (la misma regla que usa `resumenDeCasos` para contarlas).
 */
export function audienciasOrdenadas(casos: CasoLegal[], hoy: string): CasoLegal[] {
  const conFecha = casos.filter((c) => c.estado !== 'Cerrado' && !!c.proximaAudiencia)
  const cmp = (a: CasoLegal, b: CasoLegal) =>
    (a.proximaAudiencia ?? '').localeCompare(b.proximaAudiencia ?? '')
  const vencidas = conFecha.filter((c) => (c.proximaAudiencia ?? '') < hoy)
  const futuras = conFecha.filter((c) => (c.proximaAudiencia ?? '') >= hoy)
  return [...vencidas.sort(cmp), ...futuras.sort(cmp)]
}

/**
 * Las audiencias de UN mes (`mes` 0-11, como `Date#getMonth`) agrupadas
 * por día `YYYY-MM-DD`: el mapa que pinta la grilla del calendario. Las
 * filas de cada día quedan ordenadas por trabajador.
 */
export function audienciasPorDia(
  casos: CasoLegal[],
  anio: number,
  mes: number
): Map<string, CasoLegal[]> {
  const prefijo = `${anio}-${String(mes + 1).padStart(2, '0')}-`
  const mapa = new Map<string, CasoLegal[]>()
  for (const c of casos) {
    if (c.estado === 'Cerrado' || !c.proximaAudiencia) continue
    if (!c.proximaAudiencia.startsWith(prefijo)) continue
    const lista = mapa.get(c.proximaAudiencia) ?? []
    lista.push(c)
    mapa.set(c.proximaAudiencia, lista)
  }
  for (const lista of mapa.values()) {
    lista.sort((a, b) => a.trabajadorNombre.localeCompare(b.trabajadorNombre))
  }
  return mapa
}

const COLS =
  'codigo, expediente, trabajador_nacionalidad, trabajador_dni, trabajador_nombre, sucursal_nombre, cargo, tipo, estado, fecha_inicio, proxima_audiencia, abogado, entidad, descripcion, resultado, created_at, updated_at'

type FilaCaso = {
  codigo: string
  expediente: string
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
    expediente: f.expediente,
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
 * Lo que la lista manda para tocar UNA cosa de un caso ya cargado: la
 * FICHA ENTERA con el cambio encima. Es el mismo camino que «Editar»
 * (`guardarCasoLegales` con `codigo`), así que corre la MISMA validación
 * que hace la base —incluida la de cerrar con resultado— y no se abre una
 * segunda puerta de escritura para el selector de la fila.
 */
export function datosParaEditar(caso: CasoLegal, cambio: Partial<CasoLegalDatos> = {}): CasoLegalDatos {
  return {
    codigo: caso.codigo,
    expediente: caso.expediente,
    trabajadorNacionalidad: caso.trabajadorNacionalidad,
    trabajadorDni: caso.trabajadorDni,
    trabajadorNombre: caso.trabajadorNombre,
    sucursalNombre: caso.sucursalNombre,
    cargo: caso.cargo,
    tipo: caso.tipo,
    estado: caso.estado,
    fechaInicio: caso.fechaInicio,
    proximaAudiencia: caso.proximaAudiencia,
    abogado: caso.abogado,
    entidad: caso.entidad,
    descripcion: caso.descripcion,
    resultado: caso.resultado,
    ...cambio
  }
}

/**
 * Crea o edita. La validación es la MISMA que hace la base (`errorDeCaso`)
 * y el sello de `updated_at` lo pone el trigger `legales_sella`.
 */
export async function guardarCasoLegales(datos: CasoLegalDatos): Promise<void> {
  const invalido = errorDeCaso(datos)
  if (invalido) throw new Error(invalido)
  const fila = {
    expediente: datos.expediente.trim(),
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
 * ELIMINA un caso para siempre.
 *
 * Cada pieza se borra a su manera, y ése es el punto:
 *
 *  - La BITÁCORA se va sola: `legales_nota.codigo_caso … on delete cascade`
 *    (ya probado en `legales-sql.test`).
 *  - Los DOCUMENTOS no: Storage no sabe nada de la base, así que la carpeta
 *    `LEG-…/` se vacía a mano DESPUÉS de borrar la fila.
 *  - El `delete` lleva `select('codigo')` por la razón de siempre: RLS que
 *    no deja borrar NO da error, devuelve CERO filas, y sin ese select el
 *    aviso mentiría («eliminado» cuando no se tocó nada).
 *
 * Lo permite la RLS `for all` (`puede_legales()`), la MISMA que creó el
 * caso: quien lo edita, lo borra.
 */
export async function borrarCasoLegales(codigo: string): Promise<void> {
  const { data, error } = await supabase
    .from('legales_caso')
    .delete()
    .eq('codigo', codigo)
    .select('codigo')
  if (error) throw error
  if (!data?.length) {
    throw new Error(
      'No se pudo eliminar el caso: o este caso no te corresponde borrarlo, o todavía no existe la política de borrado en la base.'
    )
  }

  // Los adjuntos van DESPUÉS y su fallo no deshace nada: la fila ya no
  // está, y una carpeta huérfana no la ve nadie (la lista sólo se abre
  // desde la fila del caso). Mismo criterio que en Gran Cosecha.
  try {
    const lista = await supabase.storage.from('legales').list(codigo, {
      sortBy: { column: 'created_at', order: 'desc' }
    })
    const rutas = (lista.data ?? [])
      .filter((f) => f.id) // con `id` = archivo; sin él = subcarpeta (no hay)
      .map((f) => `${codigo}/${f.name}`)
    if (rutas.length) await supabase.storage.from('legales').remove(rutas)
  } catch {
    // El caso YA se borró: no se deshace el borrado por un adjunto.
  }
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
    cargo: string | null
  }[]
  return filas.map((f) => ({
    nacionalidad: f.nacionalidad,
    dni: f.dni,
    nombre: [f.name, f.lastname].filter(Boolean).join(' ').trim() || String(f.dni),
    sucursal: f.sucursal,
    cargo: f.cargo ?? ''
  }))
}

/* --- EL EXPEDIENTE: NOTAS Y ARCHIVOS ADJUNTOS ------------------------------ */

/** Lo máximo que se adjunta a un caso: un escaneo largo entra sobrado. */
export const MAX_ADJUNTO_LEGAL = 20 * 1024 * 1024

/** Lo que se acepta adjuntar: PDF, imágenes y documentos de oficina. */
export const EXTENSIONES_LEGAL = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.txt',
  '.csv'
]

/** La extensión en minúsculas (`.pdf`); vacío si el nombre no tiene punto. */
export function extensionDeArchivo(nombre: string): string {
  const i = nombre.lastIndexOf('.')
  return i > 0 ? nombre.slice(i).toLowerCase() : ''
}

/**
 * ¿Se puede adjuntar? `null` = sí. Valida lo MISMO que la base no podría:
 * el tipo y el tamaño los decide la pantalla, porque en Storage no hay
 * política que restrinja la extensión.
 */
export function errorDeArchivo(archivo: { name: string; size: number }): string | null {
  const ext = extensionDeArchivo(archivo.name)
  if (!EXTENSIONES_LEGAL.includes(ext)) {
    return `Sólo se aceptan PDF, imágenes y documentos de oficina${ext ? ` («${ext}» no está permitido)` : ''}.`
  }
  if (archivo.size > MAX_ADJUNTO_LEGAL) return 'El archivo supera los 20 MB.'
  return null
}

/** 512 B · 3,4 kB · 12,0 MB — para la lista del expediente. */
export function formatoTamano(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`
  return `${bytes} B`
}

/** Una entrada de la bitácora del caso. */
export interface NotaLegales {
  id: string
  texto: string
  /** Denormalizado: el autor puede cambiar de nombre y la bitácora no. */
  autorNombre: string
  /** ISO de creación. */
  creadoEn: string
}

/** Un documento del expediente. */
export interface ArchivoLegales {
  /** La ruta dentro del bucket (`LEG-12/…`): con la que se firma y se borra. */
  ruta: string
  nombre: string
  tamano: number
  /** ISO de subida, tal como la guarda Storage. */
  subidoEl: string | null
}

/** La bitácora de UN caso, en orden de escritura. */
export async function listarNotasLegales(codigo: string): Promise<NotaLegales[]> {
  const { data, error } = await supabase
    .from('legales_nota')
    .select('id, texto, autor_nombre, created_at')
    .eq('codigo_caso', codigo)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []).map((f) => ({
    id: f.id as string,
    texto: f.texto as string,
    autorNombre: f.autor_nombre as string,
    creadoEn: f.created_at as string
  }))
}

/**
 * Escribe en la bitácora. La nota no se puede editar ni borrar — es el
 * registro de lo que pasó, con su autor y su hora.
 */
export async function agregarNotaLegales(
  codigo: string,
  nota: { texto: string; autorId: string | null; autorNombre: string }
): Promise<void> {
  const texto = nota.texto.trim()
  if (!texto) throw new Error('La nota no puede quedar vacía.')
  const { error } = await supabase.from('legales_nota').insert({
    codigo_caso: codigo,
    autor_id: nota.autorId,
    autor_nombre: nota.autorNombre,
    texto
  })
  if (error) throw error
}

/** Los documentos de la carpeta del caso, del más reciente al primero. */
export async function listarArchivosLegales(codigo: string): Promise<ArchivoLegales[]> {
  const { data, error } = await supabase.storage
    .from('legales')
    .list(codigo, { sortBy: { column: 'created_at', order: 'desc' } })
  if (error) throw error
  return (data ?? [])
    .filter((f) => f.id) // con `id` = archivo; sin él = subcarpeta (no hay)
    .map((f) => ({
      ruta: `${codigo}/${f.name}`,
      nombre: f.name,
      tamano: Number(f.metadata?.size ?? 0),
      subidoEl: f.created_at ?? null
    }))
}

/**
 * Adjunta un documento a la carpeta del caso. El nombre propio se conserva
 * (hay que poder reconocerlo en la lista) con un sello de tiempo delante
 * para que dos archivos iguales no se pisen.
 */
export async function subirArchivoLegales(codigo: string, archivo: File): Promise<void> {
  const invalido = errorDeArchivo(archivo)
  if (invalido) throw new Error(invalido)
  const nombre = archivo.name.replace(/[^\w.\- ()áéíóúÁÉÍÓÚñÑ]+/g, '_')
  const ruta = `${codigo}/${Date.now()}-${nombre}`
  const { error } = await supabase.storage.from('legales').upload(ruta, archivo, {
    upsert: true,
    contentType: archivo.type || undefined
  })
  if (error) throw error
}

/** Quita un documento del expediente (la RLS decide si se puede). */
export async function borrarArchivoLegales(ruta: string): Promise<void> {
  const { error } = await supabase.storage.from('legales').remove([ruta])
  if (error) throw error
}

/**
 * La URL firmada de un documento (una hora): el bucket es PRIVADO, así que
 * no existe enlace permanente — quien lo abre está con sesión.
 */
export async function urlDeArchivoLegales(ruta: string): Promise<string> {
  const { data, error } = await supabase.storage.from('legales').createSignedUrl(ruta, 3600)
  if (error) throw error
  return data.signedUrl
}
