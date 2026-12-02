import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FolderOpen, GripVertical, Pencil, Plus, Copy, Trash2, X, Check, ChevronDown } from 'lucide-react'
import { useCatalog } from '../../context/CatalogContext'
import { avisar } from '../../lib/aviso'
import { listarModulosAdmin, guardarItem, eliminarItem, subirFotoReferencial, quitarFotoReferencial } from '../../lib/data/catalog'
import { usosEnCierreKpi, claveItemEnCierre, type UsosCierreKpi, type UsoEnCierreKpi } from '../../lib/data/cierres'
import { agruparPorDepartamento, listarResponsables, type ResponsableCatalogo } from '../../lib/data/responsables'
import { etiquetaTipo, ETIQUETAS_TIPO, ETIQUETAS_CONTRA_DATO, pesoItem, redondear3, responsablesDeOpcion, valorPorResponsable, detallePorResponsable, type ContraDatoConciliacion } from '../../lib/scoring'
import { itemsEnOrdenJerarquico, hijosDe } from '../../lib/hierarchy'
import { APIS_DISPONIBLES, apiDisponible } from '../../lib/data/apis'
import type { FiltroColaboradores, Item, Modulo, Opcion, Sucursal, TipoItem } from '../../lib/types'
import { Button, ButtonIcon, Field, Input, Modal, Select, Textarea, Badge, Skeleton, cn } from '../../components/ui'
import { ModalImagen } from '../../components/ModalImagen'
import { EditorDescripcion } from '../../components/EditorDescripcion'
import { aTextoPlano } from '../../lib/markdown'
import { COLOR_BADGE_TIPO_ITEM } from '../../lib/diseno'

const TIPOS = Object.keys(ETIQUETAS_TIPO) as TipoItem[]

/** Muestra un puntaje con hasta 3 decimales, sin ceros sobrantes. */
function fmtPts(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, '')
}

/** Los errores de Supabase/PostgREST llegan como objetos: extrae el mensaje (p. ej. la regla del trigger) para mostrarlo. */
function mensajeError(e: unknown, porDefecto: string): string {
  const m = typeof e === 'object' && e !== null ? (e as { message?: unknown }).message : null
  const msg = typeof m === 'string' ? m.trim() : ''
  return msg && msg !== '[object Object]' ? msg : porDefecto
}

