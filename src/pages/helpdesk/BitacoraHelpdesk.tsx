import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import {
  ETIQUETA_TIPO,
  agruparPorDia,
  fechaDe,
  filtrarActividad,
  horaDe,
  listarBitacoraHelpdesk,
  tituloDelDia,
  type ActividadBitacora,
  type TipoActividad
} from '../../lib/data/bitacoraHelpdesk'
import { avisar } from '../../lib/aviso'
import { EmptyState, Input, SkeletonFilas, Button } from '../../components/ui'
import { PortalCabecera } from '../../components/PortalCabecera'

/**
 * LA BITÁCORA DE ACTIVIDAD DE MÉTRICAS DEV
 * ----------------------------------------
 * Todo lo que se fue registrando en el módulo, agrupado por DÍA: los casos
 * que se abrieron, lo que se escribió en su chat (comentarios, notas
 * internas y los globos del Sistema) y los proyectos con sus hitos.
 *
 * Sale de las MISMAS cuatro tablas que ya existen —sin SQL nuevo— y sólo
 * las lee el equipo (`es_equipo_dev()`), que es la cerradura de siempre.
 */

/** El matiz de cada tipo: con la escala que `.dark` reescribe (los fondos
 *  pastel se oscurecen y el texto sube a su 700), así se lee en los dos temas. */
const CLASE_TIPO: Record<TipoActividad, string> = {
  caso: 'bg-primary-50 text-primary-700',
  comentario: 'bg-slate-100 text-slate-700',
  nota: 'bg-sky-100 text-sky-700',
  sistema: 'bg-amber-100 text-amber-700',
  proyecto: 'bg-emerald-100 text-emerald-700',
  hito: 'bg-green-100 text-green-700'
}

const OPCIONES: (TipoActividad | 'Todos')[] = [
  'Todos',
  'caso',
  'comentario',
  'nota',
  'sistema',
  'proyecto',
  'hito'
]

