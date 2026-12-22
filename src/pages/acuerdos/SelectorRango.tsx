import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { hoyISO } from '../../lib/acuerdos'

/**
 * SELECTOR DE RANGO (Desde – Hasta) del dashboard de Acuerdos
 * -----------------------------------------------------------
 * Reemplaza a los dos `<input type="date">` nativos, que se veían viejos
 * pegados en la barra: ahora la cabecera muestra UNA píldora con el rango
 * actual y al tocarla se abre un panel con
 *
 *  - TRAMOS RÁPIDOS: mes actual, mes pasado, últimos 30 días y este año;
 *  - RANGO A MEDIDA: los dos campos de fecha, con los extremos
 *    autocorregidos para que `desde <= hasta` siempre.
 *
 * El estado vive en la página (controlado): acó sólo se decide QUÉ rango
 * se pide. Se cierra con Escape y con un toque afuera, igual que el menú
 * de la consola — un panel que sólo cierra tocándolo de nuevo es una
 * trampa en el teléfono.
 */

/** `2026-10-01` → `01/10/2026`. */
function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

/** El rango de un mes concreto (día 1 al último), en horario local. */
function rangoDeMes(anio: number, mes0: number): { desde: string; hasta: string } {
  const dia = (n: number) => `${anio}-${String(mes0 + 1).padStart(2, '0')}-${String(n).padStart(2, '0')}`
  const ultimo = new Date(anio, mes0 + 1, 0).getDate()
  return { desde: dia(1), hasta: dia(ultimo) }
}

/** Resta días a una fecha ISO (los días de mes de más bajan de mes solos). */
function restarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number)
  const f = new Date(a, m - 1, d - dias)
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

type Tramo = { id: string; label: string; rango: () => { desde: string; hasta: string } }

export function SelectorRango({
  desde,
  hasta,
  onCambio
}: {
  /** Inicio del rango, `YYYY-MM-DD`. */
  desde: string
  /** Fin del rango, `YYYY-MM-DD`. */
  hasta: string
  onCambio: (desde: string, hasta: string) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const cajaRef = useRef<HTMLDivElement | null>(null)

  // Los tramos se recalculan en cada render para que «hoy» sea HOY, no el
  // día en que se montó el componente.
  const hoy = new Date()
  const tramos: Tramo[] = [
    { id: 'actual', label: 'Mes actual', rango: () => rangoDeMes(hoy.getFullYear(), hoy.getMonth()) },
    {
      id: 'pasado',
      label: 'Mes pasado',
      rango: () => {
        const anterior = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)
        return rangoDeMes(anterior.getFullYear(), anterior.getMonth())
      }
    },
    {
      id: 'treinta',
      label: 'Últimos 30 días',
      rango: () => ({ desde: restarDias(hoyISO(), 29), hasta: hoyISO() })
    },
    { id: 'anio', label: 'Este año', rango: () => ({ desde: `${hoy.getFullYear()}-01-01`, hasta: hoyISO() }) }
  ]

  useEffect(() => {
    if (!abierto) return
    const manejar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false)
    }
    const afuera = (e: MouseEvent) => {
      if (!cajaRef.current?.contains(e.target as Node)) setAbierto(false)
    }
    window.addEventListener('keydown', manejar)
    window.addEventListener('mousedown', afuera)
    return () => {
      window.removeEventListener('keydown', manejar)
      window.removeEventListener('mousedown', afuera)
    }
  }, [abierto])

  return (
    <div ref={cajaRef} className="relative">
      {/* La píldora: el rango SIEMPRE a la vista, sin dos campos nativos. */}
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        title="Rango de fechas del dashboard: tramos rápidos o fechas a medida"
        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition-colors hover:border-primary-300 hover:bg-primary-50 hover:text-primary-800 cursor-pointer"
      >
        <CalendarDays className="h-4 w-4 text-slate-400" aria-hidden />
        <span className="tabular-nums">
          {fechaCorta(desde)} – {fechaCorta(hasta)}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-slate-400 transition-transform ${abierto ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>

      {abierto ? (
        <div
          role="dialog"
          aria-label="Rango de fechas del dashboard"
          className="absolute left-1/2 top-[calc(100%+0.5rem)] z-50 w-72 -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
        >
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Tramos rápidos</p>
          <div className="grid grid-cols-2 gap-2">
            {tramos.map((t) => {
              const r = t.rango()
              const activo = r.desde === desde && r.hasta === hasta
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onCambio(r.desde, r.hasta)
                    setAbierto(false)
                  }}
                  className={
                    activo
                      ? 'rounded-xl bg-primary px-2 py-1.5 text-xs font-bold text-white'
                      : 'rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer'
                  }
                >
                  {t.label}
                </button>
              )
            })}
          </div>

          <div className="mt-3 border-t border-slate-100 pt-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Rango a medida</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-500">Desde</span>
                <input
                  type="date"
                  value={desde}
                  onChange={(e) => {
                    // Si el nuevo inicio pasa del fin, el fin lo sigue.
                    const d = e.target.value || desde
                    onCambio(d, d > hasta ? d : hasta)
                  }}
                  className="w-full rounded-xl border border-slate-200 px-2 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-300"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-500">Hasta</span>
                <input
                  type="date"
                  value={hasta}
                  onChange={(e) => {
                    // Si el nuevo fin queda antes del inicio, el inicio lo sigue.
                    const h = e.target.value || hasta
                    onCambio(h < desde ? h : desde, h)
                  }}
                  className="w-full rounded-xl border border-slate-200 px-2 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-300"
                />
              </label>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
