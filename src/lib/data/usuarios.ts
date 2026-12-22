import { supabase, crearClienteAislado } from '../supabase'
import type { Profile, Asignacion, AsignacionModulo, Rol } from '../types'

/** Los datos COMPLETOS del trabajador con el que está «casado» el usuario. */
export interface TrabajadorVinculado {
  nacionalidad: string
  dni: number
  /** Nombre completo (name + lastname de la nómina). */
  nombre: string
  /** `role_name` de la nómina. */
  cargo: string
  /** `branch_name` de la nómina. */
  sucursal: string
}

export type ProfileVista = Profile & {
  sucursal?: { id: string; nombre: string } | null
  /** El trabajador vinculado y sus datos de la nómina; `null` = sin casar. */
  trabajador?: TrabajadorVinculado | null
}

/**
 * Los usuarios con SUS trabajadores vinculados.
 *
 * Van DOS consultas y no una por fila: la de los usuarios y una sola por
 * el conjunto de dnis. De la nómina se toma el registro MÁS RECIENTE de
 * cada uno —la tabla tiene una fila por sucursal y la persona puede
 * haberse mudado— y sólo si la NACIONALIDAD coincide (el mismo dni puede
 * pertenecer a dos personas distintas).
 */
export async function listarUsuarios(): Promise<ProfileVista[]> {
  const { data } = await supabase
    .from('profiles')
    .select('*, sucursal:sucursales!profiles_sucursal_id_fkey(id, nombre)')
    .order('created_at', { ascending: false })
  const usuarios = (data ?? []) as ProfileVista[]

  const dnis = [...new Set(usuarios.map((u) => u.trabajador_dni).filter((d): d is number => !!d))]
  if (!dnis.length) return usuarios

  const { data: nomina, error } = await supabase
    .from('trabajadores_nomina')
    .select('nacionalidad, dni, datos, actualizado_en')
    .in('dni', dnis)
    .order('actualizado_en', { ascending: false })
  if (error) throw new Error(error.message)

  const porDni = new Map<number, { nacionalidad: string; dni: number; datos: Record<string, unknown> }>()
  for (const f of (nomina ?? []) as {
    nacionalidad: string
    dni: number
    datos: Record<string, unknown>
  }[]) {
    if (!porDni.has(f.dni)) porDni.set(f.dni, f)
  }

  return usuarios.map((u) => {
    const f = u.trabajador_dni ? porDni.get(u.trabajador_dni) : undefined
    const coincide = !!f && (u.trabajador_nacionalidad ?? 'V') === f.nacionalidad
    return { ...u, trabajador: coincide && f ? aTrabajador(f) : null }
  })
}

function aTrabajador(f: {
  nacionalidad: string
  dni: number
  datos: Record<string, unknown>
}): TrabajadorVinculado {
  const d = f.datos
  return {
    nacionalidad: f.nacionalidad,
    dni: f.dni,
    nombre: [d.name, d.lastname].filter(Boolean).join(' ').trim() || String(f.dni),
    cargo: (d.role_name as string) ?? '',
    sucursal: (d.branch_name as string) ?? ''
  }
}

/**
 * Casa el usuario con un trabajador de la nómina (o lo desvincula con
 * `null`). Escribe SÓLO la identidad —(nacionalidad, dni)—: los datos
 * completos se leen de la nómina en el momento, así que si la persona
 * cambia de cargo o se muda de sucursal, el vínculo no se desactualiza.
 */
export async function vincularTrabajador(
  id: string,
  trabajador: { nacionalidad: string; dni: number } | null
): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({
      trabajador_nacionalidad: trabajador?.nacionalidad ?? 'V',
      trabajador_dni: trabajador?.dni ?? null
    })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

/**
 * El buscador de la nómina: la MISMA RPC que usa el selector de Legales,
 * que además trae el CARGO (`role_name`) — de ahí salen los datos
 * completos que se muestran al casar.
 */
export async function buscarTrabajadoresParaVincular(
  texto: string
): Promise<TrabajadorVinculado[]> {
  const consulta = texto.trim()
  if (!consulta) return []
  const { data, error } = await supabase.rpc('listar_trabajadores_equipo', { p_texto: consulta })
  if (error) throw new Error(error.message)
  return ((data ?? []) as {
    nacionalidad: string
    dni: number
    name: string | null
    lastname: string | null
    sucursal: string | null
    cargo: string | null
  }[]).map((f) => ({
    nacionalidad: f.nacionalidad,
    dni: f.dni,
    nombre: [f.name, f.lastname].filter(Boolean).join(' ').trim() || String(f.dni),
    cargo: f.cargo ?? '',
    sucursal: f.sucursal ?? ''
  }))
}

