/**
 * PROYECTOS — la pestaña «Proyectos» de Métricas Dev.
 *
 * Presentación pura: recibe los proyectos (con sus hitos y avance ya
 * calculados) y los casos del tablero, avisa por callback cada acción y
 * guarda en la capa de datos (`devproyectos.ts`) desde Helpdesk.tsx —
 * el mismo contrato que los paneles de Compras en Cierres.
 *
 * El avance NUNCA se teclea: sale de `avanceDe(hitos)`. El checklist se
 * toca desde el DETALLE del proyecto (agregar, marcar, quitar); el modal
 * sólo carga los datos básicos.
 */
import { useState } from 'react'
import { Check, ChevronLeft, FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react'
import { cn } from '../../components/ui'
import {
  ESTADOS_PROYECTO,
  PRIORIDADES_PROYECTO,
  type DatosProyecto,
  type EstadoProyecto,
  type PrioridadProyecto,
  type Proyecto
} from '../../lib/data/devproyectos'
import type { TicketHelpdesk } from '../../lib/data/helpdesk'

/** `2026-12-04` → `04/12/2026`; vacío → «—». */
function fechaCorta(iso: string | null): string {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  if (!a || !m || !d) return '—'
  return `${d}/${m}/${a}`
}

const COLOR_ESTADO: Record<EstadoProyecto, string> = {
  Planificado: 'bg-slate-100 text-slate-700',
  'En Curso': 'bg-blue-100 text-blue-700',
  Pausado: 'bg-amber-100 text-amber-700',
  Terminado: 'bg-emerald-100 text-emerald-700'
}

const COLOR_PRIORIDAD: Record<PrioridadProyecto, string> = {
  Baja: 'bg-slate-100 text-slate-600',
  Media: 'bg-sky-100 text-sky-700',
  Alta: 'bg-orange-100 text-orange-700',
  'Crítica': 'bg-red-100 text-red-700'
}

/** La barra de avance + su % (o «—» si el proyecto no tiene hitos). */
function BarraAvance({ avance }: { avance: number | null }) {
  if (avance === null) {
    return <span className="text-xs font-semibold text-slate-400">Sin hitos</span>
  }
  return (
    <div className="flex items-center gap-2 min-w-[110px]">
      <div className="h-1.5 flex-1 rounded-full bg-slate-100">
        <div
          className={cn('h-full rounded-full', avance >= 100 ? 'bg-emerald-500' : 'bg-primary')}
          style={{ width: `${Math.min(100, avance)}%` }}
        />
      </div>
      <span className="text-xs font-bold tabular-nums text-slate-700 w-10 text-right">{avance}%</span>
    </div>
  )
}

const CAMPO =
  'w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-primary'

const ETIQUETA = 'block text-xs font-bold text-slate-700 mb-1'

export interface ProyectosProps {
  proyectos: Proyecto[]
  /** Los casos del tablero (para listar los vinculados en el detalle). */
  casos: TicketHelpdesk[]
  responsables: { id: string; nombre: string }[]
  /** El detalle necesita reaccionar a un clic en un caso vinculado. */
  onVerCaso: (codigo: string) => void
  onCrear: (datos: DatosProyecto) => Promise<string>
  onEditar: (codigo: string, datos: Omit<DatosProyecto, 'hitos'>) => Promise<void>
  onBorrar: (codigo: string) => Promise<void>
  onAgregarHito: (proyecto: string, nombre: string, orden: number) => Promise<void>
  onAlternarHito: (id: string, listo: boolean) => Promise<void>
  onBorrarHito: (id: string) => Promise<void>
  /** El mismo toast que usa la pantalla. */
  avisar: (mensaje: string) => void
}

/** El estado inicial del formulario (crear o editar). */
function formVacio(proyecto?: Proyecto): DatosProyecto & { hitos: string[] } {
  return {
    nombre: proyecto?.nombre ?? '',
    descripcion: proyecto?.descripcion ?? '',
    estado: proyecto?.estado ?? 'Planificado',
    prioridad: proyecto?.prioridad ?? 'Media',
    responsableUsuario: proyecto?.responsableUsuario ?? null,
    responsableNombre: proyecto?.responsableNombre ?? '',
    fechaInicio: proyecto?.fechaInicio ?? null,
    fechaFin: proyecto?.fechaFin ?? null,
    hitos: []
  }
}

export function Proyectos({
  proyectos,
  casos,
  responsables,
  onVerCaso,
  onCrear,
  onEditar,
  onBorrar,
  onAgregarHito,
  onAlternarHito,
  onBorrarHito,
  avisar
}: ProyectosProps) {
  /** El proyecto abierto a pantalla completa (su detalle). */
  const [abierto, setAbierto] = useState<string | null>(null)
  /** El modal: null = cerrado. */
  const [modal, setModal] = useState<{ modo: 'crear' | 'editar'; codigo?: string } | null>(null)
  const [form, setForm] = useState(formVacio())
  const /** El botón de borrar en «dos toques»: código que espera confirmación. */
  [confirmarBorrar, setConfirmarBorrar] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  /** Texto del nuevo hito (detalle). */
  const [nuevoHito, setNuevoHito] = useState('')

  const enDetalle = proyectos.find((p) => p.codigo === abierto) ?? null

  const abrirModal = (modo: 'crear' | 'editar', codigo?: string) => {
    const p = codigo ? proyectos.find((x) => x.codigo === codigo) : undefined
    setForm(formVacio(p))
    setModal({ modo, codigo })
  }

  const guardar = async () => {
    if (!form.nombre.trim()) {
      avisar('El proyecto necesita un nombre.')
      return
    }
    setGuardando(true)
    try {
      const datos: Omit<DatosProyecto, 'hitos'> = {
        nombre: form.nombre.trim(),
        descripcion: form.descripcion.trim(),
        estado: form.estado,
        prioridad: form.prioridad,
        responsableUsuario: form.responsableUsuario,
        responsableNombre: form.responsableNombre,
        fechaInicio: form.fechaInicio,
        fechaFin: form.fechaFin
      }
      if (modal?.modo === 'editar' && modal.codigo) {
        await onEditar(modal.codigo, datos)
        avisar(`Proyecto ${modal.codigo} actualizado.`)
      } else {
        const codigo = await onCrear({ ...datos, hitos: form.hitos })
        avisar(`Proyecto ${codigo} creado.`)
        setAbierto(codigo) // de una vez, al detalle: ahí se cargan los hitos
      }
      setModal(null)
    } catch (err) {
      avisar(err instanceof Error ? err.message : 'No se pudo guardar el proyecto.')
    } finally {
      setGuardando(false)
    }
  }

  const borrar = async () => {
    if (!confirmarBorrar) return
    const codigo = confirmarBorrar
    setConfirmarBorrar(null)
    try {
      await onBorrar(codigo)
      if (abierto === codigo) setAbierto(null)
      avisar(`Proyecto ${codigo} borrado (sus casos siguen en el tablero).`)
    } catch (err) {
      avisar(err instanceof Error ? err.message : 'No se pudo borrar el proyecto.')
    }
  }

  /* ---------------- DETALLE ------------------------------------------- */
  if (enDetalle) {
    const vinculados = casos.filter((c) => c.proyectoId === enDetalle.codigo)
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setAbierto(null)
              setConfirmarBorrar(null)
            }}
            className="inline-flex items-center gap-1 text-xs font-bold text-primary-700 hover:text-primary-900"
          >
            <ChevronLeft className="h-4 w-4" /> Volver a Proyectos
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => abrirModal('editar', enDetalle.codigo)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5" /> Editar
            </button>
            {confirmarBorrar === enDetalle.codigo ? (
              <button
                type="button"
                onClick={() => void borrar()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" /> Confirmar borrado
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmarBorrar(enDetalle.codigo)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Borrar
              </button>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {enDetalle.codigo}
              </p>
              <h2 className="text-lg font-black text-slate-900">{enDetalle.nombre}</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-bold', COLOR_ESTADO[enDetalle.estado])}>
                {enDetalle.estado}
              </span>
              <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-bold', COLOR_PRIORIDAD[enDetalle.prioridad])}>
                {enDetalle.prioridad}
              </span>
            </div>
          </div>
          {enDetalle.descripcion ? (
            <p className="mt-2 text-sm text-slate-600 whitespace-pre-wrap">{enDetalle.descripcion}</p>
          ) : null}
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <p className="font-bold text-slate-400 uppercase text-[10px]">Avance</p>
              <div className="mt-1">
                <BarraAvance avance={enDetalle.avance} />
              </div>
            </div>
            <div>
              <p className="font-bold text-slate-400 uppercase text-[10px]">Responsable</p>
              <p className="mt-1 font-semibold text-slate-700">{enDetalle.responsableNombre || '—'}</p>
            </div>
            <div>
              <p className="font-bold text-slate-400 uppercase text-[10px]">Inicio</p>
              <p className="mt-1 font-semibold text-slate-700">{fechaCorta(enDetalle.fechaInicio)}</p>
            </div>
            <div>
              <p className="font-bold text-slate-400 uppercase text-[10px]">Fin</p>
              <p className="mt-1 font-semibold text-slate-700">{fechaCorta(enDetalle.fechaFin)}</p>
            </div>
          </div>
        </div>

        {/* CHECKLIST: el avance sale de acá. */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Hitos · {enDetalle.hitosListos} de {enDetalle.hitos.length} listos
            </h3>
            <span className="text-xs font-bold tabular-nums text-slate-700">
              {enDetalle.avance === null ? 'sin avance' : `${enDetalle.avance} %`}
            </span>
          </div>
          <ul className="mt-3 space-y-1.5">
            {enDetalle.hitos.map((h) => (
              <li
                key={h.id}
                className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
              >
                <button
                  type="button"
                  onClick={() => void onAlternarHito(h.id, !h.listo)}
                  aria-label={h.listo ? `Marcar «${h.nombre}» como pendiente` : `Marcar «${h.nombre}» como listo`}
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors',
                    h.listo
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : 'border-slate-300 bg-white text-transparent hover:border-slate-400'
                  )}
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <span
                  className={cn(
                    'flex-1 text-sm',
                    h.listo ? 'text-slate-400 line-through' : 'font-semibold text-slate-700'
                  )}
                >
                  {h.nombre}
                </span>
                <button
                  type="button"
                  onClick={() => void onBorrarHito(h.id)}
                  aria-label={`Quitar hito «${h.nombre}»`}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
            {enDetalle.hitos.length === 0 ? (
              <li className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-xs text-slate-500">
                Sin hitos todavía: cargá el plan del proyecto y el avance se calcula solo.
              </li>
            ) : null}
          </ul>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const nombre = nuevoHito.trim()
              if (!nombre) return
              void onAgregarHito(enDetalle.codigo, nombre, enDetalle.hitos.length)
                .then(() => setNuevoHito(''))
                .catch((err) =>
                  avisar(err instanceof Error ? err.message : 'No se pudo agregar el hito.')
                )
            }}
          >
            <input
              value={nuevoHito}
              onChange={(e) => setNuevoHito(e.target.value)}
              placeholder="Nuevo hito…"
              aria-label="Nombre del nuevo hito"
              className={CAMPO}
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-white hover:bg-primary-700"
            >
              <Plus className="h-4 w-4" /> Agregar
            </button>
          </form>
        </div>

        {/* CASOS VINCULADOS */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Solicitudes del proyecto · {vinculados.length}
          </h3>
          {vinculados.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-xs text-slate-500">
              Ninguna solicitud vinculada todavía — se elige al crear el caso.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {vinculados.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onVerCaso(c.id)}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-50"
                  >
                    <span className="text-xs font-black tabular-nums text-primary-700">{c.id}</span>
                    <span className="flex-1 truncate text-sm font-semibold text-slate-700">{c.title}</span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-bold',
                        c.status === 'Resuelto' || c.status === 'Cerrado'
                          ? 'bg-emerald-100 text-emerald-700'
                          : c.status === 'En Progreso'
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-amber-100 text-amber-700'
                      )}
                    >
                      {c.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {modal ? renderModal() : null}
      </div>
    )
  }

  /* ---------------- LISTA --------------------------------------------- */
  function renderModal() {
    if (!modal) return null
    const esEditar = modal.modo === 'editar'
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="border-b border-slate-200 px-6 py-4">
            <h3 className="font-bold text-primary-900">
              {esEditar ? `Editar ${modal.codigo}` : 'Nuevo proyecto'}
            </h3>
            <p className="text-[11px] text-slate-500">
              Los hitos se cargan en el detalle; el avance se calcula solo.
            </p>
          </div>
          <form
            className="max-h-[70vh] space-y-3.5 overflow-y-auto p-6"
            onSubmit={(e) => {
              e.preventDefault()
              void guardar()
            }}
          >
            <div>
              <label className={ETIQUETA}>Nombre *</label>
              <input
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className={CAMPO}
                autoFocus
              />
            </div>
            <div>
              <label className={ETIQUETA}>Descripción</label>
              <textarea
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                rows={3}
                className={CAMPO}
              />
            </div>
            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className={ETIQUETA}>Estado</label>
                <select
                  value={form.estado}
                  onChange={(e) => setForm({ ...form, estado: e.target.value as EstadoProyecto })}
                  className={CAMPO}
                >
                  {ESTADOS_PROYECTO.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={ETIQUETA}>Prioridad</label>
                <select
                  value={form.prioridad}
                  onChange={(e) => setForm({ ...form, prioridad: e.target.value as PrioridadProyecto })}
                  className={CAMPO}
                >
                  {PRIORIDADES_PROYECTO.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className={ETIQUETA}>Responsable</label>
              <select
                value={form.responsableUsuario ?? ''}
                onChange={(e) => {
                  const r = responsables.find((x) => x.id === e.target.value)
                  setForm({ ...form, responsableUsuario: r?.id ?? null, responsableNombre: r?.nombre ?? '' })
                }}
                className={CAMPO}
              >
                <option value="">Sin responsable</option>
                {responsables.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className={ETIQUETA}>Fecha de inicio</label>
                <input
                  type="date"
                  value={form.fechaInicio ?? ''}
                  onChange={(e) => setForm({ ...form, fechaInicio: e.target.value || null })}
                  className={CAMPO}
                />
              </div>
              <div>
                <label className={ETIQUETA}>Fecha de fin</label>
                <input
                  type="date"
                  value={form.fechaFin ?? ''}
                  onChange={(e) => setForm({ ...form, fechaFin: e.target.value || null })}
                  className={CAMPO}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary-700 disabled:opacity-60"
              >
                {guardando ? 'Guardando…' : esEditar ? 'Guardar cambios' : 'Crear proyecto'}
              </button>
            </div>
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-800">
            Proyectos <span className="font-normal text-slate-400">· {proyectos.length}</span>
          </h2>
          <p className="text-xs text-slate-500">
            El avance se calcula de los hitos de cada proyecto.
          </p>
        </div>
        <button
          type="button"
          onClick={() => abrirModal('crear')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-primary-700"
        >
          <Plus className="h-4 w-4" /> Nuevo proyecto
        </button>
      </div>

      {proyectos.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <FolderKanban className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-600">Sin proyectos todavía</p>
          <p className="text-xs text-slate-500">Creá el primero con «Nuevo proyecto» y cargá sus hitos.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Proyecto</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Prioridad</th>
                <th className="px-4 py-3">Avance</th>
                <th className="px-4 py-3">Responsable</th>
                <th className="px-4 py-3">Fin</th>
                <th className="px-4 py-3 text-right">—</th>
              </tr>
            </thead>
            <tbody>
              {proyectos.map((p) => (
                <tr key={p.codigo} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3 text-xs font-black tabular-nums text-primary-700">{p.codigo}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setAbierto(p.codigo)}
                      className="text-left font-semibold text-slate-800 hover:text-primary-700"
                    >
                      {p.nombre}
                    </button>
                    {p.descripcion ? (
                      <p className="max-w-[280px] truncate text-xs text-slate-500">{p.descripcion}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-bold', COLOR_ESTADO[p.estado])}>
                      {p.estado}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-bold', COLOR_PRIORIDAD[p.prioridad])}>
                      {p.prioridad}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <BarraAvance avance={p.avance} />
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-600">
                    {p.responsableNombre || '—'}
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-500">{fechaCorta(p.fechaFin)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => abrirModal('editar', p.codigo)}
                        aria-label={`Editar proyecto ${p.codigo}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      {confirmarBorrar === p.codigo ? (
                        <button
                          type="button"
                          onClick={() => void borrar()}
                          className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-red-700"
                        >
                          Confirmar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmarBorrar(p.codigo)}
                          aria-label={`Borrar proyecto ${p.codigo}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal ? renderModal() : null}
    </div>
  )
}
