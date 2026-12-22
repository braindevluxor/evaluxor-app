import { supabase, crearClienteAislado } from '../supabase'

/**
 * GASTOTRACK — registro de gastos por departamento con LOGIN PROPIO.
 * ---------------------------------------------------------------
 * La app vieja era un AppSheet con el rol COORTH; GastoTrack vive dentro de
 * EvaLuxor pero con credenciales y sesión PROPIAS (tabla `gastotrack_usuario`
 * + token opaco, ver bloque `gastotrack.sql` en `schema.sql`), así que
 * entrar acá no toca la sesión de Supabase Auth del evaluador.
 *
 * DOS clientes, con dos papeles distintos:
 *
 *  - `cliente`: SIEMPRE `anon`. Las RPC de GastoTrack (login, registro,
 *    sesión) están concedidas sólo a ese rol, y en este mismo navegador
 *    puede haber una sesión de EvaLuxor abierta — el Líder administra los
 *    usuarios de GastoTrack SIN salirse de la consola. Un cliente aislado
 *    (mismo patrón que el de `signUp`) evita que esa sesión se cuele.
 *  - `supabase` (el principal): las funciones de administración, que van
 *    con la sesión del LÍDER y adentro exigen `es_lider()`.
 */

const cliente = crearClienteAislado()

export type RolGastoTrack = 'ADMIN' | 'COORTH'

/** Lo que la pantalla recuerda entre recargas: el token y quién es. */
export interface SesionGastoTrack {
  token: string
  usuario: string
  nombre: string
  rol: RolGastoTrack
  /** Asignado en EvaLuxor: vacío = ve todo, con valor = sólo ese departamento. */
  departamento: string
}

/** Una fila del registro: los campos del CSV de AppSheet, en snake_case. */
export interface GastoTrack {
  id: string
  codigo_appsheet: string | null
  /** `YYYY-MM-DD` o null en las 29 filas viejas que no traen fecha. */
  fecha: string | null
  sucursal: string
  razon_social: string
  /** Quién cobró el gasto. El sistema viejo no lo traía: vacío en lo migrado. */
  proveedor: string
  concepto: string
  numero_factura: string
  fecha_factura: string | null
  metodo_pago: string
  monto_bs: number
  tasa_cambio: number
  conversion: number
  divisa: string
  /** El TOTAL del CSV: el equivalente en USD de la fila. */
  total: number
  fecha_registro: string | null
  observaciones: string
  departamento: string
  documento_adjunto: string
  creado_por: string
  actualizado_por: string
  creado_en: string
  actualizado_en: string
}

export interface FiltrosGastos {
  departamento?: string | null
  sucursal?: string | null
  /** `YYYY-MM-DD`. */
  desde?: string | null
  hasta?: string | null
  busqueda?: string | null
  proveedor?: string | null
  limite?: number
  offset?: number
}

export type ResultadoLogin =
  | { ok: true; sesion: SesionGastoTrack }
  | { ok: false; motivo: 'credenciales' | 'bloqueado' | 'red'; restantes?: number }

// ---------------------------------------------------------------------------
// Sesión
// ---------------------------------------------------------------------------

const CLAVE_SESION = 'evaluxor:gastotrack-sesion'

/** La sesión guardada, o null. Cualquier sorpresa de storage = sin sesión. */
export function leerSesionGastoTrack(): SesionGastoTrack | null {
  try {
    const crudo = localStorage.getItem(CLAVE_SESION)
    if (!crudo) return null
    const s = JSON.parse(crudo) as SesionGastoTrack
    if (!s?.token || !s.usuario) return null
    return s
  } catch {
    return null
  }
}

export function guardarSesionGastoTrack(sesion: SesionGastoTrack): void {
  try {
    localStorage.setItem(CLAVE_SESION, JSON.stringify(sesion))
  } catch {
    // Sin storage (modo privado): la sesión dura lo que dure la pestaña.
  }
}

