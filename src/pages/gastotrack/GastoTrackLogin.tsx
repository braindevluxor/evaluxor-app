import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { KeyRound, LogIn, User } from 'lucide-react'
import {
  leerSesionGastoTrack,
  guardarSesionGastoTrack,
  loginGastoTrack,
} from '../../lib/data/gastotrack'
import { Button, Field, Input } from '../../components/ui'

/**
 * LA PUERTA DE GASTOTRACK — login PROPIO, al margen de EvaLuxor.
 *
 * Acá no hay sesión de Supabase Auth: el usuario, la contraseña y el rol
 * (COORTH / ADMIN) viven en `gastotrack_usuario`, y el login emite un token
 * opaco con 7 días de vida. Por eso esta ruta está FUERA de `RequireSesion`:
 * entrar a GastoTrack no pide ni rompe la sesión de EvaLuxor del navegador.
 */
export function GastoTrackLogin() {
  const navegar = useNavigate()
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Con sesión guardada no se vuelve a preguntar nada: se entra directo.
  const sesion = leerSesionGastoTrack()
  if (sesion) return <Navigate to="/gastotrack/app" replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (cargando) return
    setError(null)
    setCargando(true)
    try {
      const r = await loginGastoTrack(usuario.trim(), password)
      if (!r.ok) {
        setError(
          r.motivo === 'bloqueado'
            ? 'Cuenta bloqueada por intentos fallidos. Pedile al administrador que te cambie la contraseña.'
            : r.motivo === 'red'
              ? 'No se pudo conectar. Revisa tu conexión e intenta de nuevo.'
              : `Usuario o contraseña incorrectos.${
                  r.restantes !== undefined && r.restantes > 0
                    ? ` Te quedan ${r.restantes} intento${r.restantes === 1 ? '' : 's'}.`
                    : ''
                }`
        )
        setPassword('')
        return
      }
      guardarSesionGastoTrack(r.sesion)
      navegar('/gastotrack/app', { replace: true })
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="mb-6 flex flex-col items-center text-center">
            {/* El isotipo azul se pinta de blanco en modo OSCURO: la
                tarjeta es `bg-white`, que en oscuro se va a casi negro. */}
            <img src="/isotipo.webp" alt="" className="h-14 w-14 object-contain logo-invitado" />
            <h1 className="mt-3 text-2xl font-black tracking-tight text-primary-900">GastoTrack</h1>
            <p className="mt-1 text-sm text-slate-500">
              Registro de gastos por departamento
            </p>
          </div>

          <form onSubmit={enviar} className="space-y-4">
            <Field label="Usuario">
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={usuario}
                  onChange={(e) => setUsuario(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  autoFocus
                  placeholder="tu usuario de acceso"
                  className="pl-9"
                />
              </div>
            </Field>

            <Field label="Contraseña">
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  placeholder="••••••••"
                  className="pl-9"
                />
              </div>
            </Field>

            {error ? (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {error}
              </p>
            ) : null}

            <Button type="submit" disabled={cargando} className="w-full justify-center">
              <LogIn className="h-4 w-4" />
              {cargando ? 'Entrando…' : 'Entrar'}
            </Button>
          </form>
        </div>

        <p className="mt-4 text-center text-xs text-slate-500">
          ¿También usas EvaLuxor?{' '}
          <Link to="/login" className="font-bold text-primary-700 hover:underline">
            Ir a EvaLuxor
          </Link>
        </p>
      </div>
    </div>
  )
}

export default GastoTrackLogin
