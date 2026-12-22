import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, ChevronDown, Info, RefreshCw, Search, Store, Utensils, X } from 'lucide-react'
import {
  cargarMenuPublico,
  esUuid,
  registrarVisita,
  sucursalesPublicas,
  TURNOS,
  type MenuPublicoDatos
} from '../../lib/data/menuSucursal'
import { formatearPrecioBase } from '../../lib/scoring'

/** Un producto de la carta, tal como lo manda `ver_menu_publico`. */
type ProductoCarta = MenuPublicoDatos['productos'][number]

/**
 * EL MENÚ DE CLIENTES
 * -------------------
 * `/menu/:sucursalId`: la carta de UNA sucursal, abierta sin sesión (el QR
 * que el cliente escanea en la tienda). Lee por la RPC `ver_menu_publico`
 * —una sola llamada que devuelve la sucursal y sus productos activos— y no
 * trae NADA de edición: los productos los carga el encargado desde la
 * consola (`/menu-editor`).
 *
 * Organización: las CATEGORÍAS que armó el encargado (Entradas, Bebidas…)
 * se pegan arriba como pestañas —como en una carta moderna— y filtran la
 * lista; con una sola categoría (o ninguna) no hay pestañas y todo va
 * plano. Además la carta FILTRA POR TURNO: la RPC manda el turno del
 * momento (M 06–12, T 12–18, N 18–06, en la hora de Venezuela) y cada
 * producto trae sus letras, así se acomoda sola a lo que corresponde en
 * este horario y un chip de cabecera lo dice. Cada apertura se cuenta para
 * el reporte del editor: una por hora por navegador (`registrarVisita`),
 * sin romper nunca la carta.
 *
 * Presentación: identidad corporativa de Supermercados Luxor —navy,
 * amarillo y rojo— con aire de carta gourmet (la referencia de diseño de
 * la carta digital): cabecera con patrón de puntos y línea de acento,
 * tapa navy con el nombre de la sucursal, BUSCADOR en vivo, pestañas con
 * «Todos» y conteo, grilla de tarjetas VERTICALES con foto grande y
 * precio en chip dorado, y el detalle en modal (Escape lo cierra).
 * Tipografía Poppins de punta a punta —auto-hospedada, sólo esta página
 * cambia de familia (ver `.font-carta` en index.css).
 */

type Estado = 'cargando' | 'listo' | 'no-existe' | 'fallo'

/** El aviso central de los tres estados que no son "con productos". */
function Aviso({
  titulo,
  detalle,
  onReintentar
}: {
  titulo: string
  detalle: string
  onReintentar?: () => void
}) {
  return (
    <div className="mx-auto mt-14 max-w-md rounded-2xl border border-[#E5E9F2] border-t-4 border-t-[#F8C400] bg-white p-8 text-center shadow-sm">
      <h2 className="text-lg font-extrabold text-[#182348]">{titulo}</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-500">{detalle}</p>
      {onReintentar ? (
        <button
          type="button"
          onClick={onReintentar}
          className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#182348] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#101833]"
        >
          <RefreshCw className="h-4 w-4" />
          Reintentar
        </button>
      ) : null}
    </div>
  )
}

/** La categoría de un producto sin categoría: su propia pestaña. */
const SIN_CATEGORIA = 'Otros'