export function borrarSesionGastoTrack(): void {
  try {
    localStorage.removeItem(CLAVE_SESION)
  } catch {
    // Nada que borrar.
  }
}

/**
 * Login contra `gastotrack_login`: misma respuesta genérica que
 * `intento_login` (no revela si el usuario existe) con el conteo de
 * intentos para el mensaje de la pantalla.
 */
export async function loginGastoTrack(usuario: string, password: string): Promise<ResultadoLogin> {
  const { data, error } = await cliente.rpc('gastotrack_login', {
    p_usuario: usuario,
    p_password: password,
  })
  if (error || !data) return { ok: false, motivo: 'red' }
  const r = data as {
    ok: boolean
    bloqueado: boolean
    restantes: number
    token?: string
    usuario?: string
    nombre?: string
    rol?: RolGastoTrack
    departamento?: string
  }
  if (!r.ok) {
    return { ok: false, motivo: r.bloqueado ? 'bloqueado' : 'credenciales', restantes: r.restantes }
  }
  return {
    ok: true,
    sesion: {
      token: r.token!,
      usuario: r.usuario!,
      nombre: r.nombre ?? '',
      rol: r.rol ?? 'COORTH',
      departamento: r.departamento ?? '',
    },
  }
}

/** ¿El token sigue vivo? Devuelve la sesión refrescada o null. */
export async function quienGastoTrack(token: string): Promise<SesionGastoTrack | null> {
  const { data } = await cliente.rpc('gastotrack_quien', { p_token: token })
  const r = data as {
    ok: boolean
    usuario?: string
    nombre?: string
    rol?: RolGastoTrack
    departamento?: string
  } | null
  if (!r?.ok) return null
  return {
    token,
    usuario: r.usuario!,
    nombre: r.nombre ?? '',
    rol: r.rol ?? 'COORTH',
    departamento: r.departamento ?? '',
  }
}

/** Cierra la sesión en la base (borra el token) y en el dispositivo. */
export async function salirGastoTrack(sesion: SesionGastoTrack): Promise<void> {
  try {
    await cliente.rpc('gastotrack_salir', { p_token: sesion.token })
  } finally {
    borrarSesionGastoTrack()
  }
}

// ---------------------------------------------------------------------------
// El registro
// ---------------------------------------------------------------------------

export type ResultadoListado =
  | { ok: true; total: number; filas: GastoTrack[] }
  | { ok: false; motivo: 'sesion' | 'red' }

/** La página pedida con sus filtros; `total` es el mismo conjunto sin paginar. */
export async function listarGastos(
  sesion: SesionGastoTrack,
  filtros: FiltrosGastos = {}
): Promise<ResultadoListado> {
  const { data, error } = await cliente.rpc('gastotrack_listar_gastos', {
    p_token: sesion.token,
    p_departamento: filtros.departamento ?? null,
    p_sucursal: filtros.sucursal ?? null,
    p_desde: filtros.desde ?? null,
    p_hasta: filtros.hasta ?? null,
    p_busqueda: filtros.busqueda ?? null,
    p_proveedor: filtros.proveedor ?? null,
    p_limite: filtros.limite ?? 50,
    p_offset: filtros.offset ?? 0,
  })
  if (error || !data) return { ok: false, motivo: 'red' }
  const r = data as { ok: boolean; error?: string; total?: number; filas?: GastoTrack[] }
  if (!r.ok) return { ok: false, motivo: r.error === 'sesion' ? 'sesion' : 'red' }
  return { ok: true, total: r.total ?? 0, filas: r.filas ?? [] }
}

export interface CatalogosGastos {
  /** El departamento del usuario, si tiene: la app lo muestra y el filtro arranca en él. */
  departamento: string
  departamentos: string[]
  sucursales: string[]
  proveedores: string[]
  metodos: string[]
}

/** Las listas de los filtros, salidas de los mismos datos — y ya recortadas
 *  a lo que el usuario puede ver si tiene departamento asignado. */
