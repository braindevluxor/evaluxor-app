import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Lleva una acción de una página a la barra superior de la consola.
 *
 * La barra la pinta `ConsoleLayout` y no conoce a las páginas que cuelgan
 * debajo, así que deja huecos y cada vista se cuelga de ellos por portal —
 * el mismo truco que `DashboardFiltersPortal` con el panel de filtros.
 * Huecos hoy:
 *
 *  - `acciones-vista` (por defecto): a la derecha, junto al botón «Filtros».
 *    Lo usan el Historial (aperturar evaluación) y Unidades (selector de
 *    pestañas y «+ Nueva»).
 *  - `centro-cabecera`: el centro de la barra, para el filtro de rango del
 *    dashboard de Acuerdos (no desborda en pantallas angostas).
 *
 * Los modales no hace falta portalar: `Modal` ya se monta solo en
 * `document.body`.
 */
export function PortalCabecera({ children, destino = 'acciones-vista' }: { children: ReactNode; destino?: string }) {
  const [hueco, setHueco] = useState<HTMLElement | null>(null)

  useEffect(() => {
    setHueco(document.getElementById(destino))
  }, [destino])

  if (!hueco) return null
  return createPortal(children, hueco)
}
