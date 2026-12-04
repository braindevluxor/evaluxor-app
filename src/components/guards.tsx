import { Navigate, useLocation } from 'react-router-dom'
import { useAuth, tieneRol } from '../context/AuthContext'
import { homePorRol } from '../lib/roles'
import { vistaDeRuta } from '../lib/data/accesos'
import type { Rol } from '../lib/types'
import { CargadorPantalla } from './ui'

export function RequireAuth({
  children,
  loadingFallback
}: {
  children: React.ReactNode
  loadingFallback?: React.ReactNode
}) {
  const { session, profile, loading, perfilListo, totpPendiente } = useAuth()
  const location = useLocation()

  // `loading` es la restauración de sesión (local) y `perfilListo` el momento en
  // que ya se sabe el rol y si hay que pedir TOTP. Se muestran los dos: hace
  // falta el segundo para no pintar la app con la sesión a medias.
  if (loading || !perfilListo) {
    return <>{loadingFallback ?? <CargadorPantalla completa />}</>
  }
  if (totpPendiente || !session) return <Navigate to="/login" state={{ from: location }} replace />
  if (profile?.rol === 'SIN_ROL') return <Navigate to="/pendiente" replace />
  return <>{children}</>
}

export function RequireRol({ roles, children }: { roles: Rol[]; children: React.ReactNode }) {
  const { profile, accesos } = useAuth()
  const location = useLocation()

  // La EXCEPCIÓN por persona manda sobre el rol, con la MISMA regla que el
  // menú lateral y que la base (`puede_ver_vista`): sin fila sigue mandando
  // el rol de siempre; con fila, lo que haya decidido el Líder. Así el
  // enlace que pinta el menú y la ruta que acepta esta guarda no pueden
  // discordarse — si el Líder habilitó una sección, se entra; si la vetó,
  // no. Los datos igual los corta la RLS de cada tabla.
  const excepcion = accesos[vistaDeRuta(location.pathname)]
  const porRol = !!profile && tieneRol(profile, roles)
  if (!(excepcion === true || (excepcion === undefined && porRol))) {
    return <Navigate to={profile ? homePorRol(profile.rol) : '/login'} replace />
  }
  return <>{children}</>
}

export function RequireSesion({ children }: { children: React.ReactNode }) {
  const { session, totpPendiente } = useAuth()
  if (totpPendiente || !session) return <Navigate to="/login" replace />
  return <>{children}</>
}

export function SoloLider({ children }: { children: React.ReactNode }) {
  return <RequireRol roles={['LIDER']}>{children}</RequireRol>
}