export function BitacoraHelpdesk() {
  // EL DÍA EN CURSO, en la zona de la persona: es el RANGO POR DEFECTO —
  // la bitácora abre mostrando lo de HOY, que es lo que se está
  // registrando ahora. Se cuenta acá una sola vez para que sirva a los
  // estados de abajo y a los botones «Hoy» / «Ver todo»; el estado no se
  // mueve solo (si la pestañana pasa la medianoche, el encabezado dirá
  // «Ayer», que es lo correcto: esos datos se pidieron para ese día).
  const hoy = fechaDe(new Date().toISOString())

  const [actividades, setActividades] = useState<ActividadBitacora[]>([])
  const [cargando, setCargando] = useState(true)
  const [tipo, setTipo] = useState<TipoActividad | 'Todos'>('Todos')
  const [texto, setTexto] = useState('')
  // EL RANGO DE FECHAS: va al SERVIDOR y no filtra lo ya cargado, así que
  // cambiarlo vuelve a leer —de otro modo un rango viejo saldría vacío si
  // la historia supere el tope de filas. Vacío = todo.
  const [desde, setDesde] = useState(hoy)
  const [hasta, setHasta] = useState(hoy)

  const cargar = useCallback(async () => {
    try {
      setActividades(await listarBitacoraHelpdesk({ desde, hasta }))
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo cargar la bitácora.', 'error')
    } finally {
      setCargando(false)
    }
  }, [desde, hasta])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const filtradas = filtrarActividad(actividades, { tipo, texto })
  const dias = agruparPorDia(filtradas)

  // El aviso del vacío distingue TRES cosas: que no haya nada EN EL RANGO
  // (que por defecto es HOY, así que ése es el mensaje común), que no haya
  // nada en absoluto, y que el filtro no haya dejado nada.
  const conRango = !!(desde || hasta)
  const vacio =
    actividades.length === 0
      ? conRango
        ? {
            title: 'No hay actividad en ese rango.',
            subtitle: 'Mové las fechas o tocá «Ver todo» para ver toda la historia.'
          }
        : {
            title: 'Todavía no hay actividad registrada.',
            subtitle:
              'Cada caso, comentario y proyecto que aparezca en Métricas Dev se registra acá, día por día.'
          }
      : {
          title: 'Nada coincide con el filtro.',
          subtitle: 'Probá con otro tipo u otra búsqueda.'
        }

  return (
    <div className="space-y-4">
      <PortalCabecera>
        {/* EL RANGO: manda al servidor, así que al cambiarlo se vuelve a
            leer. «Desde» no puede pasar de «Hasta» y viceversa (mismo
            truco que el dashboard de Métricas Dev). */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Desde
            </span>
            <Input
              type="date"
              value={desde}
              max={hasta || undefined}
              onChange={(e) => setDesde(e.target.value)}
              aria-label="Fecha desde"
              className="w-36"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Hasta
            </span>
            <Input
              type="date"
              value={hasta}
              min={desde || undefined}
              onChange={(e) => setHasta(e.target.value)}
              aria-label="Fecha hasta"
              className="w-36"
            />
          </label>
          {/* «Hoy» aparece sólo cuando NO se está en el día en curso: es
              la vuelta al rango por defecto después de «Ver todo» o de
              mirar otra fecha. Sin esto, el «Hoy» por defecto sería de
              ida sin vuelta. */}
          {hoy !== desde || hoy !== hasta ? (
            <button
              type="button"
              onClick={() => {
                setDesde(hoy)
                setHasta(hoy)
              }}
              className="cursor-pointer rounded-xl px-2.5 py-2 text-xs font-bold text-primary-700 transition-colors hover:bg-primary-50"
            >
              Hoy
            </button>
          ) : null}
          {desde || hasta ? (
            <button
              type="button"
              onClick={() => {
                setDesde('')
                setHasta('')
              }}
              className="cursor-pointer rounded-xl px-2.5 py-2 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-50"
            >
              Ver todo
            </button>
          ) : null}
        </div>
        <Button variant="ghost" onClick={() => void cargar()} title="Volver a leer la bitácora">
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">Actualizar</span>
        </Button>
      </PortalCabecera>

      {/* FILTROS: el texto barre lo que se ve y el tipo acota el género. */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <Input
            className="pl-10"
            placeholder="Buscar en la bitácora: texto, autor o código…"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            aria-label="Buscar en la bitácora"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo">
          {OPCIONES.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setTipo(o)}
              aria-pressed={tipo === o}
              className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                tipo === o
                  ? 'bg-primary text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {o === 'Todos' ? 'Todo' : ETIQUETA_TIPO[o]}
            </button>
          ))}
        </div>
      </div>

      {cargando ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <SkeletonFilas n={8} />
        </div>
      ) : dias.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <EmptyState title={vacio.title} subtitle={vacio.subtitle} />
        </div>
      ) : (
        <div className="space-y-3">
          {dias.map((d) => (
            <section
              key={d.fecha}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
            >
              {/* El encabezado del día: «Hoy», «Ayer» o la fecha larga. */}
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                <h2 className="text-sm font-extrabold text-slate-800">
                  {tituloDelDia(d.fecha, hoy)}
                </h2>
                <span className="text-[11px] font-semibold tabular-nums text-slate-400">
                  {d.fecha.split('-').reverse().join('/')} · {d.actividades.length}{' '}
                  {d.actividades.length === 1 ? 'registro' : 'registros'}
                </span>
              </header>
              <ul>
                {d.actividades.map((a, i) => (
                  <li
                    key={`${a.cuando}-${i}`}
                    className="flex gap-3 border-t border-slate-100 px-4 py-2.5 first:border-t-0"
                  >
                    <span className="w-11 shrink-0 pt-0.5 text-xs font-bold tabular-nums text-slate-400">
                      {horaDe(a.cuando)}
                    </span>
                    <span
                      className={`h-fit shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${CLASE_TIPO[a.tipo]}`}
                    >
                      {ETIQUETA_TIPO[a.tipo]}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words whitespace-pre-wrap text-sm text-slate-700">
                        {a.texto}
                      </p>
                      {a.quien || a.codigo ? (
                        <p className="mt-0.5 text-xs text-slate-400">
                          {a.quien}
                          {a.quien && a.codigo ? ' · ' : ''}
                          {a.codigo}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