export async function actualizarUsuario(
  id: string,
  cambios: { nombre?: string; usuario?: string; rol?: Rol; sucursal_id?: string | null; activo?: boolean }
): Promise<void> {
  const { error } = await supabase.from('profiles').update(cambios).eq('id', id)
  // Con error se avisa: un cambio de rol o un congelado que no llegó a la
  // base tiene que verse en pantalla, no quedarse en silencio.
  if (error) throw new Error(error.message)
}

/** Lo que la pantalla muestra al terminar: las credenciales para compartirlas. */
export interface CredencialesCreadas {
  usuario: string
  email: string
  password: string
  /**
   * Supabase pidió confirmar el correo antes de dejar entrar: la cuenta
   * existe pero todavía no se puede usar (proyecto con «Confirm email»).
   */
  confirmacionPendiente: boolean
}

/**
 * Crea la cuenta DIRECTAMENTE: el Líder llena el formulario, recibe las
 * credenciales y se las manda a la persona —sin que nadie abra un enlace de
 * registro—. Ésta es la persona la que cambia su clave después, desde
 * Configuración → Cambiar contraseña.
 *
 * Por qué dos pasos:
 *
 *  1. Se crea una `invitacion` con el correo/usuario/rol/sucursal: es la
 *     AUTORIZACIÓN que exige el trigger `validar_registro` (sin ella,
 *     `auth.users` no deja insertar) y es de donde `handle_new_user` toma
 *     el rol, la sucursal y el usuario de acceso para el perfil. Se consume
 *     sola en ese mismo alta.
 *  2. La cuenta se llama por el MISMO GoTrue del registro por invitación,
 *     pero desde `crearClienteAislado`: `signUp` genera sesión para la cuenta
 *     nueva y ésa no puede pisar la del Líder que está creando.
 */