export function MenuPublico() {
  const { sucursalId } = useParams<{ sucursalId: string }>()
  const [estado, setEstado] = useState<Estado>('cargando')
  const [menu, setMenu] = useState<MenuPublicoDatos | null>(null)
  const [intento, setIntento] = useState(0)
  const [categoriaActiva, setCategoriaActiva] = useState<string | null>(null)
  const [sucursales, setSucursales] = useState<{ id: string; nombre: string }[]>([])
  const [selectorAbierto, setSelectorAbierto] = useState(false)
  /** El BUSCADOR de la carta: filtra por nombre o descripción. */
  const [busqueda, setBusqueda] = useState('')
  /** El producto abierto en el modal de detalle (null = cerrado). */
  const [detalle, setDetalle] = useState<ProductoCarta | null>(null)
  const navegar = useNavigate()

  useEffect(() => {
    let vivo = true
    if (!sucursalId || !esUuid(sucursalId)) {
      setEstado('no-existe')
      return () => {
        vivo = false
      }
    }
    setEstado('cargando')
    cargarMenuPublico(sucursalId)
      .then((datos) => {
        if (!vivo) return
        if (!datos.sucursal) {
          setEstado('no-existe')
          return
        }
        setMenu(datos)
        setEstado('listo')
        // La apertura se cuenta aparte y sin esperarla: el contador no
        // retrasa ni puede tumbar la carta.
        void registrarVisita(sucursalId)
      })
      .catch(() => {
        if (vivo) setEstado('fallo')
      })
    return () => {
      vivo = false
    }
  }, [sucursalId, intento])

  const productos = (estado === 'listo' && menu?.productos) || []
  const sucursalActual = estado === 'listo' && menu?.sucursal ? menu.sucursal.nombre : ''

  // El TURNO del momento, con la hora de VENEZUELA que manda la RPC (no la
  // del celular): la carta sólo muestra lo disponible en él. Sin turno en
  // la respuesta —una base que todavía no tiene la columna— se ve todo,
  // que es exactamente la carta de antes.
  const turno = menu?.turno ?? ''
  const disponibles = turno
    ? productos.filter((p) => (p.turnos || 'MTN').includes(turno))
    : productos
  const infoTurno = TURNOS.find((t) => t.letra === turno) ?? null

  // El selector de la cabecera: la lista de las sucursales activas, una
  // sola vez por visita.
  useEffect(() => {
    let vivo = true
    sucursalesPublicas()
      .then((l) => {
        if (vivo) setSucursales(l)
      })
      .catch(() => {
        // Sin lista el botón se abre igual y lo dice: la carta no depende
        // del selector.
      })
    return () => {
      vivo = false
    }
  }, [])

  // Escape cierra el selector (el mismo pacto que el resto de la app).
  useEffect(() => {
    if (!selectorAbierto) return
    const manejar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectorAbierto(false)
    }
    window.addEventListener('keydown', manejar)
    return () => window.removeEventListener('keydown', manejar)
  }, [selectorAbierto])

  // Escape también cierra el detalle del producto.
  useEffect(() => {
    if (!detalle) return
    const manejar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetalle(null)
    }
    window.addEventListener('keydown', manejar)
    return () => window.removeEventListener('keydown', manejar)
  }, [detalle])

  // Las pestañas salen de las categorías que armó el encargado, en el
  // orden en que aparecen los productos (la RPC ya los manda por `orden`);
  // sin categoría va a "Otros". Delante de todas va «TODOS» —la carta se
  // abre mostrando todo— y las pestañas sólo se pintan con DOS o más
  // categorías reales (con una sola no hay nada que cambiar). Salen de
  // los DISPONIBLES en el turno: una pestaña que quedó sin nada en este
  // horario no se pinta.
  const base = [...new Set(disponibles.map((p) => p.categoria?.trim() || SIN_CATEGORIA))]
  const categorias = ['Todos', ...base]
  const hayPestanas = base.length > 1
  const pestana =
    categoriaActiva && (categoriaActiva === 'Todos' || base.includes(categoriaActiva))
      ? categoriaActiva
      : 'Todos'
  // La BÚSQUEDA corre dentro de la pestaña elegida (nombre o descripción),
  // sin distinguir mayúsculas.
  const q = busqueda.trim().toLowerCase()
  const filtrados = disponibles.filter(
    (p) =>
      (pestana === 'Todos' || (p.categoria?.trim() || SIN_CATEGORIA) === pestana) &&
      (!q || `${p.nombre} ${p.descripcion ?? ''}`.toLowerCase().includes(q))
  )

  return (
    <div className="font-carta flex min-h-screen flex-col bg-[#F8F9FC] text-[#182348]">
      {/* TAPA: la banda navy con la marca y el nombre de la sucursal —
          el mismo bookend arriba y abajo que se ve en las cartas de
          restaurante. */}
      {/* Cabecera mínima: sólo el logo y el botón para elegir sucursal
          (cambia de tienda sin un QR nuevo). El nombre de la tienda vive
          en el botón y, para el lector de pantalla, en un h1 invisible. */}
      {/* OJO: SIN overflow-hidden — el panel del selector cae por debajo
          (top-full) y con el recorte quedaba invisible: el «selector que
          no funciona». El patrón y el degradado son inset-0, no se desbordan. */}
      <header className="relative z-30 bg-[#182348] text-white shadow-md">
        {/* El navy es el de la landing de Cosecha (`luxor-navy`) y, sobre
            él, SU retícula de cruces (public/fondo.svg) — el usuario la
            pidió «como la página de Cosecha». El degradado va primero y
            la trama encima, para que el degradado no la tape. La línea de
            acento rojo→amarilla corona la cabecera. */}
        <div
          className="absolute inset-0 bg-gradient-to-br from-[#101833]/60 via-[#182348] to-[#101833]/90"
          aria-hidden="true"
        />
        <div
          className="textura-cruces pointer-events-none absolute inset-0"
          aria-hidden="true"
        />
        <div
          className="relative h-1.5 w-full bg-gradient-to-r from-[#C8162E] via-[#F8C400] to-[#C8162E]"
          aria-hidden="true"
        />

        <div className="relative mx-auto max-w-6xl px-4 pt-6 pb-8 sm:px-6">
          {/* ESTADO Y HORARIO: el punto verde pulsante dice que la tienda
              está abierta en SU turno; a la derecha, el selector de
              sucursal (la referencia es de una sola tienda — nosotros
              cambiamos de carta sin cambiar de enlace). */}
          {/* `relative` en la fila: el panel del selector se ancla AQUÍ
              (bajo su botón) y no a la cabecera entera — que es alta y
              dejaba la lista lejos del botón. */}
          <div className="relative mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-white/15 pb-4 text-xs text-white/85 sm:text-sm">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
              </span>
              <span className="font-semibold text-emerald-300">Abierto</span>
              <span className="text-white/30">•</span>
              <span>
                {infoTurno ? (
                  <>
                    {infoTurno.nombre} · {infoTurno.horario}
                  </>
                ) : (
                  'Lista de precios'
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectorAbierto((a) => !a)}
              aria-expanded={selectorAbierto}
              aria-label="Seleccionar sucursal"
              className="flex max-w-[62%] items-center gap-2 rounded-full bg-[#F8C400] px-3.5 py-2 text-[#182348] shadow-sm transition-colors hover:bg-yellow-300"
            >
              <Store className="h-4 w-4 shrink-0 text-[#C8162E]" aria-hidden="true" />
              <span className="truncate text-sm font-black">
                {sucursalActual || 'Elegí tu sucursal'}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 transition-transform ${selectorAbierto ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {selectorAbierto ? (
              <div
                className="absolute right-0 top-full z-30 mt-2 w-64 overflow-y-auto rounded-2xl border border-[#E5E9F2] bg-white p-1.5 shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                {sucursales.length === 0 ? (
                  <p className="px-3 py-2.5 text-xs text-slate-500">
                    No se pudieron cargar las sucursales.
                  </p>
                ) : (
                  sucursales.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectorAbierto(false)
                        if (s.id !== sucursalId) navegar(`/menu/${s.id}`)
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-bold transition-colors hover:bg-slate-50 ${
                        s.id === sucursalId ? 'text-[#182348]' : 'text-slate-600'
                      }`}
                    >
                      <span className="truncate">{s.nombre}</span>
                      {s.id === sucursalId ? (
                        <Check className="h-4 w-4 shrink-0 text-[#C8162E]" aria-hidden="true" />
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            ) : null}
          </div>

          {/* IDENTIDAD: logo + divisor + chip de la tienda, título y
              bajada — la composición de la referencia con nuestros datos. */}
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <img
                src="/supermercados-luxor.png"
                alt="Supermercados Luxor"
                className="h-14 w-auto shrink-0 self-start select-none rounded-lg bg-white px-2 py-1 shadow-sm sm:self-center"
              />
              <div className="sm:border-l sm:border-white/20 sm:pl-6">
                <span className="mb-1.5 inline-block rounded-md bg-[#C8162E] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-widest text-white">
                  {sucursalActual || 'Supermercados Luxor'}
                </span>
                <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  Carta Digital de Precios
                </h1>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-white/80 sm:text-sm">
                  Consultá los productos y precios del turno. Tocá cualquier artículo para ver su
                  descripción completa.
                </p>
              </div>
            </div>

            {/* LA TARJETA DE CONSULTA (la de la referencia, adaptada): qué
                es esta página y qué hacer en ella. */}
            <div className="w-full max-w-xs rounded-2xl border border-white/15 bg-[#101833]/80 p-4 md:ml-auto">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F8C400]/20 text-[#F8C400]">
                  <Info className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#F8C400]">
                    Menú de consulta
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-white/85">
                    Los precios están en dólares. La disponibilidad puede cambiar: consultá en el
                    mostrador de la tienda.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* El fondo cierra con cualquier clic; el panel vive ahora en la
            fila del selector (arriba), anclado bajo su botón. */}
        {selectorAbierto ? (
          <div
            className="fixed inset-0 z-20 bg-black/40"
            onClick={() => setSelectorAbierto(false)}
            aria-hidden="true"
          />
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20">
        {estado === 'cargando' ? (
          <div className="grid gap-4 py-12 sm:grid-cols-2" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-2xl border border-[#E5E9F2]/70 bg-white shadow-sm"
              />
            ))}
          </div>
        ) : null}

        {estado === 'no-existe' ? (
          <Aviso
            titulo="Este menú no existe"
            detalle="La sucursal fue desactivada o el enlace está incompleto. Consultá en tienda."
          />
        ) : null}

        {estado === 'fallo' ? (
          <Aviso
            titulo="No pudimos cargar el menú"
            detalle="Revisá tu conexión e intentá de nuevo en un momento."
            onReintentar={() => setIntento((n) => n + 1)}
          />
        ) : null}

        {estado === 'listo' && menu?.sucursal ? (
          productos.length === 0 ? (
            <Aviso
              titulo="Este menú todavía no tiene productos"
              detalle="El encargado de la sucursal está cargando la carta. Volvé a mirar en un rato."
            />
          ) : disponibles.length === 0 ? (
            // Hay productos, pero NINGUNO le corresponde a este turno: la
            // carta no está vacía, está en su horario de la otra parte del
            // día — el aviso lo dice con el horario, para que no parezca
            // un error de la página.
            <Aviso
              titulo="No hay productos en este horario"
              detalle={`Esta tienda no tiene nada disponible en el turno de ${infoTurno?.nombre ?? ''}${infoTurno ? ` (${infoTurno.horario})` : ''}. La carta cambia con los turnos: volvé más tarde.`}
            />
          ) : (
            <div className="pt-2">
              {/* LA BARRA PEGAJOSA: buscador + pestañas de categoría en una
                  sola fila (como la referencia). El input es de CONSULTA —
                  la página sigue sin campos de edición. */}
              <div className="sticky top-0 z-10 -mx-4 border-b border-[#E5E9F2] bg-[#F8F9FC]/95 px-4 py-3 backdrop-blur">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative w-full sm:max-w-[19rem]">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#182348]/40"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={busqueda}
                      onChange={(e) => setBusqueda(e.target.value)}
                      placeholder="Buscar en la carta…"
                      aria-label="Buscar en la carta"
                      className="w-full rounded-xl border border-[#E5E9F2] bg-white py-2.5 pl-9 pr-9 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#182348] focus:outline-none focus:ring-2 focus:ring-[#182348]/15"
                    />
                    {busqueda ? (
                      <button
                        type="button"
                        onClick={() => setBusqueda('')}
                        aria-label="Limpiar la búsqueda"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 transition-colors hover:text-[#C8162E]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>

                  {hayPestanas ? (
                    <div className="flex gap-2 overflow-x-auto">
                      {categorias.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCategoriaActiva(c)}
                          aria-pressed={c === pestana}
                          className={`shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold transition-all sm:text-sm ${
                            c === pestana
                              ? 'bg-[#182348] text-white shadow-sm ring-2 ring-[#F8C400]/70'
                              : 'border border-[#E5E9F2] bg-[#F8F9FC] text-[#182348]/75 hover:text-[#182348]'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* ENCABEZADO DE SECCIÓN: qué se está mirando y cuánto hay
                  (el par título + contador de la referencia). */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1 pt-5">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[#182348] sm:text-2xl">
                    {pestana === 'Todos' ? 'Toda Nuestra Carta' : pestana}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#1E2438]/60">
                    Precios expresados en dólares (USD) • IVA incluido
                  </p>
                </div>
                <span className="rounded-full border border-[#E5E9F2] bg-white px-3.5 py-1.5 text-xs font-semibold tabular-nums text-[#182348] shadow-xs">
                  {filtrados.length} {filtrados.length === 1 ? 'producto' : 'productos'}
                </span>
              </div>

              {filtrados.length === 0 ? (
                // La búsqueda (o la pestaña) no trajo nada: no es un error
                // de la página — se limpia y se vuelve a la carta entera.
                <div className="rounded-3xl border border-[#E5E9F2] bg-white px-4 py-14 text-center">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-[#E5E9F2] bg-[#F8F9FC] text-[#C8162E]">
                    <Utensils className="h-7 w-7" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-bold text-[#182348]">No encontramos productos</h3>
                  <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                    Probá con otra palabra o volvé a la carta completa.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setBusqueda('')
                      setCategoriaActiva(null)
                    }}
                    className="mt-5 rounded-xl bg-[#182348] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#101833]"
                  >
                    Ver toda la carta
                  </button>
                </div>
              ) : (
                <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {filtrados.map((p, i) => (
                    <li key={`${p.nombre}-${i}`} className="h-full">
                      {/* TARJETA VERTICAL (la de la referencia): foto
                          arriba a todo el ancho, texto en el medio y el
                          pie con el precio en chip dorado + la puerta al
                          detalle. Toda la tarjeta es clicable. */}
                      <article
                        className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-3xl border border-[#E5E9F2] bg-white shadow-xs transition-all duration-300 hover:-translate-y-1 hover:border-[#F8C400]/70 hover:shadow-xl"
                        onClick={() => setDetalle(p)}
                      >
                        <div className="relative h-44 w-full overflow-hidden sm:h-48">
                          {p.foto ? (
                            <img
                              src={p.foto}
                              alt={p.nombre}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#182348] to-[#C8162E]">
                              <span className="text-5xl font-black text-[#F8C400]" aria-hidden="true">
                                {(p.nombre.trim().charAt(0) || '·').toUpperCase()}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col p-4">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#C8162E]">
                            {p.categoria?.trim() || SIN_CATEGORIA}
                          </span>
                          <h3 className="mt-1 text-[15px] font-bold leading-snug text-[#182348] transition-colors group-hover:text-[#C8162E]">
                            {p.nombre}
                          </h3>
                          {p.descripcion ? (
                            <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-slate-500">
                              {p.descripcion}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex items-center justify-between gap-3 border-t border-[#E5E9F2] bg-[#F8F9FC] px-4 py-3.5">
                          <div>
                            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#1E2438]/50">
                              Precio al público
                            </span>
                            {p.precio != null ? (
                              <span className="text-2xl font-extrabold tracking-tight tabular-nums text-[#182348]">
                                {formatearPrecioBase(p.precio)}
                              </span>
                            ) : (
                              <span className="text-sm font-semibold text-[#1E2438]/50">Sin precio</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setDetalle(p)
                            }}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E5E9F2] bg-white px-3.5 py-2 text-xs font-semibold text-[#182348] transition-colors group-hover:border-[#182348] group-hover:bg-[#182348] group-hover:text-white"
                          >
                            Detalles
                            <ChevronDown className="h-3 w-3 -rotate-90" aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        ) : null}
      </main>

      {/* EL DETALLE DEL PRODUCTO: la ficha completa —foto grande, precio,
          descripción entera y de qué tienda viene—. Escape o el botón la
          cierran; sigue siendo consulta, sin campos de edición. */}
      {detalle ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#182348]/75 p-4 backdrop-blur-sm"
          onClick={() => setDetalle(null)}
          role="dialog"
          aria-modal="true"
          aria-label={detalle.nombre}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E5E9F2] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-52 w-full overflow-hidden bg-gradient-to-br from-[#182348] to-[#C8162E] sm:h-60">
              {detalle.foto ? (
                <img
                  src={detalle.foto}
                  alt={detalle.nombre}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <span className="text-6xl font-black text-[#F8C400]" aria-hidden="true">
                    {(detalle.nombre.trim().charAt(0) || '·').toUpperCase()}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() => setDetalle(null)}
                aria-label="Cerrar el detalle"
                className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-[#182348]/80 text-white transition-colors hover:bg-[#C8162E]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="flex items-start justify-between gap-4 border-b border-[#E5E9F2] pb-4">
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#C8162E]">
                    {detalle.categoria?.trim() || SIN_CATEGORIA}
                  </span>
                  <h3 className="mt-1 text-xl font-bold leading-snug text-[#182348]">
                    {detalle.nombre}
                  </h3>
                  {detalle.departamento ? (
                    <p className="mt-1 text-xs font-semibold text-slate-400">{detalle.departamento}</p>
                  ) : null}
                </div>
                {detalle.precio != null ? (
                  <div className="shrink-0 rounded-2xl border border-[#E5E9F2] bg-[#F8F9FC] px-3.5 py-2 text-right">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Precio
                    </span>
                    <span className="text-2xl font-extrabold tabular-nums text-[#182348]">
                      {formatearPrecioBase(detalle.precio)}
                    </span>
                  </div>
                ) : null}
              </div>

              {detalle.descripcion ? (
                <p className="text-sm leading-relaxed text-slate-600">{detalle.descripcion}</p>
              ) : (
                <p className="text-sm text-slate-400">Este producto no tiene descripción.</p>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[#E5E9F2] bg-[#F8F9FC] p-4">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[#182348]">
                <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
                Disponible en {sucursalActual || 'esta sucursal'}
              </span>
              <button
                type="button"
                onClick={() => setDetalle(null)}
                className="shrink-0 rounded-xl bg-[#182348] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#101833]"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <footer className="relative mt-auto border-t border-white/10 bg-[#182348] text-white">
        {/* La misma retícula de cruces sobre el navy, que en la cabecera. */}
        <div
          className="textura-cruces pointer-events-none absolute inset-0"
          aria-hidden="true"
        />
        {/* El pie de la referencia: logo + nombre de la tienda a la
            izquierda y el horario a la derecha. */}
        <div className="relative mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-4 py-8 sm:flex-row sm:px-6">
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
            <img
              src="/supermercados-luxor.png"
              alt="Supermercados Luxor"
              className="h-12 w-auto shrink-0 select-none rounded-md bg-white px-2 py-1"
            />
            <div className="sm:border-l sm:border-white/15 sm:pl-4">
              <p className="text-sm font-semibold text-white">
                {sucursalActual || 'Supermercados Luxor'}
              </p>
              <p className="mt-0.5 text-xs text-white/70">
                Lista de precios informativa sujeta a disponibilidad en tienda.
              </p>
            </div>
          </div>
          <div className="text-center text-xs text-white/75 sm:text-right">
            <p className="font-medium text-[#F8C400]">Horario de atención</p>
            <p className="mt-0.5">
              {infoTurno ? `${infoTurno.nombre} · ${infoTurno.horario}` : 'Consultá en la tienda'}
            </p>
          </div>
        </div>
      </footer>
    </div>
  )
}
