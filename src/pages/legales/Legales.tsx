import { useCallback, useEffect, useRef, useState } from 'react'
import { FolderOpen, Download, Pencil, Plus, Search, Scale, Trash2, ChevronDown } from 'lucide-react'
import {
  ESTADOS_CASO_LEGAL,
  TIPOS_CASO_LEGAL,
  agregarNotaLegales,
  borrarArchivoLegales,
  borrarCasoLegales,
  buscarTrabajadoresLegales,
  errorDeArchivo,
  errorDeCaso,
  filtrarCasos,
  formatoTamano,
  guardarCasoLegales,
  hoyIso,
  listarArchivosLegales,
  listarCasosLegales,
  listarNotasLegales,
  datosParaEditar,
  diasEntre,
  subirArchivoLegales,
  urlDeArchivoLegales,
  type ArchivoLegales,
  type CasoLegal,
  type CasoLegalDatos,
  type EstadoCasoLegal,
  type NotaLegales,
  type TipoCasoLegal,
  type TrabajadorOpcion
} from '../../lib/data/legales'
import { avisar } from '../../lib/aviso'
import { useAuth } from '../../context/AuthContext'
import { formatearFechaHora } from '../../lib/tiempo'
import {
  Badge,
  Button,
  ButtonIcon,
  Confirmar,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
  SkeletonFilas,
  Textarea,
  cn
} from '../../components/ui'
import { PortalCabecera } from '../../components/PortalCabecera'

/**
 * LEGALES: EL CONTROL DE LOS CASOS LEGALES DE LA EMPRESA
 * -------------------------------------------------------
 * Listado con sus contadores, filtros por estado y por trabajador, y el alta
 * y la edición de cada caso en un solo formulario.
 *
 * Los MISMOS tres lugares de siempre cierran la puerta: el enlace del menú y
 * la ruta (`RequireRol` con Líder y Gerente de Talento Humano) y la RLS
 * (`puede_legales()`), con el veto por persona de la vista `legales` que el
 * Líder define desde Usuarios.
 *
 * Lo que la base no permite —cerrar sin resultado, una audiencia anterior al
 * inicio— lo valida `errorDeCaso` ANTES de mandar, para que el error llegue
 * escrito en vez del literal de Postgres.
 */

const COLOR_ESTADO: Record<EstadoCasoLegal, number> = {
  // La paleta del `Badge`: 1 azul, 3 ámbar, 2 verde (ver `COLORES_BADGE`).
  Abierto: 1,
  'En trámite': 3,
  Cerrado: 2
}

/** El MISMO matiz, pero como clases: el `Badge` recibe un NÚMERO de
 *  `COLORES_BADGE` y el `<select>` de la fila necesita borde, fondo y
 *  tinta (van por la escala, que `.dark` reescribe). */
const CLASE_ESTADO: Record<EstadoCasoLegal, string> = {
  Abierto: 'border-sky-200 bg-sky-50 text-sky-700',
  'En trámite': 'border-amber-200 bg-amber-50 text-amber-700',
  Cerrado: 'border-green-200 bg-green-50 text-green-700'
}

/** 'YYYY-MM-DD' → '05/12/2026' (sin zona: es una fecha, no un instante). */
function fechaCorta(iso: string | null): string {
  if (!iso) return '—'
  const [anio, mes, dia] = iso.split('-')
  if (!anio || !mes || !dia) return '—'
  return `${dia}/${mes}/${anio}`
}

/** El matiz del "próximo paso": vencido en rojo, esta semana en ámbar. */
function claseAudiencia(c: CasoLegal, hoy: string): string {
  if (!c.proximaAudiencia || c.estado === 'Cerrado') return 'text-slate-700'
  if (c.proximaAudiencia < hoy) return 'font-semibold text-red-600'
  if (diasEntre(hoy, c.proximaAudiencia) <= 7) return 'font-semibold text-amber-700'
  return 'text-slate-700'
}