export async function crearUsuario(input: {
  email: string
  usuario: string
  password: string
  nombre?: string
  rol: Exclude<Rol, 'SIN_ROL'>
  sucursal_id: string | null
}): Promise<CredencialesCreadas> {
  const email = input.email.trim().toLowerCase()
  const usuario = input.usuario.trim()
  const password = input.password
  if (!email) throw new Error('Escribí el correo del nuevo usuario.')
  if (!usuario) throw new Error('Escribí el usuario de acceso.')
  if (password.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.')

  // 1) La autorización (y los datos que el trigger va a leer).
  const { data: invitacion, error: errInv } = await supabase
    .from('invitaciones')
    .insert({ email, usuario, rol: input.rol, sucursal_id: input.sucursal_id })
    .select('id')
    .single()
  if (errInv) throw new Error(`No se pudo autorizar el alta: ${errInv.message}`)

  // 2) La cuenta, en el cliente aislado.
  const aislado = crearClienteAislado()
  const { data, error } = await aislado.auth.signUp({ email, password })
  if (error) {
    // El alta no ocurrió: la autorización sobra y se retira.
    await supabase.from('invitaciones').delete().eq('id', invitacion.id)
    const m = error.message.toLowerCase()
    if (m.includes('already registered') || m.includes('already been registered')) {
      throw new Error('Ya existe una cuenta con ese correo.')
    }
    if (m.includes('password')) throw new Error('La contraseña no es válida para Supabase.')
    throw new Error(`No se pudo crear la cuenta: ${error.message}`)
  }

  const uid = data.user?.id
  if (!uid) throw new Error('La cuenta no se devolvió creada. Probá de nuevo.')

  // La sesión que nació acá no sirve para nada: se cierra en el acto.
  if (data.session) await aislado.auth.signOut().catch(() => undefined)

  // El nombre (si lo trajeron) se pone después: el trigger lo deja vacío.
  const nombre = input.nombre?.trim()
  if (nombre) await supabase.from('profiles').update({ nombre }).eq('id', uid)

  return {
    usuario,
    email,
    password,
    confirmacionPendiente: !data.session
  }
}

export async function emailPorUsuario(usuario: string): Promise<string | null> {
  const { data } = await supabase.rpc('email_por_usuario', { p_usuario: usuario })
  return (data as string | null) ?? null
}

export interface ResultadoIntento {
  ok: boolean
  bloqueado: boolean
  restantes: number
}

export async function intentoLogin(usuario: string, password: string): Promise<ResultadoIntento> {
  const { data, error } = await supabase.rpc('intento_login', { p_usuario: usuario, p_password: password })
  if (error) throw new Error(`La función de bloqueo no respondió: ${error.message}`)
  const r = (data ?? {}) as Partial<ResultadoIntento>
  return {
    ok: !!r.ok,
    bloqueado: !!r.bloqueado,
    restantes: typeof r.restantes === 'number' ? r.restantes : 5
  }
}

/**
 * Reinicia la contraseña de UN usuario desde Config → Usuarios.
 *
 * Va por `desbloquear_usuario`, la función que ya existía para el bloqueo:
 * pisa `auth.users.encrypted_password` con la clave nueva —se aplica al
 * instante, sin esperar correo— y, de paso, limpia `bloqueado` e
 * `intentos_fallidos` del perfil: reiniciar y desbloquear son el mismo
 * gesto, porque la clave vieja deja de servir de cualquier manera.
 *
 * El CUERPO de la función exige LÍDER activo: un rol distinto recibe el
 * error de la base, no un guard de la pantalla. Y no hay cambio forzoso:
 * el usuario entra con la clave nueva y la cambia cuando quiera desde su
 * perfil (Perfil → Cambiar contraseña).
 */
export async function reiniciarContrasena(id: string, passwordNueva: string): Promise<void> {
  const { error } = await supabase.rpc('desbloquear_usuario', { p_usuario_id: id, p_password_provisional: passwordNueva })
  if (error) throw new Error(error.message)
}

export async function listarAsignacionasAdmin(): Promise<Asignacion[]> {
  const { data } = await supabase.from('asignaciones').select('*')
  return (data ?? []) as Asignacion[]
}

export async function asignarEvaluador(evaluadorId: string, sucursalId: string): Promise<void> {
  // El `await` de un builder no rechaza: el error viene DENTRO de la
  // respuesta. Descartarlo era el modo en que la pantalla pintaba «Asignada»
  // una fila que la base rechazó — y que por eso nunca llegó a la bitácora.
  const { error } = await supabase
    .from('asignaciones')
    .upsert({ evaluador_id: evaluadorId, sucursal_id: sucursalId, activa: true }, { onConflict: 'evaluador_id,sucursal_id' })
  if (error) throw new Error(error.message || 'No se pudo asignar la sucursal al evaluador.')
}

export async function desasignarEvaluador(evaluadorId: string, sucursalId: string): Promise<void> {
  const { error } = await supabase
    .from('asignaciones')
    .update({ activa: false })
    .eq('evaluador_id', evaluadorId)
    .eq('sucursal_id', sucursalId)
  if (error) throw new Error(error.message || 'No se pudo quitar la sucursal del evaluador.')
}

export async function listarAsignacionesModulosAdmin(): Promise<AsignacionModulo[]> {
  const { data } = await supabase.from('asignaciones_modulos').select('*')
  return (data ?? []) as AsignacionModulo[]
}

export async function asignarModulo(evaluadorId: string, moduloId: string): Promise<void> {
  // El error se propaga con su mensaje original a propósito: el trigger
  // `validar_unico_evaluador_modulo` explica ahí por qué no se pudo («el
  // módulo no está compartido…») y taparlo con un «no se pudo guardar»
  // perdería la única pista de qué hacer.
  const { error } = await supabase
    .from('asignaciones_modulos')
    .upsert({ evaluador_id: evaluadorId, modulo_id: moduloId, activa: true }, { onConflict: 'evaluador_id,modulo_id' })
  if (error) throw new Error(error.message || 'No se pudo asignar el módulo al evaluador.')
}

export async function desasignarModulo(evaluadorId: string, moduloId: string): Promise<void> {
  const { error } = await supabase
    .from('asignaciones_modulos')
    .update({ activa: false })
    .eq('evaluador_id', evaluadorId)
    .eq('modulo_id', moduloId)
  if (error) throw new Error(error.message || 'No se pudo quitar el módulo del evaluador.')
}