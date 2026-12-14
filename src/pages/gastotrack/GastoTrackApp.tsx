import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  FileText,
  Pencil,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react'
import {
  borrarGasto,
  catalogosGastos,
  listarGastos,
  traerGastosFiltrados,
  type CatalogosGastos,
  type GastoTrack,
} from '../../lib/data/gastotrack'
import { exportarGastos, TOPE_PDF, type FormatoExport } from '../../lib/gastotrackExportar'
import { avisar } from '../../lib/aviso'
import {
  Button,
  ButtonIcon,
  Confirmar,
  EmptyState,
  Input,
  Select,
  SkeletonFilas,
  cn,
} from '../../components/ui'
import { PortalCabecera } from '../../components/PortalCabecera'
import { GastoTrackForm } from './GastoTrackForm'
import { useSesionGastoTrackContenido } from './sesionGastoTrack'

/**
 * EL REGISTRO — la pantalla que ve el usuario de GastoTrack después de
 * entrar con su propio acceso.
 *
 * - LOS FILTROS VIVEN EN LAS CABECERAS DE LAS COLUMNAS (como en una
 *   planilla): fecha, departamento, sucursal, proveedor y búsqueda en su
 *   propio encabezado, y esas cabeceras son PEGAJOSAS — al scrollear la
 *   tabla no se pierde dónde se filtra.
 * - Las acciones («Nuevo gasto» y «Exportar» con CSV / XLSX / PDF) van a
 *   la BARRA DE NAVEGACIÓN por portal, como en la consola.
 * - La tabla se pinta como una planilla: grilla fina, número de renglón
 *   y cifras a la derecha; «Sucursal» lleva su razón social debajo,
 *   «Proveedor» va en su propia columna (el sistema viejo no lo traía,
 *   así que las filas migradas muestran «—») y «Concepto» sólo el
 *   concepto.
 */

const POR_PAGINA = 50

const nf = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Celda de encabezado: pegajosa dentro del scroll de la planilla. El
 *  `inset` dibuja la línea inferior también cuando la celda está fija
 *  (con `border-collapse` el borde no la sigue). El `z` lo pone cada
 *  celda: la cabecera con el filtro abierto sube a 30 para que su
 *  popover quede por encima del resto de la tabla. */
const TH =
  'sticky top-0 border border-slate-300 bg-slate-100 px-2 py-1.5 align-bottom shadow-[inset_0_-1px_0_#cbd5e1]'

/** Celda de cuerpo: la grilla fina. */
const CELDA = 'border border-slate-200 px-2 py-1.5 align-middle'

/** Las cinco columnas que traen filtro en su cabecera. */
type FiltroCol = 'fecha' | 'departamento' | 'sucursal' | 'proveedor' | 'concepto'

const FORMATOS: { f: FormatoExport; label: string; icon: typeof FileText }[] = [
  { f: 'csv', label: 'CSV (.csv)', icon: FileText },
  { f: 'xlsx', label: 'Excel (.xlsx)', icon: Table2 },
  { f: 'pdf', label: 'PDF (.pdf)', icon: FileDown },
]