export function LegalesPage() {
  const [casos, setCasos] = useState<CasoLegal[]>([])
  const [cargando, setCargando] = useState(true)
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoCasoLegal | 'Todos'>('Todos')
  const [texto, setTexto] = useState('')
  const [modal, setModal] = useState(false)
  const [editando, setEditando] = useState<CasoLegal | null>(null)
  const [expediente, setExpediente] = useState<CasoLegal | null>(null)
  const [aBorrarCaso, setABorrarCaso] = useState<CasoLegal | null>(null)
  const hoy = hoyIso()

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

  const guardar = async (datos: CasoLegalDatos) => {
    try {
      await guardarCasoLegales(datos)
      avisar(datos.codigo ? 'Caso actualizado.' : 'Caso registrado.')
      setModal(false)
      await cargar()
    } catch (e) {
      // El modal se queda abierto: si la base rechazó algo, lo escrito sigue
      // ahí para corregirlo.
      avisar(e instanceof Error ? e.message : 'No se pudo guardar el caso.', 'error')
    }
  }

  const abrir = (caso: CasoLegal | null) => {
    setEditando(caso)
    setModal(true)
  }

  /**
   * ELIMINA el caso para siempre: su bitácora cae en cascada y sus
   * documentos se sacan a mano desde Storage (ver `borrarCasoLegales`).
   * Van DOS toques —el botón de la fila y el diálogo— para no borrar por
   * accidente, como en Helpdesk.
   *
   * El diálogo se cierra ANTES de mandar: si la base rechaza, el aviso lo
   * dice y el caso sigue en la lista (no se filtra nada hasta que el
   * DELETE volvió con filas).
   */
  const borrarCaso = async () => {
    const caso = aBorrarCaso
    if (!caso) return
    setABorrarCaso(null)
    try {
      await borrarCasoLegales(caso.codigo)
      setCasos((prev) => prev.filter((c) => c.codigo !== caso.codigo))
      // El expediente y la ficha apuntan a una fila que ya no existe:
      // si estaban sobre ÉSTE caso, se cierran.
      setExpediente((e) => (e?.codigo === caso.codigo ? null : e))
      setEditando((e) => (e?.codigo === caso.codigo ? null : e))
      avisar(`Caso ${caso.codigo} eliminado.`)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo eliminar el caso.', 'error')
    }
  }

  /**
   * EL ESTADO, DIRECTO DE LA FILA: el selector cambia el caso sin abrir
   * la ficha, por el MISMO camino que «Editar» (`datosParaEditar` →
   * `guardarCasoLegales`), así que corre la misma validación que la base
   * — no se abre una segunda puerta de escritura.
   *
   * La única que no se puede hacer así es CERRAR: el check
   * `legales_cerrado_con_resultado` exige el `resultado`, así que si no
   * está escrito se abre la ficha para contarlo. Nunca se cierra a medias.
   */
  const cambiarEstado = async (caso: CasoLegal, estado: EstadoCasoLegal) => {
    if (estado === caso.estado) return
    if (estado === 'Cerrado' && !caso.resultado?.trim()) {
      avisar('Para cerrar el caso, contá cómo terminó en su ficha.', 'error')
      abrir(caso)
      return
    }
    try {
      await guardarCasoLegales(datosParaEditar(caso, { estado }))
      // Sólo si el UPDATE volvió: el selector es CONTROLADO, así que si
      // la base rechazó, la fila sigue pintando el estado anterior.
      setCasos((prev) => prev.map((c) => (c.codigo === caso.codigo ? { ...c, estado } : c)))
      avisar(`Caso ${caso.codigo}: ${estado}.`)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo cambiar el estado.', 'error')
    }
  }

  const visibles = filtrarCasos(casos, { estado: estadoFiltro, texto })

  return (
    <div className="space-y-4">
      {/* LOS TRES CONTROLES DE LA VISTA VIVEN EN LA BARRA: el buscador y
          el filtro de estado, que antes ocupaban dos renglones acá abajo,
          más el botón de alta. `acciones-vista` es flex-wrap, así que en
          pantallas angostas se acomoda en varias líneas en vez de
          desbordar.

          Los CONTADORES ya no están en esta pantalla: los pinta el
          dashboard (`/legales/dashboard`), con sus gráficos encima. */}
      <PortalCabecera>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            className="w-52 pl-8"
            placeholder="Buscar caso…"
            title="Busca por trabajador, cédula, código o tipo"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            aria-label="Buscar caso"
          />
        </div>
        <Select
          value={estadoFiltro}
          onChange={(e) => setEstadoFiltro(e.target.value as EstadoCasoLegal | 'Todos')}
          aria-label="Filtrar por estado"
          className="w-40"
        >
          <option value="Todos">Todos los estados</option>
          {ESTADOS_CASO_LEGAL.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </Select>
        <Button onClick={() => abrir(null)} title="Nuevo caso legal" aria-label="Nuevo caso legal">
          + Nuevo caso
        </Button>
      </PortalCabecera>

      {cargando ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <SkeletonFilas n={5} />
        </div>
      ) : visibles.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <EmptyState
            title={casos.length === 0 ? 'Aún no hay casos registrados.' : 'Ningún caso coincide con el filtro.'}
            subtitle={
              casos.length === 0
                ? 'Registrá el primer caso legal de la empresa con su trabajador para darle seguimiento.'
                : 'Probá con otro estado u otra búsqueda.'
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs uppercase text-slate-400">
                <th className="px-4 py-3">Caso</th>
                <th className="px-4 py-3">Trabajador</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Inicio</th>
                <th className="px-4 py-3">Próximo paso</th>
                <th className="px-4 py-3">Abogado / entidad</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((c) => (
                <tr key={c.codigo} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-primary-800">{c.codigo}</p>
                    {/* El expediente EXTERNO, debajo del código nuestro. */}
                    {c.expediente ? (
                      <p className="text-xs text-slate-400">Exp. {c.expediente}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-700">{c.trabajadorNombre}</p>
                    <p className="text-xs text-slate-400">
                      {c.trabajadorNacionalidad}-{c.trabajadorDni}
                      {c.cargo ? ` · ${c.cargo}` : ''}
                      {c.sucursalNombre ? ` · ${c.sucursalNombre}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{c.tipo}</td>
                  <td className="px-4 py-3">
                    {/* EL ESTADO ES UN SELECTOR en la fila: cambia sin
                        abrir la ficha. Va como CHIP —mismo matiz que el
                        `Badge` de antes— con la flecha nativa tapada y la
                        suya al costado, para que la columna siga
                        leyéndose de un vistazo. */}
                    <div className="relative inline-block">
                      <select
                        value={c.estado}
                        onChange={(e) => void cambiarEstado(c, e.target.value as EstadoCasoLegal)}
                        aria-label={`Estado de ${c.codigo}`}
                        className={cn(
                          'cursor-pointer appearance-none rounded-full border py-1 pl-3 pr-7 text-xs font-bold',
                          'focus:outline-none focus:ring-2 focus:ring-primary/30',
                          CLASE_ESTADO[c.estado]
                        )}
                      >
                        {ESTADOS_CASO_LEGAL.map((e) => (
                          <option key={e} value={e}>
                            {e}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-60"
                        aria-hidden="true"
                      />
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{fechaCorta(c.fechaInicio)}</td>
                  <td className={`px-4 py-3 ${claseAudiencia(c, hoy)}`}>{fechaCorta(c.proximaAudiencia)}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {c.abogado || c.entidad ? (
                      <>
                        {c.abogado}
                        {c.abogado && c.entidad ? ' · ' : ''}
                        {c.entidad}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {/* El expediente: la bitácora y los documentos del caso. */}
                      <ButtonIcon
                        variant="primary"
                        onClick={() => setExpediente(c)}
                        title={`Abrir el expediente de ${c.codigo}`}
                        aria-label={`Abrir el expediente de ${c.codigo}`}
                      >
                        <FolderOpen className="h-5 w-5" />
                      </ButtonIcon>
                      <ButtonIcon
                        variant="primary"
                        onClick={() => abrir(c)}
                        title={`Editar ${c.codigo}`}
                        aria-label={`Editar ${c.codigo}`}
                      >
                        <Pencil className="h-5 w-5" />
                      </ButtonIcon>
                      {/* ELIMINAR: el último de la fila y en rojo, con su
                          diálogo — borrar un caso legal no es un click. */}
                      <ButtonIcon
                        variant="danger"
                        onClick={() => setABorrarCaso(c)}
                        title={`Eliminar ${c.codigo}`}
                        aria-label={`Eliminar ${c.codigo}`}
                      >
                        <Trash2 className="h-5 w-5" />
                      </ButtonIcon>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        wide
        title={editando ? `Editar ${editando.codigo}` : 'Nuevo caso legal'}
        footer={
          <Button type="submit" form="form-caso-legal" className="w-full">
            {editando ? 'Guardar cambios' : 'Registrar caso'}
          </Button>
        }
      >
        <FormCasoLegal inicial={editando} onGuardar={guardar} />
      </Modal>

      {/* EL EXPEDIENTE: la bitácora y los documentos del caso, en su propia
          pantalla — la ficha se edita en el otro modal. */}
      <Modal
        open={!!expediente}
        onClose={() => setExpediente(null)}
        wide
        title={expediente ? `Expediente ${expediente.codigo}` : 'Expediente'}
      >
        {expediente ? <PanelExpediente caso={expediente} /> : null}
      </Modal>

      {/* ELIMINAR EL CASO: los DOS toques (fila → diálogo) y el texto
          dice TODAS las piezas que se van, no sólo la ficha. */}
      <Confirmar
        open={!!aBorrarCaso}
        texto={
          aBorrarCaso
            ? `¿Eliminar el caso ${aBorrarCaso.codigo} (${aBorrarCaso.trabajadorNombre})? Se borra para siempre, junto con sus notas del expediente y sus documentos adjuntos. Esta acción no se puede deshacer.`
            : ''
        }
        textoConfirmar="Eliminar caso"
        onConfirm={() => void borrarCaso()}
        onCancel={() => setABorrarCaso(null)}
      />
    </div>
  )
}

function FormCasoLegal({
  inicial,
  onGuardar
}: {
  inicial: CasoLegal | null
  onGuardar: (datos: CasoLegalDatos) => Promise<void>
}) {
  const [trabajador, setTrabajador] = useState<TrabajadorOpcion | null>(
    inicial
      ? {
          nacionalidad: inicial.trabajadorNacionalidad,
          dni: inicial.trabajadorDni,
          nombre: inicial.trabajadorNombre,
          sucursal: inicial.sucursalNombre || null,
          cargo: inicial.cargo
        }
      : null
  )
  const [cargo, setCargo] = useState(inicial?.cargo ?? '')
  const [expediente, setExpediente] = useState(inicial?.expediente ?? '')
  const [tipo, setTipo] = useState<TipoCasoLegal>(inicial?.tipo ?? 'Demanda laboral')
  const [estado, setEstado] = useState<EstadoCasoLegal>(inicial?.estado ?? 'Abierto')
  const [fechaInicio, setFechaInicio] = useState(inicial?.fechaInicio ?? hoyIso())
  const [proximaAudiencia, setProximaAudiencia] = useState(inicial?.proximaAudiencia ?? '')
  const [abogado, setAbogado] = useState(inicial?.abogado ?? '')
  const [entidad, setEntidad] = useState(inicial?.entidad ?? '')
  const [descripcion, setDescripcion] = useState(inicial?.descripcion ?? '')
  const [resultado, setResultado] = useState(inicial?.resultado ?? '')

  // EL SELECTOR: la RPC de la nómina, con debounce. Dos letras antes de
  // buscar — para no tirar una consulta por cada tecla ni listar la nómina
  // entera. Si ya hay un trabajador elegido se muestra el elegido, no la
  // búsqueda.
  const [busqueda, setBusqueda] = useState('')
  const [opciones, setOpciones] = useState<TrabajadorOpcion[]>([])
  const [buscando, setBuscando] = useState(false)

  useEffect(() => {
    const consulta = busqueda.trim()
    if (trabajador || consulta.length < 2) {
      setOpciones([])
      setBuscando(false)
      return
    }
    let vivo = true
    setBuscando(true)
    const timer = window.setTimeout(() => {
      buscarTrabajadoresLegales(consulta)
        .then((r) => {
          if (vivo) setOpciones(r)
        })
        .catch((e) => {
          if (vivo) avisar(e instanceof Error ? e.message : 'No se pudo buscar en la nómina.', 'error')
        })
        .finally(() => {
          if (vivo) setBuscando(false)
        })
    }, 250)
    return () => {
      vivo = false
      window.clearTimeout(timer)
    }
  }, [busqueda, trabajador])

  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    const datos: CasoLegalDatos = {
      codigo: inicial?.codigo,
      expediente,
      trabajadorNacionalidad: trabajador?.nacionalidad ?? 'V',
      trabajadorDni: trabajador?.dni ?? 0,
      trabajadorNombre: trabajador?.nombre ?? '',
      sucursalNombre: trabajador?.sucursal ?? '',
      cargo,
      tipo,
      estado,
      fechaInicio,
      proximaAudiencia: proximaAudiencia || null,
      abogado,
      entidad,
      descripcion,
      resultado: resultado || null
    }
    // La MISMA validación que hace la base, pero con el mensaje legible.
    const invalido = errorDeCaso(datos)
    if (invalido) {
      avisar(invalido, 'error')
      return
    }
    void onGuardar(datos)
  }

  return (
    <form id="form-caso-legal" className="space-y-4" onSubmit={guardar}>
      {/* El trabajador del caso. Elegido = su identidad completa (la que la
          base guarda) y su CARGO actual, que el formulario deja puesto solo.
          El campo sigue a mano: el cargo de la nómina es el de HOY y el
          caso puede ser de hace dos años. */}
      {trabajador ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-primary-100 bg-primary-50 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-primary-900">{trabajador.nombre}</p>
            <p className="truncate text-xs text-primary-700">
              {trabajador.nacionalidad}-{trabajador.dni}
              {trabajador.sucursal ? ` · ${trabajador.sucursal}` : ''}
            </p>
          </div>
          <button
            type="button"
            className="shrink-0 text-xs font-semibold text-primary-700 underline"
            onClick={() => {
              setTrabajador(null)
              setBusqueda('')
            }}
          >
            Cambiar
          </button>
        </div>
      ) : (
        <Field
          label="Trabajador"
          hint="Escribí el nombre y el apellido, o la cédula (desde dos letras)."
        >
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-10"
              placeholder="Ej. María Pérez o V-12345678"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              autoFocus
              aria-label="Buscar trabajador"
            />
          </div>
          {buscando ? <p className="mt-1 text-xs text-slate-400">Buscando en la nómina…</p> : null}
          {opciones.length > 0 ? (
            <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200">
              {opciones.map((o) => (
                <li key={`${o.nacionalidad}-${o.dni}`}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
                    onClick={() => {
                      setTrabajador(o)
                      // EL CARGO SE CARGA SOLO, con el de la nómina. Si la
                      // API no lo trae, queda vacío y se escribe a mano.
                      setCargo(o.cargo)
                      setBusqueda('')
                      setOpciones([])
                    }}
                  >
                    <span className="font-semibold text-slate-700">{o.nombre}</span>
                    {/* El cargo en la lista: para confirmar que se elige a
                        la persona CORRECTA antes de que llene el campo. */}
                    <span className="truncate text-xs text-slate-400">
                      {o.nacionalidad}-{o.dni}
                      {o.sucursal ? ` · ${o.sucursal}` : ''}
                      {o.cargo ? ` · ${o.cargo}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : busqueda.trim().length >= 2 && !buscando ? (
            <p className="mt-1 text-xs text-slate-400">No aparece nadie en la nómina con ese texto.</p>
          ) : null}
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {/* EL NÚMERO DE EXPEDIENTE: el EXTERNO (el del juzgado o del
            despacho). El `codigo` del caso (LEG-1…) es el nuestro y va en
            la lista, éste es el con el que se tramita afuera. */}
        <Field
          label="Nº de expediente"
          hint="El del juzgado o el despacho; vacío si todavía no tiene."
        >
          <Input
            value={expediente}
            onChange={(e) => setExpediente(e.target.value)}
            placeholder="Ej. 2026-00123"
          />
        </Field>
        <Field label="Cargo al momento del caso">
          <Input
            value={cargo}
            onChange={(e) => setCargo(e.target.value)}
            placeholder="Ej. Coordinador de Sucursal"
          />
        </Field>
        <Field label="Tipo de caso">
          <Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoCasoLegal)}>
            {TIPOS_CASO_LEGAL.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Estado">
          <Select value={estado} onChange={(e) => setEstado(e.target.value as EstadoCasoLegal)}>
            {ESTADOS_CASO_LEGAL.map((e2) => (
              <option key={e2} value={e2}>
                {e2}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Fecha de inicio">
          <Input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} required />
        </Field>
        {/* EL PRÓXIMO PASO NO APARECE EN EL ALTA: al registrar un caso se
            cargan los DATOS del caso, no su calendario — que se agenda
            después, desde Editar. En la edición sí está, por eso va con
            `inicial`. Sin él la base no se queja: el check es
            `proxima_audiencia >= fecha_inicio` y NULL pasa. */}
        {inicial ? (
          <Field label="Próximo paso" hint="Audiencia, contestación o plazo que vence.">
            <Input
              type="date"
              value={proximaAudiencia}
              onChange={(e) => setProximaAudiencia(e.target.value)}
              min={fechaInicio}
            />
          </Field>
        ) : null}
        <Field label="Abogado / abogada">
          <Input value={abogado} onChange={(e) => setAbogado(e.target.value)} placeholder="Quién lo lleva" />
        </Field>
        <Field label="Entidad" className="sm:col-span-2">
          <Input
            value={entidad}
            onChange={(e) => setEntidad(e.target.value)}
            placeholder="Juzgado, tribunal, inspectoría…"
          />
        </Field>
        <Field label="Descripción" className="sm:col-span-2">
          <Textarea
            rows={3}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="De qué se trata el caso, fechas clave, acuerdos…"
          />
        </Field>
        {/* El resultado sólo se pide al cerrar: es lo que exige el check
            `legales_cerrado_con_resultado` de la base. */}
        {estado === 'Cerrado' ? (
          <Field label="Resultado" className="sm:col-span-2" hint="Cómo terminó el caso (obligatorio para cerrarlo).">
            <Textarea
              rows={3}
              value={resultado}
              onChange={(e) => setResultado(e.target.value)}
              placeholder="Ej. Acuerdo homologado, sentencia favorable, desistimiento…"
            />
          </Field>
        ) : null}
      </div>

      {/* El ícono de la sección: no es decorativo, es el que identifica al
          módulo cuando el formulario se pinta sin encabezado. */}
      <p className="flex items-center gap-2 text-xs text-slate-400">
        <Scale className="h-4 w-4" />
        La información de este caso es confidencial: sólo la ven el Líder y Talento Humano.
      </p>
    </form>
  )
}

/**
 * EL EXPEDIENTE DE UN CASO: LA BITÁCORA Y LOS DOCUMENTOS
 * -------------------------------------------------------
 * Lo que crece con el caso sin tocar su ficha:
 *
 *  - NOTAS: quién escribió qué y cuándo. No se editan ni se borran — es el
 *    registro de lo que pasó (y lo dice la base: sólo INSERT).
 *  - DOCUMENTOS: la carpeta del caso en el bucket PRIVADO `legales`
 *    (`<código>/…`), con URL firmada de una hora para abrir cada archivo.
 *
 * La cerradura es la misma que la del módulo entero (`puede_legales()` en
 * RLS y en Storage): la pantalla sólo pinta lo que la base ya dejó pasar.
 */
function PanelExpediente({ caso }: { caso: CasoLegal }) {
  const { profile } = useAuth()
  const [notas, setNotas] = useState<NotaLegales[]>([])
  const [archivos, setArchivos] = useState<ArchivoLegales[]>([])
  const [cargando, setCargando] = useState(true)
  const [textoNota, setTextoNota] = useState('')
  const [guardandoNota, setGuardandoNota] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [aBorrar, setABorrar] = useState<ArchivoLegales | null>(null)
  const archivoRef = useRef<HTMLInputElement>(null)

  const cargar = useCallback(async () => {
    try {
      const [n, a] = await Promise.all([listarNotasLegales(caso.codigo), listarArchivosLegales(caso.codigo)])
      setNotas(n)
      setArchivos(a)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo cargar el expediente.', 'error')
    } finally {
      setCargando(false)
    }
  }, [caso.codigo])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const agregarNota = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!textoNota.trim()) {
      avisar('La nota no puede quedar vacía.', 'error')
      return
    }
    setGuardandoNota(true)
    try {
      await agregarNotaLegales(caso.codigo, {
        texto: textoNota,
        autorId: profile?.id ?? null,
        autorNombre: profile?.nombre || profile?.usuario || 'Sin nombre'
      })
      setTextoNota('')
      avisar('Nota agregada al expediente.')
      await cargar()
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar la nota.', 'error')
    } finally {
      setGuardandoNota(false)
    }
  }

  const adjuntar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0]
    // Se limpia ANTES de subir: si el usuario elige el mismo archivo otra
    // vez, el input tiene que volver a disparar `change`.
    e.target.value = ''
    if (!archivo) return
    const invalido = errorDeArchivo(archivo)
    if (invalido) {
      avisar(invalido, 'error')
      return
    }
    setSubiendo(true)
    try {
      await subirArchivoLegales(caso.codigo, archivo)
      avisar('Archivo adjuntado al expediente.')
      await cargar()
    } catch (e2) {
      avisar(e2 instanceof Error ? e2.message : 'No se pudo subir el archivo.', 'error')
    } finally {
      setSubiendo(false)
    }
  }

  const descargar = async (a: ArchivoLegales) => {
    try {
      window.open(await urlDeArchivoLegales(a.ruta), '_blank', 'noopener')
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo abrir el archivo.', 'error')
    }
  }

  const borrar = async () => {
    if (!aBorrar) return
    try {
      await borrarArchivoLegales(aBorrar.ruta)
      avisar('Archivo eliminado del expediente.')
      setABorrar(null)
      await cargar()
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo eliminar el archivo.', 'error')
      setABorrar(null)
    }
  }

  return (
    <div className="space-y-5">
      {/* Quién es el expediente: no se puede abrir una carpeta sin saber de
          qué caso es. */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge color={COLOR_ESTADO[caso.estado]}>{caso.estado}</Badge>
        <span className="text-sm font-semibold text-slate-700">{caso.trabajadorNombre}</span>
        <span className="text-xs text-slate-400">
          {caso.trabajadorNacionalidad}-{caso.trabajadorDni} · {caso.tipo}
          {caso.expediente ? ` · Exp. ${caso.expediente}` : ''}
        </span>
      </div>

      {cargando ? (
        <SkeletonFilas n={4} />
      ) : (
        <>
          {/* LA BITÁCORA ------------------------------------------------- */}
          <section className="space-y-3">
            <h4 className="text-sm font-bold uppercase text-slate-400">Notas del caso</h4>
            {notas.length === 0 ? (
              <p className="text-sm text-slate-500">Todavía no hay notas: registrá acá cada movimiento del caso.</p>
            ) : (
              <ul className="space-y-2">
                {notas.map((n) => (
                  <li key={n.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-primary-800">{n.autorNombre}</span>
                      <span className="text-xs text-slate-400">{formatearFechaHora(n.creadoEn)}</span>
                    </div>
                    <p className="mt-1 text-sm break-words whitespace-pre-wrap text-slate-700">{n.texto}</p>
                  </li>
                ))}
              </ul>
            )}
            <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => void agregarNota(e)}>
              <Textarea
                className="flex-1"
                rows={2}
                placeholder="Ej. Se presentó contestación; próxima audiencia el 20/12."
                value={textoNota}
                onChange={(e) => setTextoNota(e.target.value)}
                aria-label="Nueva nota"
              />
              <Button type="submit" disabled={guardandoNota} className="sm:self-end">
                <Plus className="h-5 w-5" /> Agregar nota
              </Button>
            </form>
          </section>

          {/* LOS DOCUMENTOS --------------------------------------------- */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold uppercase text-slate-400">Documentos</h4>
              <input
                ref={archivoRef}
                type="file"
                className="hidden"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.txt,.csv"
                onChange={(e) => void adjuntar(e)}
              />
              <Button variant="secondary" onClick={() => archivoRef.current?.click()} disabled={subiendo}>
                {subiendo ? 'Subiendo…' : 'Adjuntar archivo'}
              </Button>
            </div>
            <p className="text-xs text-slate-400">
              PDF, imágenes u hojas de cálculo de hasta 20 MB. Se guardan en la carpeta del caso y sólo los ve
              Legales.
            </p>
            {archivos.length === 0 ? (
              <p className="text-sm text-slate-500">Este expediente todavía no tiene documentos adjuntos.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {archivos.map((a) => (
                  <li key={a.ruta} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-700">{a.nombre}</p>
                      <p className="text-xs text-slate-400">
                        {formatoTamano(a.tamano)}
                        {a.subidoEl ? ` · ${formatearFechaHora(a.subidoEl)}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <ButtonIcon variant="primary" onClick={() => void descargar(a)} title="Abrir" aria-label={`Abrir ${a.nombre}`}>
                        <Download className="h-5 w-5" />
                      </ButtonIcon>
                      <ButtonIcon variant="danger" onClick={() => setABorrar(a)} title="Eliminar" aria-label={`Eliminar ${a.nombre}`}>
                        <Trash2 className="h-5 w-5" />
                      </ButtonIcon>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <Confirmar
        open={!!aBorrar}
        texto={aBorrar ? `¿Eliminar «${aBorrar.nombre}» del expediente? Esta acción no se puede deshacer.` : ''}
        textoConfirmar="Eliminar archivo"
        onConfirm={() => void borrar()}
        onCancel={() => setABorrar(null)}
      />
    </div>
  )
}