export async function catalogosGastos(sesion: SesionGastoTrack): Promise<CatalogosGastos> {
  const { data } = await cliente.rpc('gastotrack_catalogos', { p_token: sesion.token })
  const r = data as {
    ok: boolean
    departamento?: string
    departamentos?: string[]
    sucursales?: string[]
    proveedores?: string[]
    metodos?: string[]
  }
  if (!r?.ok) {
    return { departamento: '', departamentos: [], sucursales: [], proveedores: [], metodos: [] }
  }
  return {
    departamento: r.departamento ?? '',
    departamentos: r.departamentos ?? [],
    sucursales: r.sucursales ?? [],
    proveedores: r.proveedores ?? [],
    metodos: r.metodos ?? [],
  }
}

export type ResultadoGuardar = { ok: true; id: string } | { ok: false; motivo: 'sesion' | 'fecha' | 'red' }

/**
 * Trae TODAS las filas del conjunto filtrado — de 500 en 500, el máximo
 * por llamada — para exportarlas. `trucado` dice si se cortó por el
 * tope (100.000: un resguardo contra un filtro tonto, no un límite
 * real — el registro completo son 34.174 filas).
 */
export async function traerGastosFiltrados(
  sesion: SesionGastoTrack,
  filtros: FiltrosGastos,
  tope = 100000
): Promise<{ gastos: GastoTrack[]; truncado: boolean }> {
  const gastos: GastoTrack[] = []
  let offset = 0
  for (;;) {
    const r = await listarGastos(sesion, { ...filtros, limite: 500, offset })
    if (!r.ok) throw new Error(r.motivo)
    gastos.push(...r.filas)
    if (r.filas.length === 0 || gastos.length >= r.total) return { gastos, truncado: false }
    if (gastos.length >= tope) return { gastos, truncado: true }
    offset += 500
  }
}

/** Alta (`id` vacío) o edición, con la misma llamada. */
export async function guardarGasto(
  sesion: SesionGastoTrack,
  gasto: Partial<GastoTrack>,
  id?: string
): Promise<ResultadoGuardar> {
  const { data, error } = await cliente.rpc('gastotrack_guardar_gasto', {
    p_token: sesion.token,
    p_gasto: gasto as Record<string, unknown>,
    p_id: id ?? null,
  })
  if (error || !data) return { ok: false, motivo: 'red' }
  const r = data as { ok: boolean; error?: string; id?: string }
  if (!r.ok) {
    return { ok: false, motivo: r.error === 'sesion' ? 'sesion' : r.error === 'fecha' ? 'fecha' : 'red' }
  }
  return { ok: true, id: r.id! }
}

export async function borrarGasto(
  sesion: SesionGastoTrack,
  id: string
): Promise<{ ok: boolean; motivo?: 'sesion' | 'no_existe' | 'red' }> {
  const { data, error } = await cliente.rpc('gastotrack_borrar_gasto', {
    p_token: sesion.token,
    p_id: id,
  })
  if (error || !data) return { ok: false, motivo: 'red' }
  const r = data as { ok: boolean; error?: string }
  if (!r.ok) {
    return { ok: false, motivo: r.error === 'sesion' ? 'sesion' : r.error === 'no_existe' ? 'no_existe' : 'red' }
  }
  return { ok: true }
}

// ---------------------------------------------------------------------------
// El dashboard
// ---------------------------------------------------------------------------

/** Una serie mensual de `gastotrack_dashboard` (`mes` = `YYYY-MM`). */
export interface SerieMes {
  mes: string
  gastos: number
  /** El `total` del CSV: USD. */
  monto: number
  /** El `MONTO BS.` del CSV: bolívares. */
  monto_bs: number
}

