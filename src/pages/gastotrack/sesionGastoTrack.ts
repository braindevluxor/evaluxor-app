import { createContext, useContext, useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { avisar } from '../../lib/aviso'
import {
  borrarSesionGastoTrack,
  leerSesionGastoTrack,
  quienGastoTrack,
  salirGastoTrack,
  type SesionGastoTrack,
} from '../../lib/data/gastotrack'

/**
 * LA SESIÓN del mini-app: la lee del localStorage, la VALIDA contra la base
 * al montar —el token pudo vencer mientras la pestaña estaba abierta— y
 * expone `expirar` / `salir`. Sin sesión guardada manda a la puerta.
 *
 * Vive en el CHASIS (`GastoTrackLayout`, que es una ruta madre): él la
 * valida UNA vez y la reparte por contexto, así al cambiar entre Registro
 * y Dashboard sólo se recarga el contenido de abajo y la cabecera no se
 * cae.
 */
export function useSesionGastoTrack(): {
  sesion: SesionGastoTrack | null
  verificando: boolean
  expirar: () => void
  salir: () => Promise<void>
} {
  const navegar = useNavigate()
  const [sesion, setSesion] = useState<SesionGastoTrack | null>(() => leerSesionGastoTrack())
  const [verificando, setVerificando] = useState(true)

  /** La sesión caducó: se limpia y se vuelve a la puerta. */
  const expirar = useCallback(() => {
    borrarSesionGastoTrack()
    avisar('Tu sesión de GastoTrack expiró. Vuelve a entrar.')
    navegar('/gastotrack', { replace: true })
  }, [navegar])

  useEffect(() => {
    let vivo = true
    if (!sesion) {
      navegar('/gastotrack', { replace: true })
      return
    }
    void (async () => {
      const q = await quienGastoTrack(sesion.token)
      if (!vivo) return
      if (!q) {
        expirar()
        return
      }
      setSesion(q)
      setVerificando(false)
    })()
    return () => {
      vivo = false
    }
    // Sólo al entrar: el resto del chasis depende de `sesion`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const salir = useCallback(async () => {
    if (sesion) await salirGastoTrack(sesion)
    navegar('/gastotrack', { replace: true })
  }, [sesion, navegar])

  return { sesion, verificando, expirar, salir }
}

/** Lo que el chasis reparte a sus pantallas: la sesión ya validada. */
export interface SesionGastoTrackValor {
  sesion: SesionGastoTrack
  expirar: () => void
}

const SesionGastoTrackCtx = createContext<SesionGastoTrackValor | null>(null)

export { SesionGastoTrackCtx }

/**
 * La sesión para las pantallas de CONTENIDO (Registro y Dashboard): sólo
 * existe dentro del chasis, que es quien la valida.
 */
export function useSesionGastoTrackContenido(): SesionGastoTrackValor {
  const valor = useContext(SesionGastoTrackCtx)
  if (!valor) {
    throw new Error('useSesionGastoTrackContenido se usó fuera del chasis de GastoTrack')
  }
  return valor
}
