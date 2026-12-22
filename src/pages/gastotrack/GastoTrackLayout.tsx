import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { LayoutDashboard, List, LogOut, Users } from 'lucide-react'
import { Badge, Button, cn } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { SesionGastoTrackCtx, useSesionGastoTrack } from './sesionGastoTrack'

/**
 * EL CHASIS DE GASTOTRACK — una RUTA MADRE con `<Outlet>`, no una pieza
 * que cada pantalla monta. Ése es el truco para que al cambiar entre
 * Registro y Dashboard **la cabecera no desaparezca**: el chasis queda
 * montado y sólo cambia el contenido de abajo (que además cuelga de SU
 * propio `Suspense`, así que un chunk lazy nuevo también se carga sin
 * tocar la barra).
 *
 * GastoTrack se usa casi siempre en PC: la barra superior es la única
 * barra, los accesos son ICONOS y el activo DESPLIEGA su texto a la
 * derecha con una transición. El contenido corre a ANCHO COMPLETO.
 */
/** Registro y Dashboard: para todo el que entre con cuenta de GastoTrack. */
const SECCIONES_BASE = [
  { to: '/gastotrack/app', label: 'Registro', icon: List, fin: true },
  { to: '/gastotrack/dashboard', label: 'Dashboard', icon: LayoutDashboard, fin: false },
]

export function GastoTrackLayout() {
  const { sesion, verificando, expirar, salir } = useSesionGastoTrack()
  const { profile } = useAuth()

  // USUARIOS se suma SÓLO para el LÍDER de EvaLuxor: administrar las
  // cuentas de GastoTrack es SUYO — las RPC lo exigen por servidor
  // (`es_lider()`)—, no del ADMIN del mini-app, que ni siquiera ve la
  // pestaña. `profile` viene de la sesión de EvaLuxor, que es donde
  // está el rol; la de GastoTrack sólo tiene ADMIN/COORTH.
  const secciones =
    profile?.rol === 'LIDER'
      ? [...SECCIONES_BASE, { to: '/gastotrack/usuarios', label: 'Usuarios', icon: Users, fin: false }]
      : SECCIONES_BASE

  // La sesión todavía se está validando: pantalla de espera (una sola vez,
  // al entrar al mini-app).
  if (verificando || !sesion) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 text-sm font-semibold text-slate-500">
        Cargando GastoTrack…
      </div>
    )
  }

  return (
    <SesionGastoTrackCtx.Provider value={{ sesion, expirar }}>
      <div className="min-h-screen bg-slate-100 text-slate-800">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="flex h-16 items-center gap-2 px-4 lg:px-6">
            {/* El isotipo azul se pinta de blanco en modo OSCURO: la
                cabecera es `bg-white`, que en oscuro se va a casi negro. */}
            <img src="/isotipo.webp" alt="" className="h-9 w-9 shrink-0 object-contain logo-invitado" />
            <div className="min-w-0">
              <p className="truncate text-base font-extrabold leading-tight text-primary-900">GastoTrack</p>
              <p className="hidden truncate text-xs leading-tight text-slate-500 sm:block">
                Gastos por departamento
              </p>
            </div>

            {/* LA NAVEGACIÓN: iconos en la barra; el ACTIVO despliega su
                texto a la derecha con transición de ancho y opacidad — la
                pestaña abierta se despliega y la cerrada se pliega. */}
            <nav className="ml-2 flex shrink-0 items-center border-l border-slate-200 pl-3">
              {secciones.map(({ to, label, icon: Icono, fin }) => (
                <NavLink
                  key={to}
                  end={fin}
                  to={to}
                  className={({ isActive }) =>
                    cn(
                      'inline-flex h-10 items-center rounded-xl px-2.5 text-sm font-bold transition-colors duration-200',
                      isActive
                        ? 'bg-primary-50 text-primary-800'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icono
                        className={cn(
                          'h-5 w-5 shrink-0 transition-transform duration-200 ease-out',
                          isActive ? 'scale-110' : 'scale-100'
                        )}
                      />
                      {/* El texto SIEMPRE montado: se despliega con
                          `max-width` + opacidad (sin esto, montar y
                          desmontar no se anima). */}
                      <span
                        className={cn(
                          'overflow-hidden whitespace-nowrap text-left transition-all duration-200 ease-out',
                          isActive ? 'ml-2 max-w-[10rem] opacity-100' : 'ml-0 max-w-0 opacity-0'
                        )}
                      >
                        {label}
                      </span>
                    </>
                  )}
                </NavLink>
              ))}
            </nav>

            {/* HUECO DE ACCIONES de la vista: «Nuevo gasto» y «Exportar»
                se cuelgan acá por portal (PortalCabecera destino
                "gt-acciones"), como en la consola. Vacío en el Dashboard. */}
            <div id="gt-acciones" className="ml-auto flex shrink-0 items-center gap-2" />

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {/* El corte del usuario, a la vista desde el primer pixel. */}
              {sesion.departamento ? (
                <span className="hidden rounded-full bg-primary-50 px-2.5 py-1 text-[11px] font-bold text-primary-800 sm:inline">
                  {sesion.departamento}
                </span>
              ) : null}
              <div className="hidden text-right sm:block">
                <p className="truncate text-sm font-bold text-slate-800">
                  {sesion.nombre || sesion.usuario}
                </p>
                <Badge color={sesion.rol === 'ADMIN' ? 1 : 0}>
                  {sesion.rol === 'ADMIN' ? 'Administrador' : 'Coordinador'}
                </Badge>
              </div>
              <Button variant="ghost" onClick={() => void salir()} title="Cerrar sesión">
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Salir</span>
              </Button>
            </div>
          </div>
        </header>

        {/* ANCHO COMPLETO: sin tope `max-w`, sólo el padding cómodo. El
            `Suspense` vive ACÁ y no arriba: un chunk nuevo del contenido se
            carga sin que la cabecera se caiga. */}
        <main className="px-4 py-6 lg:px-6">
          <Suspense
            fallback={
              <p className="text-sm font-semibold text-slate-500">Cargando…</p>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </SesionGastoTrackCtx.Provider>
  )
}

export default GastoTrackLayout