/** Una fila de las series por departamento / sucursal / método de pago. */
export interface SerieGrupo {
  /** El nombre del grupo; vacío cuando la fila no trae departamento/sucursal. */
  clave: string
  gastos: number
  /** El `total` del CSV: USD. */
  monto: number
  /** El `MONTO BS.` del CSV: bolívares. */
  monto_bs: number
}

export interface DashboardGastos {
  /** El departamento ACTIVO del tablero —el del filtro, o el corte de la
   *  sesión—: todas las series vienen recortadas a él. */
  departamento: string
  total_gastos: number
  /** Suma del `TOTAL` del CSV: USD. */
  total_monto: number
  /** Suma del `MONTO BS.` del CSV: bolívares. */
  total_monto_bs: number
  por_mes: SerieMes[]
  por_departamento: SerieGrupo[]
  por_sucursal: SerieGrupo[]
  por_metodo: SerieGrupo[]
}

export type ResultadoDashboard =
  | { ok: true; datos: DashboardGastos }
  | { ok: false; motivo: 'sesion' | 'red' }

/** Los agregados de `/gastotrack/dashboard` en una sola llamada, con el
 *  rango de fechas opcional que recorta todo (vacío = histórico completo). */
export async function dashboardGastos(
  sesion: SesionGastoTrack,
  rango: { desde?: string | null; hasta?: string | null; departamentos?: string[] | null } = {}
): Promise<ResultadoDashboard> {
  const { data, error } = await cliente.rpc('gastotrack_dashboard', {
    p_token: sesion.token,
    p_desde: rango.desde ?? null,
    p_hasta: rango.hasta ?? null,
    // El FILTRO DEL TABLERO, de a varios: la RPC lo recorta a lo que la
    // sesión puede ver (con corte, manda el corte — ver schema.sql).
    p_departamentos: rango.departamentos?.length ? rango.departamentos : null,
  })
  if (error || !data) return { ok: false, motivo: 'red' }
  const r = data as {
    ok: boolean
    error?: string
    departamento?: string
    total_gastos?: number
    total_monto?: number
    total_monto_bs?: number
    por_mes?: Array<{ mes: string; gastos: number; monto: number; monto_bs: number }>
    por_departamento?: Array<{ departamento: string | null; gastos: number; monto: number; monto_bs: number }>
    por_sucursal?: Array<{ sucursal: string | null; gastos: number; monto: number; monto_bs: number }>
    por_metodo?: Array<{ metodo: string | null; gastos: number; monto: number; monto_bs: number }>
  }
  if (!r.ok) return { ok: false, motivo: r.error === 'sesion' ? 'sesion' : 'red' }
  // Cada serie trae su propia columna; se normaliza a `clave` para que la
  // pantalla pinte las tres con el mismo código. Las DOS monedas viajan.
  const grupo = (filas: unknown, campo: string): SerieGrupo[] => {
    if (!Array.isArray(filas)) return []
    return (filas as Array<Record<string, unknown>>).map((f) => ({
      clave: typeof f[campo] === 'string' ? (f[campo] as string) : '',
      gastos: typeof f.gastos === 'number' ? f.gastos : 0,
      monto: typeof f.monto === 'number' ? f.monto : 0,
      monto_bs: typeof f.monto_bs === 'number' ? f.monto_bs : 0,
    }))
  }
  return {
    ok: true,
    datos: {
      departamento: r.departamento ?? '',
      total_gastos: r.total_gastos ?? 0,
      total_monto: r.total_monto ?? 0,
      total_monto_bs: r.total_monto_bs ?? 0,
      por_mes: (r.por_mes ?? []).map((f) => ({ ...f, monto_bs: f.monto_bs ?? 0 })),
      por_departamento: grupo(r.por_departamento, 'departamento'),
      por_sucursal: grupo(r.por_sucursal, 'sucursal'),
      por_metodo: grupo(r.por_metodo, 'metodo'),
    },
  }
}

// ---------------------------------------------------------------------------
// Administración de usuarios (desde EvaLuxor, sesión del LÍDER)
// ---------------------------------------------------------------------------