/** `YYYY-MM-DD` → `dd/mm/aaaa`; fecha vacía (filas viejas) → «—». */
function fechaCorta(iso: string | null): string {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

/**
 * LA CABECERA CON FILTRO: sólo la etiqueta y su chevron — el control se
 * DESPLIEGA al hacer clic, en un popover bajo la celda. Es lo que
 * mejora la estética de la planilla: encabezados compactos, sin tres
 * controles empujados en cada celda, y el filtro sigue disponible en un
 * toque. La celda abierta sube su `z` para que su popover pinte por
 * encima del resto de la tabla.
 */
function CabeceraFiltro({
  id,
  label,
  ancho,
  activo,
  abierto,
  onAlternar,
  children,
}: {
  id: FiltroCol
  label: string
  ancho: string
  /** Tiene filtro aplicado: pinta la celda en color de marca. */
  activo: boolean
  abierto: boolean
  onAlternar: (id: FiltroCol) => void
  children: ReactNode
}) {
  return (
    <th
      data-filtro-header
      className={cn(
        TH,
        ancho,
        'text-left text-[11px] font-bold text-slate-600',
        abierto ? 'z-30' : 'z-10'
      )}
    >
      <button
        type="button"
        onClick={() => onAlternar(id)}
        aria-expanded={abierto}
        className={cn(
          'flex w-full items-center gap-1 rounded px-1 py-0.5 text-left transition-colors hover:text-primary-700',
          activo && 'text-primary-700'
        )}
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          className={cn('h-3 w-3 shrink-0 transition-transform duration-200', abierto && 'rotate-180')}
        />
      </button>
      {abierto ? (
        <div className="absolute left-0 top-full z-30 mt-1 w-max min-w-[15rem] rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
          {children}
        </div>
      ) : null}
    </th>
  )
}

export function GastoTrackApp() {
  // La sesión ya la validó el CHASIS (la ruta madre); ésta es sólo la
  // de SU contenido — cambiar a Dashboard no la vuelve a tocar.
  const { sesion, expirar } = useSesionGastoTrackContenido()

  // Los filtros: cada uno vive en la CABECERA de su columna. `q` es el
  // texto YA aplicado (con debounce); `busqueda` lo que se teclea.
  const [departamento, setDepartamento] = useState('')
  const [sucursal, setSucursal] = useState('')
  const [proveedor, setProveedor] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [q, setQ] = useState('')
  const [pagina, setPagina] = useState(0)

  const [catalogos, setCatalogos] = useState<CatalogosGastos>({
    departamento: '',
    departamentos: [],
    sucursales: [],
    proveedores: [],
    metodos: [],
  })
  const [filas, setFilas] = useState<GastoTrack[]>([])
  const [total, setTotal] = useState(0)
  const [cargando, setCargando] = useState(true)

  const [formAbierto, setFormAbierto] = useState(false)
  const [editando, setEditando] = useState<GastoTrack | null>(null)
  const [borrando, setBorrando] = useState<GastoTrack | null>(null)

  const [menuExport, setMenuExport] = useState(false)
  const [exportando, setExportando] = useState(false)
  // La cabecera cuyo filtro está desplegado (popover), si lo hay.
  const [filtroAbierto, setFiltroAbierto] = useState<FiltroCol | null>(null)

  // Clic FUERA de una cabecera = cerrar el filtro abierto. El listener va
  // en documento y mira el `data-filtro-header`: así cambiar de filtro es
  // UN clic (la otra cabecera también está «dentro») y un clic en la
  // propia cabecera lo cierra desde su botón.
  useEffect(() => {
    if (!filtroAbierto) return
    const cerrarSiFuera = (e: MouseEvent) => {
      const destino = e.target as HTMLElement | null
      if (!destino?.closest('[data-filtro-header]')) setFiltroAbierto(null)
    }
    document.addEventListener('click', cerrarSiFuera)
    return () => document.removeEventListener('click', cerrarSiFuera)
  }, [filtroAbierto])

  // Al entrar: con la sesión validada por el chasis, se piden los catálogos.
  useEffect(() => {
    if (!sesion) return
    let vivo = true
    void catalogosGastos(sesion).then((cat) => {
      if (vivo) setCatalogos(cat)
    })
    return () => {
      vivo = false
    }
  }, [sesion])

  useEffect(() => {
    const t = setTimeout(() => setQ(busqueda), 350)
    return () => clearTimeout(t)
  }, [busqueda])

  // El listado: cada cambio de filtro vuelve a la página 0.
  useEffect(() => {
    setPagina(0)
  }, [departamento, sucursal, proveedor, desde, hasta, q])

  const cargar = useCallback(async () => {
    if (!sesion) return
    setCargando(true)
    const r = await listarGastos(sesion, {
      departamento: departamento || null,
      sucursal: sucursal || null,
      proveedor: proveedor || null,
      desde: desde || null,
      hasta: hasta || null,
      busqueda: q.trim() || null,
      limite: POR_PAGINA,
      offset: pagina * POR_PAGINA,
    })
    if (!r.ok) {
      if (r.motivo === 'sesion') {
        expirar()
        return
      }
      avisar('No se pudo cargar el listado de gastos.')
      setFilas([])
      setTotal(0)
      setCargando(false)
      return
    }
    setFilas(r.filas)
    setTotal(r.total)
    setCargando(false)
  }, [sesion, departamento, sucursal, proveedor, desde, hasta, q, pagina, expirar])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const hayFiltros = Boolean(departamento || sucursal || proveedor || desde || hasta || busqueda)
  const nFiltros = [departamento, sucursal, proveedor, desde, hasta, busqueda].filter(Boolean).length
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA))
  const desdeFila = total === 0 ? 0 : pagina * POR_PAGINA + 1
  const hastaFila = Math.min(total, pagina * POR_PAGINA + filas.length)

  const alternarFiltro = useCallback((id: FiltroCol) => {
    setFiltroAbierto((a) => (a === id ? null : id))
  }, [])

  const limpiarFiltros = useCallback(() => {
    setDepartamento('')
    setSucursal('')
    setProveedor('')
    setDesde('')
    setHasta('')
    setBusqueda('')
    setFiltroAbierto(null)
  }, [])

  /** Los filtros activos en una línea, para el PDF y el aviso. */
  const resumenFiltros = useMemo(() => {
    if (!hayFiltros) return 'Histórico completo'
    const propio = sesion?.departamento ?? ''
    const partes = [
      departamento || propio ? `Departamento: ${departamento || propio}` : '',
      sucursal ? `Sucursal: ${sucursal}` : '',
      proveedor ? `Proveedor: ${proveedor}` : '',
      desde || hasta ? `Del ${desde ? fechaCorta(desde) : '-'} al ${hasta ? fechaCorta(hasta) : '-'}` : '',
      q.trim() ? `Busqueda: ${q.trim()}` : '',
    ].filter(Boolean)
    return partes.join(' | ')
  }, [hayFiltros, departamento, sucursal, proveedor, desde, hasta, q, sesion])

  const nuevoGasto = useCallback(() => {
    setEditando(null)
    setFormAbierto(true)
  }, [])

  /** Exporta el conjunto FILTRADO entero (no sólo la página visible). */
  const exportar = useCallback(
    async (formato: FormatoExport) => {
      setMenuExport(false)
      if (!sesion) return
      setExportando(true)
      try {
        const { gastos, truncado } = await traerGastosFiltrados(sesion, {
          departamento: departamento || sesion.departamento || null,
          sucursal: sucursal || null,
          proveedor: proveedor || null,
          desde: desde || null,
          hasta: hasta || null,
          busqueda: q.trim() || null,
        })
        if (gastos.length === 0) {
          avisar('No hay gastos para exportar con los filtros actuales.')
          return
        }
        const nombre = `gastos-${new Date().toISOString().slice(0, 10)}`
        exportarGastos(gastos, formato, nombre, resumenFiltros)
        // El PDF trae su propio techo (5.000 renglones); CSV y Excel
        // bajan el conjunto filtrado ENTERO.
        const enPdf = formato === 'pdf' && gastos.length > TOPE_PDF
        avisar(
          `Se exportaron ${(enPdf ? TOPE_PDF : gastos.length).toLocaleString('es-VE')} gastos en ${formato.toUpperCase()}` +
            (enPdf
              ? ` (los primeros ${TOPE_PDF.toLocaleString('es-VE')} de ${gastos.length.toLocaleString('es-VE')}; el completo sale en CSV o Excel)`
              : '') +
            (truncado ? ' (tope de 100.000 alcanzado)' : '') +
            '.'
        )
      } catch {
        avisar('No se pudo exportar el listado.')
      } finally {
        setExportando(false)
      }
    },
    [sesion, departamento, sucursal, proveedor, desde, hasta, q, resumenFiltros]
  )

  const confirmarBorrado = useCallback(async () => {
    if (!sesion || !borrando) return
    const r = await borrarGasto(sesion, borrando.id)
    setBorrando(null)
    if (!r.ok) {
      avisar(r.motivo === 'sesion' ? 'Tu sesión expiró.' : 'No se pudo borrar el gasto.')
      if (r.motivo === 'sesion') expirar()
      return
    }
    avisar('Gasto borrado.')
    setTotal((t) => Math.max(0, t - 1))
    setFilas((fs) => fs.filter((f) => f.id !== borrando.id))
  }, [sesion, borrando, expirar])

  // Con departamento asignado, el filtro queda FIJO en el suyo: la base de
  // todas formas lo impone, y mostrar «Todos» sería mentirle al usuario.
  const depAsignado = sesion.departamento

  return (
    <>
      {/* LAS ACCIONES VIVEN EN LA BARRA DE NAVEGACIÓN (por portal):
          «Exportar» con sus tres formatos y «Nuevo gasto». */}
      <PortalCabecera destino="gt-acciones">
        <div className="flex items-center gap-2">
          <div className="relative">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setMenuExport((m) => !m)}
              disabled={exportando}
              aria-haspopup="menu"
              aria-expanded={menuExport}
            >
              <Download className="h-4 w-4" />
              {exportando ? 'Exportando…' : 'Exportar'}
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
            {menuExport ? (
              <>
                {/* Clic afuera = cerrar (el mismo truco de los menús de fila). */}
                <button
                  type="button"
                  aria-label="Cerrar el menú de exportación"
                  className="fixed inset-0 z-30 cursor-default"
                  onClick={() => setMenuExport(false)}
                />
                <div
                  role="menu"
                  className="absolute right-0 top-full z-40 mt-1 w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
                >
                  {FORMATOS.map(({ f, label, icon: Icono }) => (
                    <button
                      key={f}
                      type="button"
                      role="menuitem"
                      onClick={() => void exportar(f)}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Icono className="h-4 w-4 text-slate-400" />
                      {label}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </div>
          <Button type="button" onClick={nuevoGasto}>
            <Plus className="h-4 w-4 stroke-[2.5]" />
            Nuevo gasto
          </Button>
        </div>
      </PortalCabecera>

      <div className="space-y-4">
        {/* LA PLANILLA — con los filtros en sus cabeceras y esas
            cabeceras PEGAJOSAS: al scrollear los renglones, el encabezado
            con sus controles no se pierde. En `lg` la tarjeta mide lo que
            falta de pantalla (mismo cálculo del chasis) y su interior es
            flex: barra fija, planilla que rueda y paginación fija abajo. */}
        <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-[calc(100vh-113px)]">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
            <span className="text-xs font-bold text-slate-700">
              {cargando
                ? 'Cargando…'
                : total === 0
                  ? 'Sin gastos con los filtros actuales'
                  : `Mostrando ${desdeFila}–${hastaFila} de ${total.toLocaleString('es-VE')}`}
            </span>
            {hayFiltros ? (
              <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
                Filtros activos ({nFiltros})
                <button
                  type="button"
                  onClick={limpiarFiltros}
                  className="rounded-lg px-2 py-1 font-bold text-rose-600 hover:bg-rose-50"
                >
                  Limpiar
                </button>
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">Histórico completo</span>
            )}
          </div>

          {cargando ? (
            <div className="p-4">
              <SkeletonFilas n={8} />
            </div>
          ) : filas.length === 0 ? (
            <div className="p-6 lg:flex-1">
              <EmptyState
                title="Sin gastos que mostrar"
                subtitle="Ajustá los filtros de las cabeceras o registrá un gasto nuevo."
              />
            </div>
          ) : (
            <div className="overflow-auto lg:min-h-0 lg:flex-1">
              <table className="w-full min-w-[96rem] table-fixed border-collapse text-[13px]">
                <thead>
                  <tr>
                    <th className={`${TH} z-10 w-10 text-right text-[11px] font-bold text-slate-600`}>#</th>

                    {/* LOS CINCO FILTROS: la cabecera sólo muestra la
                        etiqueta y su chevron; el control se despliega al
                        hacer clic (popover bajo la celda). */}
                    <CabeceraFiltro
                      id="fecha"
                      label="Fecha"
                      ancho="w-[7.5rem]"
                      activo={Boolean(desde || hasta)}
                      abierto={filtroAbierto === 'fecha'}
                      onAlternar={alternarFiltro}
                    >
                      <div className="flex items-end gap-2">
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            Desde
                          </span>
                          <Input
                            type="date"
                            value={desde}
                            max={hasta || undefined}
                            onChange={(e) => setDesde(e.target.value)}
                            aria-label="Fecha desde"
                            className="w-[8.75rem] text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            Hasta
                          </span>
                          <Input
                            type="date"
                            value={hasta}
                            min={desde || undefined}
                            onChange={(e) => setHasta(e.target.value)}
                            aria-label="Fecha hasta"
                            className="w-[8.75rem] text-xs"
                          />
                        </label>
                      </div>
                      {desde || hasta ? (
                        <button
                          type="button"
                          onClick={() => {
                            setDesde('')
                            setHasta('')
                          }}
                          className="mt-2 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                        >
                          Limpiar
                        </button>
                      ) : null}
                    </CabeceraFiltro>

                    <CabeceraFiltro
                      id="departamento"
                      label="Departamento"
                      ancho="w-[9.5rem]"
                      activo={Boolean(departamento || depAsignado)}
                      abierto={filtroAbierto === 'departamento'}
                      onAlternar={alternarFiltro}
                    >
                      <Select
                        value={departamento || depAsignado}
                        disabled={Boolean(depAsignado)}
                        onChange={(e) => setDepartamento(e.target.value)}
                        aria-label="Filtrar por departamento"
                        className="text-xs"
                      >
                        {!depAsignado ? <option value="">Todos</option> : null}
                        {(depAsignado ? [depAsignado] : catalogos.departamentos).map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </Select>
                      {departamento && !depAsignado ? (
                        <button
                          type="button"
                          onClick={() => setDepartamento('')}
                          className="mt-2 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                        >
                          Limpiar
                        </button>
                      ) : null}
                    </CabeceraFiltro>

                    <CabeceraFiltro
                      id="sucursal"
                      label="Sucursal"
                      ancho="w-[11rem]"
                      activo={Boolean(sucursal)}
                      abierto={filtroAbierto === 'sucursal'}
                      onAlternar={alternarFiltro}
                    >
                      <Select
                        value={sucursal}
                        onChange={(e) => setSucursal(e.target.value)}
                        aria-label="Filtrar por sucursal"
                        className="text-xs"
                      >
                        <option value="">Todas</option>
                        {catalogos.sucursales.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </Select>
                      {sucursal ? (
                        <button
                          type="button"
                          onClick={() => setSucursal('')}
                          className="mt-2 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                        >
                          Limpiar
                        </button>
                      ) : null}
                    </CabeceraFiltro>

                    {/* PROVEEDOR: la lista sale de los propios datos, como
                        las demás. Mientras no haya ninguno cargado (las
                        filas migradas lo traen vacío) se lo dice en vez de
                        ofrecer un selector con un solo «Todos». */}
                    <CabeceraFiltro
                      id="proveedor"
                      label="Proveedor"
                      ancho="w-[11rem]"
                      activo={Boolean(proveedor)}
                      abierto={filtroAbierto === 'proveedor'}
                      onAlternar={alternarFiltro}
                    >
                      {catalogos.proveedores.length > 0 ? (
                        <Select
                          value={proveedor}
                          onChange={(e) => setProveedor(e.target.value)}
                          aria-label="Filtrar por proveedor"
                          className="text-xs"
                        >
                          <option value="">Todos</option>
                          {catalogos.proveedores.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          Todavía no hay proveedores cargados en el registro.
                        </p>
                      )}
                      {proveedor ? (
                        <button
                          type="button"
                          onClick={() => setProveedor('')}
                          className="mt-2 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                        >
                          Limpiar
                        </button>
                      ) : null}
                    </CabeceraFiltro>

                    <CabeceraFiltro
                      id="concepto"
                      label="Concepto"
                      ancho="w-[26rem]"
                      activo={Boolean(busqueda)}
                      abierto={filtroAbierto === 'concepto'}
                      onAlternar={alternarFiltro}
                    >
                      <Input
                        value={busqueda}
                        onChange={(e) => setBusqueda(e.target.value)}
                        placeholder="Buscar en el registro…"
                        aria-label="Buscar en el registro"
                        className="text-xs"
                        autoFocus
                      />
                      {busqueda ? (
                        <button
                          type="button"
                          onClick={() => setBusqueda('')}
                          className="mt-2 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                        >
                          Limpiar
                        </button>
                      ) : null}
                    </CabeceraFiltro>

                    <th className={`${TH} z-10 w-[6.5rem] text-left text-[11px] font-bold text-slate-600`}>
                      Factura
                    </th>
                    <th className={`${TH} z-10 w-[7.5rem] text-right text-[11px] font-bold text-slate-600`}>
                      Monto (Bs.)
                    </th>
                    <th className={`${TH} z-10 w-[7.5rem] text-right text-[11px] font-bold text-slate-600`}>
                      Total (USD)
                    </th>
                    <th className={`${TH} z-10 w-[5.5rem] text-right text-[11px] font-bold text-slate-600`}>
                      Acciones
                    </th>
                    {/* EL SOBRANTE: la única columna SIN ancho — en
                        `table-fixed` se queda con todo lo que falta de la
                        tabla, así ninguna columna crece de más (ni la
                        fecha ni el concepto). Las filas traen su celda
                        vacía para que el hover se estire hasta el final. */}
                    <th className={`${TH} z-10`} aria-hidden />
                  </tr>
                </thead>
                <tbody className="text-slate-700">
                  {filas.map((g, i) => (
                    <tr key={g.id} className="hover:bg-blue-50/70">
                      <td className={`${CELDA} bg-slate-50 text-right text-[11px] tabular-nums text-slate-400`}>
                        {pagina * POR_PAGINA + i + 1}
                      </td>
                      <td className={`${CELDA} whitespace-nowrap tabular-nums font-semibold text-slate-800`}>
                        {fechaCorta(g.fecha)}
                      </td>
                      <td className={`${CELDA} whitespace-nowrap`}>{g.departamento || '—'}</td>
                      {/* SUCURSAL con SU razón social debajo (antes estaba
                          pegada al concepto). */}
                      <td className={`${CELDA} max-w-[13rem]`}>
                        <span className="block line-clamp-1 font-semibold text-slate-800">
                          {g.sucursal || '—'}
                        </span>
                        {g.razon_social ? (
                          <span className="block line-clamp-1 text-[11px] text-slate-500">
                            {g.razon_social}
                          </span>
                        ) : null}
                      </td>
                      {/* PROVEEDOR: columna propia (el sistema viejo no
                          lo traía, así que lo migrado muestra «—»). */}
                      <td className={`${CELDA} max-w-[11rem]`}>
                        <span className="line-clamp-1">{g.proveedor || '—'}</span>
                      </td>
                      {/* CONCEPTO: sólo el concepto. */}
                      <td className={`${CELDA} max-w-[20rem]`}>
                        <span className="line-clamp-1 font-semibold text-slate-900">
                          {g.concepto || '(sin concepto)'}
                        </span>
                      </td>
                      <td className={`${CELDA} whitespace-nowrap tabular-nums`}>{g.numero_factura || '—'}</td>
                      {/* LAS DOS MONEDAS, cada una en su columna — igual que
                          el Excel de AppSheet (MONTO BS. y TOTAL). */}
                      <td className={`${CELDA} whitespace-nowrap text-right tabular-nums text-slate-700`}>
                        {g.monto_bs ? nf.format(g.monto_bs) : '—'}
                      </td>
                      <td className={`${CELDA} whitespace-nowrap text-right`}>
                        <span className="font-bold tabular-nums text-slate-900">{nf.format(g.total)}</span>
                      </td>
                      <td className={`${CELDA} text-right`}>
                        <div className="flex items-center justify-end gap-0.5">
                          <ButtonIcon
                            variant="ghost"
                            title="Editar gasto"
                            aria-label={`Editar gasto del ${fechaCorta(g.fecha)}`}
                            onClick={() => {
                              setEditando(g)
                              setFormAbierto(true)
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </ButtonIcon>
                          <ButtonIcon
                            variant="dangerGhost"
                            title="Borrar gasto"
                            aria-label={`Borrar gasto del ${fechaCorta(g.fecha)}`}
                            onClick={() => setBorrando(g)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </ButtonIcon>
                        </div>
                      </td>
                      {/* Celda vacía de la columna de sobrante: sin borde,
                          transparente — el hover de la fila se estira hasta
                          el final de la planilla. */}
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* PAGINACIÓN: 50 por página, el límite que impone la RPC. */}
          {total > POR_PAGINA ? (
            <div className="flex shrink-0 items-center justify-between border-t border-slate-200 px-4 py-3">
              <Button
                variant="ghost"
                disabled={pagina === 0}
                onClick={() => setPagina((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                Anterior
              </Button>
              <span className="text-xs font-semibold text-slate-600">
                Página {pagina + 1} de {paginas}
              </span>
              <Button
                variant="ghost"
                disabled={pagina + 1 >= paginas}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguiente
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          ) : null}
        </section>
      </div>

      {/* ALTA / EDICIÓN */}
      <GastoTrackForm
        open={formAbierto}
        sesion={sesion}
        gasto={editando}
        catalogos={catalogos}
        onClose={() => setFormAbierto(false)}
        onGuardado={() => {
          // Se recarga la página tal como está: lo que se ve es lo que
          // volvió de la base, sin filas armadas a mano.
          setFormAbierto(false)
          setEditando(null)
          avisar(editando ? 'Gasto actualizado.' : 'Gasto registrado.')
          void cargar()
        }}
      />

      <Confirmar
        open={Boolean(borrando)}
        texto={`¿Borrar el gasto «${borrando?.concepto || fechaCorta(borrando?.fecha ?? null)}» del ${fechaCorta(borrando?.fecha ?? null)}? Esta acción no se puede deshacer.`}
        textoConfirmar="Sí, borrar"
        onCancel={() => setBorrando(null)}
        onConfirm={() => void confirmarBorrado()}
      />
    </>
  )
}

export default GastoTrackApp