export function ItemsPage() {
  const [params] = useSearchParams()
  const { sucursales } = useCatalog()
  const [modulos, setModulos] = useState<(Modulo & { _items: Item[] })[]>([])
  const [cargando, setCargando] = useState(true)
  const [moduloId, setModuloId] = useState(() => params.get('modulo') ?? '')
  const [modal, setModal] = useState(false)
  const [editando, setEditando] = useState<Item | null>(null)
  /** El botón de guardar vive en el footer fijo del modal; FormItem informa si es válido guardar (peso > 100, rango sin mínimo, API sin campos). */
  const [itemValido, setItemValido] = useState(true)
  /** Al copiar un ítem, el modal trabaja sobre una copia sin id (inserta nuevo) y `origenCopia` guarda el ítem original (para duplicar también sus hijos si es sección). */
  const [esCopia, setEsCopia] = useState(false)
  const [origenCopia, setOrigenCopia] = useState<Item | null>(null)
  const [nuevoPadreId, setNuevoPadreId] = useState<string | null>(null)
  const [aBorrar, setABorrar] = useState<Item | null>(null)
  const [borrando, setBorrando] = useState(false)
  const [error, setError] = useState('')
  const [arrastrando, setArrastrando] = useState<number | null>(null)
  const [sobre, setSobre] = useState<{ idx: number; lado: 'arriba' | 'abajo' } | null>(null)

  const cargar = useCallback(async () => {
    const data = await listarModulosAdmin()
    setModulos(data)
    setCargando(false)
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  useEffect(() => {
    if (!moduloId && modulos.length) setModuloId(modulos[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modulos.length])

  /**
   * QUÉ ÍTEM ALIMENTA UN CÁLCULO AUTOMÁTICO DEL CIERRE DE KPI.
   *
   * La base apunta al ítem por nombre de módulo + texto exacto, así que
   * cambiarle el nombre o el tipo lo deja de encontrar y el cierre sale mal
   * sin que nadie se entere. Se marca en la lista y se avisa al editar
   * (ver `usosEnCierreKpi`); vacío si no hay permiso o si todavía no existe.
   */
  const [usosKpi, setUsosKpi] = useState<UsosCierreKpi>(new Map())
  useEffect(() => {
    void usosEnCierreKpi().then(setUsosKpi)
  }, [])

  const actual = useMemo(() => modulos.find((m) => m.id === moduloId), [modulos, moduloId])

  /** Los indicadores automáticos que apuntan a ESTE ítem del módulo actual. */
  const usosDe = (it: Item): UsoEnCierreKpi[] =>
    usosKpi.get(claveItemEnCierre(actual?.nombre ?? '', it.texto)) ?? []
  const items = useMemo(() => itemsEnOrdenJerarquico(actual?._items ?? []), [actual])
  const secciones = useMemo(() => items.filter((i) => i.tipo === 'CONTENEDOR'), [items])
  const sumaModulo = useMemo(() => items.filter((i) => i.tipo === 'CONTENEDOR' || !i.padre_id).reduce((a, i) => a + pesoItem(i), 0), [items])

  // Valor de los responsables: reparto del peso de cada ítem entre quienes participan.
  const valoresResponsables = useMemo(() => valorPorResponsable(items), [items])
  // Desglose por ítem de cada cargo, para poder abrirlo y ver de dónde salen sus puntos.
  const detalleResponsables = useMemo(() => detallePorResponsable(items), [items])
  const [cargoAbierto, setCargoAbierto] = useState<string | null>(null)
  const totalDistribuible = useMemo(() => items.filter((i) => i.tipo !== 'CONTENEDOR').reduce((a, i) => a + pesoItem(i), 0), [items])
  const asignadoResponsables = valoresResponsables.reduce((a, v) => a + v.posible, 0)

  async function soltarEn(hasta: number) {
    if (arrastrando == null) {
      setArrastrando(null)
      setSobre(null)
      return
    }
    const original = arrastrando
    const movido = items[original]
    // El arrastre reordena dentro de la misma sección/nivel; el cambio de sección se hace con el selector.
    const grupoId = movido.padre_id ?? '__raiz'
    const offset = items.findIndex((i) => (i.padre_id ?? '__raiz') === grupoId)
    const grupoLargo = items.filter((i) => (i.padre_id ?? '__raiz') === grupoId).length
    if (hasta < offset || hasta > offset + grupoLargo) {
      setArrastrando(null)
      setSobre(null)
      return
    }
    const rel = original < hasta ? hasta - 1 : hasta
    if (original === rel) {
      setArrastrando(null)
      setSobre(null)
      return
    }
    const nuevo = [...items]
    const [movidoGlobal] = nuevo.splice(original, 1)
    nuevo.splice(rel, 0, movidoGlobal)
    setArrastrando(null)
    setSobre(null)
    // Re-numera el orden de todo el módulo para que coincida con el nuevo orden de la lista
    await Promise.all(
      nuevo.map((it, idx) =>
        guardarItem({ id: it.id, modulo_id: it.modulo_id, tipo: it.tipo, texto: it.texto, orden: idx, padre_id: it.padre_id ?? null })
      )
    )
    await cargar()
  }

  async function moverASeccion(it: Item, padre: string | null) {
    await guardarItem({
      id: it.id,
      modulo_id: it.modulo_id,
      tipo: it.tipo,
      texto: it.texto,
      orden: it.orden,
      requerido: it.requerido,
      activo: it.activo,
      puntaje: it.puntaje ?? 0,
      padre_id: padre
    })
    await cargar()
  }

  // Copia de un ítem: regenera los ids de opciones (identidad nueva, sin chocar con la config por sucursal del original).
  const nuevasOpciones = (opciones: Item['opciones']) =>
    (opciones ?? []).map((o) => ({ ...o, id: `o${Math.random().toString(36).slice(2, 10)}` }))

  const iniciarCopia = (it: Item) => {
    setEditando({
      ...it,
      id: '',
      texto: `${it.texto} (copia)`,
      opciones: nuevasOpciones(it.opciones),
      responsables: it.responsables ? [...it.responsables] : []
    })
    setOrigenCopia(it)
    setEsCopia(true)
    setNuevoPadreId(null)
    setModal(true)
  }

  // Posición visual (índice de inserción) donde se soltaría el ítem arrastrado
  const insertAt = sobre ? (sobre.lado === 'arriba' ? sobre.idx : sobre.idx + 1) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-56">
          <Field label="Módulo">
            <Select value={moduloId} onChange={(e) => setModuloId(e.target.value)}>
              {modulos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </Select>
          </Field>
        </div>
        <Button onClick={() => { setError(''); setEditando(null); setNuevoPadreId(null); setEsCopia(false); setOrigenCopia(null); setModal(true) }} disabled={!moduloId}>+ Nuevo ítem</Button>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</div>
      ) : null}

      {cargando ? (
        <div className="space-y-2">
          <Skeleton className="h-9 w-full rounded-xl" />
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}
          </div>
        </div>
      ) : !actual ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-slate-500">Selecciona un módulo o crea uno primero.</div>
      ) : !items.length ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-slate-500">Este módulo no tiene ítems.</div>
      ) : (
        <div className={cn('flex flex-col gap-4 lg:flex-row lg:items-start', arrastrando !== null && 'select-none')}>
          {/* Columna izquierda: el panel de los responsables queda pegado (sticky)
              mientras se desplaza la lista de ítems, bajo el header de consola. */}
          {valoresResponsables.length ? (
            <aside className="w-full shrink-0 lg:sticky lg:top-16 lg:max-h-[calc(100vh-5rem)] lg:w-80 lg:overflow-y-auto xl:w-96">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="font-bold text-primary-900">Valor de los responsables</p>
              <p className="mb-3 text-xs text-slate-400">Cada ítem reparte su puntaje entre quienes participan en él (peso ÷ nº de responsables). Así se reconstruye el 100% de los puntos según las responsabilidades de cada uno. Tocá un cargo para ver de qué ítems (y checks) salen sus puntos.</p>
              <div className="space-y-1.5">
                {valoresResponsables.map((v) => {
                  const abierto = cargoAbierto === v.responsable
                  const aportes = detalleResponsables.get(v.responsable) ?? []
                  return (
                    <div key={v.responsable} className="rounded-lg bg-slate-50">
                      <button
                        type="button"
                        onClick={() => setCargoAbierto(abierto ? null : v.responsable)}
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-left"
                        aria-expanded={abierto}
                        title="Ver de qué ítems salen los puntos de este cargo"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', abierto ? '' : '-rotate-90')} />
                          <span className="min-w-0 truncate text-sm font-semibold text-slate-700">{v.responsable}</span>
                        </span>
                        <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                          <span>{v.items} ítem(s)</span>
                          <span className="tabular-nums font-bold text-slate-700">{fmtPts(v.posible)} pts</span>
                          <span className="tabular-nums rounded-full bg-primary-50 px-2 py-0.5 font-bold text-primary-700">
                            {totalDistribuible > 0 ? `${Math.round((v.posible / totalDistribuible) * 10000) / 100}%` : '—'}
                          </span>
                        </div>
                      </button>
                      {abierto ? (
                        <ul className="space-y-1 border-t border-slate-200/70 px-3 py-2">
                          {aportes.map((a) => (
                            <li key={a.item_id} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
                              <span className="min-w-0">
                                {a.seccion ? <span className="text-slate-400">{a.seccion} › </span> : null}
                                <span className="font-medium text-slate-600">{a.texto}</span>
                                {a.checks.length ? (
                                  <span className="block text-[11px] text-slate-400">En checks: {a.checks.join(' · ')}</span>
                                ) : (
                                  <span className="block text-[11px] text-slate-400">Responsable general del ítem</span>
                                )}
                              </span>
                              <span className="shrink-0 tabular-nums font-semibold text-slate-600">{fmtPts(a.aporte)} pts</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  )
                })}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
                <span>
                  En ítems (sin secciones): <strong className="tabular-nums text-slate-700">{fmtPts(totalDistribuible)} pts</strong> · asignados a responsables: <strong className="tabular-nums text-slate-700">{fmtPts(asignadoResponsables)} pts</strong>
                </span>
                {totalDistribuible - asignadoResponsables > 0.001 ? (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700">{fmtPts(totalDistribuible - asignadoResponsables)} pts sin responsable</span>
                ) : (
                  <span className="rounded-full bg-green-50 px-2 py-0.5 font-semibold text-green-700">100% distribuido ✓</span>
                )}
              </div>
            </div>
            </aside>
          ) : null}
          {/* Columna derecha: los ítems del módulo, con su banner de puntos. */}
          <div className="min-w-0 flex-1 space-y-2">
            <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold', sumaModulo > 100 ? 'bg-red-50 text-red-700 ring-1 ring-red-200' : 'bg-slate-50 text-slate-600')}>
              <span>Puntos asignados en el módulo</span>
              <span>{sumaModulo} / 100{sumaModulo > 100 ? ' — supera el máximo' : ''}</span>
            </div>
          {items.map((it, idx) => {
            const esSeccion = it.tipo === 'CONTENEDOR'
            const esHijo = !!it.padre_id
            const nHijos = hijosDe(items, it.id).length
            const usos = usosDe(it)
            return (
              <Fragment key={it.id}>
                {insertAt === idx ? (
                  <div className={cn('flex items-center gap-1.5', esHijo ? 'pl-12' : 'px-1')} aria-hidden="true">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                    <span className="h-0.5 flex-1 animate-pulse rounded-full bg-primary/60" />
                  </div>
                ) : null}
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDragEnter={(e) => {
                    if (arrastrando === null || arrastrando === idx) return
                    const rect = e.currentTarget.getBoundingClientRect()
                    const lado = e.clientY < rect.top + rect.height / 2 ? 'arriba' : 'abajo'
                    setSobre({ idx, lado })
                  }}
                  onDrop={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    const lado = e.clientY < rect.top + rect.height / 2 ? 'arriba' : 'abajo'
                    void soltarEn(lado === 'arriba' ? idx : idx + 1)
                  }}
                  className={cn(
                    'flex flex-wrap items-center gap-3 rounded-xl border p-3 transition-[border-color,background-color,opacity] duration-150',
                    esHijo && !esSeccion && 'ml-10 border-slate-100 bg-slate-50/40',
                    esSeccion && 'border-primary-200 bg-primary-50',
                    !esSeccion && !esHijo && 'border-slate-200 bg-white',
                    arrastrando === idx ? 'border-primary bg-primary-50 opacity-60' : '',
                    sobre?.idx === idx ? 'bg-primary-50/50' : ''
                  )}
                >
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      setArrastrando(idx)
                      setSobre(null)
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', String(idx))
                    }}
                    onDragEnd={() => { setArrastrando(null); setSobre(null) }}
                    className="grid h-10 w-8 shrink-0 cursor-grab touch-none place-items-center rounded-full text-slate-400 transition-colors hover:bg-primary-50 hover:text-primary active:cursor-grabbing"
                    title="Arrastrar para reordenar"
                    aria-label={`Reordenar ítem: ${it.texto}`}
                  >
                    <GripVertical className="h-5 w-5" />
                  </button>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-bold tabular-nums text-slate-600 ring-1 ring-inset ring-slate-200">{idx + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-sm font-medium', esSeccion ? 'font-bold text-primary-900' : 'text-slate-700')}>
                      {esSeccion ? <FolderOpen className="mr-1.5 inline h-4 w-4 text-primary" /> : null}
                      {it.texto}
                    </p>
                    {it.descripcion?.trim() ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{aTextoPlano(it.descripcion)}</p>
                    ) : null}
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <Badge color={tipoColor(it.tipo)}>{etiquetaTipo(it.tipo)}</Badge>
                      {esSeccion && nHijos > 0 ? <Badge color={0}>{nHijos} ítem(s) dentro</Badge> : null}
                      {it.requerido ? <Badge color={0}>Obligatorio</Badge> : null}
                      {it.tipo === 'UNIDAD_CHECKLIST' && it.repetible === false ? <Badge color={0}>Carga única</Badge> : null}
                      {it.doble_check && (it.tipo === 'CHECKLIST' || it.tipo === 'UNIDAD_CHECKLIST') ? <Badge color={3}>Doble check</Badge> : null}
                      {it.precarga === false && it.tipo !== 'LISTA_COLABORADORES' ? <Badge color={4}>Sin precarga</Badge> : null}
                      {it.tipo === 'CHECKLIST' && it.permisos_sucursal ? (
                        <Badge color={1}>{it.permisos_sucursal === 'VENCIDOS' ? 'Permisos · solo vencidos' : 'Permisos de la sucursal'}</Badge>
                      ) : null}
                      {!it.activo ? <Badge color={4}>Inactivo</Badge> : null}
                      {pesoItem(it) > 0 ? <Badge color={2}>{pesoItem(it)} pts</Badge> : <Badge color={4}>Sin puntos</Badge>}
                      {/* LA SEÑAL DE QUE NO SE LE CAMBIE EL NOMBRE NI EL TIPO:
                          la base apunta a este ítem por módulo + texto y la
                          RPC deja de encontrarlo en silencio. */}
                      {usos.length ? (
                        <span
                          title={`Alimenta el cierre de KPI: ${usos.map((u) => u.nombre).join(' · ')}. No cambies su nombre ni su tipo: el cierre lo busca por el nombre del módulo y por su texto exacto.`}
                        >
                          <Badge color={3}>Cierre de KPI</Badge>
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {!esSeccion ? (
                      <Select
                        value={it.padre_id ?? ''}
                        onChange={(e) => void moverASeccion(it, e.target.value || null)}
                        className="w-36 shrink-0"
                        aria-label={`Sección de ${it.texto}`}
                        title="Sección a la que pertenece este ítem"
                      >
                        <option value="">(Sin sección)</option>
                        {secciones.map((s) => <option key={s.id} value={s.id}>{s.texto}</option>)}
                      </Select>
                    ) : null}
                    {esSeccion ? (
                      <button
                        onClick={() => { setEditando(null); setNuevoPadreId(it.id); setEsCopia(false); setOrigenCopia(null); setModal(true) }}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-primary-200 px-3 text-sm font-semibold text-primary hover:bg-primary-50"
                      >
                        <Plus className="h-4 w-4" /> Ítem dentro
                      </button>
                    ) : null}
                    <ButtonIcon variant="primary" onClick={() => { setEditando(it); setNuevoPadreId(null); setEsCopia(false); setOrigenCopia(null); setModal(true) }} title="Editar" aria-label="Editar"><Pencil className="h-5 w-5" /></ButtonIcon>
                    <ButtonIcon variant="neutral" onClick={() => iniciarCopia(it)} title="Copiar ítem" aria-label="Copiar ítem"><Copy className="h-5 w-5" /></ButtonIcon>
                    <ButtonIcon variant="danger" onClick={() => setABorrar(it)} title="Eliminar" aria-label="Eliminar"><Trash2 className="h-5 w-5" /></ButtonIcon>
                  </div>
                </div>
              </Fragment>
            )
          })}
          {insertAt === items.length ? (
            <div className="flex items-center gap-1.5 px-1" aria-hidden="true">
              <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
              <span className="h-0.5 flex-1 animate-pulse rounded-full bg-primary/60" />
            </div>
          ) : null}
          </div>
        </div>
      )}

      <Modal
        open={modal}
        onClose={() => { setModal(false); setNuevoPadreId(null); setEsCopia(false); setOrigenCopia(null); setItemValido(true) }}
        title={esCopia ? (origenCopia?.tipo === 'CONTENEDOR' ? 'Copiar sección' : 'Copiar ítem') : editando ? 'Editar ítem' : nuevoPadreId ? 'Nuevo ítem dentro de la sección' : 'Nuevo ítem'}
        wide
        footer={<Button type="submit" form="form-item" className="w-full" disabled={!itemValido}>Guardar ítem</Button>}
      >
        {/* EL AVISO ANTES DE TOCAR EL NOMBRE O EL TIPO: si este ítem es el
            que alimenta un cálculo automático del cierre, la base lo busca
            por el nombre del módulo y por su texto exacto — un cambio de
            nombre o de tipo lo deja afuera y el punto sale mal sin aviso. */}
        {editando && usosDe(editando).length ? (
          <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3">
            <p className="text-xs font-bold text-amber-900">
              Este ítem alimenta un cálculo automático del cierre de KPI
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-800">
              Lo buscan como <b>{actual?.nombre}</b> + <b>«{editando.texto}»</b> para calcular{' '}
              {usosDe(editando).map((u) => u.nombre).join(', ')}. <b>No le cambies el nombre ni el
              tipo</b>: dejaría de encontrarlo y el punto se sale mal, sin aviso. El resto —peso,
              opciones, descripción, responsables— se puede editar con normalidad.
            </p>
          </div>
        ) : null}
        <FormItem
          moduloId={moduloId}
          modulos={modulos}
          sucursales={sucursales}
          inicial={editando}
          items={items}
          padreIdInicial={nuevoPadreId}
          onValido={setItemValido}
          onGuardar={async (d) => {
            setError('')
            try {
              const destino = modulos.find((m) => m.id === d.modulo_id)
              const mover = d.id != null && d.modulo_id !== moduloId
              if (destino) {
                const maxOrden = destino._items.reduce((a, i) => Math.max(a, i.orden), -1)
                if (!d.id || mover) d = { ...d, orden: maxOrden + 1 }
              }
              const nuevoId = await guardarItem(d)
              // Al copiar una sección, duplica también sus ítems hijos dentro de la nueva sección.
              if (esCopia && origenCopia?.tipo === 'CONTENEDOR' && nuevoId) {
                for (const hijo of hijosDe(items, origenCopia.id)) {
                  await guardarItem({
                    ...hijo,
                    id: '',
                    opciones: nuevasOpciones(hijo.opciones),
                    responsables: hijo.responsables ? [...hijo.responsables] : [],
                    requerido: hijo.requerido,
                    activo: hijo.activo,
                    orden: hijo.orden,
                    modulo_id: d.modulo_id,
                    padre_id: nuevoId
                  })
                }
              }
              setModal(false)
              setNuevoPadreId(null)
              setEsCopia(false)
              setOrigenCopia(null)
              if (mover) setModuloId(d.modulo_id)
              await cargar()
            } catch (e) {
              // El modal sigue abierto para no perder lo cargado; se explica qué falló.
              setError(mensajeError(e, 'No se pudo guardar el ítem.'))
            }
          }}
        />
      </Modal>

      <Modal
        open={!!aBorrar}
        onClose={() => setABorrar(null)}
        title="Eliminar ítem"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setABorrar(null)}>Cancelar</Button>
            <Button
              className="flex-1 bg-red-600 hover:bg-red-700"
              disabled={borrando}
              onClick={async () => {
                if (!aBorrar) return
                setBorrando(true)
                setError('')
                try {
                  const resultado = await eliminarItem(aBorrar.id)
                  setABorrar(null)
                  await cargar()
                  // Con respuestas no se borra: se desactiva, y eso se cuenta
                  // — el usuario tiene que saber que el ítem sigue ahí.
                  if (resultado === 'desactivado') {
                    avisar(
                      'Este ítem ya tiene respuestas en evaluaciones: se desactivó en vez de borrarlo, para no perder lo contestado.',
                      'aviso'
                    )
                  }
                } catch (e) {
                  setError(mensajeError(e, 'No se pudo eliminar el ítem.'))
                  setABorrar(null)
                } finally {
                  setBorrando(false)
                }
              }}
            >
              {borrando ? 'Eliminando…' : 'Eliminar ítem'}
            </Button>
          </div>
        }
      >
        {aBorrar ? (
          <div>
            <p className="text-sm text-slate-600">
              ¿Seguro que deseas eliminar el ítem <strong>{aBorrar.texto}</strong>? Se borrarán también las respuestas asociadas en evaluaciones ya realizadas. Esta acción no se puede deshacer.
            </p>
            {aBorrar.tipo === 'CONTENEDOR' && hijosDe(items, aBorrar.id).length > 0 ? (
              <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                Esta sección contiene <strong>{hijosDe(items, aBorrar.id).length} ítem(s)</strong>. También se eliminarán junto con la sección.
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  )
}

function tipoColor(t: TipoItem): number {
  return COLOR_BADGE_TIPO_ITEM[t]
}

function FormItem({
  moduloId,
  modulos,
  sucursales,
  inicial,
  items,
  padreIdInicial = null,
  onValido,
  onGuardar
}: {
  moduloId: string
  modulos: (Modulo & { _items: Item[] })[]
  sucursales: Sucursal[]
  inicial: Item | null
  items: Item[]
  padreIdInicial?: string | null
  /** Reporta al padre si el ítem puede guardarse (el botón vive en el footer fijo del modal). */
  onValido?: (valido: boolean) => void
  onGuardar: (d: Partial<Item> & { modulo_id: string; tipo: TipoItem; texto: string; sku?: string }) => Promise<void>
}) {
  const [moduloSel, setModuloSel] = useState<string>(inicial?.modulo_id ?? moduloId)
  const [tipo, setTipo] = useState<TipoItem>(inicial?.tipo ?? 'CUMPLE_NO_CUMPLE')
  const [texto, setTexto] = useState(inicial?.texto ?? '')
  /** Descripción auxiliar aparte del enunciado: se muestra debajo del enunciado al evaluar y en el detalle. */
  const [descripcion, setDescripcion] = useState(inicial?.descripcion ?? '')
  const [puntos, setPuntos] = useState<number | ''>(inicial?.puntaje ?? 0)
  const [opciones, setOpciones] = useState<Opcion[]>(
    inicial?.opciones?.length
      ? inicial.opciones.map((o) => {
          // Los checks guardados con un solo responsable pasan a la lista `responsables`.
          const rs = responsablesDeOpcion(o)
          return { ...o, responsable: undefined, responsables: rs.length ? rs : undefined }
        })
      : [{ id: 'o1', etiqueta: '' }, { id: 'o2', etiqueta: '' }]
  )
  const [requerido, setRequerido] = useState(inicial?.requerido ?? false)
  const [activo, setActivo] = useState(inicial?.activo ?? true)
  const [filtroColaboradores, setFiltroColaboradores] = useState<FiltroColaboradores>(inicial?.colaboradores_filtro ?? 'ACTIVOS')
  const [responsables, setResponsables] = useState<string[]>(inicial?.responsables?.length ? inicial.responsables : [])
  const [catalogoResponsables, setCatalogoResponsables] = useState<ResponsableCatalogo[]>([])
  const [cargandoResponsables, setCargandoResponsables] = useState(false)
  const [errorResponsables, setErrorResponsables] = useState('')
  const [padreId, setPadreId] = useState<string | null>(inicial?.padre_id ?? padreIdInicial)
  const [apiId, setApiId] = useState<string>(inicial?.api_id ?? '')
  const [apiCampos, setApiCampos] = useState<string[]>(
    inicial?.api_campos?.length ? (inicial.api_campos ?? []) : []
  )
  const [permitirDuplicados, setPermitirDuplicados] = useState(inicial?.permitir_duplicados ?? false)
  const [repetible, setRepetible] = useState(inicial?.repetible ?? true)
  const [contraDato, setContraDato] = useState<ContraDatoConciliacion>(inicial?.contra_dato ?? 'SOH')
  /** Doble check (sólo CHECKLIST / UNIDAD_CHECKLIST): cada punto se marca «Existe» + «Correcto» y sólo puntúa con las dos. */
  const [dobleCheck, setDobleCheck] = useState(inicial?.doble_check ?? false)
  /**
   * Traer los datos de la última visita al abrir una evaluación nueva
   * (sección → sus registros; hijo → su respuesta en el registro; suelto → su
   * respuesta directa). No aplica al LISTA_COLABORADORES: los trabajadores
   * rotan y la lista vieja no sirve, así que ese tipo siempre guarda `false`.
   */
  const [precargaOk, setPrecargaOk] = useState(inicial?.precarga ?? true)
  const [autoPuntaje, setAutoPuntaje] = useState(false)
  /**
   * Origen de la lista de un CHECKLIST: vacío = la escrita a mano acá abajo;
   * 'TODOS' / 'VENCIDOS' = la que se genera desde los permisos ACTIVOS de cada
   * sucursal al momento de evaluar (ver `item.permisos_sucursal`).
   */
  const [origenPermisos, setOrigenPermisos] = useState<'' | 'TODOS' | 'VENCIDOS'>(inicial?.permisos_sucursal ?? '')

  const esSeccion = tipo === 'CONTENEDOR'
  const conChecklist = tipo === 'CHECKLIST' || tipo === 'LISTA_COLABORADORES' || tipo === 'UNIDAD_CHECKLIST'
  /** El CHECKLIST trae su lista de los permisos de la sucursal: la escrita a mano queda guardada pero no se usa. */
  const conPermisos = tipo === 'CHECKLIST' && !!origenPermisos
  const itemsModulo = modulos.find((m) => m.id === moduloSel)?._items ?? items
  const seccionesDisponibles = itemsModulo.filter((i) => i.tipo === 'CONTENEDOR' && i.id !== inicial?.id)

  // Peso del módulo: solo secciones (ponderadas) e ítems sueltos. Los hijos de una
  // sección no suman al módulo: su peso define el % del grupo (100% interno) y ese
  // % se aplica sobre el puntaje de la sección.
  const otros = itemsModulo
    .filter((i) => i.id !== inicial?.id && (i.tipo === 'CONTENEDOR' || !i.padre_id))
    .reduce((a, i) => a + pesoItem(i), 0)
  const aportaModulo = esSeccion || !padreId ? Number(puntos) || 0 : 0
  const sumaConNuevo = otros + aportaModulo
  const excede = sumaConNuevo > 100

  // Grupo: los ítems de una sección representan el 100% interno del grupo y el %
  // logrado se aplica sobre el puntaje de la sección. El puntaje de la sección no
  // actúa como tope de los ítems del grupo; es la ponderación final del resultado.
  const sumaHijosPropios = esSeccion && inicial ? itemsModulo.filter((i) => i.padre_id === inicial.id).reduce((a, i) => a + pesoItem(i), 0) : 0

  const sumaPuntosOpciones = opciones.reduce((a, o) => a + (o.puntos && o.puntos > 0 ? o.puntos : 0), 0)
  // El chequeo de RANGO sólo mira la lista escrita a mano, y con origen en
  // permisos esa lista no está en pantalla: revisarla sería bloquear el guardado
  // por un campo que el editor ni siquiera muestra.
  const rangoIncompleto = !conPermisos && opciones.some((o) => o.tipo_respuesta === 'RANGO' && o.etiqueta.trim() && typeof o.minimo !== 'number')
  const apiSeleccionada = esSeccion ? apiDisponible(apiId) : undefined
  const apiSinCampos = !!apiSeleccionada && !apiCampos.length

  // Puntaje automático (CHECKLIST y LISTA_COLABORADORES): reparte el peso del
  // ítem en partes iguales entre las opciones con etiqueta, redondeado a 3
  // decimales (mín. 0.001 por opción).
  const nOpcionesConTexto = opciones.filter((o) => o.etiqueta.trim()).length
  useEffect(() => {
    if (!autoPuntaje) return
    const v = Number(puntos) || 0
    setOpciones((prev) =>
      v > 0 && nOpcionesConTexto > 0
        ? prev.map((o) => ({ ...o, puntos: redondear3(v / nOpcionesConTexto) }))
        : prev.map((o) => ({ ...o, puntos: undefined }))
    )
  }, [autoPuntaje, puntos, nOpcionesConTexto])

  // Un solo catálogo con los cargos de TODAS las sucursales (sin repetir cargos):
  // no importa de qué branch venga cada uno. Se carga para todo tipo de ítem
  // excepto las secciones (CONTENEDOR): todos pueden llevar responsables.
  const branchIds = useMemo(() => ['5', ...sucursales.map((s) => s.branch_id ?? '')], [sucursales])

  useEffect(() => {
    if (esSeccion) return
    let activo = true
    setCargandoResponsables(true)
    setErrorResponsables('')
    void listarResponsables(branchIds).then((r) => {
      if (!activo) return
      setCatalogoResponsables(r.responsables)
      setErrorResponsables(r.mensaje ?? '')
      setCargandoResponsables(false)
    })
    return () => { activo = false }
  }, [branchIds, esSeccion])

  // El botón «Guardar ítem» vive en el footer fijo del modal: le informamos
  // al padre si el ítem está en condiciones de guardarse.
  useEffect(() => {
    onValido?.(!(excede || rangoIncompleto || apiSinCampos))
  }, [excede, rangoIncompleto, apiSinCampos, onValido])

  return (
    <form
      id="form-item"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (excede || rangoIncompleto || apiSinCampos) return
        void onGuardar({
          id: inicial?.id,
          modulo_id: moduloSel,
          tipo,
          texto,
          descripcion,
          puntaje: Number(puntos) || 0,
          opciones: esSeccion
            ? []
            : conChecklist
              ? opciones
                  .filter((o) => o.etiqueta.trim())
                  .map((o) => {
                    const rs = o.responsables?.length ? o.responsables : undefined
                    return tipo === 'CHECKLIST'
                      ? { ...o, responsable: undefined, responsables: rs }
                      : {
                          id: o.id,
                          etiqueta: o.etiqueta,
                          responsables: rs,
                          // Los puntos del LISTA_COLABORADORES ponderan dentro de cada
                          // trabajador (ver `proporcionListaColaboradores`); sin esto el
                          // guardado los descartaba y el badge de la evaluación nunca
                          // aparecía.
                          ...(tipo === 'LISTA_COLABORADORES' && o.puntos ? { puntos: o.puntos } : {})
                        }
                  })
              : [],
          colaboradores_filtro: !esSeccion && tipo === 'LISTA_COLABORADORES' ? filtroColaboradores : null,
          responsables: !esSeccion ? responsables.filter((r) => r.trim()) : [],
          requerido: esSeccion ? false : requerido,
          activo,
          padre_id: esSeccion ? null : padreId,
          api_id: esSeccion ? (apiId || null) : null,
          api_campos: esSeccion && apiId ? apiCampos : null,
          permitir_duplicados: esSeccion && apiId ? permitirDuplicados : false,
          repetible: tipo === 'UNIDAD_CHECKLIST' ? repetible : true,
          contra_dato: tipo === 'CONCILIACION' ? contraDato : 'SOH',
          permisos_sucursal: conPermisos ? origenPermisos : null,
          doble_check: (tipo === 'CHECKLIST' || tipo === 'UNIDAD_CHECKLIST') ? dobleCheck : false,
          precarga: tipo === 'LISTA_COLABORADORES' ? false : precargaOk
        })
      }}
    >
      <Field label="Módulo">
        <Select value={moduloSel} onChange={(e) => setModuloSel(e.target.value)}>
          {modulos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
        </Select>
      </Field>
      {inicial && inicial.modulo_id !== moduloSel ? (
        <p className="rounded-xl bg-primary-50 px-3 py-2 text-xs font-medium text-primary-900">
          El ítem se moverá al módulo «{modulos.find((m) => m.id === moduloSel)?.nombre ?? ''}» y se añadirá al final de su lista.
        </p>
      ) : null}
      <Field label="Tipo de ítem">
        <Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoItem)}>
          {TIPOS.map((t) => <option key={t} value={t}>{etiquetaTipo(t)}</option>)}
        </Select>
      </Field>
      <Field label={esSeccion ? 'Nombre de la sección' : 'Pregunta / enunciado'}>
        <Textarea
          rows={esSeccion ? 1 : 2}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          required
          placeholder={esSeccion ? 'Ej. Seguridad e higiene…' : 'Ej. Los pasillos están libres de obstáculos…'}
        />
      </Field>
      <Field
        label="Descripción (opcional)"
        hint="Texto auxiliar aparte del enunciado: contexto, criterio o ayuda para el evaluador. Con los botones agregás negrita o viñetas; las tablas se arman en la grilla de abajo y en esta caja se ven como [Tabla 1] (sin caracteres). Se muestra debajo del enunciado en la evaluación y en el detalle; no reemplaza la pregunta ni aporta puntos."
      >
        <EditorDescripcion
          value={descripcion}
          onChange={setDescripcion}
          rows={4}
          placeholder={'Ej. Se revisa al cerrar el local: sin personas en la zona y con la señalización visible.\n\n- Punto 1\n- Punto 2'}
        />
      </Field>
      {!esSeccion ? (
        <Field label="Sección (opcional)" hint="Si elegís una sección, este ítem se mostrará agrupado dentro de ella en la evaluación.">
          <Select value={padreId ?? ''} onChange={(e) => setPadreId(e.target.value || null)}>
            <option value="">(Sin sección)</option>
            {seccionesDisponibles.map((s) => <option key={s.id} value={s.id}>{s.texto}</option>)}
          </Select>
        </Field>
      ) : null}
      <div className={cn('grid gap-3', tipo === 'CONCILIACION' ? 'sm:grid-cols-2' : '')}>
        <Field
          label={esSeccion ? 'Puntos de la sección (ponderación)' : 'Puntos (ponderación)'}
          hint={esSeccion
            ? 'Peso de la sección en el módulo (ej. 25 pts). Sus ítems suman el 100% del grupo y el % logrado se aplica sobre este peso; secciones + ítems sueltos del módulo no pueden superar 100.'
            : padreId
              ? 'Peso del ítem dentro del grupo. Los ítems del grupo suman el 100% del grupo (ej. 100 pts): el % logrado en sus checks se aplica sobre el puntaje de la sección.'
              : 'Peso del ítem en el módulo. La suma de todos los ítems del módulo no puede superar 100.'}
        >
          <Input
            type="number"
            min={0}
            max={100}
            step={0.001}
            value={puntos}
            onChange={(e) => setPuntos(e.target.value === '' ? '' : Number(e.target.value))}
          />
        </Field>
        {tipo === 'CONCILIACION' ? (
          <Field
            label="Calcular contra"
            hint="Dato del sistema contra el que se autocompleta la teórica al escanear: stock (SOH) o precio de venta (finalBase + finalTax, la base ya descontada más el impuesto). El evaluador solo registra la física."
          >
            <Select value={contraDato} onChange={(e) => setContraDato(e.target.value as ContraDatoConciliacion)}>
              <option value="SOH">{ETIQUETAS_CONTRA_DATO.SOH}</option>
              <option value="FINAL_BASE">{ETIQUETAS_CONTRA_DATO.FINAL_BASE}</option>
            </Select>
          </Field>
        ) : null}
      </div>
      {esSeccion ? (
        <p className="rounded-xl border border-primary-200 bg-primary-50 p-3 text-xs text-slate-600">
          {sumaHijosPropios > 0 ? (
            <>La sección pondera <strong>{Number(puntos) || 0} pts</strong> en el módulo; sus ítems suman <strong>{sumaHijosPropios} pts</strong> (100% del grupo). Si los checks logran 80 de 100, la sección aporta el 80% de {Number(puntos) || 0} pts.</>
          ) : (
            'Las secciones pueden ponderarse (ej. 25 pts): sus ítems suman el 100% del grupo (ej. 100 pts) y el % logrado en los checks se aplica sobre el puntaje de la sección.'
          )}
        </p>
      ) : null}
      {esSeccion ? (
        <>
          <Field
            label="Datos al agregar un registro (API)"
            hint="Al crear cada registro la app escanea o escribe el identificador (placa, documento, SKU), consulta la API elegida y guarda los valores seleccionados. Son informativos: no afectan el puntaje (lo definen los ítems del grupo)."
          >
            <Select
              value={apiId}
              onChange={(e) => {
                const valor = e.target.value
                setApiId(valor)
                const api = valor ? apiDisponible(valor) : undefined
                setApiCampos(api ? api.campos.map((c) => c.id) : [])
              }}
            >
              <option value="">(Sin API)</option>
              {APIS_DISPONIBLES.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
            </Select>
          </Field>
          {apiSeleccionada ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-600">Valores a traer <span className="font-normal text-slate-400">({apiCampos.length}/{apiSeleccionada.campos.length})</span></p>
                <button
                  type="button"
                  onClick={() => setApiCampos(apiCampos.length === apiSeleccionada.campos.length ? [] : apiSeleccionada.campos.map((c) => c.id))}
                  className="text-[11px] font-bold text-primary hover:underline"
                >
                  {apiCampos.length === apiSeleccionada.campos.length ? 'Quitar todos' : 'Seleccionar todos'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {apiSeleccionada.campos.map((c) => {
                  const marcado = apiCampos.includes(c.id)
                  return (
                    <label
                      key={c.id}
                      className={cn(
                        'flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                        marcado ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-white text-slate-500 hover:border-primary-300'
                      )}
                    >
                      <input
                        type="checkbox"
                        className="hidden"
                        checked={marcado}
                        onChange={() =>
                          setApiCampos((prev) => (marcado ? prev.filter((x) => x !== c.id) : [...prev, c.id]))
                        }
                      />
                      {c.etiqueta}
                    </label>
                  )
                })}
              </div>
              {apiSinCampos ? (
                <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
                  Elegí al menos un valor para traer (o quitá la API).
                </p>
              ) : null}
              <label className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                  checked={permitirDuplicados}
                  onChange={(e) => setPermitirDuplicados(e.target.checked)}
                />
                <span>
                  <strong>Permitir valores duplicados</strong>
                  <span className="block font-normal text-slate-500">Permite agregar más de un registro con el mismo identificador en esta sección.</span>
                </span>
              </label>
            </div>
          ) : null}
        </>
      ) : null}
      {excede ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-600">
          Con estos puntos el módulo sumaría {sumaConNuevo}/100. Baja el valor para no superar 100.
        </p>
      ) : null}
      {(tipo === 'CHECKLIST' || tipo === 'UNIDAD_CHECKLIST') ? (
        <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={dobleCheck} onChange={(e) => setDobleCheck(e.target.checked)} />
          <span>
            <strong>Doble check</strong>
            <span className="block text-xs font-normal text-slate-500">
              Cada punto se marca dos veces: «Existe» (el documento o el equipo está en la tienda) y «Correcto» (está vigente / en funcionamiento).
              Sin las dos marcas el punto no puntúa. Convendría activarlo antes de abrir evaluaciones: las respuestas ya guardadas con el check simple no traen la segunda marca.
            </span>
          </span>
        </label>
      ) : null}
      {tipo !== 'LISTA_COLABORADORES' ? (
        <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={precargaOk} onChange={(e) => setPrecargaOk(e.target.checked)} />
          <span>
            <strong>Traer datos de la evaluación pasada</strong>
            <span className="block text-xs font-normal text-slate-500">
              Al abrir una evaluación nueva se copia de la última visita de la misma unidad: los registros de esta sección, la respuesta de este ítem
              dentro de cada registro, o su respuesta directa si está suelto. Nunca se copian fotos (las evidencias son de la otra fecha). Desactivalo si
              el dato cambia en cada visita. No aplica al listado de trabajadores.
            </span>
          </span>
        </label>
      ) : null}
      {tipo === 'CHECKLIST' ? (
        <>
          <Field
            label="Origen de la lista"
            hint="La lista puede escribirse a mano acá abajo o salir de los permisos configurados en cada sucursal (Config → Unidades → sucursal → parámetros). Con permisos, la lista se arma al evaluar con los ACTIVOS de esa tienda y la fecha de ese día: un permiso retirado no aparece, y el evaluador marca cuáles encontró presentes mientras el badge muestra si está vigente o vencido. Un permiso vencido no puntúa aunque esté presente."
          >
            <Select value={origenPermisos} onChange={(e) => setOrigenPermisos(e.target.value as '' | 'TODOS' | 'VENCIDOS')}>
              <option value="">Lista escrita a mano</option>
              <option value="TODOS">Permisos de la sucursal · todos</option>
              <option value="VENCIDOS">Permisos de la sucursal · solo vencidos</option>
            </Select>
          </Field>
          {conPermisos ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              {origenPermisos === 'VENCIDOS'
                ? 'Con «solo vencidos» el evaluador únicamente ve los permisos caídos de esa tienda: el ítem sirve para evidenciar el problema, no para sumar puntos.'
                : 'La lista se genera con los permisos ACTIVOS de cada sucursal: cada uno reparte el peso del ítem a partes iguales y el evaluador sólo confirma la presencia del documento.'}
            </p>
          ) : null}
          {conPermisos ? null : (
            <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={autoPuntaje} onChange={(e) => setAutoPuntaje(e.target.checked)} />
              <span>
                <strong>Puntaje automático</strong>
                <span className="block text-xs font-normal text-slate-500">Reparte el peso del ítem en partes iguales entre las opciones (peso ÷ nº de checks, ej. 6 ÷ 15 = 0.4 por check).</span>
              </span>
            </label>
          )}
          {conPermisos ? null : (
            <Field
              label="Lista de opciones"
              hint="El ítem cumple al marcar todas las opciones. En «Rango de valor» el punto solo cumple si el evaluador ingresa un valor mayor o igual al mínimo aceptable. Los puntos por opción admiten hasta 3 decimales (mínimo 0.001); si asignás puntos a TODAS las opciones, la puntuación del ítem se reparte."
            >
              <EditorOpciones opciones={opciones} onChange={setOpciones} responsables={responsables} conPuntos conRango conFoto puntosBloqueados={autoPuntaje} />
            </Field>
          )}
          {rangoIncompleto ? (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-600">
              Hay opciones de tipo «Rango de valor» sin mínimo aceptable. Definí el mínimo en todas para poder guardar.
            </p>
          ) : null}
          {sumaPuntosOpciones > 0 && !conPermisos ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary-50 px-3 py-2">
              <p className="text-xs font-medium text-primary-900">
                Puntos de las opciones: <strong>{sumaPuntosOpciones} pts</strong> · se reparten sobre el peso del ítem ({Number(puntos) || 0} pts).
              </p>
              <Button type="button" variant="secondary" className="shrink-0" onClick={() => setPuntos(sumaPuntosOpciones)}>
                Usar la suma como peso del ítem
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      {tipo === 'LISTA_COLABORADORES' ? (
        <>
          <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={autoPuntaje} onChange={(e) => setAutoPuntaje(e.target.checked)} />
            <span>
              <strong>Puntaje automático</strong>
              <span className="block text-xs font-normal text-slate-500">Reparte el peso del ítem en partes iguales entre los checks (peso ÷ nº de checks, ej. 6 ÷ 15 = 0.4 por check). Con todos los checks con pesos, cada trabajador aporta la fracción de los suyos.</span>
            </span>
          </label>
          <Field
            label="Checklist de cada trabajador (se aplica a todos los trabajadores de la tienda)"
            hint="Si asignás puntos a TODOS los checks, el ítem puntúa por puntos dentro de cada trabajador (obtenidos sobre los aplicables); si algún check queda sin puntos, el corte vuelve a ser por trabajador completo/incompleto."
          >
            <EditorOpciones opciones={opciones} onChange={setOpciones} responsables={responsables} conPuntos puntosBloqueados={autoPuntaje} />
          </Field>
          <Field label="Trabajadores en cuenta">
            <Select value={filtroColaboradores} onChange={(e) => setFiltroColaboradores(e.target.value as FiltroColaboradores)}>
              <option value="ACTIVOS">Solo activos</option>
              <option value="INACTIVOS">Solo inactivos</option>
              <option value="TODOS">Activos e inactivos</option>
            </Select>
          </Field>
          <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
            {sumaPuntosOpciones > 0 && opciones.length > 0 && opciones.every((o) => o.puntos != null && o.puntos > 0)
              ? 'En la evaluación se cargan los trabajadores de la tienda desde la API de talento humano (aplicando el filtro elegido) y este mismo checklist se marca para cada uno. Con puntos en todos los checks, el ítem promedia dentro de cada trabajador sus puntos obtenidos sobre los aplicables: un check pesado pesa más que uno menor.'
              : 'En la evaluación se cargan los trabajadores de la tienda desde la API de talento humano (aplicando el filtro elegido) y este mismo checklist se marca para cada uno. El ítem se puntúa por trabajador: cada revisado completo vale su parte del puntaje, y los que no se revisaron todavía no cuentan.'}
          </p>
        </>
      ) : null}
      {tipo === 'UNIDAD_CHECKLIST' ? (
        <>
          <Field label="Checklist de cada unidad (se aplica a todas las unidades que se agreguen)">
            <EditorOpciones opciones={opciones} onChange={setOpciones} responsables={responsables} />
          </Field>
          <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={repetible} onChange={(e) => setRepetible(e.target.checked)} />
            <span>
              <strong>Repetible</strong>
              <span className="block text-xs font-normal text-slate-500">Permite cargar el checklist varias veces (una unidad por cada carga). Si lo desactivás, el evaluador solo carga el checklist una vez.</span>
            </span>
          </label>
          <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
            {repetible
              ? 'En la evaluación el evaluador agrega cada unidad (valor alfanumérico) una a una y marca este mismo checklist para cada una. El ítem cumple cuando todas las unidades agregadas tienen su checklist completo.'
              : 'En la evaluación se muestra este checklist una sola vez. El ítem cumple cuando todas las opciones están marcadas.'}
          </p>
        </>
      ) : null}
      {!esSeccion ? (
        <EditorResponsables
          responsables={responsables}
          onChange={setResponsables}
          catalogo={catalogoResponsables}
          cargando={cargandoResponsables}
          error={errorResponsables}
        />
      ) : null}
      {tipo === 'PLANO_XY' ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
          En la evaluación, el evaluador sube la imagen del layout (piso de venta), la amplía y marca sobre ella los puntos que quiere
          revisar. Cada punto lleva un comentario y su veredicto (cumple / no cumple). El puntaje del ítem sale de la proporción de
          puntos que cumplen: si marcó 15 puntos y 11 cumplen, el ítem vale 73.33% de su peso. Los puntos sin veredicto no cuentan.
        </p>
      ) : null}
      {tipo === 'CONCILIACION' ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
          En la evaluación, el evaluador agrega los productos (escaneando o escribiendo el SKU); la teórica se autocompleta contra el dato elegido y él registra la cantidad física.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3">
        {!esSeccion ? (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-5 w-5 accent-primary" checked={requerido} onChange={(e) => setRequerido(e.target.checked)} />
            Ítem obligatorio
          </label>
        ) : null}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="h-5 w-5 accent-primary" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
          Ítem activo (visible en evaluaciones)
        </label>
      </div>
    </form>
  )
}

function EditorOpciones({ opciones, onChange, responsables = [], conPuntos = false, conRango = false, conFoto = false, puntosBloqueados = false }: {
  opciones: Opcion[]
  onChange: (o: Opcion[]) => void
  responsables?: string[]
  conPuntos?: boolean
  conRango?: boolean
  /** Sólo el CHECKLIST: permite adjuntar una foto referencial por punto. */
  conFoto?: boolean
  puntosBloqueados?: boolean
}) {
  const [arrastrando, setArrastrando] = useState<number | null>(null)
  const [sobre, setSobre] = useState<number | null>(null)
  /** Índice de la opción cuya foto se está subiendo (`null` = ninguna). */
  const [subiendoFoto, setSubiendoFoto] = useState<number | null>(null)
  /** La foto referencial abierta en el visor (`null` = cerrado). */
  const [fotoGrande, setFotoGrande] = useState<string | null>(null)

  /**
   * Adjunta (o reemplaza) la foto referencial de un punto. La subida es
   * INMEDIATA y la URL queda en el estado del formulario: se publica recién
   * al «Guardar ítem». La foto anterior se borra del bucket a pérdida —el
   * archivo nuevo ya está—.
   */
  const subirFoto = async (i: number, archivo: File | undefined) => {
    if (!archivo) return
    setSubiendoFoto(i)
    try {
      const url = await subirFotoReferencial(archivo)
      const previa = opciones[i]?.foto
      if (previa) void quitarFotoReferencial(previa).catch(() => undefined)
      onChange(opciones.map((o, idx) => (idx === i ? { ...o, foto: url } : o)))
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo subir la foto referencial.', 'error')
    } finally {
      setSubiendoFoto(null)
    }
  }

  /** Quita la foto: borra el archivo y limpia el campo (se publica al guardar). */
  const quitarFoto = (i: number) => {
    const previa = opciones[i]?.foto
    if (previa) void quitarFotoReferencial(previa).catch(() => undefined)
    onChange(opciones.map((o, idx) => (idx === i ? { ...o, foto: undefined } : o)))
  }

  const cambiar = (i: number, etiqueta: string) => {
    const nuevo = opciones.map((o, idx) => (idx === i ? { ...o, etiqueta } : o))
    onChange(nuevo)
  }
  const cambiarResponsables = (i: number, rs: string[]) => {
    const nuevo = opciones.map((o, idx) => (idx === i ? { ...o, responsable: undefined, responsables: rs.length ? rs : undefined } : o))
    onChange(nuevo)
  }
  const cambiarPuntos = (i: number, valor: string) => {
    const n = Number(valor)
    // Hasta 3 decimales y mínimo 0.001 por opción; el vacío quita los puntos.
    const puntos = valor.trim() !== '' && Number.isFinite(n) && n > 0 ? redondear3(Math.max(0.001, n)) : undefined
    const nuevo = opciones.map((o, idx) => (idx === i ? { ...o, puntos } : o))
    onChange(nuevo)
  }
  const cambiarTipoRespuesta = (i: number, tipo: 'CHECK' | 'RANGO') => {
    const nuevo = opciones.map((o, idx) =>
      idx === i
        ? tipo === 'RANGO'
          ? { ...o, tipo_respuesta: 'RANGO' as const }
          : { ...o, tipo_respuesta: undefined, minimo: undefined, maximo: undefined, unidad: undefined }
        : o
    )
    onChange(nuevo)
  }
  const cambiarMinimo = (i: number, valor: string) => {
    const n = Number(valor)
    const minimo = valor.trim() !== '' && Number.isFinite(n) ? n : undefined
    const nuevo = opciones.map((o, idx) => (idx === i ? { ...o, minimo } : o))
    onChange(nuevo)
  }
  const cambiarMaximo = (i: number, valor: string) => {
    const n = Number(valor)
    const maximo = valor.trim() !== '' && Number.isFinite(n) && n > 0 ? n : undefined
    const nuevo = opciones.map((o, idx) => (idx === i ? { ...o, maximo } : o))
    onChange(nuevo)
  }
  const cambiarUnidad = (i: number, unidad: string) => {
    const nuevo = opciones.map((o, idx) => (idx === i ? { ...o, unidad: unidad.trim() || undefined } : o))
    onChange(nuevo)
  }
  const agregar = () => onChange([...opciones, { id: `o${Date.now()}`, etiqueta: '' }])
  const quitar = (i: number) => onChange(opciones.filter((_, idx) => idx !== i))
  const soltarEn = (j: number) => {
    if (arrastrando == null || arrastrando === j) return
    const nuevo = [...opciones]
    const [movido] = nuevo.splice(arrastrando, 1)
    nuevo.splice(j, 0, movido)
    onChange(nuevo)
    setArrastrando(null)
    setSobre(null)
  }

  return (
    <div className="space-y-2">
      {opciones.map((o, i) => (
        <div
          key={o.id}
          onDragOver={(e) => e.preventDefault()}
          onDragEnter={() => { if (arrastrando !== null && arrastrando !== i) setSobre(i) }}
          onDrop={() => soltarEn(i)}
          className={cn(
            'space-y-2 rounded-xl border border-slate-200 bg-white p-2',
            arrastrando === i ? 'border-primary bg-primary-50/40' : '',
            sobre === i ? 'ring-2 ring-primary ring-offset-1' : ''
          )}
        >
          <div className="flex flex-wrap items-end gap-2">
            <button
              type="button"
              draggable
              onDragStart={(e) => {
                setArrastrando(i)
                setSobre(null)
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', String(i))
              }}
              onDragEnd={() => { setArrastrando(null); setSobre(null) }}
              className="grid h-10 w-10 shrink-0 cursor-grab place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing"
              title="Arrastrar para reordenar"
            >
              <GripVertical className="h-5 w-5" />
            </button>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-bold tabular-nums text-slate-600 ring-1 ring-inset ring-slate-200">{i + 1}</span>
            <Input value={o.etiqueta} onChange={(e) => cambiar(i, e.target.value)} placeholder={`Opción ${i + 1}`} className="min-w-40 flex-1" />
            {/* Foto referencial del punto (sólo CHECKLIST): la pinta la
                evaluación junto al check para que no se confunda. */}
            {conFoto ? (
              <div className="flex shrink-0 items-center gap-1 self-end pb-0.5">
                {o.foto ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (o.foto) setFotoGrande(o.foto)
                    }}
                    title="Ver foto referencial"
                    aria-label={`Ver foto referencial de la opción ${i + 1}`}
                    className="block cursor-zoom-in"
                  >
                    <img src={o.foto} alt="" className="h-8 w-8 rounded-lg border border-slate-200 object-cover" />
                  </button>
                ) : null}
                <label
                  className={cn(
                    'cursor-pointer rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-50',
                    subiendoFoto !== null && 'pointer-events-none opacity-60'
                  )}
                  title={o.foto ? 'Reemplazar la foto referencial' : 'Adjuntar foto referencial (opcional)'}
                >
                  {subiendoFoto === i ? 'Subiendo…' : o.foto ? 'Cambiar foto' : 'Adjuntar foto'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={subiendoFoto !== null}
                    onChange={(e) => {
                      const archivo = e.target.files?.[0]
                      e.target.value = ''
                      void subirFoto(i, archivo)
                    }}
                  />
                </label>
                {o.foto ? (
                  <ButtonIcon
                    type="button"
                    variant="ghost"
                    onClick={() => quitarFoto(i)}
                    title="Quitar foto referencial"
                    aria-label={`Quitar foto de la opción ${i + 1}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </ButtonIcon>
                ) : null}
              </div>
            ) : null}
            {conPuntos ? (
              <label className="flex shrink-0 flex-col gap-1">
                <span className="px-0.5 text-[11px] font-semibold text-slate-500">{puntosBloqueados ? 'Puntos (auto)' : 'Puntos'}</span>
                <Input
                  type="number"
                  min={0.001}
                  step={0.001}
                  value={o.puntos ?? ''}
                  onChange={(e) => cambiarPuntos(i, e.target.value)}
                  disabled={puntosBloqueados}
                  className="w-20 shrink-0 disabled:bg-slate-100 disabled:text-slate-400"
                  style={{ borderColor: 'var(--color-primary-400)' }}
                  title={puntosBloqueados ? 'El puntaje automático reparte el peso del ítem entre las opciones.' : 'Hasta 3 decimales, mínimo 0.001.'}
                  aria-label={`Puntos de la opción ${i + 1}`}
                />
              </label>
            ) : null}
            {responsables.length && !conRango ? (
              <SelectorResponsables opciones={responsables} valor={responsablesDeOpcion(o)} onChange={(rs) => cambiarResponsables(i, rs)} />
            ) : null}
            <ButtonIcon type="button" variant="danger" onClick={() => quitar(i)} title="Eliminar opción" aria-label="Eliminar opción"><Trash2 className="h-5 w-5" /></ButtonIcon>
          </div>
          {conRango ? (
            <div className="flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 px-2.5 py-2">
              <label className="flex shrink-0 flex-col gap-1">
                <span className="px-0.5 text-[11px] font-semibold text-slate-500">Tipo de control</span>
                <Select
                  value={o.tipo_respuesta ?? 'CHECK'}
                  onChange={(e) => cambiarTipoRespuesta(i, e.target.value as 'CHECK' | 'RANGO')}
                  className="w-32 shrink-0"
                  aria-label={`Tipo de respuesta de la opción ${i + 1}`}
                >
                  <option value="CHECK">Check</option>
                  <option value="RANGO">Rango de valor</option>
                </Select>
              </label>
              {responsables.length ? (
                <SelectorResponsables opciones={responsables} valor={responsablesDeOpcion(o)} onChange={(rs) => cambiarResponsables(i, rs)} />
              ) : null}
              {o.tipo_respuesta === 'RANGO' ? (
                <>
                  <label className="flex shrink-0 flex-col gap-1">
                    <span className="px-0.5 text-[11px] font-semibold text-slate-500">Mínimo aceptable</span>
                    <Input
                      type="number"
                      step="any"
                      value={o.minimo ?? ''}
                      onChange={(e) => cambiarMinimo(i, e.target.value)}
                      className="w-32 shrink-0"
                      aria-label={`Mínimo aceptable de la opción ${i + 1}`}
                    />
                  </label>
                  <label className="flex shrink-0 flex-col gap-1">
                    <span className="px-0.5 text-[11px] font-semibold text-slate-500">Máximo (opcional)</span>
                    <Input
                      type="number"
                      step="any"
                      value={o.maximo ?? ''}
                      onChange={(e) => cambiarMaximo(i, e.target.value)}
                      className="w-32 shrink-0"
                      title="Tope derecho de la barra. Si se omite, máximo = 2 × mínimo (mínimo 100)."
                      aria-label={`Máximo de la opción ${i + 1}`}
                    />
                  </label>
                  <label className="flex shrink-0 flex-col gap-1">
                    <span className="px-0.5 text-[11px] font-semibold text-slate-500">Unidad (opcional)</span>
                    <Input
                      value={o.unidad ?? ''}
                      onChange={(e) => cambiarUnidad(i, e.target.value)}
                      className="w-32 shrink-0"
                      aria-label={`Unidad de la opción ${i + 1}`}
                    />
                  </label>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}
      <Button type="button" variant="secondary" onClick={agregar}>+ Agregar opción</Button>
      <ModalImagen src={fotoGrande} alt="Foto referencial del punto" onClose={() => setFotoGrande(null)} />
    </div>
  )
}

/** Selector de responsables de un check: acepta más de uno. */
function SelectorResponsables({ opciones, valor, onChange }: {
  opciones: string[]
  valor: string[]
  onChange: (rs: string[]) => void
}) {
  const restantes = opciones.filter((r) => !valor.includes(r))
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <span className="px-0.5 text-[11px] font-semibold text-slate-500">Responsables del check</span>
      <div className="flex w-56 flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {valor.map((r) => (
          <span key={r} className="inline-flex items-center gap-0.5 rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-bold text-primary-900">
            {r}
            <button type="button" onClick={() => onChange(valor.filter((x) => x !== r))} className="text-primary-400 hover:text-red-500" title={`Quitar ${r}`}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <select
          value=""
          onChange={(e) => { if (e.target.value) onChange([...valor, e.target.value]) }}
          className="min-w-24 flex-1 cursor-pointer rounded-md border-0 bg-transparent py-0.5 text-xs text-slate-500 hover:text-primary-700 focus:outline-none focus:ring-2 focus:ring-primary/20"
          aria-label="Agregar responsable al check"
        >
          <option value="">{restantes.length ? '+ Agregar' : 'Todos asignados'}</option>
          {restantes.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
    </div>
  )
}

function EditorResponsables({ responsables, onChange, catalogo, cargando, error }: {
  responsables: string[]
  onChange: (r: string[]) => void
  catalogo: ResponsableCatalogo[]
  cargando: boolean
  error: string
}) {
  const [texto, setTexto] = useState('')
  const [abierto, setAbierto] = useState(false)

  const normalizar = useCallback((s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), [])

  /** Cargos únicos de todas las sucursales con su departamento, filtrados mientras se escribe. */
  const sugerencias = useMemo(() => {
    const busqueda = normalizar(texto.trim())
    const vistos = new Set<string>()
    const lista: { cargo: string; departamento: string }[] = []
    for (const g of agruparPorDepartamento(catalogo)) {
      for (const c of g.cargos) {
        if (vistos.has(c)) continue
        vistos.add(c)
        if (!busqueda || normalizar(c).includes(busqueda) || normalizar(g.departamento).includes(busqueda)) {
          lista.push({ cargo: c, departamento: g.departamento })
        }
      }
    }
    return lista
  }, [catalogo, texto, normalizar])

  const agregar = (r: string) => {
    if (!r.trim() || responsables.includes(r)) return
    onChange([...responsables, r])
    setTexto('')
    setAbierto(true)
  }

  return (
    <Field label="Responsables" hint="Cargos y departamentos de todas las sucursales, sin repetidos. El peso del ítem se reparte en partes iguales entre los responsables; en ítems con opciones podrás asignarlos también punto por punto.">
      <div className="space-y-2">
        {error ? <p className="text-xs font-medium text-amber-700">{error}</p> : null}
        {responsables.length ? (
          <div className="flex flex-wrap gap-2">
            {responsables.map((r) => (
              <span key={r} className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2.5 py-1 text-xs font-bold text-primary-900">
                {r}
                <button type="button" onClick={() => onChange(responsables.filter((x) => x !== r))} className="text-primary-400 hover:text-red-500" title="Quitar responsable">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400">Sin responsables configurados. Los puntos quedarán sin responsable y no se acumularán incumplimientos.</p>
        )}
        <div className="relative">
          <Input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onFocus={() => setAbierto(true)}
            onBlur={() => setTimeout(() => setAbierto(false), 120)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (sugerencias.length) agregar(sugerencias[0].cargo)
              } else if (e.key === 'Escape') {
                setTexto('')
                setAbierto(false)
              }
            }}
            placeholder={cargando ? 'Consultando catálogo…' : 'Escribe para buscar un cargo…'}
            disabled={cargando}
            aria-expanded={abierto}
            aria-label="Buscar cargo o departamento"
          />
          {abierto && !cargando ? (
            sugerencias.length ? (
              <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                {sugerencias.map((s) => {
                  const activo = responsables.includes(s.cargo)
                  return (
                    <button
                      key={s.cargo}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => agregar(s.cargo)}
                      aria-pressed={activo}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors',
                        activo ? 'bg-primary-50 text-primary-700' : 'text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{s.cargo}{activo ? ' · ya asignado' : ''}</span>
                        <span className="block truncate text-[11px] font-normal text-slate-400">{s.departamento}</span>
                      </span>
                      {activo ? <Check className="h-4 w-4 shrink-0 text-primary-600" /> : null}
                    </button>
                  )
                })}
              </div>
            ) : catalogo.length ? (
              <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-400 shadow-lg">
                Ningún cargo coincide con “{texto}”.
              </div>
            ) : (
              <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-400 shadow-lg">
                No se encontraron cargos ni departamentos en las sucursales configuradas.
              </div>
            )
          ) : null}
        </div>
      </div>
    </Field>
  )
}