export interface UsuarioGastoTrack {
  id: string
  usuario: string
  nombre: string
  rol: RolGastoTrack
  /** Vacío = ve todos los departamentos. */
  departamento: string
  activo: boolean
  bloqueado: boolean
  intentos_fallidos: number
  creado_en: string
}

/**
 * La lista de usuarios: van las columnas concedidas al cliente (el
 * `password_hash` está revokeado y no puede salir ni pedido a mano).
 */
export async function listarUsuariosGastoTrack(): Promise<UsuarioGastoTrack[]> {
  const { data, error } = await supabase
    .from('gastotrack_usuario')
    .select('id, usuario, nombre, rol, departamento, activo, bloqueado, intentos_fallidos, creado_en')
    .order('usuario')
  if (error) throw error
  return (data ?? []) as UsuarioGastoTrack[]
}

/** Los departamentos que existen en el registro, para el selector del alta. */
export async function listarDepartamentosGastoTrack(): Promise<string[]> {
  const { data, error } = await supabase.rpc('gastotrack_admin_departamentos')
  if (error || !data) return []
  const r = data as { ok: boolean; departamentos?: string[] }
  return r.ok ? (r.departamentos ?? []) : []
}

export type ErrorAdminGastoTrack = 'permiso' | 'existe' | 'password_corta' | 'usuario' | 'rol' | 'no_existe' | 'red'

/** El alta pasa por la RPC (adentro hace `crypt()` y exige `es_lider()`). */
export async function crearUsuarioGastoTrack(datos: {
  usuario: string
  nombre: string
  password: string
  rol: RolGastoTrack
  departamento: string
}): Promise<{ ok: true } | { ok: false; error: ErrorAdminGastoTrack }> {
  const { data, error } = await supabase.rpc('gastotrack_admin_crear_usuario', {
    p_usuario: datos.usuario,
    p_nombre: datos.nombre,
    p_password: datos.password,
    p_rol: datos.rol,
    p_departamento: datos.departamento,
  })
  if (error || !data) return { ok: false, error: 'red' }
  const r = data as { ok: boolean; error?: ErrorAdminGastoTrack }
  return r.ok ? { ok: true } : { ok: false, error: r.error ?? 'red' }
}

/** Cambia la contraseña (y de paso desbloquea: es el motivo real de la llamada). */
export async function cambiarPasswordGastoTrack(
  id: string,
  password: string
): Promise<{ ok: true } | { ok: false; error: ErrorAdminGastoTrack }> {
  const { data, error } = await supabase.rpc('gastotrack_admin_cambiar_password', {
    p_id: id,
    p_password: password,
  })
  if (error || !data) return { ok: false, error: 'red' }
  const r = data as { ok: boolean; error?: ErrorAdminGastoTrack }
  return r.ok ? { ok: true } : { ok: false, error: r.error ?? 'red' }
}

/**
 * Activar/desactivar, renombrar o cambiar el rol: van por la tabla (RLS
 * `es_lider()`). Al reactivar se limpia el bloqueo, que es lo que casi
 * siempre trae al Líder a esta pantalla.
 */
export async function actualizarUsuarioGastoTrack(
  id: string,
  patch: Partial<Pick<UsuarioGastoTrack, 'nombre' | 'rol' | 'departamento' | 'activo' | 'bloqueado'>> & {
    limpiarIntentos?: boolean
  }
): Promise<void> {
  const { limpiarIntentos, ...cambios } = patch
  const fila: Record<string, unknown> = { ...cambios, actualizado_en: new Date().toISOString() }
  if (limpiarIntentos) fila.intentos_fallidos = 0
  const { error } = await supabase.from('gastotrack_usuario').update(fila).eq('id', id)
  if (error) throw error
}

export async function borrarUsuarioGastoTrack(id: string): Promise<void> {
  const { error } = await supabase.from('gastotrack_usuario').delete().eq('id', id)
  if (error) throw error
}
