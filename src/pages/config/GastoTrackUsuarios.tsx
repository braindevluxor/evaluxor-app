import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { KeyRound, Pencil, Plus, Snowflake, Trash2, UserRound } from 'lucide-react'
import {
  actualizarUsuarioGastoTrack,
  borrarUsuarioGastoTrack,
  cambiarPasswordGastoTrack,
  crearUsuarioGastoTrack,
  listarDepartamentosGastoTrack,
  listarUsuariosGastoTrack,
  type RolGastoTrack,
  type UsuarioGastoTrack,
} from '../../lib/data/gastotrack'
import { avisar } from '../../lib/aviso'
import {
  Badge,
  Button,
  ButtonIcon,
  Confirmar,
  Field,
  Input,
  Modal,
  Select,
  SkeletonFilas,
} from '../../components/ui'

/**
 * GASTOTRACK · USUARIOS — la administración de las cuentas de GastoTrack,
 * para el LÍDER. Vive DENTRO del mini-app (ruta `/gastotrack/usuarios`,
 * con su pestaña en la barra de GastoTrack que sólo se pinta si la sesión
 * de EvaLuxor es de LÍDER) y la ruta se queda con `SoloLider`.
 *
 * Entra quien tenga CUENTA de GastoTrack y rol LÍDER en EvaLuxor: el ADMIN
 * del mini-app no administra usuarios. Y el permiso no está sólo en la UI —
 * la tabla tiene la política `es_lider()` y el alta pasa por la RPC
 * (`gastotrack_admin_crear_usuario`), que adentro hace `crypt()` y vuelve a
 * exigir `es_lider()`. El hash de la contraseña nunca llega acá.
 */
