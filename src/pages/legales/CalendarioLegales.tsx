import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  audienciasOrdenadas,
  audienciasPorDia,
  hoyIso,
  listarCasosLegales,
  type CasoLegal
} from '../../lib/data/legales'
import { avisar } from '../../lib/aviso'
import { EmptyState, SkeletonFilas } from '../../components/ui'

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre'
]

/**
 * Los días del mes como `YYYY-MM-DD`, empezando el lunes (el `''` del
 * principio son los huecos de la primera semana). Va acá y no importado
 * del módulo de Acuerdos: es media docena de líneas y así Legales no se
 * cuelga de la librería de otro módulo.
 */
function diasDelMes(anio: number, mes: number): string[] {
  const primero = new Date(anio, mes, 1)
  const desdeLunes = (primero.getDay() + 6) % 7
  const ultimo = new Date(anio, mes + 1, 0).getDate()
  const salida: string[] = []
  for (let i = 0; i < desdeLunes; i++) salida.push('')
  for (let d = 1; d <= ultimo; d++) {
    salida.push(`${anio}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
  }
  return salida
}

/** 'YYYY-MM-DD' → '05/12/2026' (misma regla que en la lista). */
function fechaCorta(iso: string | null): string {
  if (!iso) return '—'
  const [anio, mes, dia] = iso.split('-')
  if (!anio || !mes || !dia) return '—'
  return `${dia}/${mes}/${anio}`
}

/** 'YYYY-MM-DD' → 'lunes 5 de diciembre', para el título del día. */
function fechaLarga(iso: string): string {
  const [anio, mes, dia] = iso.split('-')
  const i = Number(mes) - 1
  if (!anio || Number.isNaN(i) || !MESES[i]) return iso
  const nombres = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
  const dow = new Date(Number(anio), i, Number(dia)).getDay()
  return `${nombres[dow]} ${Number(dia)} de ${MESES[i].toLowerCase()}`
}

/**
 * EL CALENDARIO DE PRÓXIMAS AUDIENCIAS
 * ------------------------------------
 * La grilla del mes con cada audiencia en su día: las VENCIDAS tiñen la
 * celda de rojo, el día de HOY lleva su anillo y el resto queda neutro.
 * Al elegir un día se lista abajo lo que pasa ese día; a la derecha, la
 * cola de audiencias en orden de MARCHA (vencidas primero).
 *
 * Sale de la MISMA tabla que la lista y el dashboard (`legales_caso`),
 * agrupada por `audienciasPorDia` — sin RPC ni SQL nuevo. Los casos
 * CERRADOS no aparecen: ya no tienen próximo paso.
 */
export function CalendarioLegales() {
  const [casos, setCasos] = useState<CasoLegal[]>([])
  const [cargando, setCargando] = useState(true)
  const hoy = hoyIso()
  const [mes, setMes] = useState(() => {
    const d = new Date()
    return { anio: d.getFullYear(), mes: d.getMonth() }
  })
  const [dia, setDia] = useState(hoy)

  const cargar = useCallback(async () => {
    try {
      setCasos(await listarCasosLegales())
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudieron cargar los casos.', 'error')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const porDia = useMemo(() => audienciasPorDia(casos, mes.anio, mes.mes), [casos, mes])
  const dias = useMemo(() => diasDelMes(mes.anio, mes.mes), [mes])
  const delDia = porDia.get(dia) ?? []
  const cola = useMemo(() => audienciasOrdenadas(casos, hoy), [casos, hoy])

  const cambiarMes = (paso: number) => {
    const destino = new Date(mes.anio, mes.mes + paso, 1)
    const anio = destino.getFullYear()
    const m = destino.getMonth()
    // El día elegido puede no existir en el mes nuevo (31 → febrero): se
    // acota al último que haya, para no caer en un día fantasma.
    const ultimo = new Date(anio, m + 1, 0).getDate()
    const diaActual = Number(dia.slice(8)) || 1
    setMes({ anio, mes: m })
    setDia(`${anio}-${String(m + 1).padStart(2, '0')}-${String(Math.min(diaActual, ultimo)).padStart(2, '0')}`)
  }

  if (cargando) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <SkeletonFilas n={6} />
      </div>
    )
  }

  if (casos.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white">
        <EmptyState
          title="Aún no hay casos registrados."
          subtitle="Cuando cargues un caso con su próxima audiencia, aparecerá acá en su día."
        />
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* Resumen del mes: cuántas audiencias hay y cuántas ya vencieron. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Audiencias en el mes
          </span>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">
            {[...porDia.values()].reduce((n, lista) => n + lista.length, 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Vencidas
          </span>
          <p className="mt-1 text-3xl font-black tabular-nums text-red-600">
            {[...porDia.entries()].reduce(
              (n, [fecha, lista]) => n + (fecha < hoy ? lista.length : 0),
              0
            )}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Por venir
          </span>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">
            {[...porDia.entries()].reduce(
              (n, [fecha, lista]) => n + (fecha >= hoy ? lista.length : 0),
              0
            )}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Total con fecha
          </span>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">{cola.length}</p>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        {/* LA GRILLA DEL MES. */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => cambiarMes(-1)}
              aria-label="Mes anterior"
              className="grid h-9 w-9 place-items-center border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h2 className="text-sm font-extrabold text-slate-900">
              {MESES[mes.mes]} {mes.anio}
            </h2>
            <button
              type="button"
              onClick={() => cambiarMes(1)}
              aria-label="Mes siguiente"
              className="grid h-9 w-9 place-items-center border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase text-slate-400">
            {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d, i) => (
              <span key={`${d}-${i}`}>{d}</span>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1">
            {dias.map((fecha, i) => {
              if (!fecha) return <span key={`vacio-${i}`} />
              const items = porDia.get(fecha) ?? []
              const hayVencida = items.some((c) => (c.proximaAudiencia ?? '') < hoy)
              const seleccionado = fecha === dia
              const esHoy = fecha === hoy
              return (
                <button
                  key={fecha}
                  type="button"
                  onClick={() => setDia(fecha)}
                  aria-label={`Día ${fecha}`}
                  aria-pressed={seleccionado}
                  className={`min-h-[70px] rounded-xl border p-1 text-left transition-colors cursor-pointer ${
                    seleccionado
                      ? 'border-primary bg-primary-50'
                      : hayVencida
                        ? 'border-red-300 bg-red-50 hover:bg-red-100'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                  } ${esHoy && !seleccionado ? 'ring-2 ring-primary ring-inset' : ''}`}
                >
                  <span
                    className={`block text-xs font-bold ${esHoy ? 'text-primary-700' : 'text-slate-700'}`}
                  >
                    {Number(fecha.slice(8))}
                  </span>
                  {items.slice(0, 2).map((c) => (
                    <span
                      key={c.codigo}
                      className="mt-0.5 flex items-center gap-1 truncate text-[10px] font-semibold text-slate-600"
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          background:
                            (c.proximaAudiencia ?? '') < hoy
                              ? 'var(--color-red-500)'
                              : 'var(--color-slate-400)'
                        }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{c.trabajadorNombre}</span>
                    </span>
                  ))}
                  {items.length > 2 ? (
                    <span className="block text-[10px] font-bold text-slate-400">
                      +{items.length - 2}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>

          <p className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> vencida
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> por venir
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full ring-2 ring-primary" /> hoy
            </span>
          </p>
        </section>

        {/* EL DÍA ELEGIDO + LA COLA DE AUDIENCIAS. */}
        <div className="space-y-3">
          <section className="border border-slate-200/90 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-extrabold text-slate-900">{fechaLarga(dia || hoy)}</h2>
            {delDia.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">Sin audiencias este día.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {delDia.map((c) => {
                  const vencida = (c.proximaAudiencia ?? '') < hoy
                  return (
                    <li key={c.codigo} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-xs font-bold text-slate-800">
                          {c.trabajadorNombre}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            vencida ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {c.estado}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {c.codigo} · {c.tipo}
                        {c.abogado ? ` · ${c.abogado}` : ''}
                        {c.entidad ? ` · ${c.entidad}` : ''}
                      </p>
                      <Link
                        to="/legales"
                        className="mt-2 inline-block text-[11px] font-bold text-primary-700 hover:underline"
                      >
                        Ver en la lista →
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <CalendarClock className="h-4 w-4 text-primary-700" aria-hidden="true" />
                En cola
              </h2>
              <Link to="/legales" className="text-[11px] font-bold text-primary-700 hover:underline">
                Lista
              </Link>
            </div>
            {cola.length === 0 ? (
              <p className="px-4 py-4 text-xs text-slate-500">
                Ningún caso sin cerrar tiene próxima audiencia cargada.
              </p>
            ) : (
              <ul>
                {cola.slice(0, 6).map((c) => {
                  const vencida = (c.proximaAudiencia ?? '') < hoy
                  return (
                    <li
                      key={c.codigo}
                      className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5 first:border-t-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-800">
                          {c.trabajadorNombre}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">{c.codigo}</p>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-bold tabular-nums ${
                          vencida ? 'text-red-600' : 'text-slate-600'
                        }`}
                      >
                        {fechaCorta(c.proximaAudiencia)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
            {cola.length > 6 ? (
              <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-500">
                Y {cola.length - 6} más.
              </p>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  )
}