export function GastoTrackUsuarios() {
  const [usuarios, setUsuarios] = useState<UsuarioGastoTrack[]>([])
  const [departamentos, setDepartamentos] = useState<string[]>([])
  const [cargando, setCargando] = useState(true)

  const [formAbierto, setFormAbierto] = useState(false)
  const [editando, setEditando] = useState<UsuarioGastoTrack | null>(null)
  const [claveDe, setClaveDe] = useState<UsuarioGastoTrack | null>(null)
  const [borrando, setBorrando] = useState<UsuarioGastoTrack | null>(null)

  const recargar = useCallback(async () => {
    try {
      const [lista, deps] = await Promise.all([
        listarUsuariosGastoTrack(),
        listarDepartamentosGastoTrack(),
      ])
      setUsuarios(lista)
      setDepartamentos(deps)
    } catch {
      avisar('No se pudo cargar la lista de usuarios de GastoTrack.')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void recargar()
  }, [recargar])

  const alternarActivo = async (u: UsuarioGastoTrack) => {
    try {
      await actualizarUsuarioGastoTrack(u.id, {
        activo: !u.activo,
        // Reactivar de paso lo desbloquea: un usuario congelado que se
        // descongela tiene que poder entrar.
        ...(u.activo ? { bloqueado: false, limpiarIntentos: true } : {}),
      })
      avisar(u.activo ? `${u.usuario} quedó inactivo.` : `${u.usuario} quedó activo.`)
      await recargar()
    } catch {
      avisar('No se pudo cambiar el estado del usuario.')
    }
  }

  const confirmarBorrado = async () => {
    if (!borrando) return
    try {
      await borrarUsuarioGastoTrack(borrando.id)
      avisar(`Usuario ${borrando.usuario} borrado.`)
      setBorrando(null)
      await recargar()
    } catch {
      avisar('No se pudo borrar el usuario.')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-500">
          Cuentas con acceso <strong className="font-bold text-slate-700">propio</strong> a GastoTrack
          (el registro de gastos por departamento). No son cuentas de EvaLuxor: cada una entra con su
          usuario y contraseña en <span className="font-semibold">/gastotrack</span>.
        </p>
        <Button
          onClick={() => {
            setEditando(null)
            setFormAbierto(true)
          }}
        >
          <Plus className="h-4 w-4 stroke-[2.5]" />
          Crear usuario
        </Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <span className="text-xs font-bold text-slate-700">
            {cargando ? 'Cargando…' : `${usuarios.length} usuario${usuarios.length === 1 ? '' : 's'} de GastoTrack`}
          </span>
        </div>

        {cargando ? (
          <div className="p-5">
            <SkeletonFilas n={5} />
          </div>
        ) : usuarios.length === 0 ? (
          <div className="p-8 text-center">
            <UserRound className="mx-auto mb-3 h-10 w-10 text-slate-300" />
            <p className="text-sm font-bold text-slate-700">Sin usuarios todavía</p>
            <p className="mt-1 text-xs text-slate-500">
              Creá el primero con «Crear usuario»: le sale su usuario y su contraseña para GastoTrack.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4">Usuario</th>
                  <th className="py-3.5 px-4">Nombre</th>
                  <th className="py-3.5 px-4">Rol</th>
                  <th className="py-3.5 px-4">Departamento</th>
                  <th className="py-3.5 px-4">Estado</th>
                  <th className="py-3.5 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {usuarios.map((u) => (
                  <tr key={u.id} className="hover:bg-primary-50/40 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-slate-800">{u.usuario}</td>
                    <td className="py-3 px-4 text-slate-700">{u.nombre || '—'}</td>
                    <td className="py-3 px-4">
                      <Badge color={u.rol === 'ADMIN' ? 1 : 0}>
                        {u.rol === 'ADMIN' ? 'Administrador' : 'Coordinador'}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {u.departamento ? (
                        <span className="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                          {u.departamento}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">Todos</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {!u.activo ? (
                        <Badge color={0}>Inactivo</Badge>
                      ) : u.bloqueado ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Badge color={4}>Bloqueado</Badge>
                          <span className="text-[11px] text-slate-500">{u.intentos_fallidos}/5</span>
                        </span>
                      ) : (
                        <Badge color={2}>Activo</Badge>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <ButtonIcon
                          variant="ghost"
                          title="Editar nombre y rol"
                          aria-label={`Editar ${u.usuario}`}
                          onClick={() => {
                            setEditando(u)
                            setFormAbierto(true)
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </ButtonIcon>
                        <ButtonIcon
                          variant="ghost"
                          title="Cambiar contraseña (también desbloquea)"
                          aria-label={`Cambiar contraseña de ${u.usuario}`}
                          onClick={() => setClaveDe(u)}
                        >
                          <KeyRound className="h-4 w-4" />
                        </ButtonIcon>
                        <ButtonIcon
                          variant={u.activo ? 'dangerGhost' : 'success'}
                          title={u.activo ? 'Congelar (no puede entrar)' : 'Descongelar'}
                          aria-label={`${u.activo ? 'Congelar' : 'Descongelar'} ${u.usuario}`}
                          onClick={() => void alternarActivo(u)}
                        >
                          <Snowflake className="h-4 w-4" />
                        </ButtonIcon>
                        <ButtonIcon
                          variant="dangerGhost"
                          title="Borrar usuario"
                          aria-label={`Borrar ${u.usuario}`}
                          onClick={() => setBorrando(u)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </ButtonIcon>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FormularioUsuario
        open={formAbierto}
        usuario={editando}
        departamentos={departamentos}
        onClose={() => setFormAbierto(false)}
        onGuardado={() => {
          setFormAbierto(false)
          setEditando(null)
          avisar(editando ? 'Usuario actualizado.' : 'Usuario creado. Mandale sus credenciales.')
          void recargar()
        }}
      />

      <ClaveDeUsuario
        usuario={claveDe}
        onClose={() => setClaveDe(null)}
        onGuardado={() => {
          setClaveDe(null)
          avisar('Contraseña cambiada. El usuario ya puede entrar (y desbloqueó).')
          void recargar()
        }}
      />

      <Confirmar
        open={Boolean(borrando)}
        texto={`¿Borrar el usuario «${borrando?.usuario}» de GastoTrack? Sus sesiones abiertas dejan de servir y no se puede deshacer.`}
        textoConfirmar="Sí, borrar"
        onCancel={() => setBorrando(null)}
        onConfirm={() => void confirmarBorrado()}
      />
    </div>
  )
}

/** Alta y edición de nombre/rol/departamento: la contraseña sólo en el alta (la otra pieza es la de cambio). */
function FormularioUsuario({
  open,
  usuario,
  departamentos,
  onClose,
  onGuardado,
}: {
  open: boolean
  usuario: UsuarioGastoTrack | null
  departamentos: string[]
  onClose: () => void
  onGuardado: () => void
}) {
  const [datos, setDatos] = useState({
    usuario: '',
    nombre: '',
    password: '',
    rol: 'COORTH' as RolGastoTrack,
    departamento: '',
  })
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setDatos(
      usuario
        ? {
            usuario: usuario.usuario,
            nombre: usuario.nombre,
            password: '',
            rol: usuario.rol,
            departamento: usuario.departamento,
          }
        : { usuario: '', nombre: '', password: '', rol: 'COORTH', departamento: '' }
    )
    setError(null)
  }, [open, usuario])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (cargando) return
    setError(null)
    setCargando(true)
    try {
      if (usuario) {
        await actualizarUsuarioGastoTrack(usuario.id, {
          nombre: datos.nombre.trim(),
          rol: datos.rol,
          departamento: datos.departamento.trim(),
        })
        onGuardado()
        return
      }
      if (datos.password.length < 6) {
        setError('La contraseña tiene que tener al menos 6 caracteres.')
        return
      }
      const r = await crearUsuarioGastoTrack({
        usuario: datos.usuario.trim(),
        nombre: datos.nombre.trim(),
        password: datos.password,
        rol: datos.rol,
        departamento: datos.departamento.trim(),
      })
      if (!r.ok) {
        setError(
          r.error === 'existe'
            ? 'Ya existe un usuario con ese nombre de acceso.'
            : r.error === 'usuario'
              ? 'El usuario de acceso necesita al menos 3 caracteres.'
              : r.error === 'permiso'
                ? 'Sólo el Líder puede crear usuarios de GastoTrack.'
                : 'No se pudo crear el usuario.'
        )
        return
      }
      onGuardado()
    } finally {
      setCargando(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={usuario ? `Editar a ${usuario.usuario}` : 'Crear usuario de GastoTrack'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={cargando}>
            Cancelar
          </Button>
          <Button type="submit" form="gt-formo-usuario" disabled={cargando}>
            {cargando ? 'Guardando…' : usuario ? 'Guardar' : 'Crear usuario'}
          </Button>
        </div>
      }
    >
      <form id="gt-formo-usuario" onSubmit={enviar} className="space-y-4">
        <Field
          label="Usuario de acceso"
          hint={usuario ? 'El usuario de acceso no se puede cambiar.' : undefined}
        >
          <Input
            value={datos.usuario}
            onChange={(e) => setDatos((d) => ({ ...d, usuario: e.target.value }))}
            disabled={Boolean(usuario)}
            autoCapitalize="none"
            spellCheck={false}
            placeholder="ana.perez"
            required={!usuario}
          />
        </Field>
        <Field label="Nombre (opcional)">
          <Input
            value={datos.nombre}
            onChange={(e) => setDatos((d) => ({ ...d, nombre: e.target.value }))}
            placeholder="Ana Pérez"
          />
        </Field>
        {!usuario ? (
          <Field label="Contraseña" hint="Mínimo 6 caracteres. Se la pasás a esa persona para que entre a GastoTrack.">
            <Input
              type="text"
              value={datos.password}
              onChange={(e) => setDatos((d) => ({ ...d, password: e.target.value }))}
              autoComplete="new-password"
              placeholder="mínimo 6 caracteres"
              required
            />
          </Field>
        ) : null}
        <Field label="Rol">
          <Select
            value={datos.rol}
            onChange={(e) => setDatos((d) => ({ ...d, rol: e.target.value as RolGastoTrack }))}
          >
            <option value="COORTH">Coordinador — registra y consulta gastos</option>
            <option value="ADMIN">Administrador — mismo acceso, por si querés distinguirlo</option>
          </Select>
        </Field>
        <Field
          label="Departamento"
          hint={
            datos.departamento
              ? 'Sólo verá y registrará gastos de este departamento.'
              : 'Vacío = ve todos los departamentos (el caso del Líder).'
          }
        >
          <Input
            value={datos.departamento}
            onChange={(e) => setDatos((d) => ({ ...d, departamento: e.target.value }))}
            list="gt-admin-departamentos"
            placeholder="NOMINA, TRANSPORTE…"
          />
          <datalist id="gt-admin-departamentos">
            {departamentos.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </Field>

        {error ? (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  )
}

/** Cambiar la contraseña: es además la vía de DESBLOQUEAR a uno de los 5 intentos. */
function ClaveDeUsuario({
  usuario,
  onClose,
  onGuardado,
}: {
  usuario: UsuarioGastoTrack | null
  onClose: () => void
  onGuardado: () => void
}) {
  const [clave, setClave] = useState('')
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!usuario) return
    setClave('')
    setError(null)
  }, [usuario])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!usuario || cargando) return
    if (clave.length < 6) {
      setError('La contraseña tiene que tener al menos 6 caracteres.')
      return
    }
    setCargando(true)
    try {
      const r = await cambiarPasswordGastoTrack(usuario.id, clave)
      if (!r.ok) {
        setError(r.error === 'permiso' ? 'Sólo el Líder puede cambiar contraseñas.' : 'No se pudo cambiar la contraseña.')
        return
      }
      onGuardado()
    } finally {
      setCargando(false)
    }
  }

  return (
    <Modal
      open={Boolean(usuario)}
      onClose={onClose}
      title={`Contraseña de ${usuario?.usuario ?? ''}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={cargando}>
            Cancelar
          </Button>
          <Button type="submit" form="gt-formo-clave" disabled={cargando}>
            {cargando ? 'Guardando…' : 'Cambiar contraseña'}
          </Button>
        </div>
      }
    >
      <form id="gt-formo-clave" onSubmit={enviar} className="space-y-4">
        <p className="text-xs text-slate-500">
          Cambiar la contraseña además <strong>desbloquea</strong> la cuenta (5 intentos fallidos) y
          le reinicia el conteo.
        </p>
        <Field label="Contraseña nueva">
          <Input
            type="text"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            autoComplete="new-password"
            placeholder="mínimo 6 caracteres"
            required
          />
        </Field>
        {error ? (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  )
}

export default GastoTrackUsuarios
